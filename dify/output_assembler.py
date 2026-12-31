"""只按本次已校验的原始字符串 ID 合入单品便签，通用祝福另存。"""
import json
import re

from dify.copy_guard import model_json, safe_copy


# 只识别有区分度的物件名。去打羽毛球、拍照或喝咖啡本身都可以是祝福。
_BALL = r"训练球|练习球|比赛用球|训练用球|球筒|筒羽毛球"
_ITEMS = (
    r"球包|球拍包|球袋|羽毛球背包", _BALL,
    r"相机包|摄影包|内胆包", r"三脚架|脚架|云台", r"气吹|镜头刷|镜头布|镜头清洁", r"存储卡|内存卡",
    r"相机背带|相机肩带|摄影背带", r"运动毛巾|速干毛巾", r"运动袜|球袜", r"护腕",
    r"拾球器|收球器|捡球器", r"蒸球器|养球器", r"握把带|手胶|吸汗带",
    r"咖啡秤|电子秤|手冲秤|咖啡称|电子称", r"分享壶|下壶", r"手冲壶|手冲咖啡壶|细口壶",
    r"滤杯|滴滤杯", r"磨豆机|磨豆器|咖啡研磨机",
    r"耳机|耳麦|耳塞", r"音箱|音响", r"咖啡杯|马克杯|水杯|保温杯|茶杯",
    r"饼干|曲奇|威化", r"巧克力", r"蛋糕", r"牛奶", r"围巾|围脖",
    r"笔记本|手账本|记事本", r"笔袋|文具盒", r"书签", r"键盘", r"鼠标",
    r"手机支架|自拍杆|三脚架", r"腕表|手表", r"球鞋|运动鞋", r"球衣|球服",
    r"书立|书挡", r"水彩颜料|水彩画颜料", r"书灯|阅读灯", r"水彩画笔|水彩笔",
    r"香水|香氛", r"蜡烛", r"护手霜", r"项链|手链|耳环|戒指",
)
_MEMORY = re.compile(
    r"还记得.{0,18}(?:我们|咱们|那天|那年|那次|那场|当初|第一次)|"
    r"(?:上次|那次|当年|去年|曾经|以前|小时候|第一次).{0,12}(?:我们|咱们|一起|陪你|陪我)|"
    r"(?:我们|咱们|你和我).{0,10}(?:曾经|那年|去年|上次|第一次一起|一起.{1,6}过的)"
)


def _note(value, stated):
    line = safe_copy(value, 80)
    if re.search(r"安全食用|食用安全|适配任何机型|兼容一切|包治|放心服用", line):
        return ""
    for clause in re.split(r"[，。！？；,!?;\n]", line):
        if _MEMORY.search(clause) and clause not in stated:
            return ""
    return line


def _objects(text):
    return {pattern for pattern in _ITEMS if re.search(pattern, text)}


def _matches(greeting, product):
    named = _objects(greeting)
    if not named:
        return True
    title = " ".join(str(product.get(k) or "") for k in ("title", "name", "display_title"))
    actual = _objects(title) or _objects(str(product.get("category") or ""))
    if not actual and "羽毛球" in title and not re.search("球拍|球服|球鞋", title):
        actual.add(_BALL)
    return named <= actual


def main(card_message, validated):
    data = dict(model_json(validated))
    candidates = data.get("candidates")
    if isinstance(candidates, list):
        candidates = data["candidates"] = [dict(c) if isinstance(c, dict) else c for c in candidates]
    else:
        candidates = []
    targets = {c["product_id"]: c for c in candidates if isinstance(c, dict)
               and isinstance(c.get("product_id"), str) and c["product_id"].strip()}
    products = data.get("eligible_products")
    facts = {row["product_id"]: row for row in products if isinstance(row, dict)
             and isinstance(row.get("product_id"), str)} if isinstance(products, list) else {}
    intent = data.get("intent")
    stated = str(intent.get("free_text") or "") if isinstance(intent, dict) else ""
    cards = model_json(card_message)
    summary = _note(cards.get("summary_message"), stated)
    if not cards and isinstance(card_message, str) and not re.search(r"[{}\[\]`]", card_message):
        if card_message.strip() not in ("null", "true", "false") and re.search(r"[A-Za-z\u4e00-\u9fff]", card_message):
            summary = _note(card_message, stated)

    # 跳过未知 ID、错物件和重复便签。缺失时由页面按当前商品选择本地模板。
    used = set()
    rows = cards.get("cards")
    for row in rows if isinstance(rows, list) else []:
        pid = row.get("product_id") if isinstance(row, dict) else None
        if not isinstance(pid, str) or pid not in targets or "card_message" in targets[pid]:
            continue
        greeting = _note(row.get("greeting"), stated)
        key = re.sub(r"[\W_]+", "", greeting).casefold()
        if re.search(r"^(?:当然|好的|以下是|建议|可以买|这是给|正文[：:]|贺卡[：:])", greeting):
            continue
        if not key or key in used or not _matches(greeting, facts.get(pid, targets[pid])):
            continue
        targets[pid]["card_message"] = greeting
        used.add(key)
    if summary and not _objects(summary) and re.sub(r"[\W_]+", "", summary).casefold() not in used:
        data["card_message"] = summary
    return {"result": json.dumps(data, ensure_ascii=False, separators=(",", ":"))}
