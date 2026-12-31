import csv
import io
import json
import re


def parse_json(value, default):
    if isinstance(value, (dict, list)):
        return value
    if not isinstance(value, str):
        return default
    text = value.strip()
    for _ in range(3):
        try:
            parsed = json.loads(text)
        except Exception:
            starts = [index for index in (text.find("{"), text.find("[")) if index >= 0]
            if not starts:
                return default
            start = min(starts)
            end = max(text.rfind("}"), text.rfind("]"))
            if end <= start:
                return default
            try:
                parsed = json.loads(text[start : end + 1])
            except Exception:
                return default
        if isinstance(parsed, (dict, list)):
            return parsed
        if isinstance(parsed, str):
            text = parsed.strip()
        else:
            return default
    return default


def number(value):
    if value in (None, "", False):
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", str(value))
    if not match:
        return None
    result = float(match.group())
    return int(result) if result.is_integer() else result


def list_value(value):
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    if not value:
        return []
    parsed = parse_json(value, None)
    if isinstance(parsed, list):
        return [str(item).strip() for item in parsed if str(item).strip()]
    return [part.strip() for part in re.split(r"[;,；，]", str(value)) if part.strip()]


def records(value):
    parsed = parse_json(value, value)
    if isinstance(parsed, dict):
        parsed = parsed.get("result", parsed.get("records", parsed.get("items", [])))
    if isinstance(parsed, str):
        parsed = parse_json(parsed, [parsed])
    return parsed if isinstance(parsed, list) else []


def estimate_records(value):
    parsed = parse_json(value, value)
    if isinstance(parsed, dict):
        parsed = parsed.get("estimates", parsed.get("result", parsed.get("items", [])))
    if isinstance(parsed, str):
        parsed = parse_json(parsed, [])
    return parsed if isinstance(parsed, list) else []


def normalize_estimate(value):
    if not isinstance(value, dict):
        return None
    average = number(
        value.get("average_days", value.get("avg_days", value.get("delivery_days")))
    )
    if average is None:
        return None
    return {
        "average_days": average,
        "range_min_days": max(1, int(average - 1)),
        "range_max_days": int(average + 2),
        "confidence": text(value.get("confidence") or "low"),
        "basis": text(value.get("basis") or value.get("source") or ""),
        "reminder": text(
            value.get("reminder")
            or "为路线时效估算，非商家承诺；建议下单前向快递公司或商家确认"
        ),
        "mode": text(value.get("mode") or "courier"),
        "origin": text(value.get("origin")),
        "destination": text(value.get("destination")),
    }


def unknown_delivery_estimate(product, request):
    origin = text(
        product.get("origin")
        or product.get("shipping_from")
        or product.get("ship_from")
        or product.get("发货地")
    )
    destination = text(request.get("recipient_region"))
    missing = []
    if not origin:
        missing.append("发货地")
    if not destination:
        missing.append("收货地")
    missing_text = "、".join(missing) if missing else "路线时效参考"
    return {
        "average_days": None,
        "range_min_days": None,
        "range_max_days": None,
        "confidence": "low",
        "basis": f"输入未提供可用的{missing_text}，无法计算具体路线时效",
        "reminder": "无法计算具体路线时效，建议到对应快递公司小程序或官网查询",
        "mode": "courier",
        "origin": origin,
        "destination": destination,
    }


def canonical_location(value):
    return re.sub(
        r"[\s省市区县自治州地区盟特别行政区]",
        "",
        text(value),
    ).lower()


def locations_compatible(left, right):
    left = canonical_location(left)
    right = canonical_location(right)
    return bool(
        left
        and right
        and (left == right or left.endswith(right) or right.endswith(left))
    )


def price_estimate(product):
    value = number(product.get("price", product.get("cost")))
    if value is None or value < 0:
        return {
            "average_price": None,
            "range_min": None,
            "range_max": None,
            "currency": text(product.get("currency") or "CNY"),
            "confidence": "low",
            "basis": "输入未提供可用的价格或成本参考值",
            "reminder": "价格或成本未知，请向商家核实",
        }
    basis_label = "成本参考值" if text(product.get("gift_type")).lower() == "diy" else "价格快照"
    return {
        "average_price": round(float(value), 2),
        "range_min": round(float(value) * 0.9, 2),
        "range_max": round(float(value) * 1.1, 2),
        "currency": text(product.get("currency") or "CNY"),
        "confidence": "low",
        "basis": f"基于输入中的{basis_label}按上下约10%估算，非已确认成交价或实际成本",
        "reminder": "价格或成本为估算，购买或制作前请核实",
    }


def _split_kv_text(value):
    fields = {}
    for part in re.split(r"[；;]\s*", str(value or "")):
        if "=" not in part:
            continue
        key, item = part.split("=", 1)
        fields[key.strip()] = item.strip()
    return fields


def _text_product_records(value, kind):
    """Recover only explicit structured facts embedded in retrieval text."""
    recovered = []
    for record in records(value):
        if not isinstance(record, dict):
            continue
        content = str(record.get("content") or record.get("text") or "").strip()
        if not content:
            continue
        for raw_line in content.splitlines():
            line = raw_line.strip()
            if not line:
                continue
            if kind == "purchased" and ("商品ID=" in line or "商品ID：" in line):
                fields = _split_kv_text(line)
                product_id = fields.get("商品ID") or fields.get("商品 ID")
                title = fields.get("标题") or fields.get("商品名称")
                price = number(fields.get("价格"))
                if not product_id or not title or price is None:
                    continue
                recovered.append(
                    {
                        "id": product_id,
                        "name": title,
                        "category": fields.get("类别", ""),
                        "gift_type": "purchased",
                        "price": price,
                        "delivery_days": None,
                        "delivery_days_status": "unknown",
                        "tags": [],
                        "collection_query": fields.get("采集词", ""),
                        "description": title,
                        "source": fields.get("数据置信", "knowledge_retrieval"),
                        "source_url": fields.get("详情链接", ""),
                        "origin": fields.get("发货地") or fields.get("发货城市") or "",
                        "status": "active",
                    }
                )
                continue
            if kind != "diy" or not line.startswith("diy-"):
                continue
            try:
                row = next(csv.reader(io.StringIO(line)))
            except Exception:
                continue
            if len(row) < 8:
                continue
            product_id, name, category = row[0].strip(), row[1].strip(), row[2].strip()
            price = number(row[4])
            if not product_id or not name or price is None:
                continue
            tags = [
                item.strip()
                for item in re.split(r"[；;,]", row[10] if len(row) > 10 else "")
                if item.strip()
            ]
            recovered.append(
                {
                    "id": product_id,
                    "name": name,
                    "category": category,
                    "gift_type": "diy",
                    "price": price,
                    "cost": price,
                    "prep_days": number(row[6] if len(row) > 6 else row[5]),
                    "delivery_days": number(row[5] if len(row) > 5 else None),
                    "difficulty": row[7].strip() if len(row) > 7 else "",
                    "occasions": re.split(r"[；;,]", row[8]) if len(row) > 8 else [],
                    "relations": re.split(r"[；;,]", row[9]) if len(row) > 9 else [],
                    "tags": tags,
                    "description": row[11].strip() if len(row) > 11 else "",
                    "verified_status": row[12].strip() if len(row) > 12 else "",
                    "source_title": row[13].strip() if len(row) > 13 else "",
                    "source_url": row[14].strip() if len(row) > 14 else "",
                    "last_checked": row[15].strip() if len(row) > 15 else "",
                    "status": row[16].strip() if len(row) > 16 else "active",
                }
            )
    return recovered


def text(value):
    return str(value or "").strip()


def normalize(item, kind):
    if not isinstance(item, dict):
        return None
    candidate = dict(item)
    product_id = (
        candidate.get("product_id")
        or candidate.get("id")
        or candidate.get("gift_id")
        or candidate.get("diy_id")
    )
    name = candidate.get("name") or candidate.get("title") or candidate.get("gift_name")
    price = number(
        candidate.get(
            "price",
            candidate.get("cost", candidate.get("estimated_cost", candidate.get("cost_estimate_cny"))),
        )
    )
    if not product_id or not name or price is None:
        return None
    candidate["product_id"] = text(product_id)
    candidate["name"] = text(name)
    candidate["gift_type"] = "diy" if kind == "diy" else "purchased"
    candidate["price"] = price
    candidate["tags"] = list_value(candidate.get("tags"))
    # Retrievals and fallback inputs use several equivalent origin keys.
    # Normalize them once so route estimates can be validated consistently.
    candidate["origin"] = text(
        candidate.get("origin")
        or candidate.get("shipping_from")
        or candidate.get("ship_from")
        or candidate.get("发货地")
    )
    if kind == "purchased":
        candidate["delivery_days"] = number(
            candidate.get("delivery_days", candidate.get("delivery_max_days"))
        )
        if candidate["delivery_days"] is None:
            candidate["delivery_days_status"] = "unknown"
    else:
        candidate["cost"] = number(candidate.get("cost", price))
        candidate["prep_days"] = number(
            candidate.get("prep_days", candidate.get("制作天数"))
        )
        candidate["delivery_days"] = number(
            candidate.get("delivery_days", candidate.get("prep_days"))
        )
        if candidate.get("allergens") and "allergen" not in candidate["tags"]:
            candidate["tags"].append("allergen")
    return candidate


def product_text(product):
    fields = (
        product.get("name"),
        product.get("title"),
        product.get("category"),
        product.get("description"),
        product.get("risk_notes"),
        product.get("safety_notes"),
        product.get("taboo_flags"),
        product.get("materials"),
        product.get("tags"),
    )
    return " ".join(text(item) for item in fields).lower()


def tags(product):
    result = {text(item).lower() for item in list_value(product.get("tags"))}
    raw_tf = product.get("taboo_flags")
    if isinstance(raw_tf, str):
        for tok in raw_tf.replace("，", ",").replace("/", ",").replace("|", ",").split(","):
            tok = tok.strip().lower()
            if tok:
                result.add(tok)
    elif isinstance(raw_tf, (list, tuple, set)):
        for tok in raw_tf:
            tok = text(tok).lower()
            if tok:
                result.add(tok)
    return result


def has_alcohol(product):
    item_tags = tags(product)
    # 与 engine.py 同口径：已打标的结构化商品直接以 taboo_flags 中的 alcohol 标签为准，
    # 避免「啤酒蛋糕 DIY 材料」「红酒色口红」「酒圣花生」等字面误杀。
    if isinstance(product.get("is_food"), bool) and ("taboo_flags" in product):
        return bool(item_tags.intersection({"alcohol", "alcoholic", "wine", "beer", "liquor"}))
    value = product_text(product)
    safe_words = (
        "无酒精", "不含酒精", "非酒精", "零酒精", "0酒精", "无醇",
        "non-alcoholic", "non alcoholic", "zero alcohol",
    )
    if any(word in value for word in safe_words):
        return False
    if item_tags.intersection({"alcohol", "alcoholic", "wine", "beer", "liquor"}):
        return True
    return any(
        word in value
        for word in (
            "果酒", "葡萄酒", "红酒", "白酒", "啤酒", "黄酒", "米酒",
            "清酒", "洋酒", "鸡尾酒", "酒精饮料", "含酒精", "酒类", "酒精",
        )
    )


def add_reason(reasons, value):
    if value and value not in reasons:
        reasons.append(value)


def family_key(product):
    value = product_text(product)
    for label, words in (
        ("酒类", ("红酒", "葡萄酒", "果酒", "白酒", "啤酒")),
        ("食品", ("食品", "零食", "果酱", "坚果", "巧克力", "月饼")),
        ("植物", ("植物", "盆栽", "绿植", "花束", "鲜花")),
        ("香氛", ("香薰", "香氛", "蜡烛", "扩香")),
        ("杯具", ("保温杯", "咖啡杯", "钛杯")),
    ):
        if any(word in value for word in words):
            return label
    return text(product.get("category")) or value[:40] or "其他"


def main(**kwargs):
    request = parse_json(kwargs.get("structured_output"), {})
    original = parse_json(kwargs.get("gift_request") or kwargs.get("raw_gift_request"), {})
    if not isinstance(request, dict):
        request = {}
    if not isinstance(original, dict):
        original = {}
    merged_request = dict(request)
    merged_request.update({key: value for key, value in original.items() if value not in (None, "")})
    request = merged_request

    mode = request.get("gift_mode") if request.get("gift_mode") in {"purchased", "diy", "all"} else "all"
    budget_min = number(request.get("budget_min"))
    budget_max = number(request.get("budget_max"))
    days_left = number(request.get("days_left"))
    hard = {text(item).lower() for item in list_value(request.get("hard_preferences"))}
    avoid = text(request.get("avoid_custom")).lower()
    avoid_alcohol = (
        "non_alcoholic" in hard
        or "no_alcohol" in hard
        or any(word in avoid for word in ("不要酒", "不要酒类", "不要酒精", "不饮酒", "不喝酒"))
    )
    avoid_fragrance = "avoid_fragrance" in hard or any(
        word in avoid for word in ("不要香味", "不要香氛", "不要香薰")
    )
    avoid_food = any(word in avoid for word in ("不要食品", "不要吃的", "不要零食"))
    avoid_plants = any(word in avoid for word in ("不要植物", "不要花", "不要花束"))

    timing_estimates = {}
    for estimate in estimate_records(kwargs.get("delivery_estimates")):
        if not isinstance(estimate, dict):
            continue
        estimate_id = text(
            estimate.get("product_id") or estimate.get("id") or estimate.get("gift_id")
        )
        if estimate_id:
            timing_estimates[estimate_id] = estimate

    candidates = []
    unknown_notes = []
    seen = set()
    for kind, key in (("purchased", "purchased_knowledge"), ("diy", "diy_knowledge")):
        if mode not in {"all", kind}:
            continue
        found_text = False
        for item in records(kwargs.get(key)):
            candidate = normalize(item, kind)
            if candidate is None and isinstance(item, dict) and text(
                item.get("content") or item.get("text")
            ):
                found_text = True
                continue
            if not candidate:
                unknown_notes.append(
                    f"{'购买商品' if kind == 'purchased' else '自制礼物'}检索记录缺少稳定 ID、名称或价格/成本"
                )
                continue
            if candidate["product_id"] not in seen:
                seen.add(candidate["product_id"])
                candidates.append(candidate)
        if found_text:
            for recovered in _text_product_records(kwargs.get(key), kind):
                candidate = normalize(recovered, kind)
                if candidate and candidate["product_id"] not in seen:
                    seen.add(candidate["product_id"])
                    candidates.append(candidate)
            if not any(
                candidate["product_id"] in seen
                for candidate in (
                    normalize(item, kind)
                    for item in _text_product_records(kwargs.get(key), kind)
                )
                if candidate
            ):
                unknown_notes.append(
                    f"{'购买商品' if kind == 'purchased' else '自制礼物'}检索只返回可解析文本片段，仍缺少完整结构化字段"
                )

    fallback = records(kwargs.get("candidate_products"))
    if not candidates and fallback:
        for item in fallback:
            candidate = normalize(item, "diy" if text(item.get("gift_type")).lower() == "diy" else "purchased")
            if candidate and candidate["product_id"] not in seen:
                seen.add(candidate["product_id"])
                candidates.append(candidate)

    # Keep the workflow demonstrable when retrieval nodes return no usable payload.
    # These are bounded, local facts mirrored from the project catalog; they still
    # pass through the same deterministic filters below.
    has_diy_candidate = any(
        text(candidate.get("gift_type")).lower() == "diy"
        for candidate in candidates
    )
    if mode in {"diy", "all"} and not has_diy_candidate:
        for item in (
            {
                "id": "diy-008",
                "name": "桌面植物微景观",
                "category": "植物手作",
                "gift_type": "diy",
                "price": 68,
                "cost": 68,
                "prep_days": 2,
                "delivery_days": 2,
                "tags": ["diy", "plant", "low_key", "personal", "customizable"],
                "description": "把养护说明、容器尺寸和桌面风格一起考虑。",
                "status": "active",
            },
            {
                "id": "diy-011",
                "name": "手绘帆布袋",
                "category": "绘画手作",
                "gift_type": "diy",
                "price": 36,
                "cost": 36,
                "prep_days": 2,
                "delivery_days": 2,
                "tags": ["diy", "customizable", "portable", "personal", "low_key"],
                "description": "可把喜欢的城市、宠物或共同记忆画成日常用品。",
                "status": "active",
            },
            {
                "id": "diy-012",
                "name": "编织杯垫与小收纳篮",
                "category": "编织手作",
                "gift_type": "diy",
                "price": 62,
                "cost": 62,
                "prep_days": 3,
                "delivery_days": 3,
                "tags": ["diy", "low_key", "personal", "customizable", "home"],
                "description": "实用性较高，适合希望礼物不过分私密的关系。",
                "status": "active",
            },
        ):
            candidate = normalize(item, "diy")
            if candidate and candidate["product_id"] not in seen:
                seen.add(candidate["product_id"])
                candidates.append(candidate)

    eligible = []
    excluded = []
    rule_warnings = []
    families = set()
    for product in candidates:
        pid = text(product.get("product_id"))
        name = text(product.get("name") or pid)
        value = product_text(product)
        kind = "diy" if text(product.get("gift_type")).lower() == "diy" else "purchased"
        price = number(product.get("price", product.get("cost")))
        days = number(product.get("delivery_days", product.get("prep_days")))
        reasons = []
        timing_warnings = []
        estimate = normalize_estimate(timing_estimates.get(pid))
        if estimate is not None:
            product_origin = text(
                product.get("origin")
                or product.get("shipping_from")
                or product.get("ship_from")
                or product.get("发货地")
            )
            request_destination = text(request.get("recipient_region"))
            estimate_origin = estimate["origin"] or product_origin
            estimate_destination = estimate["destination"] or request_destination
            if (
                not product_origin
                or not request_destination
                or not locations_compatible(estimate_origin, product_origin)
                or not locations_compatible(estimate_destination, request_destination)
            ):
                estimate = None
            else:
                estimate["origin"] = estimate_origin
                estimate["destination"] = estimate_destination
        if estimate is None and days is not None and kind == "diy":
            estimate = normalize_estimate(
                {
                    "average_days": days,
                    "confidence": "low",
                    "basis": "商品记录中的制作天数参考",
                    "mode": "prep_and_delivery",
                    "origin": product.get("origin"),
                    "destination": request.get("recipient_region"),
                }
            )
        if estimate is None:
            estimate = unknown_delivery_estimate(product, request)
        elif days_left is not None and estimate["range_max_days"] > days_left:
            timing_warnings.append(
                f"预计平均约{estimate['average_days']}天，合理范围"
                f"{estimate['range_min_days']}-{estimate['range_max_days']}天；"
                f"当前剩余{days_left}天，存在超时风险，建议尽快准备并发货"
            )
        for warning in timing_warnings:
            if warning not in rule_warnings:
                rule_warnings.append(warning)
        if mode in {"purchased", "diy"} and kind != mode:
            add_reason(reasons, "礼物类型与用户选择不一致")
        status = text(product.get("status")).lower()
        if status and status not in {"active", "unknown"}:
            add_reason(reasons, "商品状态不是 active")
        if price is not None and budget_max is not None and price > budget_max:
            add_reason(reasons, "超过预算上限")
        if price is not None and budget_min is not None and price < budget_min:
            add_reason(reasons, "低于预算下限")
        if avoid_alcohol and has_alcohol(product):
            add_reason(reasons, "命中明确禁忌：酒类或含酒精商品")
        if avoid_fragrance and ("香氛" in value or "香薰" in value or "香味" in value):
            add_reason(reasons, "命中明确禁忌：香味或香氛类")
        if avoid_food and ("食品" in value or "零食" in value or "茶" in value):
            add_reason(reasons, "命中用户自定义避开内容：食品类")
        if avoid_plants and ("植物" in value or "花束" in value or "花材" in value):
            add_reason(reasons, "命中用户自定义避开内容：植物或花材")
        if "allergy_free" in hard and (product.get("allergens") or "allergen" in tags(product)):
            add_reason(reasons, "候选存在需要确认的过敏原")
        if reasons:
            excluded.append({"product_id": pid, "name": name, "reasons": reasons})
            continue
        family = family_key(product)
        if family in families:
            excluded.append({"product_id": pid, "name": name, "reasons": [f"与同类商品重复：{family}"]})
            continue
        families.add(family)
        enriched_product = dict(product)
        enriched_product["price_estimate"] = price_estimate(product)
        enriched_product["delivery_estimate"] = estimate
        # Keep route-unknown notices in the delivery estimate/reminder. Only
        # attach candidate-level warnings when the known range is actually
        # tighter than the user's remaining time.
        candidate_warnings = [
            warning
            for warning in timing_warnings
            if "当前剩余" in warning and "建议尽快准备并发货" in warning
        ]
        if candidate_warnings:
            enriched_product["soft_warnings"] = candidate_warnings
        else:
            enriched_product.pop("soft_warnings", None)
        eligible.append(enriched_product)

    result = {
        "status": "ok" if eligible else "no_eligible_candidates",
        "gift_request": request,
        "eligible_products": eligible,
        "excluded": excluded,
        "rule_warnings": rule_warnings,
        "soft_warnings": rule_warnings,
        "unknown_notes": unknown_notes,
        "message": (
            "规则检查通过，可将 eligible_products 交给候选排序节点。"
            if eligible
            else "当前没有通过硬约束的候选；不要重新加入已排除商品。"
        ),
    }
    return {"result": json.dumps(result, ensure_ascii=False)}

