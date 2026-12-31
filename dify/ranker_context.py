"""Dify 排序输入。保留决策所需事实，报价、来源和完整审计仍由规则节点传给校验器。"""
import csv
import json
import re

PRODUCT_FIELDS = (
    "product_id", "title", "gift_type", "category", "price", "prep_days",
    "tags", "is_food", "taboo_flags", "description", "risk_notes", "safety_notes", "allergens",
    "materials", "difficulty", "check_note", "catalog_reason", "price_status",
)
KNOWLEDGE_CHAR_LIMIT = 1200


def _value(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except (TypeError, ValueError, RecursionError):
            return None
    return value


def _compact(row):
    result = {k: row[k] for k in PRODUCT_FIELDS if k in row and row[k] not in (None, "", [], {})}
    if not result.get("title"):
        result["title"] = row.get("name") or ""
    if "price" not in result and row.get("cost") is not None:
        result["cost"] = row["cost"]
    if result.get("description") == result["title"]:
        del result["description"]
    # Drop only tags already present verbatim in the same row. Keep all risk, DIY,
    # date and compatibility facts as well as the full original ID.
    tags = result.get("tags")
    if isinstance(tags, list) and all(isinstance(v, str) for v in tags):
        words = str(result["title"]) + " " + str(result.get("category") or "")
        unique = list(dict.fromkeys(t for t in tags if t and t not in words))
        if unique:
            result["tags"] = unique
        else:
            result.pop("tags", None)
    event = row.get("experience")
    if isinstance(event, dict):
        result["experience"] = {k: event[k] for k in (
            "city", "venue", "starts_at", "ends_at", "date_time", "date_only", "date_range", "ticket_status"
        ) if event.get(k)}
    return result


def _in_region(scope, region):
    # R 表有“福建/福州”和“广东东源/客家语境”两种结构。
    # 只能用最具体的地名匹配，文化或族群名不能当成省内通用习俗。
    local = re.sub(r"[省市区县\s]", "", region)
    place, _, qualifier = scope.partition("/")
    if qualifier and not qualifier.endswith("语境"):
        place = qualifier
    elif qualifier and qualifier[:-2] not in local:
        return False
    area = re.sub(r"[省市区县\s]", "", place)
    return bool(area and area in local)


_MD_HEADER_RE = re.compile(r"^##\s*(.*?)\s*[（(]([FORT]\d+)[）)]\s*$", re.M)
_FOOD_TABOO_SCOPES = (
    "食品过敏原", "食品标签证据", "食品饮品", "食品适用人群", "食品声称",
    "食品安全", "婴幼儿饮食", "饮食约束", "饮食提醒", "饮食急救", "饮食安全",
)


def _statement_md_card(block, intent, subjects, has_food=True):
    """Parse a natural-Chinese Markdown card (## scope · subtitle（ID）) with full gating."""
    lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
    if not lines:
        return ""
    m = _MD_HEADER_RE.match(lines[0])
    if not m:
        return ""
    title_part, card_id = m.group(1).strip(), m.group(2).strip()
    tag = card_id[0]
    parts = [p.strip() for p in title_part.split("·") if p.strip()]
    scope = parts[0] if parts else title_part
    subtitle = parts[1] if len(parts) > 1 else ""
    body_lines = []
    related = ""
    for ln in lines[1:]:
        if ln.startswith("相关品类 "):
            related = ln[5:].strip()
        elif ln.startswith("级别 "):
            continue
        else:
            body_lines.append(ln)
    body = " ".join(body_lines).strip()
    if not scope or not body:
        return ""

    occasions = {str(intent.get(k) or "").strip() for k in (
        "occasion", "occasion_label", "occasion_custom", "festival"
    )}
    if tag == "R":
        region = str(intent.get("recipient_region") or "")
        if intent.get("local_customs") is not True or not _in_region(scope, region):
            return ""
        clause = re.match(r"仅在场合为(.{1,32}?)时参考", body)
        if clause and clause.group(1).strip() not in occasions:
            return ""
        return f"{scope}｜{body}"
    if tag == "F":
        aliases = {scope, scope + "节", scope + "节令"}
        if not occasions.intersection(aliases):
            return ""
        return f"{scope}｜{body}"
    if tag == "T":
        if scope == "文化习俗" and intent.get("local_customs") is not True:
            return ""
        if not has_food and scope in _FOOD_TABOO_SCOPES:
            return ""
        tokens = [k.strip() for k in re.split(r"[/、，,\s]+", f"{subtitle} {related}") if len(k.strip()) >= 2]
        if not any(k in subjects for k in tokens):
            return ""
        return f"{scope}｜{body}"
    # O (occasion)
    scene = " ".join(str(intent.get(k) or "") for k in (
        "occasion", "occasion_label", "occasion_custom", "festival", "recipient_relation", "relation_label"
    ))
    scope_parts = [p for p in re.split(r"[与及/、]", scope) if len(p) >= 2]
    if scope not in scene and not any(p in scene for p in scope_parts):
        return ""
    return f"{scope}｜{body}"


def _statement(line, intent, subjects, has_food=True):
    # 03/04 知识库兼容旧 CSV 拼接行与新自然中文 Markdown 卡片。
    if not re.match(r"^[FORT]\d+,", line):
        if line.startswith(("#", ">", "来源文件", "资料生成", "entry_id,", "rule_id,", "http", "相关品类 ", "级别 ")):
            return ""
        if re.search(r"^[A-Z]+\d+,|^[a-z_]+,|https?://", line):
            return ""
        return line
    try:
        row = next(csv.reader([line], strict=True))
    except (csv.Error, StopIteration):
        return ""
    if len(row) < 7:
        return ""
    tag, scope = row[0][0], row[1].strip()
    if not scope:
        return ""
    if tag in ("R", "F"):
        occasions = {str(intent.get(k) or "").strip() for k in (
            "occasion", "occasion_label", "occasion_custom", "festival"
        )}
    if tag == "R":
        region = str(intent.get("recipient_region") or "")
        if intent.get("local_customs") is not True or not _in_region(scope, region):
            return ""
        # D 的 K 系列地域实例同时限定收礼地和场合。喜好、关系或模糊的“节日”不作匹配依据。
        if re.fullmatch(r"K\d+", row[2].strip()):
            clause = re.match(r"仅在场合为(.{1,32}?)时参考", row[3].strip())
            if not clause or clause.group(1).strip() not in occasions:
                return ""
    elif tag == "F":
        # 节日名必须来自场合本身。关系名或“端午节后生日”不能触发端午建议。
        aliases = {scope, scope + "节", scope + "节令"}
        if re.fullmatch(r"K\d+", row[2].strip()):
            clause = re.match(r"仅在场合为(.{1,32}?)时参考", row[3].strip())
            if not clause or clause.group(1).strip() not in aliases:
                return ""
        if not occasions.intersection(aliases):
            return ""
        if len(row) == 8:
            return row[5]
    elif tag == "T":
        if scope == "文化习俗" and intent.get("local_customs") is not True:
            return ""
        if not has_food and scope in _FOOD_TABOO_SCOPES:
            return ""
        if not any(k and k in subjects for k in row[2].split("/")):
            return ""
        return f"{scope}｜{row[6]}"
    else:
        scene = " ".join(str(intent.get(k) or "") for k in (
            "occasion", "occasion_label", "occasion_custom", "festival", "recipient_relation", "relation_label"
        ))
        if scope not in scene:
            return ""
        if len(row) == 8:  # 旧场合表的文案在第六列
            return row[5]
    return f"{scope}｜{row[3]}"


def _knowledge_text(value, intent, subjects, seen, has_food=True):
    rows = _value(value)
    if isinstance(rows, dict):
        rows = rows.get("result", [])
    kept = []
    used = 0
    omitted = False
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or not isinstance(row.get("content"), str):
            continue
        content = row["content"]
        # 自然中文 Markdown 卡片块优先按卡片边界解析与门控
        if "## " in content and _MD_HEADER_RE.search(content):
            for block in re.split(r"\n\s*\n", content.strip()):
                line = _statement_md_card(block, intent, subjects, has_food=has_food).strip()
                if not line or line in seen:
                    continue
                if used + len(line) + 1 > KNOWLEDGE_CHAR_LIMIT:
                    omitted = True
                    continue
                seen.add(line)
                kept.append(line)
                used += len(line) + 1
            continue
        for raw in content.splitlines():
            line = _statement(raw.strip(), intent, subjects, has_food=has_food).strip()
            if not line or line in seen:
                continue
            if used + len(line) + 1 > KNOWLEDGE_CHAR_LIMIT:
                # 超长片段不截断否定句，继续寻找后面的短提醒。
                omitted = True
                continue
            seen.add(line)
            kept.append(line)
            used += len(line) + 1
    if omitted:
        kept.append("部分记录已省略，不能据此判断没有风险。")
    return "\n".join(kept)


def main(rule_result=None, occasion_knowledge=None, regional_taboos=None, **kwargs):
    source = _value(rule_result)
    source = source if isinstance(source, dict) else {}
    rule = source.get("rule_result")
    rule = rule if isinstance(rule, dict) else {}
    products = source.get("eligible_products")
    products = products if isinstance(products, list) else []
    intent = source.get("intent")
    intent = intent if isinstance(intent, dict) else {}
    # Compute counts here, outside user text. Retain two ranked alternatives so
    # missing evidence for an earlier item need not reduce the final selection.
    listed, blocked = rule.get("eligible_products"), rule.get("hard_blocks", [])
    accepted = set()
    if isinstance(listed, list) and isinstance(blocked, list) and source.get("status", "ok") == "ok":
        accepted = {pid for pid in listed if isinstance(pid, str) and pid.strip()}
        for item in blocked:
            pid = item.get("product_id") if isinstance(item, dict) else item
            if isinstance(pid, str):
                accepted.discard(pid)
    eligible = {}
    for product in products:
        pid = product.get("product_id") if isinstance(product, dict) else None
        if isinstance(pid, str) and pid in accepted:
            eligible.setdefault(pid, product)
    count = len(eligible)
    target = intent.get("selection_target", 8)
    if type(target) is not int or not 1 <= target <= 8:
        target = 8
    target = min(count, target)
    compact = {
        "selection": {"target": target, "rank_count": min(count, target + 2)},
        "intent": {k: v for k, v in intent.items() if v not in (None, "", [], {}) and k != "search_query"},
        "rule_result": {
            "eligible_products": list(eligible),
            "soft_warnings": rule.get("soft_warnings") or [],
        },
        "eligible_products": [_compact(row) for row in eligible.values()],
    }
    if "local_customs" in intent and intent["local_customs"] is not True:
        compact["intent"].pop("recipient_region", None)
        compact["intent"].pop("user_region", None)
    subjects = " ".join(str(row.get("title") or "") for row in compact["eligible_products"])
    # 剥离会误触单字禁忌检索的非禁忌复合词（保留 materials 字段以保证真实材质可被核验）。
    _FALSE_POSITIVE_COMPOUNDS = (
        r"羽毛球|一见钟情|分钟|秒钟|钟爱|钟情|"
        r"鞋柜|鞋架|鞋拔|鞋盒|鞋刷|鞋油|"
        r"梨木|花梨|黄花梨|梨花|凤梨|鳄梨|"
        r"玉米|玉桂狗|玉兰|"
        r"茶轴|黑茶轴|青茶轴|红茶轴|"
        r"酒家|酒楼|酒店|酒杯|酒具|酒架|醒酒器|开瓶器|敬酒服|酒鬼花生|红酒色"
    )
    subjects = re.sub(_FALSE_POSITIVE_COMPOUNDS, " ", subjects)
    subjects += " " + " ".join(str(row.get("materials") or "") for row in compact["eligible_products"])
    # 结构化食品门控：当候选商品全部明确标为非食品（is_food=False）时，过滤纯食品过敏原/饮食类禁忌卡片。
    has_food = (not eligible) or any(row.get("is_food") is not False for row in eligible.values())
    seen = set()
    facts = []
    for label, value in (("场合知识", occasion_knowledge), ("地域与禁忌提醒", regional_taboos)):
        content = _knowledge_text(value, intent, subjects, seen, has_food=has_food)
        if content:
            facts.append(f"{label}：\n{content}")
    return {
        "ranker_context": json.dumps(compact, ensure_ascii=False, separators=(",", ":")),
        "knowledge_context": "\n\n".join(facts),
    }
