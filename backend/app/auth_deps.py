import hmac
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional, Tuple

from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session, joinedload

from app import models
from app.config import settings
from app.database import get_db
from app.security import (
    generate_csrf_token,
    generate_session_token,
    hash_session_token,
)


def create_user_session(db: Session, user: models.User) -> Tuple[models.UserSession, str]:
    """Create a persistent DB session storing only the SHA-256 hash of the token."""
    raw_token = generate_session_token()
    csrf_token = generate_csrf_token()
    expires_at = datetime.now(timezone.utc) + timedelta(hours=settings.session_ttl_hours)

    db_session = models.UserSession(
        user_id=user.id,
        token_hash=hash_session_token(raw_token),
        csrf_token=csrf_token,
        expires_at=expires_at,
    )
    db.add(db_session)
    db.commit()
    db.refresh(db_session)
    return db_session, raw_token


def set_session_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )


def resolve_role_home(role: models.UserRole) -> str:
    if role == models.UserRole.ADMIN:
        return "/admin"
    if role == models.UserRole.DELEGATE:
        return "/delegate"
    return "/"


def _load_active_session(request: Request, db: Session) -> Optional[models.UserSession]:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        return None

    token_hash = hash_session_token(raw_token)
    now_utc = datetime.now(timezone.utc)

    db_session = (
        db.query(models.UserSession)
        .options(joinedload(models.UserSession.user))
        .filter(
            models.UserSession.token_hash == token_hash,
            models.UserSession.revoked_at.is_(None),
            models.UserSession.expires_at > now_utc,
        )
        .first()
    )
    if not db_session or not db_session.user or not db_session.user.is_active:
        return None
    return db_session


def get_current_session(
    request: Request,
    db: Session = Depends(get_db),
) -> models.UserSession:
    db_session = _load_active_session(request, db)
    if not db_session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return db_session


def get_current_user(
    session: models.UserSession = Depends(get_current_session),
) -> models.User:
    return session.user


def verify_csrf(
    request: Request,
    session: models.UserSession = Depends(get_current_session),
) -> models.UserSession:
    """Enforce CSRF token and Origin check on cookie-authenticated mutations (NFR-01)."""
    origin = request.headers.get("origin")
    if origin and origin.rstrip("/") not in settings.cors_origins:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid request origin.",
        )

    provided_token = request.headers.get("x-csrf-token", "")
    if not provided_token or not hmac.compare_digest(provided_token, session.csrf_token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing CSRF token.",
        )
    return session


def require_roles(*allowed_roles: models.UserRole) -> Callable:
    """Server-side RBAC dependency (FR-05)."""
    def _checker(current_user: models.User = Depends(get_current_user)) -> models.User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action.",
            )
        return current_user

    return _checker
