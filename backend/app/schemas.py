from datetime import datetime, time
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field, model_validator
from app.models import AuthProvider, BookingStatus, UserRole


# --- Auth & User Schemas ---
class UserOut(BaseModel):
    id: int
    name: str
    email: str
    username: Optional[str] = None
    auth_provider: AuthProvider
    role: UserRole
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class AuthMeOut(BaseModel):
    user: UserOut
    csrf_token: str


class AuthProvidersOut(BaseModel):
    google: bool
    microsoft: bool
    allowed_domain: str


class AdminLoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=80)
    password: str = Field(..., min_length=1, max_length=255)


# --- Room Schemas ---
class RoomOut(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    capacity: int
    location: Optional[str] = None
    opening_time: time
    closing_time: time
    requires_approval: bool
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


# --- Booking Schemas ---
class BookingCreate(BaseModel):
    room_id: int
    start_time: datetime
    end_time: datetime
    attendee_count: int = Field(..., ge=1)
    purpose: str = Field(..., min_length=2, max_length=255)
    notes: Optional[str] = None

    @model_validator(mode="after")
    def validate_times(self):
        # Ensure timezone-aware timestamps so comparisons don't crash
        if self.start_time.tzinfo is None or self.end_time.tzinfo is None:
            raise ValueError("start_time and end_time must include timezone offset (e.g. +05:30 or Z)")

        # BR-03: end must be after start
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")

        # BR-03: 15-minute steps
        if self.start_time.minute % 15 != 0 or self.end_time.minute % 15 != 0:
            raise ValueError("start_time and end_time must be on 15-minute boundaries (e.g., :00, :15, :30, :45)")

        # BR-01: Minimum duration 30 minutes
        duration_minutes = (self.end_time - self.start_time).total_seconds() / 60
        if duration_minutes < 30:
            raise ValueError("Minimum booking duration is 30 minutes")

        return self


class BookingOut(BaseModel):
    id: int
    room_id: int
    user_id: int
    start_time: datetime
    end_time: datetime
    attendee_count: int
    purpose: str
    notes: Optional[str] = None
    status: BookingStatus
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class BookingSlotOut(BaseModel):
    """Privacy-safe slot summary for timeline views (FR-06, FR-22)."""
    id: int
    room_id: int
    start_time: datetime
    end_time: datetime
    status: BookingStatus
    is_mine: bool
    attendee_count: Optional[int] = None
    purpose: str
    notes: Optional[str] = None


# --- Role Overview Schemas ---
class PendingBookingSummary(BaseModel):
    id: int
    room_name: str
    start_time: datetime
    end_time: datetime
    attendee_count: int
    purpose: str
    status: BookingStatus


class DelegateOverviewOut(BaseModel):
    pending_count: int
    pending_bookings: List[PendingBookingSummary]


class AdminUserSummary(BaseModel):
    id: int
    name: str
    email: str
    username: Optional[str] = None
    auth_provider: AuthProvider
    role: UserRole
    is_active: bool
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AdminOverviewOut(BaseModel):
    user_count: int
    active_room_count: int
    booking_count: int
    active_session_count: int
    users: List[AdminUserSummary]
