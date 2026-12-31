"""Opt-in choices saved on this computer. No raw form fields, messages or model calls.

The public service gets no moderation routes. Only the local workbench imports
list_cases/review. Anonymous owners use an unguessable per-round withdrawal receipt.
"""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import secrets
import sqlite3

_OCCASIONS = dict(birthday="生日", thank_you="答谢", graduation="毕业", onboarding="入职",
                  celebration="庆祝", holiday="节日", anniversary="纪念日", wedding="婚礼")
_RELATIONS = dict(friend="朋友", partner="情侣/配偶", mentor="导师/老师", teacher="导师/老师",
                  colleague="同事", manager="上级", family="长辈/亲戚", classmate="同学")
_ZONE = timezone(timedelta(hours=8))
_FIELDS = ("case_id", "status", "created_at", "updated_at", "occasion", "relation", "budget_min",
           "budget_max", "interests", "product_id", "title", "source")
_SCHEMA = """
CREATE TABLE IF NOT EXISTS choice (
    case_id TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    occasion TEXT NOT NULL,
    relation TEXT NOT NULL,
    budget_min REAL,
    budget_max REAL,
    interests TEXT NOT NULL,
    product_id TEXT NOT NULL,
    title TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('local','ai')),
    receipt_hash TEXT UNIQUE NOT NULL
)"""


def enabled():
    return (os.getenv("GIFTRIGHT_CASES", "1").strip().lower() not in {"0", "no", "false", "off"}
            and os.getenv("GIFT_RIGHT_HOST", "127.0.0.1").strip() in {"127.0.0.1", "localhost", "::1", ""})


def db_path():
    override = os.getenv("GIFTRIGHT_CASE_DB")
    if override:
        return Path(override).expanduser().resolve()
    base = os.getenv("LOCALAPPDATA") or os.getenv("XDG_DATA_HOME") or Path.home()/".local"/"share"
    return Path(base) / "GiftRight" / "cases-r8.sqlite3"


def _stamp(previous=None):
    now = datetime.now(_ZONE)
    if previous:
        now = max(now, datetime.fromisoformat(previous) + timedelta(microseconds=1))
    return now.isoformat(timespec="microseconds")


@contextmanager
def _connection(write=False):
    """Short transactions. A reader never creates files or holds locks during ranking."""
    if not enabled():
        raise ValueError("当前环境未启用本机选礼记录。")
    path = db_path()
    if write:
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    db = sqlite3.connect(path.as_uri() + ("?mode=rwc" if write else "?mode=ro"),
                         uri=True, timeout=2.5 if write else .12)
    try:
        db.row_factory = sqlite3.Row
        with db:
            if write:
                db.execute("PRAGMA secure_delete = ON")
                db.execute("BEGIN IMMEDIATE")
                db.execute(_SCHEMA)
                db.execute("CREATE INDEX IF NOT EXISTS choice_scene ON choice(status,occasion,relation,product_id)")
            yield db
    finally:
        db.close()


def _amount(n):
    if isinstance(n, (int, float)) and not isinstance(n, bool) and 0 <= n <= 1_000_000 and math.isfinite(n):
        return round(n, 2)
    return None


def scene(preferences, topics, allowed_topics):
    """Use controlled enumerations; never copy user-written labels or custom text."""
    return dict(occasion=_OCCASIONS.get(preferences.get("occasion"), "其他"),
                relation=_RELATIONS.get(preferences.get("recipient_relation"), "其他"),
                budget_min=_amount(preferences.get("budget_min")),
                budget_max=_amount(preferences.get("budget_max")),
                interests=sorted(k for k in topics if k in allowed_topics)[:6])


def _digest(receipt):
    if not isinstance(receipt, str) or not re.fullmatch(r"[0-9a-f]{64}", receipt):
        raise ValueError("撤回凭据无效。")
    return sha256(receipt.encode("ascii")).hexdigest()


def record(receipt, context, card, ai=False):
    """Context and card are reconstructed on the server, never supplied by the front end."""
    digest = _digest(receipt)
    pid = str(card["product_id"])
    title = str(card.get("title") or card.get("display_title") or "未命名礼物")[:180]
    source = "ai" if ai else "local"
    with _connection(write=True) as db:
        prior = db.execute("SELECT * FROM choice WHERE receipt_hash=?", (digest,)).fetchone()
        if prior:
            cid, status = prior["case_id"], prior["status"]
            changed = prior["product_id"] != pid
            if changed:
                status = "pending"
                db.execute("""UPDATE choice SET product_id=?,title=?,source=?,status='pending',
                              updated_at=? WHERE case_id=?""",
                           (pid, title, source, _stamp(prior["updated_at"]), cid))
        else:
            cid, status, changed = secrets.token_hex(16), "pending", True
            now = _stamp()
            db.execute("""INSERT INTO choice(case_id,status,created_at,updated_at,occasion,relation,
                          budget_min,budget_max,interests,product_id,title,source,receipt_hash)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                       (cid, status, now, now, context["occasion"], context["relation"],
                        context["budget_min"], context["budget_max"],
                        json.dumps(context["interests"], ensure_ascii=False), pid, title, source, digest))
    return dict(ok=True, case_id=cid, status=status, changed=changed, receipt=receipt)


def withdraw(receipt):
    """A receipt can withdraw its own record even after the recommendation expires."""
    digest = _digest(receipt)
    if db_path().is_file():
        with _connection(write=True) as db:
            db.execute("DELETE FROM choice WHERE receipt_hash=?", (digest,))
    return dict(ok=True, status="withdrawn")


def list_cases():
    if not enabled() or not db_path().is_file():
        return []
    with _connection() as db:
        rows = db.execute("SELECT " + ",".join(_FIELDS) + " FROM choice ORDER BY updated_at DESC").fetchall()
    return [dict(dict(row), interests=json.loads(row["interests"])) for row in rows]


def review(case_id, action, updated_at):
    """Optimistic version check prevents a stale review approving a new gift."""
    actions = {"approve": "approved", "reject": "rejected", "delete": "deleted"}
    if (not all(isinstance(x, str) for x in (case_id, action, updated_at))
            or not re.fullmatch("[0-9a-f]{32}", case_id) or action not in actions):
        raise ValueError("请核对记录和操作。")
    status = actions[action]
    with _connection(write=True) as db:
        row = db.execute("SELECT updated_at FROM choice WHERE case_id=?", (case_id,)).fetchone()
        if not row or row["updated_at"] != updated_at:
            raise ValueError("该记录已更改或撤回，请刷新后重试。")
        if action == "delete":
            db.execute("DELETE FROM choice WHERE case_id=?", (case_id,))
        else:
            db.execute("UPDATE choice SET status=?, updated_at=? WHERE case_id=?",
                       (status, _stamp(updated_at), case_id))
    return dict(ok=True, status=status)


def _eligible_matches(context, cards):
    if not cards or not enabled() or not db_path().is_file():
        return set()
    # Both the occasion and relationship must be known. Unknown custom labels
    # must not collapse unrelated people under a shared "other" category.
    if "其他" in (context["occasion"], context["relation"]):
        return set()
    pids = tuple(c["product_id"] for c in cards)
    if len(pids) > 900:
        return set()
    sql = """SELECT product_id, interests FROM choice
             WHERE status='approved' AND occasion=? AND relation=?
             AND (budget_min IS NULL OR ? IS NULL OR budget_min<=?)
             AND (budget_max IS NULL OR ? IS NULL OR budget_max>=?)
             AND product_id IN (""" + ",".join("?" for _ in pids) + ")"
    low, high = context["budget_min"], context["budget_max"]
    tags = set(context["interests"])
    matches = set()
    with _connection() as db:
        for row in db.execute(sql, (context["occasion"], context["relation"], high, high, low, low, *pids)):
            previous = set(json.loads(row["interests"]))
            if tags.intersection(previous) or (not tags and not previous):
                matches.add(row["product_id"])
    return matches


def rerank(context, cards):
    """Only promote prequalified cards locally by at most three positions.

    Extra votes do not outweigh the original product match. The separate Dify
    pool is untouched. Broken storage must not prevent the offline flow.
    """
    try:
        matches = _eligible_matches(context, cards)
    except (OSError, sqlite3.Error, ValueError, TypeError):
        return cards
    if not matches:
        return cards
    # A stable sort preserves relative order within both groups.
    result = []
    for i, card in enumerate(cards):
        if card["product_id"] in matches:
            result.append((i - 3.5, dict(card, case_matched=True)))
        else:
            result.append((i, card))
    return [item for _, item in sorted(result, key=lambda pair: pair[0])]
