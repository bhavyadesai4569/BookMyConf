from datetime import time
from sqlalchemy import func

from app.config import settings
from app.database import SessionLocal
from app.models import AuthProvider, Room, User, UserRole
from app.security import hash_password


def seed():
    db = SessionLocal()
    try:
        # 1. Seed single super Admin from .env (FR-03; never hardcode passwords in source)
        if settings.admin_username and settings.admin_password:
            username = settings.admin_username.strip().lower()
            email = settings.admin_email.strip().lower()
            existing_admin = (
                db.query(User)
                .filter(User.role == UserRole.ADMIN)
                .first()
            )
            if existing_admin:
                existing_admin.username = username
                existing_admin.email = email
                existing_admin.name = settings.admin_name.strip() or "Super Admin"
                existing_admin.password_hash = hash_password(settings.admin_password)
                existing_admin.auth_provider = AuthProvider.LOCAL
                existing_admin.is_active = True
                print(f"Updated super Admin account '{username}'.")
            else:
                db.add(
                    User(
                        name=settings.admin_name.strip() or "Super Admin",
                        email=email,
                        username=username,
                        password_hash=hash_password(settings.admin_password),
                        auth_provider=AuthProvider.LOCAL,
                        role=UserRole.ADMIN,
                        is_active=True,
                    )
                )
                print(f"Seeded super Admin account '{username}'.")
        else:
            print("Skipping Admin seed: set ADMIN_USERNAME and ADMIN_PASSWORD in .env.")

        # 2. Optional pre-authorized Delegate email (role preserved on first OAuth sign-in)
        if settings.seed_delegate_email:
            delegate_email = settings.seed_delegate_email.strip().lower()
            existing_delegate = (
                db.query(User)
                .filter(func.lower(User.email) == delegate_email)
                .first()
            )
            if not existing_delegate:
                db.add(
                    User(
                        name=settings.seed_delegate_name.strip() or "Room Delegate",
                        email=delegate_email,
                        auth_provider=AuthProvider.GOOGLE,
                        role=UserRole.DELEGATE,
                        is_active=True,
                    )
                )
                print(f"Seeded Delegate '{delegate_email}'.")
            elif existing_delegate.role != UserRole.ADMIN:
                existing_delegate.role = UserRole.DELEGATE
                print(f"Ensured '{delegate_email}' has DELEGATE role.")

        # 3. Seed sample conference rooms if table is empty
        if db.query(Room).count() == 0:
            rooms = [
                Room(
                    name="Boardroom A",
                    description="Main executive conference room with 4K display",
                    capacity=12,
                    location="Floor 3",
                    opening_time=time(9, 0),
                    closing_time=time(19, 0),
                    requires_approval=False,
                ),
                Room(
                    name="Focus Pod 1",
                    description="Compact room for quick syncs and 1-on-1s",
                    capacity=4,
                    location="Floor 2",
                    opening_time=time(9, 0),
                    closing_time=time(19, 0),
                    requires_approval=False,
                ),
                Room(
                    name="Townhall Room",
                    description="Large room requiring Delegate approval",
                    capacity=24,
                    location="Floor 1",
                    opening_time=time(9, 0),
                    closing_time=time(19, 0),
                    requires_approval=True,
                ),
            ]
            db.add_all(rooms)
            print("Seeded sample rooms.")

        db.commit()
        print("Seed completed successfully!")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
