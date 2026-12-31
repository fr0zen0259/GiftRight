"""Allowed workflow text and strategy fields. All product facts stay in the local preview."""
import re

from dify.copy_guard import safe_copy
from dify.output_assembler import _matches, _objects


def strip_reasoning(value):
    """Remove leaked chain-of-thought wrappers before returning chat text."""
    text = str(value or "")
    text = re.sub(r"<think\b[^>]*>[\s\S]*?</think\s*>", "", text, flags=re.IGNORECASE)
    # If a provider emits an unterminated reasoning block, fail closed.
    text = re.sub(r"<think\b[^>]*>[\s\S]*$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"<!--\s*dify-deepseek-reasoning\s*-->", "", text, flags=re.IGNORECASE)
    return text.strip()


def _is_placeholder_text(value):
    """判一条文案是不是模板占位话术。

    不能只做子串命中：模型写「朋友生日送这套摆件，价格在预算内，造型也对
    她的口味」时整句是有信息的，只因为夹了「价格在预算内」就被删，等于把
    真理由当占位。所以先扣掉占位片段，再看剩下还有多少实质内容。
    """
    text = str(value or "").strip()
    if not text:
        return True
    placeholders = (
        "参考价位",
        "价格在预算内",
        "成本在预算内",
        "暂无特别提醒",
        "无特别提醒",
        "dify 未提供",
        "资料未提供",
        "候选通过当前硬约束检查",
    )
    lowered = text.lower()
    if lowered in placeholders:
        return True
    residue = lowered
    for marker in placeholders:
        residue = residue.replace(marker, "")
    # 扣掉占位片段后只剩标点/空白（<6 个字符）才算纯占位。
    residue = re.sub(r"[\s，。、；：！？,.;:!?~—…（）()\[\]【】\"'“”]+", "", residue)
    return len(residue) < 6


STRATEGY_LABELS = {
    "safe": "稳妥款",
    "heart": "心意款",
    "special": "特别款",
    "practical": "也可以",
    "diy": "自制款",
    "memory": "纪念款",
    "distinctive": "个性款",
}


def _sanitize_ai_copy(text):
    if not text:
        return ""
    t = str(text).strip()
    # 剥离复述字段头
    t = re.sub(r"^(标题为|类别为|标题：|类别：)", "", t).strip()
    # 子句级过滤价格/预算与AI车轱辘套话
    parts = re.split(r"([，,。；;！!？?])", t)
    kept = []
    seps = []
    forbidden_clause_keywords = [
        "预算", "价格", "价位", "百元档", "千元档", "到手价", "性价比", "便宜",
        "不会出错", "闭眼入", "正合分寸", "送礼的分寸", "不越界", "不显刻意",
        "更留得住", "陪伴感", "一次性消耗品", "加点心意又不想太隆重", "关系不错的朋友",
        "朋友间不铺张", "轻松的氛围", "爱看或想开始看", "拿捏", "深度推演",
    ]
    opening_pattern = r"^(朋友|长辈|同事|对象|父母|领导|收礼人)?(过)?(生日|结婚|过节|平时)?(想|打算)?送(实用(的(东西|物件)?|物件)?|心意(礼物)?|吃的|点用得久的)?$"
    i = 0
    while i < len(parts):
        chunk = parts[i].strip()
        sep = parts[i + 1] if i + 1 < len(parts) else ""
        i += 2
        if not chunk:
            continue
        if re.match(opening_pattern, chunk):
            continue
        if any(kw in chunk for kw in forbidden_clause_keywords):
            continue
        kept.append(chunk)
        seps.append(sep if sep in ("。", "！", "？", "；") else "，")

    if kept:
        out = []
        for idx, chunk in enumerate(kept):
            out.append(chunk)
            if idx < len(kept) - 1:
                out.append(seps[idx])
        res = "".join(out)
    else:
        res = ""

    replacements = [
        (r"比一次性消耗品更留得住这份朋友情[。！!？?]*", "适合日常摆放留存。"),
        (r"留得住这份朋友情[。！!？?]*", "适合日常摆放留存。"),
        (r"也让人一眼看出你花了心思[。！!？?]*", "适合表达心意。"),
        (r"让人一眼看出你花了心思[。！!？?]*", "适合表达心意。"),
        (r"最不容易出错[，,]*", "日常较稳妥，"),
        (r"绝不会错[，,]*", "日常较稳妥，"),
        (r"闭眼入[，,]*", ""),
        (r"最怕太正式[，,]*", "注重日常实用，"),
        (r"不挑人也不显刻意[，,]*", "口味温和，"),
        (r"想送点有心意又不占地方的东西[，,]*", "兼顾心意与实用，"),
        (r"带着童年动画的俏皮感[，,]*", "设计轻便有趣，"),
        (r"满满心意", "实用心意"),
        (r"满满的仪式感", "仪式感"),
        (r"仪式感拉满", "实用得体"),
        (r"拿捏[，,]*", ""),
        (r"深度推演[，,]*", ""),
    ]
    for pattern, repl in replacements:
        res = re.sub(pattern, repl, res)
    res = re.sub(r"^[，,、\s]+", "", res)
    res = re.sub(r"[，,、\s]+$", "", res)
    res = re.sub(r"^[，,、\s]*又\s*", "", res)
    res = re.sub(r"[，,、]{2,}", "，", res)
    res = re.sub(r"([。！!？?])+", r"\1", res)
    if res and t.endswith(("。", "！", "？", "!", "?")) and not res.endswith(t[-1]):
        res += t[-1]
    return res.strip()


def reason_lines(value):
    if isinstance(value, str):
        return [value]
    return [x for x in value if isinstance(x, str)] if isinstance(value, list) else []


_UNSUPPORTED_CLAIM = re.compile(
    r"https?://|[¥￥$]|\d[\d.,]*\s*(?:元|块|人民币|CNY|折)|价格|售价|到手价|现货|库存|有货|"
    r"包邮|发货|到货|送达|必达|过敏|零风险|放心吃|绝对安全|百分百安全|无添加|现价|只需\s*\d|"
    r"(?:不含|无|零|不添加)(?:任何)?(?:花生|坚果|乳|牛奶|蛋|小麦|麸质|黄豆|大豆|海鲜)|乳糖敏感",
    re.I,
)


def greeting(value, product=None):
    """A short greeting may be valid even when it is too brief to be a reason."""
    if not isinstance(value, str) or _UNSUPPORTED_CLAIM.search(value):
        return ""
    line = safe_copy(strip_reasoning(value), 80)
    if product is None:
        return "" if _objects(line) else line
    return line if _matches(line, product) else ""


def ranking_copy(card, source=None):
    """Only use substantive model text. Commercial and allergy claims stay local."""
    def clean(value):
        if not isinstance(value, str) or _UNSUPPORTED_CLAIM.search(value):
            return ""
        if re.match(r"^(?:标题为|类别为|标题：|类别：|Dify\s*未提供)", value.strip(), re.I):
            return ""
        text = _sanitize_ai_copy(safe_copy(strip_reasoning(value), 260))
        return "" if _is_placeholder_text(text) else text

    def clean_caution(value):
        if not isinstance(value, str):
            return ""
        raw = strip_reasoning(value).strip()
        if not raw or len(raw) < 6 or len(raw) > 120 or any(c in raw for c in "<>{}"):
            return ""
        # 留意文案允许提醒“不含滤纸/不含电池/留意过敏/确认发货”，只拦截虚假安全、价格与祝福承诺。
        if re.search(
            r"愿|祝|送你|陪你|\*\*|##|¥\s*\d+|￥\s*\d+|\d+\s*元|https?://|www\.|"
            r"放心吃|安心吃|安全食用|无风险|零风险|不会过敏|无副作用|包治|正品|绝对安全|现货|包邮",
            raw, re.I,
        ):
            return ""
        return _sanitize_ai_copy(raw)

    evidence = [clean(v) for v in reason_lines(card.get("reason_evidence"))]
    evidence = list(dict.fromkeys(v for v in evidence if v))
    why = clean(card.get("why_recommended")) or clean(card.get("why_this"))
    meaning = clean(card.get("meaning"))
    caution_opt = clean_caution(card.get("caution_optimized"))
    has_copy = bool(why or meaning)
    message = greeting(card.get("card_message"), source if isinstance(source, dict) else card)
    return {**({"card_message": message} if message else {}),
            "why_this": why, "meaning": meaning, "caution_optimized": caution_opt,
            "reason_evidence": evidence or ([why] if why else []),
            "selected_by": "llm", "copy_source": "llm" if has_copy else "template",
            "is_llm_copy": has_copy}
