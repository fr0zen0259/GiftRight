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
            return default

        if isinstance(parsed, (dict, list)):
            return parsed
        if isinstance(parsed, str):
            text = parsed.strip()
        else:
            return default

    return default


def as_number(value):
    if value in (None, "", False):
        return None
    try:
        number = float(value)
        return int(number) if number.is_integer() else number
    except (TypeError, ValueError):
        return None


def as_list(value):
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return []
        parsed = parse_json(text, None)
        if isinstance(parsed, list):
            return parsed
        return [text]
    return []


def clean(value):
    return str(value or "").strip()


def meaningful(value):
    if value is None:
        return False
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return False
        if text.lower() in {
            "null",
            "none",
            "unknown",
            "未填写",
            "未指定",
            "high | medium | low",
        }:
            return False
        if " | " in text:
            return False
    return True


def parse_products(value):
    parsed = parse_json(value, [])
    if isinstance(parsed, list):
        return parsed
    if isinstance(parsed, dict):
        for key in ("products", "items", "candidates"):
            if isinstance(parsed.get(key), list):
                return parsed[key]
    return []


def product_id(product):
    return clean(product.get("product_id") or product.get("id") or product.get("gift_id"))


def product_type(product):
    kind = clean(product.get("gift_type") or product.get("type") or "purchased")
    return "diy" if kind in {"DIY", "自制", "diy"} else "purchased"


def product_price(product):
    return as_number(
        product.get(
            "price",
            product.get("cost", product.get("estimated_cost")),
        )
    )


def product_days(product):
    return as_number(
        product.get(
            "delivery_days",
            product.get("prep_days", product.get("制作天数")),
        )
    )


def product_tags(product):
    result = set()
    value = product.get("tags", [])
    if isinstance(value, str):
        value = value.replace("，", ",").replace("；", ",").replace("|", ",").replace("/", ",").split(",")
    if isinstance(value, list):
        result.update(clean(item).lower() for item in value if clean(item))
    raw_tf = product.get("taboo_flags")
    if isinstance(raw_tf, str):
        for tok in raw_tf.replace("，", ",").replace("；", ",").replace("|", ",").replace("/", ",").split(","):
            tok = clean(tok).lower()
            if tok:
                result.add(tok)
    elif isinstance(raw_tf, (list, tuple, set)):
        result.update(clean(item).lower() for item in raw_tf if clean(item))
    return result


def product_text(product):
    return " ".join(
        [
            clean(product.get("name") or product.get("gift_name")),
            clean(product.get("title")),
            clean(product.get("category")),
            clean(product.get("description")),
            clean(product.get("risk_notes")),
            clean(product.get("safety_notes")),
            clean(product.get("taboo_flags")),
            " ".join(product_tags(product)),
        ]
    ).lower()


OCCASION_FAMILIES = {
    "birthday": ("生日", "生日礼物", "生日礼盒"),
    "graduation": ("毕业", "毕业礼物"),
    "thank_you": ("答谢", "感谢", "谢礼", "慰问"),
    "spring_festival": ("春节", "新年", "年货", "过年"),
    "mid_autumn": ("中秋", "月饼"),
    "dragon_boat": ("端午", "粽子"),
    "double_ninth": ("重阳",),
    "valentines": ("情人节", "七夕"),
    "wedding": ("婚礼", "结婚", "新婚", "婚庆", "伴娘"),
    "housewarming": ("乔迁", "搬家", "入宅", "新居"),
    "opening": ("开业", "开张", "新店", "店铺", "公司开业"),
    "anniversary": ("周年", "纪念日", "纪念礼物"),
    "onboarding": ("入职", "欢迎新员工", "新人入职"),
    "business": ("商务", "客户", "年会", "会议礼品"),
    "hospital_visit": ("探病", "慰问", "病人"),
}


def occasion_family_hits(text):
    text = clean(text).lower()
    return {
        family
        for family, terms in OCCASION_FAMILIES.items()
        if any(term in text for term in terms)
    }


def title_occasion_conflict(title, request, collection_query=""):
    title = clean(title).lower()
    request_text = " ".join(
        clean(request.get(key)).lower()
        for key in ("occasion", "occasion_label", "occasion_custom")
    )
    requested = occasion_family_hits(request_text)
    requested.add(clean(request.get("occasion")).lower())
    # Search terms describe why a record was retrieved, not the product's
    # verified occasion suitability.
    detected = occasion_family_hits(title)
    if not detected:
        return None
    conflicts = detected - requested
    if not conflicts:
        return None
    labels = {
        "spring_festival": "春节/过年", "mid_autumn": "中秋",
        "dragon_boat": "端午", "double_ninth": "重阳",
        "valentines": "情人节/七夕", "wedding": "婚礼/新婚",
        "housewarming": "乔迁", "opening": "开业/开张",
        "anniversary": "周年/纪念日", "onboarding": "入职",
        "business": "商务/年会", "hospital_visit": "探病/慰问",
        "birthday": "生日", "graduation": "毕业", "thank_you": "答谢/感谢",
    }
    return "商品标题明确绑定" + "、".join(labels[key] for key in conflicts) + "场景"


def product_family_key(product):
    explicit = clean(product.get("product_family_key"))
    if explicit:
        return explicit
    text = product_text(product)
    brands = (
        "三只松鼠", "百草味", "良品铺子", "沃隆", "洽洽", "来伊份",
        "盐津铺子", "盼盼", "徐福记", "华美", "稻香村",
    )
    families = (
        ("坚果", ("每日坚果", "混合坚果", "坚果", "干果", "果仁", "炒货")),
        ("面包", ("面包", "吐司", "糕点", "蛋糕")),
        ("月饼", ("月饼",)),
        ("茶礼盒", ("茶叶", "茶礼", "茶包")),
        ("咖啡礼盒", ("咖啡",)),
        ("水果礼盒", ("水果", "果篮")),
        ("巧克力礼盒", ("巧克力",)),
        ("酒类礼盒", ("果酒", "红酒", "葡萄酒", "白酒", "啤酒")),
        ("干货海产礼盒", ("花胶", "鲍鱼", "元贝", "海产", "海鲜", "羊肚菌")),
        ("保温杯礼盒", ("保温杯", "咖啡杯", "钛杯")),
        ("香薰礼盒", ("香薰", "香氛", "蜡烛", "扩香")),
        ("鲜花礼盒", ("鲜花", "花束", "花篮", "永生花", "干花")),
        ("绿植礼盒", ("发财树", "绿植", "盆栽", "植物")),
    )
    brand = next((item for item in brands if item in text), "通用")
    family = next(
        (name for name, terms in families if any(term in text for term in terms)),
        clean(product.get("category")) or "其他",
    )
    return f"{brand}|{family}"


def has_alcohol(product):
    text = product_text(product)
    tags = product_tags(product)

    non_alcoholic_tags = {
        "non_alcoholic",
        "non-alcoholic",
        "non alcoholic",
        "nonalcoholic",
        "zero_alcohol",
        "zero-alcohol",
        "0_alcohol",
    }
    non_alcoholic_phrases = (
        "无酒精",
        "不含酒精",
        "非酒精",
        "零酒精",
        "0酒精",
        "无醇",
        "不含乙醇",
        "non-alcoholic",
        "non alcoholic",
        "nonalcoholic",
        "zero alcohol",
    )
    if tags.intersection(non_alcoholic_tags):
        return False
    if any(phrase in text for phrase in non_alcoholic_phrases):
        return False

    alcohol_tags = {
        "alcohol",
        "alcoholic",
        "wine",
        "beer",
        "spirits",
        "liquor",
    }
    if tags.intersection(alcohol_tags):
        return True

    alcohol_words = (
        "果酒",
        "葡萄酒",
        "红酒",
        "白酒",
        "啤酒",
        "黄酒",
        "米酒",
        "清酒",
        "洋酒",
        "鸡尾酒",
        "酒精饮料",
        "含酒精",
        "酒类",
        "酒精",
    )
    return any(word in text for word in alcohol_words)


def add_reason(reasons, reason):
    if reason and reason not in reasons:
        reasons.append(reason)


def main(**kwargs):
    # Accept old and new Dify input names so stale bindings cannot break invocation.
    structured_output = kwargs.get("structured_output")
    candidate_products = kwargs.get("candidate_products")
    gift_request = kwargs.get("gift_request")
    if gift_request is None:
        gift_request = kwargs.get("raw_gift_request")
    parsed_request = parse_json(structured_output, {})
    original_request = parse_json(gift_request, {})
    products = parse_products(candidate_products)

    if not isinstance(parsed_request, dict):
        parsed_request = {}
    if not isinstance(original_request, dict):
        original_request = {}

    # 原始请求优先，需求解析 LLM 只补充原始请求中没有的字段。
    request = dict(parsed_request)
    for key, value in original_request.items():
        if meaningful(value):
            request[key] = value

    valid_modes = {"purchased", "diy", "all"}
    valid_occasions = {
        "birthday",
        "thank_you",
        "graduation",
        "onboarding",
        "celebration",
        "holiday",
        "other",
    }
    valid_relations = {
        "mentor",
        "manager",
        "colleague",
        "friend",
        "partner",
        "family",
        "classmate",
        "other",
    }

    if request.get("gift_mode") not in valid_modes:
        request["gift_mode"] = (
            original_request.get("gift_mode")
            if original_request.get("gift_mode") in valid_modes
            else "all"
        )
    if request.get("occasion") not in valid_occasions:
        request["occasion"] = (
            original_request.get("occasion")
            if original_request.get("occasion") in valid_occasions
            else "other"
        )
    if request.get("recipient_relation") not in valid_relations:
        request["recipient_relation"] = (
            original_request.get("recipient_relation")
            if original_request.get("recipient_relation") in valid_relations
            else "other"
        )

    # Use original numeric constraints when available.
    for key in ("budget_min", "budget_max", "days_left"):
        original_number = as_number(original_request.get(key))
        parsed_number = as_number(parsed_request.get(key))
        request[key] = (
            original_number
            if original_number is not None and original_number != 0
            else parsed_number
        )

    request["hard_preferences"] = as_list(request.get("hard_preferences"))
    request["soft_preferences"] = as_list(request.get("soft_preferences"))
    request["avoid_custom"] = clean(request.get("avoid_custom"))
    request["free_text"] = clean(request.get("free_text"))

    hard_preferences = {
        clean(item).lower() for item in request["hard_preferences"] if clean(item)
    }
    avoid_text = request["avoid_custom"].lower()
    gift_mode = request.get("gift_mode", "all")
    budget_min = as_number(request.get("budget_min"))
    budget_max = as_number(request.get("budget_max"))
    days_left = as_number(request.get("days_left"))

    avoid_alcohol = (
        "non_alcoholic" in hard_preferences
        or "no_alcohol" in hard_preferences
        or "avoid_alcohol" in hard_preferences
        or any(word in avoid_text for word in ("不要酒", "不要酒类", "不要酒精", "不喝酒"))
    )
    avoid_fragrance = (
        "avoid_fragrance" in hard_preferences
        or any(word in avoid_text for word in ("不要香味", "不要香氛", "不要香薰"))
    )
    avoid_food = any(
        word in avoid_text for word in ("不要食品", "不要吃的", "不要零食")
    )
    avoid_plants = any(
        word in avoid_text for word in ("不要植物", "不要花", "不要花束")
    )

    eligible_products = []
    excluded_products = []
    rule_warnings = []
    # 商品族去重属于展示多样性控制，不是硬性合规规则。
    # 每个商品族最多保留 3 个，避免 Dify 把完整候选池压缩成
    # 每族 1 个，同时仍限制完全重复的商品占满结果。
    family_counts = {}

    for product in products:
        if not isinstance(product, dict):
            continue

        pid = product_id(product)
        name = clean(product.get("name") or product.get("title") or pid)
        text = product_text(product)
        tags = product_tags(product)
        kind = product_type(product)
        price = product_price(product)
        days = product_days(product)
        reasons = []

        occasion_conflict = title_occasion_conflict(
            name, request, product.get("collection_query")
        )
        if occasion_conflict:
            add_reason(reasons, occasion_conflict)

        status = clean(product.get("status")).lower()
        if status and status not in {"active", "unknown"}:
            add_reason(reasons, "商品状态不是 active")

        if gift_mode in {"purchased", "diy"} and kind != gift_mode:
            label = "购买" if gift_mode == "purchased" else "自制"
            add_reason(reasons, "礼物类型与用户选择不一致：" + label)

        if (
            price is not None
            and budget_min is not None
            and budget_min > 0
            and price < budget_min
        ):
            add_reason(reasons, "低于预算下限")

        if (
            price is not None
            and budget_max is not None
            and budget_max > 0
            and price > budget_max
        ):
            add_reason(reasons, "超过预算上限")

        # Delivery is planning information, not a hard eligibility rule.
        # Unknown or potentially late items remain eligible and are surfaced
        # through soft warnings instead of being silently removed.
        if (
            kind != "diy"
            and product.get("delivery_days_status") == "unknown"
            and days_left is not None
        ):
            warning = "配送时效未知，建议下单前向快递公司或商家确认"
            if warning not in rule_warnings:
                rule_warnings.append(warning)

        if days is not None and days_left is not None and days > days_left:
            action = "制作" if kind == "diy" else "配送"
            warning = (
                f"预计{action}时间可能超过剩余天数，建议尽快准备并发货"
            )
            if warning not in rule_warnings:
                rule_warnings.append(warning)

        if avoid_alcohol and has_alcohol(product):
            add_reason(reasons, "命中明确禁忌：酒类或含酒精商品")

        if "halal" in hard_preferences and (
            "non_halal" in tags or "猪肉" in text or "猪源" in text
        ):
            add_reason(reasons, "命中明确饮食约束：需要清真或避免猪源成分")

        if "vegetarian" in hard_preferences and (
            "meat" in tags or "肉类" in text or "肉制品" in text
        ):
            add_reason(reasons, "命中明确禁忌：不符合素食要求")

        if "no_animal_products" in hard_preferences and (
            "animal_product" in tags
            or "leather" in tags
            or "皮革" in text
            or "真皮" in text
        ):
            add_reason(reasons, "命中明确禁忌：包含动物制品")

        if avoid_fragrance and (
            "fragrance" in tags or any(word in text for word in ("香味", "香氛", "香薰"))
        ):
            add_reason(reasons, "命中明确禁忌：香味或香氛类")

        if avoid_food and (
            "food" in tags or any(word in text for word in ("食品", "零食", "茶"))
        ):
            add_reason(reasons, "命中用户自定义避开内容：食品类")

        if avoid_plants and (
            "plant" in tags
            or "flower" in tags
            or any(word in text for word in ("植物", "花束", "花材"))
        ):
            add_reason(reasons, "命中用户自定义避开内容：植物或花材")

        if "allergy_free" in hard_preferences and (
            "allergen" in tags or product.get("allergens")
        ):
            add_reason(reasons, "候选存在需要确认的过敏原")

        if reasons:
            excluded_products.append(
                {
                    "product_id": pid,
                    "name": name,
                    "reasons": reasons,
                }
            )
        else:
            family_key = product_family_key(product)
            family_counts[family_key] = family_counts.get(family_key, 0) + 1
            if family_counts[family_key] > 3:
                excluded_products.append(
                    {
                        "product_id": pid,
                        "name": name,
                        "reasons": [f"同类候选已达到展示上限：{family_key}"],
                    }
                )
                continue
            eligible_products.append(product)

    if eligible_products:
        status = "ok"
        message = "规则检查通过，可将 eligible_products 交给候选排序节点。"
    else:
        status = "no_eligible_candidates"
        message = "当前没有通过硬约束的候选；不要重新加入已排除商品。"

    result = {
        "status": status,
        "gift_request": request,
        "eligible_products": eligible_products,
        "excluded": excluded_products,
        "rule_warnings": rule_warnings,
        "message": message,
    }

    return {"result": json.dumps(result, ensure_ascii=False)}
