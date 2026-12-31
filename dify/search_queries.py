"""Dify 检索词提取。场合和收礼地由原始请求确定，商品词不参与选品。"""

import json
import re


OCCASIONS = {
    "birthday": "生日", "thank_you": "答谢", "graduation": "毕业",
    "onboarding": "入职", "celebration": "庆祝", "holiday": "节日",
}
RELATIONS = {
    "friend": "朋友", "partner": "情侣 配偶", "mentor": "导师 老师",
    "colleague": "同事", "manager": "上级", "family": "家人",
    "classmate": "同学",
}


def _object(value):
    if isinstance(value, str):
        # B 在首个 JSON 对象后附了一行说明，不拼入检索词。
        try:
            value, _ = json.JSONDecoder().raw_decode(value.lstrip())
        except (ValueError, RecursionError):
            return {}
    return value if isinstance(value, dict) else {}


def _label(value):
    if not isinstance(value, str):
        return ""
    value = " ".join(value.split())[:32]
    return "" if value in {"other", "其他", "未指定", "未指定场合", "未指定关系", "未知"} else value


def main(text="", gift_request=""):
    raw = _object(gift_request)
    event = _label(raw.get("occasion"))
    recipient = _label(raw.get("recipient_relation"))
    occasion = (_label(raw.get("occasion_custom")) or _label(raw.get("festival")) or _label(raw.get("occasion_label"))
                or OCCASIONS.get(event, event))
    relation = (_label(raw.get("relation_custom")) or _label(raw.get("relation_label"))
                or RELATIONS.get(recipient, recipient))
    # 兼容早期未带开关的请求。显式关闭后不把城市作为检索条件。
    region = _label(raw.get("recipient_region")) if raw.get("local_customs", True) is True else ""
    scene = " ".join(filter(None, (occasion, relation)))

    # 保留旧节点的 q_product 输出，只采纳原文出现的词，禁止把排除项带回。
    if isinstance(text, str):
        text = re.sub(r"^\s*```(?:json)?\s*", "", text.split("</think>")[-1], flags=re.I)
    product = _object(_object(text).get("search_query")).get("product")
    stated = raw.get("free_text")
    words = []
    if isinstance(product, str) and isinstance(stated, str):
        avoid = raw.get("avoid_custom")
        positive = [part for part in re.split(r"[，,。；;\n]", stated)
                    if not re.search(r"不|忌|避免|避开|过敏|敏感|已有|已经有|别|拒绝|不耐受", part)]
        for word in re.findall(r"[a-zA-Z\u4e00-\u9fff]+", product[:256]):
            if (len(word) >= 2 and not (isinstance(avoid, str) and word in avoid)
                    and any(word in part for part in positive)):
                words.append(word)
    return {
        "q_occasion": (scene + " 送礼 礼仪分寸").strip(),
        "q_regional": " ".join(filter(None, (region, scene, "送礼禁忌 家庭习惯"))),
        "q_product": " ".join(list(dict.fromkeys(words))[:8]),
    }
