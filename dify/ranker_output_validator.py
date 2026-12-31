"""Dify 末端校验：只接纳规则允许的原始商品，模型只决定顺序和可验证的短文案。"""
import json
import math
import re

from dify.copy_guard import model_json, safe_copy
from dify.intent_guard import constraints, veto


def unwrap(value):
    obj = model_json(value)
    return model_json(obj["result"]) if "result" in obj else obj


def _amount(value):
    if isinstance(value, bool):
        return None
    try:
        amount = float(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return amount if math.isfinite(amount) else None


def _eligible(rules, intent, audit):
    pool = {}
    rows = rules.get("eligible_products")
    allowed = audit.get("eligible_products")
    blocked = audit.get("hard_blocks", [])
    if (not isinstance(rows, list) or not isinstance(blocked, list)
            or ("eligible_products" in audit and not isinstance(allowed, list))
            or rules.get("status", "ok") != "ok"):
        return pool
    banned = [x.get("product_id") if isinstance(x, dict) else x for x in blocked]
    low = _amount(intent.get("budget_min")) or 0
    high = _amount(intent.get("budget_max"))
    # 与 B 的约定一致，0 元上限无可推荐商品，包含缺价或零价占位的旧候选。
    if high == 0:
        return pool
    policy = constraints(intent)
    for product in rows:
        if not isinstance(product, dict):
            continue
        pid = product.get("product_id") or product.get("id")
        if not isinstance(pid, str) or not pid.strip() or pid in banned:
            continue
        if allowed is not None and pid not in allowed:
            continue
        if product.get("status") not in (None, "", "active", "unknown") or veto(product, policy):
            continue
        raw_price = product.get("price")
        if raw_price in (None, ""):
            raw_price = product.get("cost")
        if raw_price in (None, "") and isinstance(product.get("price_estimate"), dict):
            raw_price = product["price_estimate"].get("average_price")
        price = _amount(raw_price)
        if price is None and (low or high is not None or raw_price not in (None, "")):
            continue
        if price is not None and (price < 0 or (high is not None and price > high)
                                   or (product.get("gift_type") != "diy" and price < low)):
            continue
        pool.setdefault(pid, product)
    return pool


def _facts(product):
    return " ".join(str(product[k]) for k in (
        "title", "name", "category", "description", "materials", "catalog_reason", "tags"
    ) if product.get(k))


def _evidence(value, facts):
    values = [value] if isinstance(value, str) else value
    kept = []
    for source in values if isinstance(values, list) else []:
        line = safe_copy(source, 30)
        if len(line) < 2 or line in kept or (facts and line not in facts):
            continue
        kept.append(line)
        if len(kept) == 2:
            break
    return kept


_GENERIC = re.compile(r"心意满满|仪式感拉满|不会出错|再合适不过|彰显品味|实用又美观|兼具实用|送礼佳品|适合生日|符合偏好|"
                      r"符合.{0,6}需求|闭眼入|万能之选|送谁都|提升幸福感|仪式感十足|不二之选|诚意满满")
_SPEC = re.compile(r"\d+(?:\.\d+)?(?:ml|cm|mm|kg|gb|w|克|毫升|厘米|寸|号|只|件|天|个|层)?|"
                   r"纯棉|真皮|不锈钢|钛合金|碳纤维|防水|防震|速干|抗菌|耐摔|恒温|自动计时|无线充电", re.I)


def _grounded(value, facts, limit):
    line = safe_copy(value, limit)
    if not line or not facts or _GENERIC.search(line):
        return ""
    if any(spec.lower() not in facts.lower() for spec in _SPEC.findall(line)):
        return ""
    # “羽毛球”与“羽毛球包”虽有重叠字样，但不允许把训练用球说成装备包。
    for name in re.findall(r"球包|球拍|训练球|羽毛球服|球鞋|相机包|摄影包|存储卡|滤杯|(?:电子|咖啡)秤|分享壶|磨豆机", line):
        if name not in facts and re.search(re.escape(name) + r"(?:能|可以|方便|用来|装|收纳|带去|拿来)", line):
            return ""
    if "羽毛球" in facts and "球包" not in facts and "球包" in line:
        return ""
    # 至少有一个与商品相交的内容词，避免把别件商品的理由串入本卡。
    for pair in re.findall(r"(?=([\w]{2}))", line):
        if pair in facts and pair not in {"生日", "礼物", "礼盒", "朋友", "送礼", "实用", "通用"}:
            return line
    return ""


def _purpose(product):
    # 不因同属“摄影”或“手冲”而去重。先按用途各取一件，再保留其余型号的模型次序。
    subject = str(product.get("category") or "") + " " + str(product.get("title") or "")
    for purpose, pattern in (
        ("携带", "球包|拍包|运动包|相机包|摄影包|内胆包|收纳包"),
        ("护养", "清洁|气吹|蒸球|养球"), ("穿着", "球服|短袖|球鞋|运动鞋"),
        ("握持", "肩带|腕带|背带"), ("固定", "脚架|支架"),
        ("称量", "咖啡秤|电子秤|电子称"), ("研磨", "磨豆机|研磨机"),
        ("冲煮", "手冲壶|手冲咖啡壶"), ("分装", "分享壶"),
        ("过滤", "滤杯|滤纸"), ("护腕", "护腕"), ("握柄", "握把带|手胶|吸汗带"),
        ("捡球", "拾球器|捡球器"), ("拍线", "球线|拍线"), ("球拍", "羽毛球拍|羽拍"),
        ("练球", "羽毛球|篮球|训练球"), ("标记", "书签|索引贴"), ("灯光", "阅读灯|书灯"),
        ("作画", "画笔|水彩笔"), ("画纸", "水彩纸|画本"), ("记录", "笔记本|手账"),
    ):
        if re.search(pattern, subject):
            return purpose
    return product.get("category") if isinstance(product.get("category"), str) else ""


def _warnings(product, intent):
    warnings = product.get("soft_warnings")
    output = [w for w in warnings if isinstance(w, str)] if isinstance(warnings, list) else []
    if product.get("experience"):
        output.append("请在票务平台核对场次、票价和余票。")
    if re.search(r"摄影|相机|拍照", str(intent.get("free_text") or "")):
        if re.search(r"相机|摄影|脚架|镜头|闪光灯|相纸|胶片|存储卡|背带", _facts(product)):
            output.append("购买前核对现有机型与配件的尺寸、接口或规格是否兼容。")
    return list(dict.fromkeys(output))


def empty_price():
    return {
        "average_price": None,
        "range_min": None,
        "range_max": None,
        "currency": "CNY",
        "confidence": "low",
        "basis": "输入未提供可用的价格或成本参考值",
        "reminder": "价格或成本未知，请向商家核实",
    }


def empty_delivery():
    return {
        "average_days": None,
        "range_min_days": None,
        "range_max_days": None,
        "confidence": "low",
        "basis": "输入未提供可用路线时效参考",
        "reminder": "无法计算具体路线时效，建议到对应快递公司小程序或官网查询",
    }


def normalize_price(value):
    if not isinstance(value, dict):
        return empty_price()
    average = value.get("average_price")
    minimum = value.get("range_min")
    maximum = value.get("range_max")
    # Price ranges are generated by Rule Check. Never expose a partial
    # estimate that could be mistaken for a confirmed price.
    if average is None or minimum is None or maximum is None:
        return {
            "average_price": None,
            "range_min": None,
            "range_max": None,
            "currency": str(value.get("currency") or "CNY"),
            "confidence": str(value.get("confidence") or "low"),
            "basis": str(value.get("basis") or "输入未提供完整的价格或成本估算"),
            "reminder": str(value.get("reminder") or "价格或成本未知，请向商家核实"),
        }
    return {
        "average_price": average,
        "range_min": minimum,
        "range_max": maximum,
        "currency": str(value.get("currency") or "CNY"),
        "confidence": str(value.get("confidence") or "low"),
        "basis": str(value.get("basis") or "价格或成本为估算值，非已确认成交价或实际成本"),
        "reminder": str(value.get("reminder") or "价格或成本为估算，购买或制作前请核实"),
    }


def normalize_delivery(value):
    if not isinstance(value, dict):
        return empty_delivery()
    average = value.get("average_days")
    minimum = value.get("range_min_days")
    maximum = value.get("range_max_days")
    if average is None or minimum is None or maximum is None:
        average = minimum = maximum = None
    return {
        "average_days": average,
        "range_min_days": minimum,
        "range_max_days": maximum,
        "confidence": str(value.get("confidence") or "low"),
        "basis": str(value.get("basis") or "输入未提供可用路线时效参考"),
        "reminder": str(
            value.get("reminder")
            or "无法计算具体路线时效，建议到对应快递公司小程序或官网查询"
        ),
    }


def main(**kwargs):
    ranked = unwrap(kwargs.get("ranker_output") or kwargs.get("llm_output") or kwargs.get("arg1"))
    rules = unwrap(kwargs.get("rule_result") or kwargs.get("rules_output") or kwargs.get("arg2"))
    intent = rules.get("intent") if isinstance(rules.get("intent"), dict) else {}
    audit = rules.get("rule_result", {})
    if not isinstance(audit, dict):
        audit = {"eligible_products": []}
    pool = _eligible(rules, intent, audit)
    entries = ranked.get("picks", ranked.get("candidates"))
    selected, repeats = [], []
    seen, titles, purposes, reasons = set(), set(), set(), set()
    for item in entries[:64] if isinstance(entries, list) else []:
        pid = item.get("product_id") if isinstance(item, dict) else None
        if not isinstance(pid, str) or pid not in pool or pid in seen:
            continue
        product = pool[pid]
        title = re.sub(r"\s+", "", str(product.get("title") or product.get("name") or "")).casefold()
        if title and title in titles:
            continue
        facts = _facts(product)
        evidence = _evidence(item.get("reason_evidence"), facts)
        why = _grounded(item.get("why_recommended"), facts, 180)
        meaning = _grounded(item.get("meaning"), facts, 80)
        # Whitespace or punctuation alone cannot turn a repeated slogan into
        # a product-specific reason. The model can use its two reserve picks.
        why_key = re.sub(r"[\W_]+", "", why).casefold()
        meaning_key = re.sub(r"[\W_]+", "", meaning).casefold()
        if why_key in reasons or why in evidence:
            why = ""
        if meaning_key in reasons or meaning_key == why_key:
            meaning = ""
        # 新版模型必须给出原文证据；why_recommended 允许留空（由前端展示精选 gift_reason）。
        # 若模型填写了 why_recommended，则必须满足长度与原文词重合校验，否则清空而不是丢弃该候选。
        if "picks" in ranked:
            if not evidence or not facts:
                continue
            if why:
                tokens = {pair for quote in evidence for pair in re.findall(r"(?=([\w]{2}))", quote)}
                tokens -= {"朋友", "生日", "礼物", "专用", "礼盒", "礼品", "通用", "实用", "男女", "同款"}
                if len(why_key) < 10 or not any(term.casefold() in why_key for term in tokens):
                    why = ""
                    why_key = ""
        seen.add(pid)
        titles.add(title)
        reasons.update(key for key in (why_key, meaning_key) if key)
        risk = safe_copy(item.get("risk_note"), 30)
        if not any(risk in str(product.get(k) or "") for k in ("risk_notes", "safety_notes", "taboo_flags")):
            risk = ""
        raw_caution = str(item.get("caution_optimized") or "").strip()
        if raw_caution and len(raw_caution) <= 120 and not any(c in raw_caution for c in "<>{}"):
            # caution_optimized 是“提醒用户注意”的文案：只拦虚假安全/价格/交易承诺，允许“不含滤纸/不含电池/留意过敏”。
            bad_caution = re.search(
                r"愿|祝|送你|陪你|\*\*|##|¥\s*\d+|\d+\s*元|http|www|"
                r"放心吃|安心吃|安全食用|无风险|零风险|不会过敏|无副作用|包治|正品|绝对安全|现货|包邮",
                raw_caution, re.I,
            )
            caution_opt = "" if (bad_caution or len(raw_caution) < 6) else raw_caution
        else:
            caution_opt = ""
        strategy = item.get("strategy")
        candidate = {
            "product_id": pid,
            "strategy": strategy if strategy in ("safe", "heart", "special") else "safe",
            "reason_evidence": evidence,
            "meaning": meaning,
            "why_recommended": why,
            "caution_optimized": caution_opt,
            "risk_note": risk,
            "price_estimate": normalize_price(product.get("price_estimate")),
            "delivery_estimate": normalize_delivery(product.get("delivery_estimate")),
            "soft_warnings": _warnings(product, intent),
        }
        for key in ("making_days", "materials", "steps", "storage", "storage_method", "allergens", "evidence_status"):
            if key in product:
                candidate[key] = product[key]
        purpose = _purpose(product)
        (repeats if purpose and purpose in purposes else selected).append(candidate)
        purposes.add(purpose)
    # 若有具体文案，不让只报 ID 或只复述商品名的记录占据首选。
    limit = intent.get("selection_target", 8)
    if type(limit) is not int or not 1 <= limit <= 8:
        limit = 8
    target = min(len(pool), limit)
    candidates = sorted(selected + repeats, key=lambda c: not c["why_recommended"])[:target]
    cards = []
    for i, candidate in enumerate(candidates, 1):
        candidate["rank"] = i
        pid = candidate["product_id"]
        product = pool[pid]
        cards.append({"product_id": pid, "title": product.get("title") or product.get("name"),
                      "why_recommended": candidate["why_recommended"]})
    if not pool:
        status = rules.get("status") if rules.get("status") == "input_error" else "no_eligible_candidates"
    elif not isinstance(entries, list):
        status = "invalid_output"
    elif not candidates:
        status = "rejected" if entries else "empty_ranking"
    else:
        status = "ok" if len(candidates) == target else "partial"
    audit = {**audit, "eligible_products": list(pool)}
    if not rules.get("rule_result"):
        audit.update(hard_blocks=[], soft_warnings=[], excluded_summary=[], rules_version="rules-v5")
    output = {
        "intent": intent,
        "rule_result": audit,
        "eligible_products": list(pool.values()),
        "route_estimate": rules["route_estimate"] if isinstance(rules.get("route_estimate"), dict) else empty_delivery(),
        "candidates": candidates,
        "ranking_version": "ranker-v8",
        "selection_target": target,
        "selection_shortfall": target - len(candidates),
        "validation_status": status,
    }
    scene = {k: intent[k] for k in (
        "occasion", "occasion_label", "occasion_custom", "recipient_relation", "relation_label",
        "relation_custom", "free_text", "avoid_custom", "allergens_to_avoid", "hard_preferences"
    ) if intent.get(k)}
    return {
        "result": json.dumps(output, ensure_ascii=False, separators=(",", ":")),
        "card_context": json.dumps({"scene": scene, "candidates": cards}, ensure_ascii=False, separators=(",", ":")),
    }
