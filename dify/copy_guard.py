"""排序及贺卡节点共享的模型文本边界，打包时内联，不依赖沙箱装包。"""
import json
import re
import unicodedata


def model_json(value):
    if isinstance(value, dict):
        return value
    if not isinstance(value, str):
        return {}
    text = value.strip()
    if text.startswith("<"):
        text = re.sub(r"^<think[^>]*>.*?</think\s*>", "", text, flags=re.I | re.S).strip()
    if text.startswith("```") and text.endswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text[:-3], flags=re.I)
    try:
        result = json.loads(text)
    except (ValueError, RecursionError):
        # 只修复历史异常 "rank":5"。正常的时间戳、冒号 ID、带引号的数字不做替换。
        repaired = re.sub(r'("rank"\s*:\s*\d+)"(?=\s*[,}])', r"\1", text)
        if repaired == text:
            return {}
        try:
            result = json.loads(repaired)
        except (ValueError, RecursionError):
            return {}
    return result if isinstance(result, dict) else {}


# 模型文案不承接报价、库存、交易、时效承诺、兼容性结论或饮食安全声明。
# 先统一全角、零宽及间隔字符，整句丢弃，避免截断后反转原义。
_CLAIM = re.compile(
    r"价格|价位|售价|原价|现价|特价|低价|高价|标价|报价|均价|定价|底价|单价|总价|降价|涨价|半价|折价|差价|加价|比价|性价比|参考价|到手价|活动价|券后价|团购价|史低价|"
    r"预算|优惠|折扣|券后|到手|[¥$€]|[零一二两三四五六七八九十百千万\d]+(?:元|块钱?|人民币|rmb|cny)|"
    r"仅售|只售|只需|仅需|立减|促销|折后|免邮|包邮|商家承诺|[今明当次隔][天日]达|小时达|"
    r"库存|现货|有货|缺货|货源|数量充足|热销|有售|随时可买|售罄|断货|余票|有票|票量|开售|抢购|发货|送达|到货|必达|(?:准时|按时|一定|肯定|包|保)能到|"
    r"(?:明[早晚午天日]|今晚|今天|后天|当[天日]|次日|隔日|[一二两三四五六七八九十\d]+天内).{0,10}(?:送到|收到|抵达|送上门|就到|可达|能到)|"
    r"送到(?:你家|家门|手上|家里)|承诺.{0,4}送到|敏感体质|敏感人群|过敏|致敏|低敏|脱敏|安全食用|"
    r"(?:放心|安心|随便|安全|尽管)(?:地)?(?:吃|喝|用|食用|享用|服用)|无风险|零风险|无副作用|"
    r"无添加|不含|未含|不带.{0,3}(?:花生|坚果|乳|奶|蛋|麸质)|无[任何]*(?:花生|坚果|[乳奶]制品|牛奶|乳糖|麸质|鸡蛋|蛋奶|蔗?糖|添加糖|酒精|酒味)|不添加|不含有|"
    r"不会引发|没有.{0,3}(?:花生|坚果|乳制品|麸质)|适合所有人|包治|保证|绝对|百分百|正货|"
    r"全兼容|兼容所有|完美适配|通用所有|全机型|官方认证|正品|https?|www|"
    r"instock|soldout|allerg|nutfree|peanutfree|freeshipping|safetoeat", re.I
)


def safe_copy(value, limit):
    if not isinstance(value, str):
        return ""
    value = value.strip()
    if not value or len(value) > limit or any(c in value for c in "<>{}"):
        return ""
    compact = re.sub(r"[^\w¥$€]|_", "", unicodedata.normalize("NFKC", value)).lower()
    return "" if _CLAIM.search(compact) else value
