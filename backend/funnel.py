"""Minimal anonymous funnel & error-category metrics (zero PII).

Only allowlisted event names, stage labels, numeric latencies/counts, and
short error codes are written. Raw chat text, names, allergens, budgets, and
URLs are never accepted or stored.
"""
from __future__ import annotations

import json
import math
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path

from backend import feedback

ALLOWED_EVENTS = frozenset({
    "recommend_seen",
    "guide_asked",
    "guide_completed",
    "guide_skipped",
    "turn_action",
    "compare_opened",
    "gift_selected",
    "source_opened",
    "error",
})
ALLOWED_ERROR_CODES = frozenset({
    "timeout",
    "network_error",
    "empty_result",
    "invalid_budget",
    "provider_unavailable",
    "stale_round",
    "other",
})
_LOCK = threading.Lock()


def funnel_path() -> Path:
    return feedback.state_dir() / "anonymous_funnel.jsonl"


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(math.ceil(len(ordered) * pct)) - 1))
    return round(ordered[idx], 2)


def record_event(
    event: str,
    *,
    stage: str = "",
    latency_ms: float | None = None,
    result_count: int | None = None,
    error_code: str = "",
) -> bool:
    """Append one anonymous metric record. Returns False if rejected or unwritable."""
    ev = str(event or "").strip()
    if ev not in ALLOWED_EVENTS:
        return False
    row: dict = {"ts": int(time.time()), "event": ev}
    st = "".join(ch for ch in str(stage or "").strip()[:32] if ch.isalnum() or ch in "_-")
    if st:
        row["stage"] = st
    if latency_ms is not None:
        try:
            lv = float(latency_ms)
            if math.isfinite(lv) and lv >= 0:
                row["latency_ms"] = round(lv, 2)
        except (TypeError, ValueError):
            pass
    if result_count is not None:
        try:
            rc = int(result_count)
            if rc >= 0:
                row["result_count"] = rc
        except (TypeError, ValueError):
            pass
    if error_code:
        ec = str(error_code).strip()
        row["error_code"] = ec if ec in ALLOWED_ERROR_CODES else "other"

    try:
        path = funnel_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        line = json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n"
        with _LOCK, path.open("a", encoding="utf-8") as fh:
            fh.write(line)
        return True
    except OSError:
        return False


def summary() -> dict:
    counts: Counter[str] = Counter()
    errors: Counter[str] = Counter()
    latencies: dict[str, list[float]] = defaultdict(list)
    path = funnel_path()
    if path.is_file():
        try:
            for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
                if not raw.strip():
                    continue
                try:
                    rec = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(rec, dict):
                    continue
                ev = rec.get("event")
                if ev in ALLOWED_EVENTS:
                    counts[ev] += 1
                if rec.get("error_code"):
                    errors[str(rec["error_code"])] += 1
                if isinstance(rec.get("latency_ms"), (int, float)) and rec.get("stage"):
                    latencies[str(rec["stage"])].append(float(rec["latency_ms"]))
        except OSError:
            pass
    stage_stats = {
        st: {"n": len(vals), "p50_ms": _percentile(vals, 0.50), "p95_ms": _percentile(vals, 0.95)}
        for st, vals in sorted(latencies.items())
    }
    return {
        "total_events": sum(counts.values()),
        "funnel": {k: counts[k] for k in sorted(ALLOWED_EVENTS) if counts[k]},
        "errors": dict(errors),
        "stages": stage_stats,
    }
