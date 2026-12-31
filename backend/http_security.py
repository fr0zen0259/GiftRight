"""HTTP access control, rate limiting, and Range 206 static helpers."""
from __future__ import annotations

import hmac
import re
import threading
import time
from pathlib import Path

CONTENT_TYPES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".svg": "image/svg+xml; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}

_RATE_BUCKETS: dict[str, list[int]] = {}
_RATE_LOCK = threading.Lock()
_ACCESS_FAILS: dict[str, list[int]] = {}
_ACCESS_FAILS_LOCK = threading.Lock()


def access_cookie_value(access_token: str) -> str:
    """Return ASCII hex HMAC digest of access_token safe for Set-Cookie headers."""
    if not access_token:
        return ""
    return hmac.new(access_token.encode("utf-8"), b"giftright-access", "sha256").hexdigest()


def token_matches(supplied: str, access_token: str) -> bool:
    """Constant-time UTF-8-safe comparison accepting raw token or cookie HMAC digest."""
    if not supplied or not access_token:
        return False
    try:
        raw = supplied.encode("utf-8")
        return hmac.compare_digest(raw, access_token.encode("utf-8")) or hmac.compare_digest(
            raw, access_cookie_value(access_token).encode("ascii")
        )
    except (TypeError, AttributeError, UnicodeError):
        return False


def access_token_from(headers, access_token: str, cookie_name: str) -> str:
    if not access_token:
        return ""
    token = (headers.get("X-GiftRight-Token") or "").strip()
    if token:
        return token
    raw = headers.get("Cookie") or ""
    for part in raw.split(";"):
        name, _, value = part.strip().partition("=")
        if name == cookie_name:
            return value.strip()
    return ""


def client_ip(handler) -> str:
    for name in ("Fly-Client-IP", "CF-Connecting-IP", "X-Real-IP"):
        value = (handler.headers.get(name) or "").strip()
        if value:
            return value
    forwarded = (handler.headers.get("X-Forwarded-For") or "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip()
    return handler.client_address[0] if getattr(handler, "client_address", None) else "unknown"


def rate_limited(ip: str, limit_per_min: int, cost: int = 1) -> bool:
    if limit_per_min <= 0:
        return False
    window = int(time.time() // 60)
    with _RATE_LOCK:
        bucket = _RATE_BUCKETS.get(ip)
        if not bucket or bucket[0] != window:
            bucket = [window, 0]
            _RATE_BUCKETS[ip] = bucket
        bucket[1] += cost
        if len(_RATE_BUCKETS) > 4096:
            for key in [k for k, v in _RATE_BUCKETS.items() if v[0] != window]:
                _RATE_BUCKETS.pop(key, None)
        return bucket[1] > limit_per_min


def access_failed(ip: str, max_fails: int = 5) -> bool:
    with _ACCESS_FAILS_LOCK:
        window = int(time.time() // 300)
        record = _ACCESS_FAILS.get(ip)
        if not record or record[0] != window:
            record = [window, 0]
            _ACCESS_FAILS[ip] = record
        record[1] += 1
        return record[1] > max_fails


def parse_byte_range(range_header: str | None, total: int) -> tuple[str, int, int]:
    """Parse HTTP Range header -> ('ok', start, end) | ('invalid', 0, 0) | ('none', 0, 0)."""
    if not range_header:
        return ("none", 0, 0)
    m = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not m or not (m.group(1) or m.group(2)):
        return ("none", 0, 0)
    start = int(m.group(1)) if m.group(1) else max(0, total - int(m.group(2)))
    end = int(m.group(2)) if m.group(2) else total - 1
    end = min(end, total - 1)
    if total <= 0 or start >= total or start > end:
        return ("invalid", 0, 0)
    return ("ok", start, end)


def content_type_for(path: Path) -> str:
    return CONTENT_TYPES.get(path.suffix.lower(), "application/octet-stream")


def reset_state() -> None:
    with _RATE_LOCK:
        _RATE_BUCKETS.clear()
    with _ACCESS_FAILS_LOCK:
        _ACCESS_FAILS.clear()
