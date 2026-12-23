import base64
import hmac
import json
import secrets
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request as UrlRequest, urlopen

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import models, schemas
from app.auth_deps import (
    clear_session_cookie,
    create_user_session,
    get_current_session,
    resolve_role_home,
    set_session_cookie,
    verify_csrf,
)
from app.config import settings
from app.database import get_db
from app.security import (
    DUMMY_PASSWORD_HASH,
    InMemoryRateLimiter,
    generate_pkce_pair,
    is_email_domain_allowed,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

_login_rate_limiter = InMemoryRateLimiter(
    max_requests=settings.auth_rate_limit_max,
    window_seconds=settings.auth_rate_limit_window_seconds,
)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _login_error_redirect(code: str) -> RedirectResponse:
    url = f"{settings.frontend_url.rstrip('/')}/login?{urlencode({'error': code})}"
    resp = RedirectResponse(url=url, status_code=status.HTTP_302_FOUND)
    _clear_oauth_state_cookie(resp)
    return resp


def _set_oauth_state_cookie(response: Response, provider: str, state: str, verifier: str) -> None:
    payload = json.dumps({"provider": provider, "state": state, "verifier": verifier}).encode("utf-8")
    encoded = base64.urlsafe_b64encode(payload).decode("ascii")
    response.set_cookie(
        key=settings.oauth_state_cookie_name,
        value=encoded,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=600,
        path="/auth",
    )


def _clear_oauth_state_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.oauth_state_cookie_name,
        path="/auth",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )


def _validate_oauth_state(request: Request, expected_provider: str, incoming_state: Optional[str]) -> Optional[str]:
    """Validate OAuth state cookie against callback param; return PKCE verifier or None."""
    raw_cookie = request.cookies.get(settings.oauth_state_cookie_name)
    if not raw_cookie or not incoming_state:
        return None
    try:
        decoded = base64.urlsafe_b64decode(raw_cookie.encode("ascii"))
        data = json.loads(decoded.decode("utf-8"))
        cookie_provider = str(data.get("provider", ""))
        cookie_state = str(data.get("state", ""))
        verifier = str(data.get("verifier", ""))
    except Exception:
        return None

    if not verifier:
        return None
    if not hmac.compare_digest(cookie_provider, expected_provider):
        return None
    if not hmac.compare_digest(cookie_state, incoming_state):
        return None
    return verifier


def _http_post_form(url: str, data: dict[str, str]) -> dict[str, Any]:
    body = urlencode(data).encode("utf-8")
    req = UrlRequest(
        url,
        data=body,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        },
        method="POST",
    )
    with urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _http_get_json(url: str, access_token: str) -> dict[str, Any]:
    req = UrlRequest(
        url,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
        },
        method="GET",
    )
    with urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _resolve_oauth_user(
    db: Session,
    provider: models.AuthProvider,
    provider_user_id: str,
    email: str,
    name: str,
) -> tuple[Optional[models.User], Optional[str]]:
    """Find or provision an Employee/Delegate user for a verified OAuth identity."""
    normalized_email = email.strip().lower()
    display_name = (name or normalized_email.split("@")[0]).strip()[:120]

    # 1. Exact provider identity match
    user = (
        db.query(models.User)
        .filter(
            models.User.auth_provider == provider,
            models.User.provider_user_id == provider_user_id,
        )
        .first()
    )

    if not user:
        # 2. Match pre-seeded user by email (e.g., pre-assigned Delegate)
        existing = (
            db.query(models.User)
            .filter(func.lower(models.User.email) == normalized_email)
            .first()
        )
        if existing:
            if existing.role == models.UserRole.ADMIN:
                return None, "admin_account_oauth_blocked"
            if existing.provider_user_id and (
                existing.auth_provider != provider or existing.provider_user_id != provider_user_id
            ):
                return None, "account_provider_mismatch"
            existing.auth_provider = provider
            existing.provider_user_id = provider_user_id
            if not existing.name:
                existing.name = display_name
            user = existing
        else:
            # 3. Auto-provision new Employee
            user = models.User(
                name=display_name,
                email=normalized_email,
                auth_provider=provider,
                provider_user_id=provider_user_id,
                role=models.UserRole.EMPLOYEE,
                is_active=True,
            )
            db.add(user)

    if not user.is_active:
        return None, "account_inactive"

    db.commit()
    db.refresh(user)
    return user, None


@router.get("/providers", response_model=schemas.AuthProvidersOut)
def get_auth_providers():
    return schemas.AuthProvidersOut(
        google=settings.google_oauth_enabled,
        microsoft=settings.microsoft_oauth_enabled,
        allowed_domain=settings.allowed_email_domain,
    )


@router.get("/me", response_model=schemas.AuthMeOut)
def get_me(session: models.UserSession = Depends(get_current_session)):
    return schemas.AuthMeOut(user=session.user, csrf_token=session.csrf_token)


@router.post("/admin/login", response_model=schemas.AuthMeOut)
def admin_login(
    payload: schemas.AdminLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    allowed, retry_after = _login_rate_limiter.allow(f"admin:{_client_ip(request)}")
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many sign-in attempts. Please wait and try again.",
            headers={"Retry-After": str(retry_after)},
        )

    username = payload.username.strip().lower()
    user = (
        db.query(models.User)
        .filter(
            models.User.role == models.UserRole.ADMIN,
            func.lower(models.User.username) == username,
        )
        .first()
    )

    if not user or not user.password_hash:
        verify_password(payload.password, DUMMY_PASSWORD_HASH)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is inactive.",
        )

    db_session, raw_token = create_user_session(db, user)
    set_session_cookie(response, raw_token)
    return schemas.AuthMeOut(user=user, csrf_token=db_session.csrf_token)


@router.get("/google/login")
def google_login(request: Request):
    if not settings.google_oauth_enabled:
        return _login_error_redirect("oauth_not_configured")

    allowed, _ = _login_rate_limiter.allow(f"oauth:{_client_ip(request)}")
    if not allowed:
        return _login_error_redirect("rate_limited")

    state = secrets.token_urlsafe(32)
    verifier, challenge = generate_pkce_pair()

    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
        "hd": settings.allowed_email_domain,
    }
    resp = RedirectResponse(
        url=f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}",
        status_code=status.HTTP_302_FOUND,
    )
    _set_oauth_state_cookie(resp, "google", state, verifier)
    return resp


@router.get("/google/callback")
def google_callback(
    request: Request,
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    if not settings.google_oauth_enabled:
        return _login_error_redirect("oauth_not_configured")
    if error:
        return _login_error_redirect("oauth_cancelled")

    verifier = _validate_oauth_state(request, "google", state)
    if not verifier or not code:
        return _login_error_redirect("oauth_state_invalid")

    try:
        token_data = _http_post_form(
            "https://oauth2.googleapis.com/token",
            {
                "code": code,
                "client_id": settings.google_client_id or "",
                "client_secret": settings.google_client_secret or "",
                "redirect_uri": settings.google_redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            },
        )
        access_token = token_data.get("access_token")
        if not access_token:
            return _login_error_redirect("oauth_failed")

        profile = _http_get_json("https://openidconnect.googleapis.com/v1/userinfo", access_token)
    except (HTTPError, URLError, ValueError, TimeoutError):
        return _login_error_redirect("oauth_failed")

    sub = str(profile.get("sub", "")).strip()
    email = str(profile.get("email", "")).strip().lower()
    name = str(profile.get("name", "")).strip()
    email_verified = profile.get("email_verified") is True
    hosted_domain = profile.get("hd")

    if not sub or not email:
        return _login_error_redirect("oauth_failed")
    if not email_verified:
        return _login_error_redirect("email_unverified")
    if not is_email_domain_allowed(email, settings.allowed_email_domain):
        return _login_error_redirect("domain_not_allowed")
    if hosted_domain and str(hosted_domain).strip().lower() != settings.allowed_email_domain.strip().lower():
        return _login_error_redirect("domain_not_allowed")

    user, err_code = _resolve_oauth_user(db, models.AuthProvider.GOOGLE, sub, email, name)
    if err_code or not user:
        return _login_error_redirect(err_code or "oauth_failed")

    _, raw_token = create_user_session(db, user)
    target = f"{settings.frontend_url.rstrip('/')}{resolve_role_home(user.role)}"
    resp = RedirectResponse(url=target, status_code=status.HTTP_302_FOUND)
    _clear_oauth_state_cookie(resp)
    set_session_cookie(resp, raw_token)
    return resp


@router.get("/microsoft/login")
def microsoft_login(request: Request):
    if not settings.microsoft_oauth_enabled:
        return _login_error_redirect("oauth_not_configured")

    allowed, _ = _login_rate_limiter.allow(f"oauth:{_client_ip(request)}")
    if not allowed:
        return _login_error_redirect("rate_limited")

    state = secrets.token_urlsafe(32)
    verifier, challenge = generate_pkce_pair()
    tenant = settings.microsoft_tenant_id.strip() or "common"

    params = {
        "client_id": settings.microsoft_client_id,
        "redirect_uri": settings.microsoft_redirect_uri,
        "response_type": "code",
        "response_mode": "query",
        "scope": "openid email profile User.Read",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    resp = RedirectResponse(
        url=f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize?{urlencode(params)}",
        status_code=status.HTTP_302_FOUND,
    )
    _set_oauth_state_cookie(resp, "microsoft", state, verifier)
    return resp


@router.get("/microsoft/callback")
def microsoft_callback(
    request: Request,
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    if not settings.microsoft_oauth_enabled:
        return _login_error_redirect("oauth_not_configured")
    if error:
        return _login_error_redirect("oauth_cancelled")

    verifier = _validate_oauth_state(request, "microsoft", state)
    if not verifier or not code:
        return _login_error_redirect("oauth_state_invalid")

    tenant = settings.microsoft_tenant_id.strip() or "common"
    try:
        token_data = _http_post_form(
            f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token",
            {
                "code": code,
                "client_id": settings.microsoft_client_id or "",
                "client_secret": settings.microsoft_client_secret or "",
                "redirect_uri": settings.microsoft_redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
                "scope": "openid email profile User.Read",
            },
        )
        access_token = token_data.get("access_token")
        if not access_token:
            return _login_error_redirect("oauth_failed")

        profile = _http_get_json(
            "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
            access_token,
        )
    except (HTTPError, URLError, ValueError, TimeoutError):
        return _login_error_redirect("oauth_failed")

    sub = str(profile.get("id", "")).strip()
    email = str(profile.get("mail") or profile.get("userPrincipalName") or "").strip().lower()
    name = str(profile.get("displayName", "")).strip()

    if not sub or not email:
        return _login_error_redirect("oauth_failed")
    if not is_email_domain_allowed(email, settings.allowed_email_domain):
        return _login_error_redirect("domain_not_allowed")

    user, err_code = _resolve_oauth_user(db, models.AuthProvider.MICROSOFT, sub, email, name)
    if err_code or not user:
        return _login_error_redirect(err_code or "oauth_failed")

    _, raw_token = create_user_session(db, user)
    target = f"{settings.frontend_url.rstrip('/')}{resolve_role_home(user.role)}"
    resp = RedirectResponse(url=target, status_code=status.HTTP_302_FOUND)
    _clear_oauth_state_cookie(resp)
    set_session_cookie(resp, raw_token)
    return resp


@router.post("/logout")
def logout(
    response: Response,
    session: models.UserSession = Depends(verify_csrf),
    db: Session = Depends(get_db),
):
    session.revoked_at = datetime.now(timezone.utc)
    db.commit()
    clear_session_cookie(response)
    return {"status": "logged_out"}
