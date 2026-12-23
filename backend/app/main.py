from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from typing import List
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app import models, schemas
from app.auth_deps import get_current_user, require_roles, verify_csrf
from app.config import settings
from app.database import Base, engine, get_db
from app.routers.auth import router as auth_router

IST = ZoneInfo("Asia/Kolkata")


def _ensure_auth_schema(conn) -> None:
    """Idempotently add auth columns to pre-existing users tables (no Alembic yet)."""
    conn.execute(
        text(
            """
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'authprovider') THEN
                    CREATE TYPE authprovider AS ENUM ('LOCAL', 'GOOGLE', 'MICROSOFT');
                END IF;
            END$$;
            """
        )
    )
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(80)"))
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255)"))
    conn.execute(
        text(
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider authprovider NOT NULL DEFAULT 'GOOGLE'"
        )
    )
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS provider_user_id VARCHAR(255)"))
    conn.execute(
        text(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS ix_users_username_unique
            ON users (username)
            WHERE username IS NOT NULL
            """
        )
    )
    conn.execute(
        text(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS uq_user_provider_identity_idx
            ON users (auth_provider, provider_user_id)
            WHERE provider_user_id IS NOT NULL
            """
        )
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS btree_gist"))
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        _ensure_auth_schema(conn)
    yield


app = FastAPI(title="BookMyConf API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)

app.include_router(auth_router)


@app.get("/health")
def health_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected"}


@app.get("/rooms", response_model=List[schemas.RoomOut])
def list_rooms(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(models.Room)
        .filter(models.Room.is_active == True)  # noqa: E712
        .order_by(models.Room.id)
        .all()
    )


@app.get("/rooms/{room_id}/bookings", response_model=List[schemas.BookingSlotOut])
def get_room_bookings(
    room_id: int,
    target_date: date = Query(..., alias="date", description="YYYY-MM-DD"),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    room = db.query(models.Room).filter(models.Room.id == room_id).first()
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    day_start = datetime(target_date.year, target_date.month, target_date.day, 0, 0, tzinfo=IST)
    day_end = day_start + timedelta(days=1)

    rows = (
        db.query(models.Booking)
        .filter(
            models.Booking.room_id == room_id,
            models.Booking.status.in_(
                [models.BookingStatus.PENDING_APPROVAL, models.BookingStatus.CONFIRMED]
            ),
            models.Booking.start_time < day_end,
            models.Booking.end_time > day_start,
        )
        .order_by(models.Booking.start_time)
        .all()
    )

    result: List[schemas.BookingSlotOut] = []
    for b in rows:
        is_mine = b.user_id == current_user.id
        can_view_details = is_mine or current_user.role == models.UserRole.ADMIN
        result.append(
            schemas.BookingSlotOut(
                id=b.id,
                room_id=b.room_id,
                start_time=b.start_time,
                end_time=b.end_time,
                status=b.status,
                is_mine=is_mine,
                attendee_count=b.attendee_count if can_view_details else None,
                purpose=b.purpose if can_view_details else "Reserved",
                notes=b.notes if can_view_details else None,
            )
        )
    return result


@app.post("/bookings", response_model=schemas.BookingOut, status_code=status.HTTP_201_CREATED)
def create_booking(
    payload: schemas.BookingCreate,
    session: models.UserSession = Depends(verify_csrf),
    current_user: models.User = Depends(
        require_roles(models.UserRole.EMPLOYEE, models.UserRole.DELEGATE, models.UserRole.ADMIN)
    ),
    db: Session = Depends(get_db),
):
    room = (
        db.query(models.Room)
        .filter(models.Room.id == payload.room_id, models.Room.is_active == True)  # noqa: E712
        .first()
    )
    if not room:
        raise HTTPException(status_code=404, detail="Room not found or inactive")

    now_utc = datetime.now(timezone.utc)
    start_ist = payload.start_time.astimezone(IST)
    end_ist = payload.end_time.astimezone(IST)

    # BR-05: Cannot book in the past
    if payload.start_time < now_utc:
        raise HTTPException(status_code=400, detail="Cannot book a slot in the past")

    # BR-04: Up to 1 month (31 days) in advance
    if payload.start_time > now_utc + timedelta(days=31):
        raise HTTPException(
            status_code=400, detail="Bookings can only be made up to 1 month in advance"
        )

    # BR-02: Same-day & within room working hours
    if start_ist.date() != end_ist.date():
        raise HTTPException(status_code=400, detail="Booking must start and end on the same day")
    if start_ist.time() < room.opening_time or end_ist.time() > room.closing_time:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Booking must be within room hours "
                f"({room.opening_time.strftime('%H:%M')}–{room.closing_time.strftime('%H:%M')})"
            ),
        )

    # BR-06: Capacity check
    if payload.attendee_count > room.capacity:
        raise HTTPException(
            status_code=400,
            detail=f"Attendee count ({payload.attendee_count}) exceeds room capacity ({room.capacity})",
        )

    initial_status = (
        models.BookingStatus.PENDING_APPROVAL
        if room.requires_approval
        else models.BookingStatus.CONFIRMED
    )

    booking = models.Booking(
        room_id=room.id,
        user_id=current_user.id,
        start_time=payload.start_time,
        end_time=payload.end_time,
        attendee_count=payload.attendee_count,
        purpose=payload.purpose,
        notes=payload.notes,
        status=initial_status,
    )

    db.add(booking)
    try:
        db.commit()
        db.refresh(booking)
    except IntegrityError as e:
        db.rollback()
        if "excl_no_overlapping_bookings" in str(e.orig):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This time slot overlaps with an existing booking for this room.",
            )
        raise

    return booking


@app.get("/delegate/overview", response_model=schemas.DelegateOverviewOut)
def delegate_overview(
    current_user: models.User = Depends(require_roles(models.UserRole.DELEGATE, models.UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    pending_rows = (
        db.query(models.Booking)
        .options(joinedload(models.Booking.room))
        .filter(models.Booking.status == models.BookingStatus.PENDING_APPROVAL)
        .order_by(models.Booking.start_time)
        .all()
    )
    return schemas.DelegateOverviewOut(
        pending_count=len(pending_rows),
        pending_bookings=[
            schemas.PendingBookingSummary(
                id=b.id,
                room_name=b.room.name if b.room else f"Room #{b.room_id}",
                start_time=b.start_time,
                end_time=b.end_time,
                attendee_count=b.attendee_count,
                purpose=b.purpose,
                status=b.status,
            )
            for b in pending_rows
        ],
    )


@app.get("/admin/overview", response_model=schemas.AdminOverviewOut)
def admin_overview(
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    now_utc = datetime.now(timezone.utc)
    users = db.query(models.User).order_by(models.User.id).all()
    active_room_count = (
        db.query(models.Room).filter(models.Room.is_active == True).count()  # noqa: E712
    )
    booking_count = db.query(models.Booking).count()
    active_session_count = (
        db.query(models.UserSession)
        .filter(
            models.UserSession.revoked_at.is_(None),
            models.UserSession.expires_at > now_utc,
        )
        .count()
    )
    return schemas.AdminOverviewOut(
        user_count=len(users),
        active_room_count=active_room_count,
        booking_count=booking_count,
        active_session_count=active_session_count,
        users=users,
    )
