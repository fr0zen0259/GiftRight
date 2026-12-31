"""Unified Markdown knowledge-card retriever for GiftRight R8 runtime & LLM context.

Loads the synced natural-Chinese Markdown knowledge bases under
app/data/catalog_reports/knowledge/ (03_occasions.md, 04_regional.md,
06_selection_guide.md) and retrieves concise, structured cards using
product structured fields (category, is_food, taboo_flags) first so
non-food products never trigger food/alcohol false positives.
"""
from __future__ import annotations

import re
from backend import knowledge
from functools import lru_cache
from pathlib import Path

KB_DIR = Path(__file__).resolve().parent.parent / "data" / "catalog_reports" / "knowledge"

_HEADER_WITH_ID = re.compile(r"^##\s*(.*?)\s*[（(]([A-Za-z]+\d+)[）)]\s*$")
_HEADER_PLAIN = re.compile(r"^##\s*(.+?)\s*$")

# Scopes in 04_regional.md that apply ONLY to edible/food items unless user explicitly asks.
_FOOD_ONLY_SCOPES = (
    "食品过敏原", "食品标签证据", "食品饮品", "食品适用人群", "食品声称",
    "食品安全", "婴幼儿饮食", "饮食约束", "饮食提醒", "饮食急救", "饮食安全",
)
_FOOD_ONLY_IDS = {"T006", "T007", "T027", "T120", "T121", "T122", "T124", "T130", "T131", "T132", "T133", "T134", "T135", "T136", "T155"}

# Common synonym hints so catalog categories cleanly hit 06_selection_guide.md cards.
_CATEGORY_ALIASES = {
    "球包": "羽毛球包",
    "羽网球包": "羽毛球包",
    "手冲壶": "手冲咖啡壶",
    "挂耳咖啡": "咖啡豆",
    "香薰蜡烛": "香薰",
    "无火香薰": "香薰",
    "扩香石": "香薰",
    "蓝牙音箱": "蓝牙音响",
    "降噪耳机": "耳机",
    "摄影包": "相机包",
    "微单包": "相机包",
    "脚架": "三脚架",
    "保温水杯": "保温杯",
    "随行杯": "保温杯",
    "茶具套装": "茶具",
    "茶叶礼盒": "茶叶",
    "颈椎按摩仪": "按摩仪",
    "肩颈按摩仪": "按摩仪",
}

_NON_TABOO_COMPOUNDS = re.compile(
    r"羽毛球|一见钟情|分钟|秒钟|钟爱|钟情|鞋柜|鞋架|鞋拔|鞋盒|鞋刷|鞋油|"
    r"梨木|花梨|黄花梨|梨花|凤梨|鳄梨|玉米|玉桂狗|玉兰|"
    r"茶轴|黑茶轴|青茶轴|红茶轴|酒家|酒楼|酒店|酒杯|酒具|酒架|醒酒器|开瓶器|敬酒服|酒鬼花生|红酒色"
)


def parse_markdown_cards(text: str) -> list[dict]:
    """Parse blank-line-separated natural-Chinese Markdown cards."""
    cards: list[dict] = []
    if not text:
        return cards
    blocks = re.split(r"\n\s*\n", text.strip())
    for raw in blocks:
        lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
        if not lines or not lines[0].startswith("##"):
            continue
        header = lines[0]
        card_id = ""
        m = _HEADER_WITH_ID.match(header)
        if m:
            title_part, card_id = m.group(1).strip(), m.group(2).strip()
        else:
            m2 = _HEADER_PLAIN.match(header)
            title_part = m2.group(1).strip() if m2 else header.lstrip("#").strip()
        parts = [p.strip() for p in title_part.split("·") if p.strip()]
        scope = parts[0] if parts else title_part
        subtitle = " · ".join(parts[1:]) if len(parts) > 1 else ""

        body_lines: list[str] = []
        related_categories = ""
        level = ""
        fit = ""
        pitfalls = ""
        ask = ""
        for ln in lines[1:]:
            if ln.startswith("相关品类 "):
                related_categories = ln[5:].strip()
            elif ln.startswith("级别 "):
                level = ln[3:].strip()
            elif ln.startswith("适合/不适合 "):
                fit = ln[6:].strip()
            elif ln.startswith("常见翻车点 "):
                pitfalls = ln[6:].strip()
            elif ln.startswith("买前可直接问 "):
                ask = ln[7:].strip().strip("“”\"'")
            else:
                body_lines.append(ln)
        cards.append(
            {
                "id": card_id,
                "scope": scope,
                "subtitle": subtitle,
                "title": title_part,
                "body": " ".join(body_lines).strip(),
                "related_categories": related_categories,
                "level": level,
                "fit": fit,
                "pitfalls": pitfalls,
                "ask": ask,
            }
        )
    return cards


@lru_cache(maxsize=16)
def _parse_cached(path_str: str, mtime_ns: int, size: int) -> tuple[dict, ...]:
    return tuple(parse_markdown_cards(Path(path_str).read_text("utf-8-sig", errors="ignore")))


def _load_cards(filename: str) -> tuple[dict, ...]:
    path = KB_DIR / filename
    try:
        st = path.stat()
    except OSError:
        return ()
    return _parse_cached(str(path), st.st_mtime_ns, st.st_size)


def clear_cache() -> None:
    _parse_cached.cache_clear()


def _is_gift_food(gift: dict | None) -> bool | None:
    if not isinstance(gift, dict):
        return None
    if "is_food" in gift and isinstance(gift.get("is_food"), bool):
        return gift["is_food"]
    cat = str(gift.get("category") or "")
    title = str(gift.get("display_title") or gift.get("title") or gift.get("name") or "")
    if re.search(r"食品|糕点|坚果|水果|茶饮|茶叶|咖啡豆|咖啡粉|酒类|零食|特产|糖果|巧克力|月饼|粽子|燕窝|腊肉|海参", cat + " " + title):
        return True
    if cat in ("家居日用", "家居", "首饰", "护肤", "数码", "摆件", "文具", "香氛", "花礼", "服饰", "书籍", "文创书籍", "相机包", "鼠标", "机械键盘", "三脚架", "蓝牙音响", "耳机", "羽毛球", "羽毛球包", "按摩用品", "绘画"):
        return False
    return None


def buyer_cards():
    """Select one version of the buying guide for a whole result set."""
    return _load_cards("06_selection_guide.md")


# DIY names often mention the activity depicted on the gift, not the item being bought.
_DIY_GUIDES = (
    ("摄影散步|任务口袋书", "想和对方一起拍什么主题，哪段散步路线方便两个人参加？", "给每页留一个拍摄任务，日期和地点先留空。"),
    ("回忆卡片盒|手写信|纪念册|祝福明信片|拆信套装", "你们哪段共同回忆最值得写下来？", "先写一张样卡，看手写文字和插图能否放下。"),
    ("包装纸|封套|礼盒顶饰|吊牌|封缄", "要包装的礼物有多大，喜欢什么图案或文字？", "先用普通纸比对尺寸，留出折边和固定位置。"),
    ("折页|转片|手翻本", "想让对方翻动时看到什么变化？", "先用草稿试一遍翻动顺序，再上色和固定。"),
    ("纸扇|纸莲|挂轴|窗卡|版画", "想画什么主题，喜欢哪两种主色？", "先在小样上试色，确认干燥后再包装。"),
    ("笔记垫|纸小格|理线筒|针插", "桌上想给哪些常用小物留位置？", "对照使用位置量好尺寸，再裁剪材料。"),
    ("约球", "约球小册里，你想留哪几个时间让对方自己挑？", "没有预订的场次别写成兑换券。"),
    ("照片书|相册|相框|街拍|摄影拼贴", "有几张对方愿意收进相册或展示的照片？", "先确认照片使用意愿，再按照片大小选纸和装订方式。"),
    ("茶包", "平时喝什么茶，有没有需要避开的配料？", "把每种茶包的原料分别写清。"),
    ("自制食品|主题祝福礼盒", "有没有忌口或需要避开的原料？", "先确认配料和交付方式，保留原料信息。"),
    ("香囊|香薰|香氛|手工皂", "对方平时接受哪种香味，还是更喜欢无香的？", "不确定香味偏好时，先考虑无香的手作。"),
    ("盆套|微景观|种籽", "准备放在什么位置，可用空间有多大？", "先核对摆放位置和对方照料植物的意愿。"),
    ("手绳|手链|发带|发圈|帽|眼罩", "平时喜欢什么配色，戴起来偏松还是贴合？", "先确认尺寸，留出调节余量。"),
    ("收纳|帆布袋|拉链袋|轻便袋|挂袋|书衣|卡夹|布套|纸巾套|分格桌上盒", "准备装什么，最宽的那件有多大？", "先按实物试装，再固定接口。"),
    ("挂|钥匙扣|门环|布旗", "打算挂在哪里，喜欢什么配色？", "先量悬挂位置，做好后试一下固定是否牢靠。"),
    ("书签|阅读带", "平时读哪种开本的书，喜欢什么图案？", "检查厚度和边缘，避免夹进书里压伤纸页。"),
    ("杯垫|浅碟|花器|摆件|浮雕|桌摆", "平时摆在哪里，桌面能留出多大位置？", "按摆放位置定尺寸，完成后试放看看是否平稳。"),
    ("手冲.*记录", "平时手冲会记录哪些步骤或参数？", "给常用配方留空位，先试写一页。"),
    ("编织|编绳|绣|布艺|针织|纱线|棉布|毡", "喜欢什么配色和触感，有不喜欢的材质吗？", "先试做一小块确认手感，再决定尺寸和用量。"),
    ("纸艺|贺卡|小册|装帧|折纸|手写信|卡片|纸品", "想写下哪段共同回忆，留多少地方给手写祝福？", "先用废纸试折，检查页序和书写空间。"),
    ("画|印|拓|拼贴|蓝晒", "想选什么图案，成品打算怎么展示？", "先在小样上试色，确认干燥后再包装。"),
)


def _diy_card(category, title):
    question, tip = "喜欢什么配色，成品准备怎么用？", "先核对材料和现有工具，给试做留出时间。"
    text = title + " " + category
    for pattern, ask, caution in _DIY_GUIDES:
        if re.search(pattern, text):
            question, tip = ask, caution
            break
    return dict(id="", scope=category or "手作", subtitle="制作前确认", title=title,
                body="", related_categories="", level="", fit="", pitfalls=tip, ask=question)


def match_buyer_card(gift: dict | None, *, cards=None) -> dict | None:
    """Match the best buyer decision card from 06_selection_guide.md for a gift."""
    if not isinstance(gift, dict):
        return None
    cat = str(gift.get("category") or "").strip()
    subtype = str(gift.get("subtype") or "").strip()
    title = str(gift.get("display_title") or gift.get("title") or gift.get("name") or "").strip()
    if gift.get("gift_type") == "diy":
        return _diy_card(cat, title)
    if cards is None:
        cards = buyer_cards()
    if not cards:
        return None
    mapped_cat = _CATEGORY_ALIASES.get(cat, cat)
    mapped_sub = _CATEGORY_ALIASES.get(subtype, subtype)

    # 1. Exact category / subtype match
    for target in (mapped_cat, cat, mapped_sub, subtype):
        if not target:
            continue
        for c in cards:
            if c["scope"] == target:
                return c

    # 2. Longest card scope appearing inside title/category
    haystack = f"{cat} {subtype} {title}"
    best = None
    best_len = 0
    for c in cards:
        sc = c["scope"]
        if len(sc) >= 2 and sc in haystack and len(sc) > best_len:
            best = c
            best_len = len(sc)
    if best:
        return best

    # 3. Alias hit inside title
    for alias, canonical in _CATEGORY_ALIASES.items():
        if alias in title:
            for c in cards:
                if c["scope"] == canonical:
                    return c

    # 4. Standard 24-category fallback (ensures >95% catalog buyer-card coverage)
    std_cat = str(gift.get("standard_category") or "").strip()
    if not std_cat:
        try:
            from backend.catalog_index import normalize_category
            std_cat = normalize_category(cat, subtype, title)
        except Exception:
            std_cat = ""
    if std_cat:
        for c in cards:
            if c["scope"] == std_cat or std_cat in (c.get("related_categories") or ""):
                return c
    return None


_SCENES = {
    "birthday":"生日", "graduation":"毕业", "anniversary":"纪念日", "wedding":"婚礼",
    "thank_you":"答谢", "housewarming":"乔迁", "hospital_visit":"探病", "get_well":"探病",
    "onboarding":"入职", "new_job":"入职", "teacher_day":"教师节", "mid_autumn":"中秋节",
    "chinese_new_year":"春节", "dragon_boat":"端午节", "mothers_day":"母亲节",
    "fathers_day":"父亲节", "valentines_day":"情人节", "retirement":"退休",
}
# Cards that describe a particular hobby require supporting details in the request.
_INTERESTS = {
    "手冲咖啡":"手冲|滤杯", "摄影":"摄影|拍照|相机", "羽毛球":"羽毛球|球拍",
    "摄影手作":"摄影|拍照|相机", "约球手作":"约球|羽毛球", "咖啡手记":"手冲|咖啡",
    "毕业照片":"毕业|照片",
}


def match_occasion_cards(intent: dict | None = None, question: str = "", limit: int = 2) -> list[dict]:
    """Retrieve matching occasion/festival cards from 03_occasions.md."""
    cards = _load_cards("03_occasions.md")
    if not cards:
        return []
    intent = intent if isinstance(intent, dict) else {}
    custom = knowledge.affirmative(intent.get("occasion_custom")).strip()
    label = knowledge.affirmative(intent.get("occasion_label")).strip()
    code = str(intent.get("occasion") or "").strip()
    scene = custom or label or _SCENES.get(code, code)
    details = " ".join(knowledge.affirmative(v) for v in
                       (intent.get("relation_label"), intent.get("relation_custom"),
                        intent.get("free_text"), question))
    query_text = scene + " " + details
    if not query_text.strip() or limit <= 0:
        return []
    diy = intent.get("gift_mode") == "diy" or bool(re.search("手工|手作|亲手|diy", details, re.I))
    best_by_scope = {}
    for c in cards:
        sc = c["scope"]
        if not sc or len(sc) < 2 or sc in ("通用送礼原则", "其他"):
            continue
        score = 0
        # Exact scope substring or split by '与' (e.g. '满月与周岁宴', '出国留学与外派')
        if sc in query_text:
            score += 10 + len(sc)
        else:
            parts = [p for p in re.split(r"[与及/、]", sc) if len(p) >= 2]
            if parts and any(p in query_text for p in parts):
                score += 6 + max(len(p) for p in parts if p in query_text)
        if not score:
            continue
        if sc == scene:
            score += 15
        subtitle = c["subtitle"]
        if subtitle in _INTERESTS:
            if not re.search(_INTERESTS[subtitle], query_text):
                continue
            handmade = subtitle in {"摄影手作", "约球手作", "咖啡手记", "毕业照片"}
            if handmade and not diy:
                continue
            if diy and sc in ("毕业", "朋友生日") and not handmade:
                continue
            score += 8
        elif subtitle in {"偏好优先", "选礼提醒", "预算与规格"}:
            score += 1
        if sc not in best_by_scope or score > best_by_scope[sc][0]:
            best_by_scope[sc] = (score, c)
    scored = sorted(best_by_scope.values(), key=lambda x: (-x[0], x[1]["id"]))
    return [c for _, c in scored[:limit]]


def _token_hits(token: str, clean_text: str) -> bool:
    t = token.strip().lower()
    if len(t) < 2 or t not in clean_text:
        return False
    # Respect explicit negation right before the token
    if re.search(rf"(?:无|不含|没有|不养|不吃|不是)\s*[^，。；,\s]{{0,2}}{re.escape(t)}", clean_text):
        return False
    return True


def match_taboo_cards(
    gift: dict | None = None,
    intent: dict | None = None,
    question: str = "",
    limit: int = 2,
) -> list[dict]:
    """Retrieve matching taboo/safety cards from 04_regional.md using structured fields first."""
    cards = _load_cards("04_regional.md")
    if not cards:
        return []
    intent = intent if isinstance(intent, dict) else {}
    gift = gift if isinstance(gift, dict) else {}

    is_food = _is_gift_food(gift)
    raw_flags = gift.get("taboo_flags")
    if isinstance(raw_flags, str):
        gift_flags = {tok.strip().lower() for tok in re.split(r"[|/,，,\s]+", raw_flags) if tok.strip()}
    elif isinstance(raw_flags, (list, tuple, set)):
        gift_flags = {str(tok).strip().lower() for tok in raw_flags if str(tok).strip()}
    else:
        gift_flags = set()
    structured_gift = isinstance(gift.get("is_food"), bool) and ("taboo_flags" in gift)
    gift_cat = str(gift.get("category") or "").lower()
    user_text = " ".join(
        str(intent.get(k) or "")
        for k in ("free_text", "avoid_custom", "occasion_label", "occasion_custom", "relation_label", "relation_custom")
    ) + " " + str(question or "")
    gift_text = " ".join(
        str(gift.get(k) or "")
        for k in ("display_title", "title", "name", "category", "subtype", "materials")
    )
    clean_user = _NON_TABOO_COMPOUNDS.sub(" ", user_text).lower()
    clean_gift = _NON_TABOO_COMPOUNDS.sub(" ", gift_text).lower()
    combined = f"{clean_user} {clean_gift}".strip()
    if not combined:
        return []

    scored: list[tuple[int, dict]] = []
    for c in cards:
        cid = c["id"]
        if not cid.startswith("T"):
            continue
        # Structured gate for single-char cultural taboos & flavor-name false positives
        if structured_gift:
            if cid == "T001" and not ("clock" in gift_flags or any(k in gift_cat for k in ("钟表", "手表"))):
                continue
            if cid == "T002" and not ("umbrella" in gift_flags or "伞" in gift_cat):
                continue
            if cid == "T003" and "shoes" not in gift_flags:
                continue
            if cid == "T004" and not (is_food is True and any(k in gift_cat for k in ("水果", "生鲜"))):
                continue
            if cid == "T155":
                user_gout = any(k in clean_user for k in ("痛风", "高尿酸", "尿酸"))
                real_purine = ("alcohol" in gift_flags) or any(k in clean_gift for k in ("海参", "干贝", "虾干", "蟹黄", "浓肉汤"))
                if not (user_gout or real_purine):
                    continue
        # Structured gate: skip pure food-only cards when gift is known non-food and user didn't mention food/disease
        if is_food is False and (c["scope"] in _FOOD_ONLY_SCOPES or cid in _FOOD_ONLY_IDS):
            # Still allow if user explicitly asks about the condition in their question/free_text (e.g. 痛风/糖尿病)
            user_hit = False
            for tok in re.split(r"[/、，,\s]+", f"{c['subtitle']} {c['related_categories']}"):
                if _token_hits(tok, clean_user):
                    user_hit = True
                    break
            if not user_hit:
                continue

        score = 0
        # High-priority scenario keywords from subtitle + related_categories
        tokens = [
            tok for tok in re.split(r"[/、，,\s（）()]+", f"{c['subtitle']} {c['related_categories']}")
            if len(tok.strip()) >= 2
        ]
        for tok in tokens:
            if _token_hits(tok, combined):
                score += 6 + min(len(tok), 6)
        # Special semantic triggers for newly added high-stakes cards (T154-T158)
        if cid == "T154" and ("猫" in clean_user) and any(k in combined for k in ("百合", "精油", "香薰", "扩香", "鲜花", "花束")):
            score += 20
        elif cid == "T155" and any(k in clean_user for k in ("痛风", "尿酸", "高尿酸")):
            score += 20
        elif cid == "T156" and any(k in clean_user for k in ("蚕豆病", "g6pd")):
            score += 20
        elif cid == "T157" and any(k in clean_user for k in ("出国", "留学", "外派", "海关", "出境", "托运")):
            score += 18
        elif cid == "T158" and ("手帕" in combined or (any(k in clean_user for k in ("同事", "初识", "上司", "领导")) and any(k in clean_gift for k in ("口红", "戒指", "香水", "贴身")))):
            score += 14

        if score >= 8:
            scored.append((score, c))

    scored.sort(key=lambda x: (-x[0], x[1]["id"]))
    return [c for _, c in scored[:limit]]


def retrieve_advisor_cards(question: str, context: dict | None = None, max_chars: int = 650, *, regional_notes=()) -> dict:
    """Return matched buyer/occasion/taboo cards plus a compact prompt-ready summary."""
    ctx = context if isinstance(context, dict) else {}
    gift = ctx.get("inquiry_gift") if isinstance(ctx.get("inquiry_gift"), dict) else None
    prefs = ctx.get("preferences") if isinstance(ctx.get("preferences"), dict) else {}

    buyer = match_buyer_card(gift)
    occasions = match_occasion_cards(prefs, question=question, limit=1)
    taboos = match_taboo_cards(gift=gift, intent=prefs, question=question, limit=2)

    lines: list[str] = []
    used = 0

    def _add(line: str) -> None:
        nonlocal used
        if not line:
            return
        if used + len(line) + 1 > max_chars:
            remaining = max_chars - used - 2
            if remaining >= 24:
                lines.append(line[:remaining].rstrip("，；。") + "…")
                used = max_chars
            return
        lines.append(line)
        used += len(line) + 1

    if buyer:
        handmade = gift.get("gift_type") == "diy"
        label = "手作准备" if handmade else "买手决策卡"
        parts = [f"【{label}·{buyer['scope']}】"]
        if buyer["pitfalls"]:
            parts.append("翻车点：" + buyer["pitfalls"])
        if buyer["ask"]:
            parts.append(("制作前可问：" if handmade else "买前可问：") + buyer["ask"])
        _add(" ".join(parts))

    for t in taboos:
        _add(f"【禁忌提醒·{t['title']}({t['id']})】{t['body']}")

    for o in occasions:
        _add(f"【场合提醒·{o['scope']}({o['id']})】{o['body']}")

    for note in regional_notes[:1]:
        if note.get("entry_id"):
            _add(f"【地域参考·{note['region']}({note['entry_id']})】以本人偏好为准。{note['note']}")

    return {
        "buyer_card": buyer,
        "occasion_cards": occasions,
        "taboo_cards": taboos,
        "summary_lines": lines,
    }
