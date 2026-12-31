"""顾问入口。每次只读本轮事实，既能嵌入 Chatflow，也可供本地后端复用。"""
import json
import re
from decimal import Decimal, InvalidOperation

PREFERENCES = (
    "occasion", "occasion_label", "occasion_custom", "recipient_relation", "relation_label",
    "relation_custom", "recipient_gender", "budget_min", "budget_max", "budget", "gift_mode",
    "free_text", "hard_preferences", "soft_preferences", "avoid_custom", "allergens_to_avoid",
    "accepts_food_diy", "accepts_fragrance_diy", "recipient_region", "local_customs",
)
FACTS = (
    "product_id", "title", "gift_type", "category", "description", "check", "check_note",
    "specification", "specifications", "specs", "model", "brand", "catalog_reason", "reason",
    "price", "display_price", "price_band", "price_snapshot", "price_status", "price_note", "price_date", "observed_date",
    "source_label", "source_title", "cost", "materials", "steps", "preservation", "prep_days",
    "difficulty", "allergens", "safety_notes", "risk_notes", "watch_out", "soft_warnings",
)
EVENT = ("platform", "city", "venue", "starts_at", "ends_at", "date_time", "date_only", "date_range",
         "event_status", "ticket_status", "observed_date", "price_note")
SHORT = re.compile(r"(?:那|还有|有没有|能不能)?(?:另[一外]?(?:个|件|款|种)|便宜(?:一点|点|些)?(?:的)?|更便宜的?|哪个便宜|哪个更合适)(?:呢|吗)?")
LAST = re.compile(r"刚才|上一个|上一件|上一款|之前看的")
CHOSEN = re.compile(r"我选|已选|选中|选定|我挑|我之前选")
COMPARE = re.compile(r"比较|对比|区别|差别|哪个好|哪个更|怎么选|比呢|比一比|哪个便宜|哪[个件款]更?适合|二选一")
OTHER = re.compile(r"^(?:那|刚才的?|我问的?)?另(?:外)?一?[个件款种](?:礼物)?(?:的)?(?=怎么|如何|多少钱|多少元|价格|价钱|包装|贺卡|适合|合适|能|可以|有|需要|要|送)")
_REGIONS = re.compile(
    r"北京|天津|上海|重庆|"
    r"河北|石家庄|唐山|保定|燕赵|山西|太原|大同|平遥|高平|内蒙古|呼和浩特|包头|鄂尔多斯|"
    r"辽宁|沈阳|大连|吉林|长春|黑龙江|哈尔滨|齐齐哈尔|东北|"
    r"江苏|南京|苏州|无锡|常州|扬州|南通|徐州|浙江|杭州|宁波|温州|绍兴|嘉兴|金华|江浙沪|江南|"
    r"安徽|合肥|黄山|歙县|徽皖|福建|福州|厦门|泉州|莆田|漳州|闽南|江西|南昌|景德镇|"
    r"山东|济南|青岛|烟台|潍坊|荣成|威海|齐鲁|河南|郑州|洛阳|开封|长葛|中原|"
    r"湖北|武汉|宜昌|天门|荆楚|湖南|长沙|株洲|永州|花垣|湘西|三湘|"
    r"广东|广州|深圳|珠海|汕头|潮州|潮汕|东源|河源|佛山|东莞|惠州|湛江|广府|客家|岭南|"
    r"广西|南宁|桂林|柳州|北海|隆林|海南|海口|三亚|琼岛|"
    r"四川|成都|绵阳|自贡|乐山|巴蜀|贵州|贵阳|遵义|台江|雷山|榕江|"
    r"云南|昆明|大理|丽江|西双版纳|德宏|云贵桂|西藏|拉萨|林芝|日喀则|"
    r"陕西|西安|咸阳|宝鸡|关中|甘肃|兰州|敦煌|青海|西宁|宁夏|银川|新疆|乌鲁木齐|喀什|伊犁|"
    r"香港|澳门|台湾|台北|高雄|新北|港澳台"
)
_PRESERVE = {"product_id", "free_text", "avoid_custom", "allergens_to_avoid", "hard_preferences",
             "relation_custom", "occasion_custom", "materials", "allergens", "safety_notes"}


def _string(value):
    return value.strip() if isinstance(value, str) else ""


def _pick(data, keys):
    clean = {}
    for key in keys:
        value = data.get(key)
        if isinstance(value, list):
            value = ([s for s in value if isinstance(s, str)] if key in _PRESERVE
                     else [s[:180] for s in value[:16] if isinstance(s, str)])
        elif isinstance(value, str):
            if key not in _PRESERVE:
                value = value[:480]
        elif not isinstance(value, (bool, int, float)):
            continue
        if value not in ("", []):
            clean[key] = value
    return clean


def _unpack(query):
    """兼容 B 的普通和流式入口，也接受 Dify 控制台的单句提问。"""
    raw = _string(query)
    prefix, sep, body = raw.partition("\n用户问题：")
    if not sep or "GiftRight" not in prefix:
        return raw, {}
    question, marker, tail = body.rpartition("\n当前上下文：")
    if not marker:
        return body.strip(), {}
    try:
        context = json.loads(tail)
    except (ValueError, RecursionError):
        context = {}
    return question.strip(), context if isinstance(context, dict) else {}


def _gift(context, key, id_key=None):
    data = context.get(key)
    if not isinstance(data, dict):
        return {}
    pid = data.get("product_id")
    if not _string(pid) or pid != pid.strip() or (id_key and context.get(id_key) != pid):
        return {}
    if "round_id" in data and data["round_id"] != context.get("round_id"):
        return {}
    title = _string(data.get("title")) or _string(data.get("display_title"))
    if not title:
        return {}
    gift = _pick(data, FACTS)
    gift["title"] = title[:120]
    if isinstance(data.get("experience"), dict):
        gift["experience"] = _pick(data["experience"], EVENT)
    return gift


def _price(gift):
    # 区间、满减、过期和成交价未知时，不从标题或价格备注中凑数字。
    if _string(gift.get("price_status")).lower() in (
        "expired", "unknown", "unavailable", "missing", "stale", "blocked", "review", "undated",
        "pending", "pending_review", "conditional", "过期", "待复核",
    ):
        return None
    if re.search(r"条件|券后|补贴|满减|起购|未确认|待核|待复核|过期|会员专享|批发", _string(gift.get("price_note"))):
        return None
    if gift.get("experience") or gift.get("gift_type") == "diy" or (gift.get("cost") is not None and not gift.get("gift_type")):
        return None
    value = next((gift[k] for k in ("display_price", "price_band", "price", "price_snapshot")
                  if gift.get(k) not in (None, "")), None)
    match = re.fullmatch(r"(?:约|参考价)?\s*[￥¥]?\s*(\d{1,7}(?:\.\d{1,2})?)\s*元?", str(value).strip())
    if not match:
        return None
    try:
        amount = Decimal(match[1])
        return amount if amount > 0 else None
    except InvalidOperation:
        return None


def _difference(current, other, left, right):
    first, second = _price(current), _price(other)
    if first is None or second is None:
        return ""
    if first == second:
        return "两件清单参考价相同，购买前请核对实际报价。"
    cheaper = left if first < second else right
    delta = format(abs(first - second), ".2f").rstrip("0").rstrip(".")
    return f"按清单参考价，{cheaper}约便宜 {delta} 元，购买前请核对实际报价。"


def _preferences(context):
    info = _pick(context, PREFERENCES)
    for alias, name in (("relation", "recipient_relation"), ("user_notes", "free_text"), ("avoid", "avoid_custom")):
        if _string(context.get(alias)):
            info.setdefault(name, context[alias] if name in _PRESERVE else context[alias][:240])
    if isinstance(context.get("preferences"), dict):
        nested = _pick(context["preferences"], PREFERENCES)
        for key in ("hard_preferences", "allergens_to_avoid", "avoid_custom"):
            if key in nested and key in info and nested[key] != info[key]:
                old = info[key] if isinstance(info[key], list) else [info[key]]
                new = nested[key] if isinstance(nested[key], list) else [nested[key]]
                values = list(dict.fromkeys(s for s in old + new if _string(s)))
                nested[key] = "、".join(values) if key == "avoid_custom" else values
        info.update(nested)
    if "budget_min" in info or "budget_max" in info:
        info.pop("budget", None)
    return info


_CHANGE = re.compile(r"预算.{0,16}?(?:改成|改为|调到|改到|降到|提高到|调整为)")
_MONEY = r"(\d{1,7}(?:\.\d{1,2})?)"


def _confirm_budget(text):
    # 只读变更动词之后的值，范围不擅自缩为一个端点，不执行重选。
    suffix = _CHANGE.split(text, maxsplit=1)[1]
    match = re.fullmatch(r"[￥¥]?" + _MONEY + r"元?(?:[-~—–至到][￥¥]?" + _MONEY
                         + r"元?)?(?:再挑一次|重新挑选|重新选|再选一次|吧|可以吗)?", suffix)
    if not match or (match[2] and Decimal(match[1]) > Decimal(match[2])):
        return "想把预算改到多少元？可以给我一个明确的上限或区间。"
    amount = match[1] + ("–" + match[2] if match[2] else "")
    return f"要按 {amount} 元重新挑选，并保留原有偏好和避开项吗？确认后请在表单里调整，当前选择还没变。"


def _route(question, context):
    pref = _preferences(context)
    q = re.sub(r"[\s？！?!。～，,]", "", question)
    current = _gift(context, "inquiry_gift", "gift_id")
    selected = _gift(context, "selected_gift")
    diy = _gift(context, "selected_diy")
    if diy and (not selected or current.get("gift_type") == "diy" or pref.get("gift_mode") == "diy"):
        selected = {**diy, "gift_type": "diy"}
    previous = _gift(context, "previous_gift", "previous_gift_id")
    if previous and (not _string(context.get("round_id")) or not context["previous_gift"].get("round_id")):
        previous = {}
    wants_region = pref.get("local_customs") is True or re.search(r"当地送礼习惯|习俗|风俗|礼俗", q)
    if re.search(r"(?:不需要|不想|不要|无需|别).{0,8}(?:习俗|风俗|当地送礼习惯|礼俗)", q):
        wants_region = False
    if not wants_region:
        pref.pop("recipient_region", None)
    elif "润色" not in q:
        places = _REGIONS.findall(q)
        if places:
            # 提问的地名优先于上一轮静态表单，避免同时召回两地的习俗。
            pref["recipient_region"] = places[-1]
    if len(question) > 2000 or len(json.dumps(pref, ensure_ascii=False)) > 8192:
        return {"task": "确认问题", "question": "", "preferences": {}}, "这段内容较长，请保留需要避开的内容，简化其他描述后再问一次。"
    data = {"question": question, "preferences": pref}
    # Never try to resolve "我选" or "上一件" inside a previously written card.
    style = context.get("requested_card_style")
    if current and style in ("custom", "warm", "casual") and question.startswith(
            ("请代我写一则随礼贺卡。", "请改写贺卡。原文：")):
        data["task"] = "润色贺卡" if question.startswith("请改写") else "单品咨询"
        data["card_style"] = style
        data["subject"] = _pick(current, ("product_id", "title", "category", "gift_type"))
        data["preferences"] = {k: v for k, v in pref.items()
                               if k.startswith(("occasion", "relation", "recipient_relation"))}
        return data, ""
    if not q:
        data["task"] = "选礼建议"
        return data, "想为谁挑礼物？"
    direct = ""
    detail = OTHER.match(q) and not COMPARE.search(q)
    if detail and context.get("ambiguous_reference"):
        data["task"] = "确认物品"
        return data, "你说的是哪件礼物？可以说一下它的名称。"
    # 本地 Round.bind 可能已经完成切换。直接在工作室运行时才自行解析。
    short = SHORT.fullmatch(q) or (detail and not context.get("reference_resolved"))
    target = selected if CHOSEN.search(q) else previous if LAST.search(q) else current
    general = re.search(r"送什么|送啥|选什么|推荐.{0,5}礼物|礼物怎么选|怎么选礼物", q)
    if re.search(r"润色|改写|改一改|修改|优化", q) and re.search(r"贺卡|祝福语|卡片文案", q):
        task = "润色贺卡"
        data["preferences"] = {k: v for k, v in pref.items()
                               if k.startswith(("occasion", "relation", "recipient_relation"))
                               or k in ("avoid_custom", "allergens_to_avoid", "hard_preferences")}
        if not re.search(r"(?:原文|正文|原句|贺卡[：:])(?:是|为)?[：:\s「“]*[\w]", question):
            direct = "你想保留哪段贺卡原文？"
        target = {}
    elif re.search(r"忌讳、寓意和注意事项|送礼提醒|场合提醒", q):
        task = "场合提醒"
        target = {}
    elif _CHANGE.search(q):
        task = "确认预算变更"
        direct = _confirm_budget(q)
        target = {}
    elif general and not (CHOSEN.search(q) or LAST.search(q)):
        task = "选礼建议"
        target = {}
        if (not any(k in pref for k in ("budget", "budget_max", "budget_min"))
                and not re.search(r"不限预算|预算不限|预算.{0,5}\d|\d+(?:元|块|以内|左右|[-~—–至到]\d)", q)):
            direct = "这次打算花多少钱？给个大致范围就好。"
    elif short or COMPARE.search(q) or ((LAST.search(q) or CHOSEN.search(q)) and "比" in q):
        task = "比较礼物"
        # 上一件和已选不是同一角色。没有上一件记录就澄清，绝不拿已选顶替。
        target, left = current, "正在看的这件"
        if LAST.search(q):
            other, role = previous, "上一件"
            if CHOSEN.search(q):
                target, left = selected, "已选的这件"
        elif CHOSEN.search(q):
            other, role = selected, "已选"
        else:
            choices = {x["product_id"]: (x, role) for x, role in (
                (previous, "上一件"), (selected, "已选")
            ) if x and x["product_id"] != current.get("product_id")}
            pair = context.get("last_comparison")
            if pair:
                # 比较记录失效时，剩下的唯一商品也可能不是刚才比较的那件。
                other, role = {}, ""
                if (isinstance(pair, dict) and _string(context.get("round_id"))
                        and pair.get("round_id") == context["round_id"]
                        and pair.get("gift_id") == current.get("product_id")
                        and isinstance(pair.get("other_id"), str) and pair["other_id"] in choices):
                    other, role = choices[pair["other_id"]]
            elif len(choices) == 1:
                other, role = next(iter(choices.values()))
            else:
                other, role = {}, ""
                if choices:
                    direct = "你想和已选的那件比，还是和上一件比？"
        if not target:
            if not context.get("gift_id") and not short and not LAST.search(q) and not CHOSEN.search(q):
                task = "送礼咨询"
            else:
                direct = "你想比较哪两件礼物？"
        elif not other or other["product_id"] == target["product_id"]:
            direct = direct or "你想拿这件和哪一件比较？"
        else:
            data["comparison"] = {"role": role, "gift": other}
            diff = _difference(target, other, left, "已选的那件" if role == "已选" else "上一件")
            if diff:
                data["price_comparison"] = diff
            if short and "便宜" in q:
                direct = diff or "这两件暂时没有能直接比较的参考价，先核对同一规格和优惠条件，再看哪件更省。"
            elif short and "另" in q:
                target = other
                data.pop("comparison", None)
                data.pop("price_comparison", None)
                task = "单品咨询" if detail else "了解另一件礼物"
    else:
        task = "单品咨询" if target else "送礼咨询"
        if not target and (CHOSEN.search(q) or LAST.search(q) or re.match(r"这个|这件|这款|它", q)):
            direct = "你指的是哪一件礼物？"
    if target:
        data["subject"] = target
        data["subject_role"] = ("已选" if selected and target["product_id"] == selected["product_id"]
                                else "上一件" if target is previous else "当前咨询")
    if task == "选礼建议" and isinstance(context.get("recommended_candidates"), list):
        data["titles_only"] = [x[:64] for x in context["recommended_candidates"][:5] if _string(x)]
    data["task"] = task
    return data, direct


def allows_followup(question, context):
    """只补充有本轮有效商品的短追问。B 的明确越界拒绝仍应优先。"""
    if not isinstance(context, dict) or not _gift(context, "inquiry_gift", "gift_id"):
        return False
    q = re.sub(r"[\s？！?!。～，,]", "", _string(question))
    if not q or len(q) > 60 or re.search(r"无关|不涉及礼物|闲聊|写诗|小说|算命|股票|天气", q):
        return False
    return bool(OTHER.match(q) or SHORT.fullmatch(q) or (
        re.match(r"这[个件款]|它|和|跟|与|我选|已选|刚才|上一[个件款]|哪[个件款]", q)
        and (COMPARE.search(q) or ((LAST.search(q) or CHOSEN.search(q)) and "比" in q))
    ))


def _use(gift):
    """只使用能从物件名识别的用途，不把商品营销词或注意事项当成事实。"""
    title = gift["title"]
    for pattern, noun, action in (
        ("球包|球拍包|羽毛球背包", "球包", "把装备一起带去球馆"),
        ("训练球|训练用球|比赛用球|耐打羽毛球|筒装羽毛球", "训练球", "平时练球时替换消耗掉的球"),
        ("相机包|摄影包|内胆包", "相机包", "外出收纳相机，先核对包内尺寸"),
        ("相机肩带|相机背带|摄影背带", "背带", "街拍时随身携带相机，先核对连接方式"),
        ("镜头布|镜头刷|镜头清洁", "镜头清洁用品", "外拍后打理器材，先核对适用材质"),
        ("三脚架", "三脚架", "固定机位，先核对接口和承重"),
        ("咖啡秤|手冲秤|电子秤", "秤", "冲煮前称量咖啡粉"),
        ("磨豆机|磨豆器|手摇磨", "磨豆机", "冲煮前研磨咖啡豆"),
        ("分享壶", "分享壶", "冲好后分杯"),
        ("手冲壶|手冲咖啡壶|细口壶", "手冲壶", "冲煮时控制注水"),
        ("滤杯", "滤杯", "冲煮时过滤咖啡粉"),
        ("书签", "书签", "随时标出读到的页码"),
        ("书立|书挡", "书立", "把常看的书立在桌边"),
        ("阅读灯|书灯", "阅读灯", "给书页补光，先确认夹持或摆放空间"),
        ("水彩颜料", "水彩颜料", "补充日常画画用掉的颜色，先问清常用色"),
        ("水彩笔|画笔", "画笔", "画画时控制线条粗细，先看惯用笔型"),
    ):
        if re.search(pattern, title):
            return noun, action
    return "", ""


def local_answer(question, context=None):
    """B 验证本轮合格 ID 后可用于离线回答。空串交回原有流程。"""
    data, direct = _route(_string(question), context if isinstance(context, dict) else {})
    if direct:
        return direct
    if not allows_followup(question, context) or not data.get("subject"):
        return ""
    a, use_a = _use(data["subject"])
    if data["task"] == "了解另一件礼物" and a:
        return f"另一件是{a}，可以用来{use_a}。"
    if not data.get("comparison"):
        return ""
    b, use_b = _use(data["comparison"]["gift"])
    if not a or not b or a == b:
        return ""
    lead = ""
    prefs = data.get("preferences", {})
    needs = question + "，" + str(prefs.get("free_text") or "")
    # Compare only known objects, with no new advice when requirements conflict.
    owned = set()
    for noun in (a, b):
        aliases = {"秤": "咖啡秤|手冲秤|电子秤", "球包": "球包|羽毛球包|球拍包",
                   "背带": "相机背带|相机肩带|摄影背带|背带"}.get(noun, re.escape(noun))
        if re.search(r"(?<![没未不])(?:已经有|已有|自己有|家里有|刚买了|有了)(?:了|一[个只台把套条]|自己的){0,3}(?:" + aliases + ")", needs):
            owned.add(noun)
    specific = re.search(r"不要|排除|避开|换新|换掉|替换|升级|坏了|备用|再买|再送|多备|没有", needs)
    if len(owned) == 1 and not specific and re.search(r"适合|合适|哪个|挑|选|推荐", question):
        existing = next(iter(owned))
        other, action = (a, use_a) if existing == b else (b, use_b)
        if not any(prefs.get(k) for k in ("avoid_custom", "hard_preferences", "allergens_to_avoid")):
            lead = f"既然已经有{existing}，我会选{other}，可以用来{action}。"
    elif {a, b} == {"球包", "训练球"} and re.search(r"每周|经常|常打|频繁", question):
        lead = "经常打球的话，我会选训练球，平时练习消耗得快。如果对方还缺个包带装备去球馆，就选球包。"
    detail = f"{data['subject_role']}的{a}适合{use_a}，{data['comparison']['role']}的{b}适合{use_b}。"
    return (lead or detail) + data.get("price_comparison", "")


def main(query=""):
    question, context = _unpack(query)
    data, direct = _route(question, context)
    pref = data["preferences"]
    scene = [pref.get("occasion_custom") or pref.get("occasion_label") or pref.get("occasion"),
             pref.get("relation_custom") or pref.get("relation_label") or pref.get("recipient_relation"),
             pref.get("recipient_region")]
    terms = [data["task"], *scene]
    if data.get("card_style"):
        terms = ["随礼贺卡", {"custom":"简洁", "warm":"温暖", "casual":"轻松"}[data["card_style"]]]
        terms.extend([scene[0], scene[1], data["subject"].get("category")])
    elif data["task"] != "润色贺卡":
        for gift in (data.get("subject"), data.get("comparison", {}).get("gift")):
            if gift:
                terms.append(gift["title"][:40])
        terms.extend(re.findall(r"包装|搭配|材料|制作|保存|注意事项|寓意|禁忌|过敏|配料|场次|兼容|习俗", question))
        if data["task"] in ("选礼建议", "送礼咨询") and not data.get("subject"):
            terms.append(re.sub(r"https?://\S+|[\w.-]+@[\w.-]+|\d{7,}", "", question)[:60])
    search = " ".join(dict.fromkeys(_string(t) for t in terms if _string(t)))
    return {"retrieval_query": search[:180], "direct_answer": direct,
            "advisor_context": json.dumps(data, ensure_ascii=False, separators=(",", ":"))}
