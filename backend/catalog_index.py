"""SQLite + FTS5 catalog index and 24-category standard taxonomy normalizer.

Zero external dependencies (uses Python stdlib sqlite3). Stores its compiled
index cache in GiftRight/runtime_state/catalog_fts.sqlite3 so app/ stays clean.
"""
from __future__ import annotations

import hashlib
import os
import re
import sqlite3
import threading
from collections import Counter
from pathlib import Path

from backend import feedback

SCHEMA_VERSION = 1

# 24 canonical gift categories covering all 421 raw catalog categories.
STANDARD_CATEGORIES: tuple[str, ...] = (
    "数码电子",
    "电脑外设",
    "影音耳机",
    "摄影装备",
    "运动户外",
    "咖啡茶饮",
    "糕点零食",
    "食品特产",
    "家居日用",
    "居家收纳",
    "摆件工艺",
    "香氛蜡烛",
    "美妆护肤",
    "首饰配饰",
    "服饰鞋包",
    "文具书画",
    "书籍文创",
    "花礼绿植",
    "按摩健康",
    "母婴儿童",
    "玩具模型",
    "宠物用品",
    "厨房烘焙",
    "定制礼盒",
)

_CATEGORY_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("摄影装备", re.compile(r"摄影|相机|微单|单反|镜头|三脚架|脚架|拍立得|相纸|滤镜|拍摄灯|闪光灯|胶片|相机包|摄影包|相机背带|稳定器")),
    ("影音耳机", re.compile(r"耳机|音箱|音响|蓝牙音|回音壁|播放器|黑胶|唱片|录音笔|麦克风|话筒|音乐|吉他|乐器|八音盒")),
    ("电脑外设", re.compile(r"键盘|鼠标|电脑包|显示器|屏幕挂灯|显卡|主板|内存|硬盘|存储卡|读卡器|U盘|扩展坞|散热|笔记本电脑|平板|路由|电竞|电脑")),
    ("数码电子", re.compile(r"数码|智能手表|智能眼镜|手环|投影|充电|移动电源|电源|小家电|风扇|加湿器|吹风机|剃须|电动牙刷|台灯|夜灯|电子|手机|配件|插座|闹钟|时钟")),
    ("运动户外", re.compile(r"羽毛球|篮球|足球|网球|乒乓|跑步|健身|瑜伽|露营|户外|徒步|登山|骑行|钓鱼|滑雪|游泳|运动|球拍|球包|筋膜|跳绳|帐篷|护具|飞盘")),
    ("咖啡茶饮", re.compile(r"咖啡|手冲|滤杯|磨豆|茶饮|茶叶|茶具|茶杯|保温杯|随行杯|水杯|酒|红酒|白酒|果酒|冲饮|冲调|奶|饮品|果汁")),
    ("糕点零食", re.compile(r"糕点|点心|饼干|曲奇|巧克力|糖果|零食|坚果|果干|蜜饯|月饼|粽子|蛋糕|面包|甜品")),
    ("食品特产", re.compile(r"食品|特产|礼盒装食品|腊肉|海鲜|生鲜|水果|燕窝|海参|滋补|干货|蜂蜜|食用油|粮油|调味|肉干|肉脯")),
    ("厨房烘焙", re.compile(r"烘焙|厨房|厨具|餐具|锅|碗|盘|杯垫|保鲜|饭盒|便当|咖啡秤|电子秤|料理|榨汁|刀具|切菜")),
    ("香氛蜡烛", re.compile(r"香氛|香薰|香水|蜡烛|精油|扩香|香膏|香囊|线香|沉香")),
    ("美妆护肤", re.compile(r"护肤|美妆|个护|口红|唇膏|面霜|面膜|护手霜|身体乳|洗护|洁面|彩妆|防晒|眼霜|精华|化妆")),
    ("首饰配饰", re.compile(r"首饰|饰品|项链|手链|手镯|耳环|耳钉|戒指|胸针|发饰|手表|腕表|墨镜|眼镜|领带|丝巾|围巾")),
    ("服饰鞋包", re.compile(r"服饰|服装|衣服|T恤|卫衣|毛衣|睡衣|内衣|袜|鞋|拖鞋|包|背包|双肩包|斜挎|手提|帆布袋|卡包|钱包|帽子|雨伞|晴雨伞")),
    ("居家收纳", re.compile(r"收纳|储物|整理|衣架|挂钩|镜子|化妆镜|首饰盒|钥匙架|桌面收纳|纸巾盒")),
    ("摆件工艺", re.compile(r"摆件|装饰|挂画|相框|水晶球|工艺品|雕塑|风铃|招财|瓷器|陶瓷|茶宠|手办摆件")),
    ("花礼绿植", re.compile(r"花礼|鲜花|干花|永生花|人造花|仿真花|花束|绿植|盆栽|多肉|花盆|园艺|微景观|植物")),
    ("文具书画", re.compile(r"文具|钢笔|签字笔|笔记本|手账|本子|胶带|印章|绘画|水彩|彩铅|画笔|画板|颜料|书法|毛笔|砚台|宣纸|手工|DIY|刺绣|编绳|黏土|折纸")),
    ("书籍文创", re.compile(r"书籍|图书|绘本|杂志|文创|书签|日历|台历|明信片|纪念品|博物馆|故宫|敦煌|非遗")),
    ("按摩健康", re.compile(r"按摩|保健|养生|艾灸|泡脚|足浴|热敷|眼罩|护颈|颈椎|腰靠|坐垫|血压|体温|体检|健康|助眠")),
    ("母婴儿童", re.compile(r"母婴|婴儿|宝宝|儿童|童装|早教|奶瓶|辅食|学步|孕妇|孕产|新生儿|满月|周岁")),
    ("玩具模型", re.compile(r"玩具|积木|乐高|拼图|模型|毛绒|玩偶|娃娃|公仔|手办|盲盒|桌游|卡牌|游戏|益智|动漫|周边")),
    ("宠物用品", re.compile(r"宠物|猫|狗|猫抓板|猫粮|逗猫|猫窝|狗窝|牵引绳|宠")),
    ("家居日用", re.compile(r"家居|日用|居家|家纺|毛巾|浴巾|抱枕|靠垫|毯|休闲毯|被|四件套|枕头|拖鞋|地垫|灯|生活|家饰|清洁")),
    ("定制礼盒", re.compile(r"定制|礼盒|礼品|套装|综合礼品|伴手礼|礼包|心意")),
)

_LOCK = threading.Lock()
_INDEX_META: dict = {"path": None, "sig": None, "fts_enabled": False}


def normalize_category(category: str = "", subtype: str = "", title: str = "") -> str:
    """Map any of the 421 raw categories cleanly onto the 24 standard categories."""
    primary = f"{category or ''} {subtype or ''}".strip()
    if primary:
        for std, rx in _CATEGORY_RULES:
            if rx.search(primary):
                return std
    if title:
        for std, rx in _CATEGORY_RULES:
            if rx.search(title):
                return std
    return "定制礼盒"


def _db_path() -> Path:
    return feedback.state_dir() / "catalog_fts.sqlite3"


def _rows_signature(rows: list[dict]) -> str:
    h = hashlib.sha256()
    h.update(f"v{SCHEMA_VERSION}:{len(rows)}".encode("ascii"))
    if rows:
        h.update(str(rows[0].get("product_id") or "").encode("utf-8", errors="ignore"))
        h.update(str(rows[-1].get("product_id") or "").encode("utf-8", errors="ignore"))
        h.update(str(rows[len(rows) // 2].get("standard_category") or "").encode("utf-8", errors="ignore"))
    return h.hexdigest()[:24]


def _connect(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(path), timeout=5.0)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


def ensure_index(rows: list[dict]) -> dict:
    """Build or reuse SQLite + FTS5 catalog index in runtime_state."""
    sig = _rows_signature(rows)
    path = _db_path()
    with _LOCK:
        if _INDEX_META["sig"] == sig and _INDEX_META["path"] == path and path.is_file():
            return dict(_INDEX_META)

        # Check if on-disk DB already matches signature
        if path.is_file():
            try:
                conn = _connect(path)
                try:
                    row = conn.execute("SELECT value FROM meta WHERE key = 'sig'").fetchone()
                    fts_row = conn.execute("SELECT value FROM meta WHERE key = 'fts_enabled'").fetchone()
                    if row and row[0] == sig:
                        _INDEX_META.update(path=path, sig=sig, fts_enabled=(fts_row and fts_row[0] == "1"))
                        return dict(_INDEX_META)
                finally:
                    conn.close()
            except sqlite3.Error:
                pass

        tmp = path.with_suffix(".sqlite3.tmp")
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass
        conn = _connect(tmp)
        fts_enabled = False
        try:
            conn.executescript(
                """
                CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
                CREATE TABLE items (
                    row_idx INTEGER PRIMARY KEY,
                    product_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    display_title TEXT,
                    category TEXT,
                    standard_category TEXT NOT NULL,
                    subtype TEXT,
                    price REAL NOT NULL,
                    url_type TEXT,
                    is_food INTEGER NOT NULL,
                    taboo_flags TEXT,
                    quality_score REAL,
                    search_blob TEXT NOT NULL
                );
                CREATE INDEX idx_items_std_price ON items (standard_category, price);
                CREATE INDEX idx_items_url_type ON items (url_type);
                CREATE INDEX idx_items_pid ON items (product_id);
                """
            )
            try:
                conn.execute(
                    """
                    CREATE VIRTUAL TABLE items_fts USING fts5(
                        product_id UNINDEXED,
                        title,
                        category,
                        standard_category,
                        tags_blob,
                        content='items',
                        content_rowid='row_idx',
                        tokenize='unicode61'
                    );
                    """
                )
                fts_enabled = True
            except sqlite3.Error:
                fts_enabled = False

            batch = []
            for idx, r in enumerate(rows):
                pid = str(r.get("product_id") or r.get("id") or "")
                title = str(r.get("title") or r.get("name") or "")
                dtitle = str(r.get("display_title") or "")
                cat = str(r.get("category") or "")
                sub = str(r.get("subtype") or "")
                std = str(r.get("standard_category") or "") or normalize_category(cat, sub, title)
                try:
                    price = float(r.get("price") or 0)
                except (TypeError, ValueError):
                    price = 0.0
                url_type = str(r.get("url_type") or "")
                is_food = 1 if r.get("is_food") else 0
                tflags = str(r.get("taboo_flags") or "")
                qscore = float(r.get("quality_score") or 3.0)
                tags = " ".join(
                    str(x)
                    for x in (
                        *(r.get("interest_tags") or []),
                        *(r.get("derived_tags") or []),
                        *(r.get("occasion_tags") or []),
                        *(r.get("relation_tags") or []),
                        *(r.get("decision_attrs") or []),
                    )
                )
                blob = f"{title} {dtitle} {cat} {std} {sub} {tags}"
                batch.append((idx, pid, title, dtitle, cat, std, sub, price, url_type, is_food, tflags, qscore, blob))

            conn.executemany(
                "INSERT INTO items VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                batch,
            )
            if fts_enabled:
                conn.execute(
                    """
                    INSERT INTO items_fts (rowid, product_id, title, category, standard_category, tags_blob)
                    SELECT row_idx, product_id, title, category, standard_category, search_blob FROM items
                    """
                )
            conn.execute("INSERT INTO meta VALUES ('sig', ?)", (sig,))
            conn.execute("INSERT INTO meta VALUES ('fts_enabled', ?)", ("1" if fts_enabled else "0",))
            conn.execute("INSERT INTO meta VALUES ('rows', ?)", (str(len(rows)),))
            conn.commit()
        finally:
            conn.close()

        os.replace(tmp, path)
        _INDEX_META.update(path=path, sig=sig, fts_enabled=fts_enabled)
        return dict(_INDEX_META)


def search_fts(rows: list[dict], query_text: str = "", *, budget_min: float | None = None,
               budget_max: float | None = None, standard_category: str | None = None,
               prefer_item_url: bool = True, limit: int = 80) -> list[dict]:
    """Fast SQLite/FTS5 prefilter returning matching row dicts from `rows`."""
    meta = ensure_index(rows)
    path = meta["path"]
    if not path or not path.is_file():
        return []
    tokens = [t for t in re.findall(r"[\u4e00-\u9fffA-Za-z0-9]{2,}", str(query_text or "")) if len(t) >= 2][:6]
    where = ["1=1"]
    params: list = []
    if budget_min is not None:
        where.append("i.price >= ?")
        params.append(float(budget_min))
    if budget_max is not None:
        where.append("i.price <= ?")
        params.append(float(budget_max))
    if standard_category:
        where.append("i.standard_category = ?")
        params.append(str(standard_category))

    order_expr = "(CASE WHEN i.url_type = 'item' THEN 1 ELSE 0 END) DESC, i.quality_score DESC" if prefer_item_url else "i.quality_score DESC"
    conn = _connect(path)
    try:
        idxs = []
        if tokens and meta.get("fts_enabled"):
            fts_q = " OR ".join(f'"{t}"' for t in tokens)
            sql = (
                f"SELECT i.row_idx FROM items_fts f JOIN items i ON i.row_idx = f.rowid "
                f"WHERE items_fts MATCH ? AND {' AND '.join(where)} "
                f"ORDER BY bm25(items_fts), {order_expr} LIMIT ?"
            )
            try:
                idxs = [r[0] for r in conn.execute(sql, [fts_q, *params, int(limit)]).fetchall()]
            except sqlite3.Error:
                idxs = []
        if not idxs:
            like_clauses = list(where)
            like_params = list(params)
            if tokens:
                ors = []
                for t in tokens:
                    ors.append("i.search_blob LIKE ?")
                    like_params.append(f"%{t}%")
                like_clauses.append("(" + " OR ".join(ors) + ")")
            sql = (
                f"SELECT i.row_idx FROM items i WHERE {' AND '.join(like_clauses)} "
                f"ORDER BY {order_expr} LIMIT ?"
            )
            idxs = [r[0] for r in conn.execute(sql, [*like_params, int(limit)]).fetchall()]
    finally:
        conn.close()
    return [rows[i] for i in idxs if 0 <= i < len(rows)]


def taxonomy_summary(rows: list[dict]) -> dict:
    std_counts = Counter()
    raw_cats = set()
    listing_count = 0
    for r in rows:
        raw_c = str(r.get("category") or "")
        if raw_c:
            raw_cats.add(raw_c)
        std = str(r.get("standard_category") or "") or normalize_category(raw_c, str(r.get("subtype") or ""), str(r.get("title") or ""))
        std_counts[std] += 1
        if r.get("url_type") == "listing":
            listing_count += 1
    meta = ensure_index(rows)
    return {
        "raw_categories": len(raw_cats),
        "standard_categories": len(std_counts),
        "listing_rows": listing_count,
        "item_rows": len(rows) - listing_count,
        "fts5_enabled": bool(meta.get("fts_enabled")),
        "top_standard_categories": dict(std_counts.most_common(10)),
    }
