from datetime import datetime, timedelta, timezone
import json
import math
import re
from dify.intent_guard import constraints, veto

RANKING_VERSION = "ranker-v5"
TIMING_REMINDER = "无法计算具体路线时效，建议到对应快递公司小程序或官网查询"


def parse_value(value):
    if isinstance(value, (dict, list)):
        return value
    if not isinstance(value, str):
        return {}
    text = value.strip()
    if text.startswith("<"):
        text = re.sub(r"^<think>[\s\S]*?</think>", "", text, flags=re.I).strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.I)
    if not text:
        return {}
    for _ in range(6):
        try:
            parsed = json.loads(text)
        except Exception:
            starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
            if not starts:
                return {}
            start = min(starts)
            end = max(text.rfind("}"), text.rfind("]"))
            if end <= start:
                return {}
            try:
                parsed = json.loads(text[start : end + 1])
            except Exception:
                return {}
        if isinstance(parsed, (dict, list)):
            return parsed
        if isinstance(parsed, str):
            text = parsed.strip()
            continue
        return {}
    return {}


def text(value):
    return str(value or "").strip()


def number(value):
    if not isinstance(value, (int, float, str)) or isinstance(value, bool) or value == "":
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", str(value))
    if not match:
        return None
    result = float(match.group(0))
    if not math.isfinite(result):
        return None
    return int(result) if result.is_integer() else result


def find_intent(value, depth=0):
    if depth > 12:
        return {}
    parsed = parse_value(value)
    if isinstance(parsed, dict):
        keys = {
            "free_text", "avoid_custom", "allergens_to_avoid",
            "occasion",
            "recipient_relation",
            "gift_mode",
            "budget_min",
            "budget_max",
            "hard_preferences",
            "soft_preferences",
            "user_region",
            "recipient_region",
            "days_left",
        }
        if keys.intersection(parsed):
            return dict(parsed)
        for nested in parsed.values():
            found = find_intent(nested, depth + 1)
            if found:
                return found
    elif isinstance(parsed, list):
        for nested in parsed:
            found = find_intent(nested, depth + 1)
            if found:
                return found
    return {}


def product_id(item):
    if not isinstance(item, dict):
        return ""
    for key in ("product_id", "商品ID", "id", "gift_id", "diy_id"):
        if isinstance(item.get(key), str) and item[key].strip():
            return item[key]
    return ""


def product_name(item):
    if not isinstance(item, dict):
        return product_id(item)
    for key in ("name", "title", "商品名称", "标题", "名称", "description", "描述"):
        if item.get(key):
            return text(item[key])
    return product_id(item)


def normalize_product(item):
    if not isinstance(item, dict):
        return None
    result = dict(item)
    pid = product_id(result)
    if not pid or not any(isinstance(item.get(k), str) and item[k].strip()
                          for k in ("title", "name", "标题", "商品名称", "名称")):
        return None
    result["product_id"] = pid
    result.setdefault("name", product_name(result))
    result.setdefault("title", product_name(result))
    result.setdefault("status", "active")
    result["gift_type"] = text(
        result.get("gift_type") or result.get("type") or "purchased"
    ).lower()
    if result["gift_type"] not in {"purchased", "diy"}:
        result["gift_type"] = "purchased"
    return result


def products(value):
    output = []
    seen = set()
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (ValueError, RecursionError):
            return []
    for item in value if isinstance(value, list) else []:
        normalized = normalize_product(item)
        if normalized and normalized["product_id"] not in seen:
            seen.add(normalized["product_id"])
            output.append(normalized)
    return output


def product_text(item):
    values = []
    for key in (
        "product_id",
        "name",
        "title",
        "category",
        "类别",
        "description",
        "描述",
        "tags",
        "taboo_flags",
        "risk_notes",
        "safety_notes",
        "allergens",
    ):
        value = item.get(key)
        if isinstance(value, list):
            values.extend(text(x) for x in value)
        elif isinstance(value, dict):
            values.extend(text(x) for x in value.values())
        elif value not in (None, ""):
            values.append(text(value))
    return " ".join(values).lower()


def product_tags(item):
    value = item.get("tags", item.get("标签", []))
    parsed = parse_value(value)
    if isinstance(parsed, list):
        result = {text(x).lower() for x in parsed if text(x)}
    else:
        result = {part.strip().lower() for part in re.split(r"[|/,;，；]", text(value)) if part.strip()}
    raw_tf = item.get("taboo_flags")
    if isinstance(raw_tf, list):
        result.update(text(x).lower() for x in raw_tf if text(x))
    elif isinstance(raw_tf, str) and raw_tf.strip():
        result.update(part.strip().lower() for part in re.split(r"[|/,;，；]", raw_tf) if part.strip())
    return result


def price_value(item):
    for key in ("price", "价格", "cost", "成本", "estimated_cost", "cost_estimate_cny"):
        value = number(item.get(key))
        if value is not None:
            return value
    return None


def price_estimate(item):
    price = price_value(item)
    if price is None:
        return {
            "average_price": None,
            "range_min": None,
            "range_max": None,
            "currency": text(item.get("currency") or "CNY"),
            "confidence": "low",
            "basis": "输入未提供可用的价格或成本参考值",
            "reminder": "价格或成本未知，请向商家核实",
        }
    label = "成本参考值" if item.get("gift_type") == "diy" else "价格快照"
    return {
        "average_price": round(float(price), 2),
        "range_min": round(float(price) * 0.9, 2),
        "range_max": round(float(price) * 1.1, 2),
        "currency": text(item.get("currency") or "CNY"),
        "confidence": "low",
        "basis": f"基于输入中的{label}按上下约10%估算，非已确认成交价或实际成本",
        "reminder": "价格或成本为估算，购买或制作前请核实",
    }


def route_records(value):
    parsed = parse_value(value)
    if isinstance(parsed, dict):
        if isinstance(parsed.get("estimates"), list):
            parsed = parsed["estimates"]
        elif isinstance(parsed.get("result"), (dict, list, str)):
            return route_records(parsed["result"])
        elif any(key in parsed for key in ("product_id", "average_days", "avg_days")):
            parsed = [parsed]
    return parsed if isinstance(parsed, list) else []


def route_estimate(raw, item, request):
    pid = product_id(item)
    for record in route_records(raw):
        if not isinstance(record, dict):
            continue
        rid = text(record.get("product_id") or record.get("商品ID") or record.get("id"))
        if rid and rid != pid:
            continue
        average = number(
            record.get("average_days")
            or record.get("avg_days")
            or record.get("delivery_days")
        )
        if average is not None:
            return {
                "average_days": average,
                "range_min_days": max(1, int(average - 1)),
                "range_max_days": int(average + 2),
                "confidence": text(record.get("confidence") or "low"),
                "basis": text(record.get("basis") or "根据路线时效资料估算，非商家承诺"),
                "reminder": text(record.get("reminder") or TIMING_REMINDER),
            }
    embedded = item.get("delivery_estimate")
    if isinstance(embedded, dict):
        average = number(
            embedded.get("average_days")
            or embedded.get("avg_days")
            or embedded.get("delivery_days")
        )
        if average is not None:
            return {
                "average_days": average,
                "range_min_days": max(1, int(average - 1)),
                "range_max_days": int(average + 2),
                "confidence": text(embedded.get("confidence") or "low"),
                "basis": text(embedded.get("basis") or "商品记录中的路线时效参考"),
                "reminder": text(embedded.get("reminder") or TIMING_REMINDER),
            }
    if item.get("gift_type") == "diy":
        prep = number(item.get("prep_days") or item.get("制作天数"))
        if prep is not None:
            return {
                "average_days": prep,
                "range_min_days": max(1, int(prep - 1)),
                "range_max_days": int(prep + 2),
                "confidence": "low",
                "basis": "商品记录中的制作天数参考，未包含具体快递路线时效",
                "reminder": "制作时间为参考值，非商家承诺；如需准确配送时间，请向商家或快递公司确认",
            }
    return {
        "average_days": None,
        "range_min_days": None,
        "range_max_days": None,
        "confidence": "low",
        "basis": "输入未提供可用的路线时效参考，无法计算具体路线时效",
        "reminder": TIMING_REMINDER,
    }


def has_alcohol(item):
    value = product_text(item)
    safe = ("无酒精", "不含酒精", "非酒精", "零酒精", "无醇", "non_alcoholic", "non-alcoholic")
    if any(word in value for word in safe):
        return False
    return bool(
        product_tags(item).intersection({"wine", "beer", "alcohol", "alcoholic", "liquor"})
        or any(word in value for word in ("酒类", "红酒", "葡萄酒", "白酒", "啤酒", "酒精", "wine", "beer"))
    )


def has_nuts(item):
    value = product_text(item)
    safe = (
        "无坚果", "不含坚果", "未添加坚果", "无花生", "不含花生", "未添加花生",
        "nut_free", "nut-free", "peanut_free", "peanut-free",
    )
    if any(word in value for word in safe):
        return False
    return bool(
        product_tags(item).intersection({"nut", "nuts", "peanut", "tree_nut", "allergen"})
        or any(
            word in value
            for word in (
                "坚果", "花生", "核桃", "腰果", "杏仁", "开心果", "榛子",
                "夏威夷果", "巴旦木", "松子", "peanut", "nut",
            )
        )
    )


def product_attribute_text(item):
    """只取能说明「这件商品本身是什么」的字段。

    与 product_text 的区别：这里排除 safety_notes / allergens / risk_notes。
    那三个字段装的是**否定性提醒**（「不要把精油混入食品茶包」「含坚果，过敏者慎用」），
    它们描述的是「要小心什么」，不是「这件商品含什么」。把它们拼进判定文本，
    会把「手作茶包礼盒」因为一句「不要混入精油」判成香氛商品 —— 2026-11-16 实测误杀
    diy-003，用户明确要避香氛时整张卡被丢掉。

    阳性判定仍然完整保留：标题/名称/类别/描述/材料/标签里出现「香薰」「精油」照样命中。
    """
    values = []
    for key in (
        "product_id",
        "name",
        "title",
        "category",
        "类别",
        "description",
        "描述",
        "tags",
        "materials",
        "材料",
    ):
        value = item.get(key)
        if isinstance(value, list):
            values.extend(text(x) for x in value)
        elif isinstance(value, dict):
            values.extend(text(x) for x in value.values())
        elif value not in (None, ""):
            values.append(text(value))
    return " ".join(values).lower()


def has_fragrance(item):
    """香味类商品判定：只看商品自身属性，否定性安全提醒不算证据。

    覆盖淘宝采集卡（tags 常为空）与手作卡（tags 带 fragrance）两条路。
    """
    value = product_attribute_text(item)
    safe = (
        "无香", "不含香", "未添加香", "无味", "不添加香精",
        "fragrance_free", "fragrance-free", "unscented",
    )
    if any(word in value for word in safe):
        return False
    tags = product_tags(item)
    if tags.intersection({"fragrance", "scented", "aroma", "perfume", "candle"}):
        return True
    return any(
        word in value
        for word in (
            "香薰", "香熏", "熏香", "香氛", "香水", "香囊", "香包", "香薰蜡烛", "香薰蜡片",
            "扩香", "精油", "线香", "檀香", "香味蜡烛", "香膏",
            "perfume", "scented", "aroma",
        )
    )



_SCENT = re.compile(r"香薰|香熏|香氛|香水|香味|香囊|香包|气味|香精|精油|扩香|熏香|线香|檀香|香膏")
_REFUSAL = re.compile(
    r"不要|别送|别带|不想要|不想送|不想闻|不想有|不想带|不送|不需要|不希望|不接受|不喜欢|不爱|不能|不可以|"
    r"避开|避免|拒绝|讨厌|排斥|接受不了|受不了|过敏原[:：是]"
)
_GENERAL_ODOR = re.compile(
    r"(?:带有?|有|含有?|散发出?|闻到)(?:任何|一点(?:点)?|什么|明显的?|浓烈的?)?(?:味道|味儿)"
    r"|(?:任何|一点(?:点)?)(?:味道|味儿)"
    r"|(?:味道|味儿)(?=(?:敏感|过敏|不耐受|都不要|也不要))"
)
_SCENT_REACTION = re.compile(
    r"(?:蜡烛|制品|类礼物|类|的味道|味道)?(?:[、和或与及](?!对)[\u4e00-\u9fff]{1,8})?"
    r"(?:有点|有些|比较|非常|很|特别|容易|会|严重|轻微|明显|强烈|皮肤|闻了|接触后|就|曾经|曾|"
    r"有过|有|出现|产生|发生|引发|诱发|引起|导致|造成|触发){0,5}(?:过敏|敏感|不耐受)"
)


def _avoids_fragrance(intent, preference, hard):
    """明确限制优先。自由文本按分句区分避香、喜好和其他过敏原。"""
    if hard.intersection({"avoid_fragrance", "no_fragrance", "fragrance_free"}):
        return True
    restrictions = [text(intent.get("avoid_custom")), *hard, *_terms(intent.get("allergens_to_avoid"))]
    if any(_SCENT.search(s) for s in restrictions):
        return True
    # 保留顿号连接的名单。转折或新喜好结束前一个否定的范围。
    clauses = re.split(
        r"[，。；！？,;!?\n]|但是?|不过(?!敏)|而是|可是|然而|(?<!不)喜欢|(?<!不)想要",
        re.sub(r"\s+", "", preference),
    )
    for clause in clauses:
        clause = re.sub(
            r"(?:不是|并非|不需要|不用|无需|不必|不)(?:不要|不想要|不喜欢|不爱|不接受|避开|避免|讨厌|拒绝|排斥)",
            "", clause,
        )
        # 「不要没有香味的」说的是不想要无香款。后面若另有过敏声明，仍需单独核对。
        clause = re.sub(r"(?:不要|不想要|不喜欢|不接受)(?:没有|不带|不含|无)(?:任何)?(?:香味|气味|香精|味道|味儿|香|味)", "", clause)
        # 只折叠泛指气味的表达，保留「不要草莓味道」等单一口味限制。
        if re.search(r"(?:^|只要|偏好|最好是|希望是|请选|需要)(?:完全)?(?:无香|无味|没有(?:任何)?(?:味道|香味|气味))", clause):
            return True
        clause = _GENERAL_ODOR.sub(lambda m: m.group() + "气味", clause)
        if not _SCENT.search(clause):
            continue
        rejection = _REFUSAL.search(clause)
        for scent in _SCENT.finditer(clause):
            before = clause[max(0, scent.start() - 4):scent.start()]
            after = clause[scent.end():scent.end() + 40]
            if (rejection and rejection.end() <= scent.start()) or _REFUSAL.fullmatch(after.lstrip("我也都就")):
                return True
            if re.search(r"(?:不是|并非|没有|没)对?$", before):
                continue
            if _SCENT_REACTION.match(after):
                return True
    return False


def _terms(value):
    if isinstance(value, str):
        value = re.split(r"[,，;；、\n]+", value)
    return [x.strip().lower() for x in value if isinstance(x, str) and x.strip()] if isinstance(value, list) else []


# 只有泛指一切气味时扩大筛选。具体的香薰过敏、某种口味、偏好无香护肤均沿用原规则。
_ODOR_PHRASE = (
    r"(?:(?:任何|所有|一点点?|明显|浓烈|强烈)的?)?(?:带有?|有|含有?|散发出?|闻到)?"
    r"(?:(?:任何|一点点?|明显|浓烈|强烈|什么)的?)?(?:味道|气味|味儿|异味)"
)
_BROAD_ODOR = re.compile(
    r"(?:不要|不想要|不想|不能|不可以|请勿|别送|别选|别|不送|不接受|不喜欢|不希望|拒绝|避免|避开|受不了)"
    r"(?:送|选|收到|接受|闻|接触)?(?:" + _ODOR_PHRASE + r"|任何香味)"
    r"|(?:^|只要|想要|需要|希望|必须|请选|最好是)(?:完全)?(?:无味|没有(?:任何)?(?:气味|味道))"
    r"|(?:^|对)(?:任何|各种)?(?:气味|味道|味儿)(?:都|很|非常|特别)?(?:敏感|过敏|不耐受|不要)"
)


def _avoids_all_odors(intent, preference, hard):
    restrictions = [*_terms(intent.get("avoid_custom")), *hard, *_terms(intent.get("allergens_to_avoid"))]
    for s in restrictions:
        s = re.sub(r"\s+", "", s)
        if _BROAD_ODOR.search(s) or re.match(_ODOR_PHRASE, s):
            return True
    stated = re.sub(r"\s+", "", preference)
    stated = re.sub(r"(?:不是|并非|不用|无需|不必|不需要)(?:不要|避免|避开|拒绝|不接受|不喜欢)", "", stated)
    return any(_BROAD_ODOR.search(s) for s in re.split(r"[，。；！？,;!?\n]", stated))


def _odor_risk(item):
    """只依据物品本体和材料。兴趣标签中的咖啡、鲜花、美妆也可指杯具或收纳用品。"""
    title = product_name(item)
    category = text(item.get("category"))
    materials = text(item.get("materials") or item.get("材料"))
    if product_tags(item).intersection({"food", "snack", "plant", "flower", "drink", "beverage", "cosmetic"}):
        return True
    if re.search(r"食品|饮料|饮品|茶饮|茶叶|咖啡豆|零食|酒类|水果|生鲜|鲜花|干花|植物手作", category):
        return True
    # 混装中实际附带的食品、花材和瓶装个护仍然算风险。
    subject = title + " " + materials
    if re.search(r"赠|附送|搭配|含有|内含|混装|[+＋]", title) and re.search(
        r"咖啡豆|茶叶|茶包|零食|食品|水果|鲜花|干花|护手霜|唇膏|身体乳|护肤品|化妆品套装", title
    ):
        return True
    accessory = re.search(r"茶杯|水杯|马克杯|咖啡杯|滤杯|过滤杯|茶具|茶壶|手冲壶|咖啡壶|磨豆机|研磨机|"
                          r"化妆包|收纳包|洗漱包|化妆刷|化妆镜|收纳盒|音乐盒|八音盒|印花|花纹|图案|仿真花", title)
    if accessory and not materials:
        return False
    if re.search(r"护肤|美妆|彩妆|化妆品|沐浴|洗护|香皂|甜点|甜品|糕点|巧克力|花茶|花束|花礼", category):
        return True
    if has_alcohol(item) or _food(item):
        return True
    return bool(re.search(
        r"水果|茶包|茶叶|花茶|红茶|绿茶|乌龙茶|普洱|冷泡茶|挂耳咖啡|咖啡粉|果汁|蜂蜜|糖果|糕点|"
        r"鲜花|干花|永生花|压花|花草|鲜切花|绿植|盆栽|盆景|苔藓|"
        r"护手霜|身体乳|水乳|护肤|面霜|化妆品|彩妆|口红|唇膏|香皂|面膜|精华液|沐浴|洗发|护发|"
        r"花露水|香料|香精|香粉|蜡烛|除臭剂|墨水|颜料|油漆|胶水", subject
    ))


def _event_unavailable(event, now):
    if not isinstance(event, dict) or event.get("directory_only"):
        return True
    closed = {"ended", "expired", "cancelled", "canceled", "past", "sold_out", "closed",
              "已结束", "已过期", "已取消", "已售罄"}
    if any(text(event.get(key)).lower() in closed for key in ("event_status", "ticket_status")):
        return True
    # 日期区间按结束日判断。仅给出日期时，当天保留并提醒核对场次。
    raw = text(event.get("ends_at") or event.get("starts_at") or event.get("date_time"))
    try:
        stamp = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return True
    if not stamp.tzinfo:
        stamp = stamp.replace(tzinfo=now.tzinfo)
    if event.get("date_only") or len(raw) == 10:
        return stamp.date() < now.date()
    return stamp <= now


def _conflict(item, preference, excludes):
    # 区分物品和配件，尤其不能把「咖啡豆研磨机」当作咖啡豆。
    name = product_name(item).lower()
    category = text(item.get("category")).lower()
    subject = name + " " + category
    if "球拍" in excludes and re.search(r"球拍(?!包|袋|套(?!装)|线|架|手胶)", subject):
        return "用户明确避开球拍"
    if re.search(r"咖啡豆|豆子", excludes):
        tool = re.search(r"研磨机|磨豆机|磨粉机|磨豆器|豆罐|密封罐|电子秤|咖啡秤|滤杯|手冲壶|量勺", subject)
        if category in {"咖啡豆", "豆子"} or ("咖啡豆" in name and (not tool or "赠咖啡豆" in name)):
            return "用户明确避开咖啡豆"
    if "手冲" in preference and not re.search("摄影|存储|存储卡|内存卡", preference):
        if re.search(r"存储卡|内存卡|sd卡|tf卡", subject):
            return "存储卡与手冲器具用途不符"
    owned_camera = re.search(r"(?<!没)(?<!还没)(?:有了?|已有|已经买了)(?:一[台部只])?(?:微单|单反|数码)?相机(?!包|带|支架|套)", preference)
    if owned_camera or re.search(r"相机(?!包|带|套|架|配件|内胆|收纳|保护|镜头|脚架)", excludes):
        accessory = re.search(r"包|保护|内胆|肩带|背带|腕带|相机带|绳|清洁|气吹|脚架|支架|闪光灯|胶片|相纸|电池|配件|镜头|内存卡|存储卡|读卡器|滤镜|机身盖|机身贴", subject)
        body = re.search(r"机身(?!盖|贴|膜|包|套(?!装)|清洁|保护)|相机套机", name)
        if body or (re.search(r"相机|微单|单反", subject) and not accessory):
            return "已有或明确避开相机，优先配件"
    return ""


def _food(item):
    label = " ".join(text(item.get(k)) for k in ("name", "title", "category", "tags")).lower()
    return bool(re.search(
        r"零食|食品|饼干|曲奇|巧克力|坚果|糕点|糖果|饮品|饮料|茶叶|茶包|咖啡豆|小吃|果干|点心|甜品|"
        r"面包|牛奶|酸奶|食物|蛋黄酥|蛋糕|薯片|爆米花|蜜饯|果脯|果酱|月饼|牛肉干|海苔|麦片|food|snack", label
    ))


def _allergy_risk(item, allergens):
    if not allergens:
        return False
    content = " ".join(text(item.get(k)) for k in (
        "name", "title", "category", "tags", "allergens", "ingredient_list",
        "allergen_statement", "materials", "description", "safety_notes"
    )).lower()
    # 香氛用成分/材质判定。诸如“避免将香水滴入布袋”的说明不能视为产品含有香水。
    if any(term in content.replace("羽毛球", "") for term in allergens if not _SCENT.fullmatch(term)):
        return True
    if not (_food(item) or item.get("ingredient_list") or item.get("allergen_statement")):
        return False
    # 商品名中的「无添加」不能替代配料和过敏原信息。缺少明确排除证据时不做安全推断。
    statement = text(item.get("allergen_statement"))
    ingredients = text(item.get("ingredient_list"))
    return (not ingredients or not statement
            or bool(re.search(r"未知|不详|未标|可能|同线|交叉|待核|见标签|参考包装|以实物为准|unknown",
                              (statement + ingredients).lower())))


def _inputs(candidate_products, gift_request, structured_output, delivery_estimates, kwargs):
    # 只解包调用方的容器。不要递归遍历商品、检索记录或模型文本寻找输入参数。
    args = dict(kwargs)
    for key in ("result", "data", "inputs"):
        wrapper = parse_value(args.get(key))
        if isinstance(wrapper, dict):
            args = {**wrapper, **args}
    if gift_request is None:
        gift_request = args.get("gift_request", args.get("raw_gift_request"))
    if candidate_products is None:
        candidate_products = args.get("candidate_products")
    if delivery_estimates is None:
        delivery_estimates = args.get("delivery_estimates")
    parsed = find_intent(structured_output or args.get("structured_output"))
    raw = find_intent(gift_request)
    # 需求解析只能补充偏好，模型不能重写表单、添加商品或自行改变预算。
    if gift_request is None:
        intent = parsed
    elif raw:
        intent = dict(raw)
        # 模型只能补充原文明确写出的限制。表单已经提供的限制始终保留。
        stated = text(raw.get("free_text"))
        for key in ("soft_preferences", "hard_preferences", "unknown_notes"):
            if (key in raw and key != "hard_preferences") or not isinstance(parsed.get(key), list):
                continue
            words = [v for v in parsed[key] if isinstance(v, str) and v and v in stated]
            if key == "hard_preferences":
                words = [v for v in words if re.search(r"不吃|不喝|不要|别推荐|避开|忌口|过敏|敏感|不耐受", v)
                         and not re.search(r"不过敏|不敏感|不需要避开|没有过敏", v)]
                if words:
                    words = list(dict.fromkeys(_terms(raw.get(key)) + words))
            if words:
                intent[key] = words
        query = parsed.get("search_query")
        if isinstance(query, dict) and isinstance(query.get("product"), str):
            positive = [s for s in re.split(r"[，。；,;\n]", stated)
                        if not re.search(r"不|已有|已经有|忌|过敏|敏感|避免|避开|别|拒绝", s)]
            words = [w for w in query["product"].split() if 2 <= len(w) <= 16
                     and w not in text(raw.get("avoid_custom")) and any(w in s for s in positive)]
            if words:
                intent["interest_terms"] = list(dict.fromkeys(words))[:4]
    else:
        intent = {}
    return intent, candidate_products, delivery_estimates


def main(candidate_products=None, gift_request=None, purchased_knowledge=None,
         diy_knowledge=None, delivery_estimates=None, structured_output=None, **kwargs):
    intent, candidate_products, delivery_estimates = _inputs(
        candidate_products, gift_request, structured_output, delivery_estimates, kwargs
    )
    input_error = not bool(intent)
    if input_error:
        intent = {
            "occasion": None,
            "recipient_relation": None,
            "gift_mode": "all",
            "budget_min": None,
            "budget_max": None,
            "hard_preferences": [],
            "soft_preferences": [],
            "avoid_custom": "",
            "free_text": "",
            "unknown_notes": ["未收到可解析的 gift_request 或 structured_output"],
        }
    mode = text(intent.get("gift_mode") or "all").lower()
    if mode not in {"purchased", "diy", "all"}:
        mode = "all"
    budget_min = number(intent.get("budget_min"))
    # B 仅把缺省、null 和空串当作未设上限。0 是明确的上限，不能退回无限额。
    budget_max = number(intent.get("budget_max"))
    hard = set(_terms(intent.get("hard_preferences")))
    preference = text(intent.get("free_text")).lower()
    policy = constraints(intent)
    excludes = policy["denied"]
    # 正向兴趣不能触发排除。「喜欢香氛」和「避免香氛」含义相反。
    avoid_alcohol = policy["alcohol"]
    allergens = set(policy["allergens"])
    if ("过敏" in preference and not re.search("不过敏|没有过敏|不会过敏", preference)
            or "过敏" in excludes or "allergy_free" in hard or "no_allergen" in hard):
        allergens.add("过敏原")
    avoid_nuts = bool(
        hard.intersection({"allergy_free", "nut_free", "no_nuts", "avoid_nuts", "no_allergen"})
        or allergens.intersection({"花生", "坚果"})
        or any(x in excludes for x in ("坚果", "花生"))
    )
    avoid_odors = _avoids_all_odors(intent, preference, hard)
    avoid_fragrance = avoid_odors or _avoids_fragrance(intent, preference, hard)
    # 外部检索返回的 id 可能是段落 ID。唯一商品来源是开始节点的候选数组。
    candidates = [] if input_error else products(candidate_products)
    now = datetime.now(timezone(timedelta(hours=8)))
    days_left = number(intent.get("days_left"))
    check_diet = hard.intersection({"vegan", "vegetarian", "halal", "no_animal_products", "allergy_free"})

    eligible = []
    blocks = []
    route_warnings = []
    for item in candidates:
        pid = item["product_id"]
        name = product_name(item)
        kind = item["gift_type"]
        if check_diet:
            value = product_text(item)
            tags = product_tags(item)
        reasons = []
        rejection = veto(item, policy)
        if rejection:
            reasons.append(rejection)
        if mode in {"purchased", "diy"} and kind != mode:
            reasons.append("礼物类型与用户选择不一致")
        price = price_value(item)
        if (budget_min or budget_max is not None) and (price is None or price <= 0):
            reasons.append("缺少可核对预算的金额")
        # DIY 卡的 price 是物料成本估算：比预算下限便宜是特性不是违规，只拦上限。
        # purchased 才保留下限检查（防异常低价入场品）。
        if kind != "diy" and price is not None and budget_min is not None and price < budget_min:
            reasons.append("低于预算下限")
        if price is not None and budget_max is not None and price > budget_max:
            reasons.append("超过预算上限")
        if avoid_alcohol and has_alcohol(item):
            reasons.append("命中明确禁忌：酒类或含酒精商品")
        if avoid_nuts and has_nuts(item):
            reasons.append("命中明确禁忌：坚果或花生类商品（用户声明避开坚果类过敏原）")
        conflict = _conflict(item, preference, excludes)
        if conflict:
            reasons.append(conflict)
        if kind == "diy" and intent.get("accepts_food_diy") is False and _food(item):
            reasons.append("用户不接受食品类手作")
        if _allergy_risk(item, allergens):
            reasons.append("存在过敏原或缺少可核实的配料与过敏原信息")
        if "experience" in item and _event_unavailable(item["experience"], now):
            reasons.append("缺少可核实的有效场次或场次已经结束")
        if (avoid_fragrance or (kind == "diy" and intent.get("accepts_fragrance_diy") is False)) and has_fragrance(item):
            reasons.append("命中明确禁忌：香味/香氛类商品（用户声明避开香味）")
        elif avoid_odors and _odor_risk(item):
            reasons.append("用户要求避开一切气味，排除可能带有气味的礼物或材料")
        if "vegan" in hard and (
            tags.intersection({"dairy", "milk", "egg", "meat"})
            or any(word in value for word in ("奶油", "乳制品", "牛奶", "奶酪", "鸡蛋", "蛋类", "肉类", "肉制品"))
        ):
            reasons.append("命中明确饮食约束：含动物性成分，不符合纯素要求")
        if "vegetarian" in hard and (
            tags.intersection({"meat", "fish"})
            or any(word in value for word in ("肉类", "肉制品", "鱼", "海鲜", "猪肉", "牛肉", "鸡肉"))
        ):
            reasons.append("命中明确饮食约束：不符合素食要求")
        # 清真约束（前端勾选框，engine 用 non_halal 标签；此处只查肉/鱼/猪，
        # 不拦酒精——酒精有独立的 non_alcoholic 选项，engine 的 halal 也不拦酒）
        if "halal" in hard and (
            tags.intersection({"meat", "fish", "pork", "non_halal"})
            or any(word in value for word in ("猪肉", "猪油", "腊肠", "火腿", "培根"))
        ):
            reasons.append("命中明确饮食约束：不符合清真饮食要求")
        # 避免动物制品约束（前端勾选框，与 engine 的 animal_product 标签一致）
        if "no_animal_products" in hard and (
            tags.intersection({"animal_product", "leather", "wool", "silk", "fur", "feather", "bone", "horn"})
            or any(word in value for word in ("皮革", "真皮", "皮草", "羊毛", "丝绸", "蚕丝", "羽绒", "动物制品"))
        ):
            reasons.append("命中明确禁忌：包含动物制品（用户希望避免动物制品）")
        if "allergy_free" in hard and (
            item.get("allergens") or "allergen" in tags
        ):
            reasons.append("候选存在需要确认的过敏原")
        if text(item.get("status") or "active").lower() not in {"active", "unknown"}:
            reasons.append("商品状态不是 active")
        if reasons:
            blocks.append({"product_id": pid, "name": name, "reasons": reasons})
            continue

        estimate = route_estimate(delivery_estimates, item, intent)
        enriched = dict(item)
        enriched["price_estimate"] = price_estimate(item)
        enriched["delivery_estimate"] = estimate
        if estimate["average_days"] is None and kind == "purchased":
            if TIMING_REMINDER not in route_warnings:
                route_warnings.append(TIMING_REMINDER)
        if days_left is not None and estimate["average_days"] is not None:
            if estimate["range_max_days"] > days_left:
                warning = (
                    f"预计约{estimate['average_days']}天，范围"
                    f"{estimate['range_min_days']}-{estimate['range_max_days']}天，"
                    f"当前剩余{days_left}天，存在超时风险"
                )
                if warning not in route_warnings:
                    route_warnings.append(warning)
        eligible.append(enriched)

    route = {
        "average_days": None,
        "range_min_days": None,
        "range_max_days": None,
        "confidence": "low",
        "basis": "输入未提供可用的路线时效参考，无法计算具体路线时效",
        "reminder": TIMING_REMINDER,
    }
    for item in eligible:
        candidate_route = item.get("delivery_estimate", {})
        if candidate_route.get("average_days") is not None:
            route = dict(candidate_route)
            break

    if not eligible and allergens and not input_error:
        route_warnings.append("没有可核实满足过敏限制的候选，请先核对配料表与过敏原说明。")
    output = {
        "intent": intent,
        "rule_result": {
            "eligible_products": [x["product_id"] for x in eligible],
            "hard_blocks": blocks,
            "soft_warnings": route_warnings,
            "excluded_summary": [],
            "rules_version": "rules-v5",
        },
        "status": "input_error" if input_error else ("ok" if eligible else "no_eligible_candidates"),
        "input_diagnostics": (
            ["未从开始节点 gift_request 或需求解析 structured_output 中解析到需求字段；已停止推荐，检查规则节点映射。"]
            if input_error
            else []
        ),
        "eligible_products": eligible,
        "route_estimate": route,
        "ranking_version": RANKING_VERSION,
    }
    return {"result": json.dumps(output, ensure_ascii=False, separators=(",", ":"))}
