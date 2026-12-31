"""Runtime state isolation and closed-loop item feedback aggregation.

Keeps mutable runtime files (_dify_empty_dump.jsonl, item_feedback.jsonl,
catalog_fts.sqlite3) outside GiftRight/app/ so SHA256SUMS.txt stays clean,
while closing the feedback loop into quality_feedback adjustments immediately.
"""
from __future__ import annotations

import json
import os
import threading
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

CN = timezone(timedelta(hours=8))
APP_ROOT = Path(__file__).resolve().parent.parent
LEGACY_FEEDBACK_LOG = APP_ROOT / "data" / "real_catalog" / "item_feedback.jsonl"
QUALITY_FEEDBACK_FILE = APP_ROOT / "data" / "real_catalog" / "quality_feedback.json"

_LOCK = threading.Lock()
_LIVE_VOTES: Counter[str] = Counter()
_LIVE_LOADED = False
_MIN_VOTES = 2


def state_dir() -> Path:
    """Return writable directory for mutable runtime state (outside app/)."""
    override = os.getenv("GIFTRIGHT_STATE_DIR", "").strip()
    if override:
        path = Path(override)
    else:
        # GiftRight/runtime_state (sibling of GiftRight/app, outside app/ manifest)
        path = APP_ROOT.parent / "runtime_state"
    try:
        path.mkdir(parents=True, exist_ok=True)
    except OSError:
        fallback = Path(os.getenv("TEMP", os.getenv("TMP", "."))) / "giftright_state"
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback
    return path


def empty_dump_path() -> str:
    env_val = os.getenv("GIFT_RIGHT_EMPTY_DUMP")
    if env_val is not None:
        return env_val.strip()
    return str(state_dir() / "_dify_empty_dump.jsonl")


def feedback_log_path() -> Path:
    return state_dir() / "item_feedback.jsonl"


def _iter_jsonl_rows(path: Path):
    if not path.is_file():
        return
    try:
        for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
                if isinstance(obj, dict):
                    yield obj
            except ValueError:
                continue
    except OSError:
        return


def _ensure_loaded_locked() -> None:
    global _LIVE_LOADED, _MIN_VOTES
    if _LIVE_LOADED:
        return
    _LIVE_LOADED = True
    try:
        if QUALITY_FEEDBACK_FILE.is_file():
            raw = json.loads(QUALITY_FEEDBACK_FILE.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and isinstance(raw.get("min_votes"), int):
                _MIN_VOTES = max(1, raw["min_votes"])
    except Exception:
        pass
    for src in (LEGACY_FEEDBACK_LOG, feedback_log_path()):
        for row in _iter_jsonl_rows(src):
            pid = str(row.get("product_id") or "").strip()
            if pid and row.get("issue") == "link_or_price":
                _LIVE_VOTES[pid] += 1


def record_feedback(product_id: str, issue: str = "link_or_price") -> dict:
    """Persist user issue report into runtime_state and update live penalty map."""
    if issue != "link_or_price":
        raise ValueError("Only explicit catalog reports count toward quality")
    rec = {
        "product_id": product_id,
        "issue": issue,
        "at": datetime.now(CN).isoformat(timespec="seconds"),
    }
    log_path = feedback_log_path()
    with _LOCK:
        _ensure_loaded_locked()
        with log_path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        _LIVE_VOTES[product_id] += 1
        votes = _LIVE_VOTES[product_id]
    return {"recorded": rec, "votes": votes, "downranked": votes >= _MIN_VOTES}


def live_penalty_delta(product_id: str) -> int:
    """Return negative ranking adjustment (-1) once an item reaches min_votes."""
    if not product_id:
        return 0
    with _LOCK:
        _ensure_loaded_locked()
        votes = _LIVE_VOTES.get(str(product_id), 0)
    if votes >= _MIN_VOTES:
        return -1
    return 0


def sync_quality_feedback_file(write: bool = True) -> dict:
    """Aggregate item_feedback.jsonl votes into quality_feedback.json."""
    with _LOCK:
        _ensure_loaded_locked()
        counts = dict(_LIVE_VOTES)
        min_votes = _MIN_VOTES

    existing = {"updated_at": "", "min_votes": min_votes, "adjustments": {}}
    if QUALITY_FEEDBACK_FILE.is_file():
        try:
            raw = json.loads(QUALITY_FEEDBACK_FILE.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                existing.update(raw)
        except Exception:
            pass
    adj = dict(existing.get("adjustments") or {})
    for pid, votes in sorted(counts.items()):
        if votes >= min_votes:
            prev = adj.get(pid) if isinstance(adj.get(pid), dict) else {}
            adj[pid] = {
                **prev,
                "delta": -1,
                "votes": votes,
                "reason": "user_feedback_link_or_price",
            }
    existing["updated_at"] = datetime.now(CN).isoformat(timespec="seconds")
    existing["min_votes"] = min_votes
    existing["adjustments"] = adj
    if write:
        QUALITY_FEEDBACK_FILE.write_text(
            json.dumps(existing, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    return existing


def reset_cache() -> None:
    global _LIVE_LOADED
    with _LOCK:
        _LIVE_VOTES.clear()
        _LIVE_LOADED = False
