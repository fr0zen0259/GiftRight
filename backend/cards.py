"""On-demand gift cards. Only bound gift facts, scene and prior AI lines go to Dify."""
import json
import re
from difflib import SequenceMatcher

from backend.ranking import greeting
from dify.output_assembler import _note

STYLES = {
    "custom": "随礼题字，一句话约20字。点出物件，留一个具体的心愿，读起来利落。",
    "warm": "温暖手写信，两句话约40字。先写用它时能看见或听到的小细节，再用第一人称写一句关心。",
    "casual": "轻松口语，约25字。让礼物开口或发出俏皮邀请，以问号或感叹号结尾。避开网络梗。",
}
FORMAL_STYLES = {
    "warm": "温暖手写信，两句话约40字。先写用它时能看见或听到的小细节，再用晚辈感谢与祝愿的口吻收尾，不要用长辈叮嘱晚辈的语气（如慢些走、盼着平安到家）。",
    "casual": "轻松自然，约25字。以晚辈温和有分寸的口吻写一句带笑意的祝愿，禁止让礼物第一人称开口卖萌、报到或索要糖果互动。避开网络梗。",
}
SCENE = ("occasion", "occasion_label", "occasion_custom", "recipient_relation",
         "relation_label", "relation_custom")
ANGLES = {
    "custom": ("从使用时的动作落笔。", "写下一次用上它的小愿望。", "写拆开礼物的那一刻。"),
    "warm": ("从收礼人忙里偷闲的片刻落笔。", "从日常生活中一件小事落笔。", "从一个适合用它的时刻落笔。"),
    "casual": ("让这件小礼物来报到，替送礼人领个有趣的小任务。", "用一句俏皮的提问，邀请对方下次用上它。", "让礼物开口说句话，语气活泼有分寸。")
}
FORMAL_ANGLES = {
    "casual": ("从对方平时用上它的轻松片刻落笔，语气自然不拘谨。", "用一句温和有分寸的祝愿，祝对方下次用上它时心情舒展。", "以晚辈口吻轻轻点出物件，写出轻松的节日问候，不拟人卖萌。")
}
FEW_SHOT = {
    (False, "custom"): (
        "送你这个小杯子，往后每次泡茶都顺手些。",
        "以后出门拎上这个包，省得东西散落一地。",
        "留一个新书签，陪你把想读的那本翻完。",
    ),
    (False, "warm"): (
        "傍晚下班拎着球包去球馆，听见拉链一响就知道今天又能松口气了。希望它陪你打得尽兴，少点疲惫。",
        "周末早起手冲时，看着细水流慢慢画圈，整个屋子都安静下来。愿你每天都留得住这点松弛。",
        "翻到书里夹着的书签，就知道前一晚停在了哪一页。希望忙归忙，你总有时间看自己想看的书。",
    ),
    (False, "casual"): (
        "下次去球馆把装备全塞进去，省得你一手拍子一手水杯啦！",
        "周末早起冲咖啡别忘了它，什么时候请我蹭一杯？",
        "这枚书签替我催你一句：那本买了半年的书该翻下一页咯！",
    ),
    (True, "custom"): (
        "略备一件随身小物，愿您平时闲暇时用着顺手。",
        "送上这份球包，祝您课余打球轻松尽兴。",
        "一点小心意，愿它给您的日常添一份便利。",
    ),
    (True, "warm"): (
        "想到您课余常去球馆放松，希望这只球包能让出门收拾轻松一些。谢谢您一直以来的指导，祝您工作顺心、常保好心情。",
        "忙完一天能泡上一杯顺口的茶，是最踏实的片刻。感谢您的悉心指点，愿您往后日子宽裕舒心。",
        "合上书时随手夹一枚书签，算是一点安静的陪伴。谢谢您平时关照，祝您身体安康、万事顺意。",
    ),
    (True, "casual"): (
        "平时忙完去球馆挥几拍，带上这个球包正好省心，祝您节日轻松愉快。",
        "闲暇泡杯咖啡时顺手用得上，祝您新的一岁自在舒展。",
        "给您的书桌添个轻巧的小帮手，愿您每天都有一段不被打扰的好时光。",
    ),
}
NO_PROSE = re.compile(
    r"^(?:当然|好的|可以写|可以这样|建议|以下|这是|亲爱的|敬爱的|尊敬的)|贺卡正文|祝福语[：:]|"
    r"根据(?:你|您|知识库)|(?:一般|送礼)建议|供参考|我只回答|请提供|请告诉|给您推荐|需要核实|"
    r"送给(?:老师|朋友|同学)的|^[一二三四\d][、.．]|[【】#*\x60]|——|品牌|型号|优惠|预算|售价|下单|热销|"
    r"(?:随礼|温暖|轻松)(?:版|风格)[：:]|(?:版本|方案)[一二三123]|(?:落款|署名)[：:]|"
    r"作为(?:一名|一个)?(?:AI|人工智能)|生成(?:贺卡|文案)|ignore previous"
)
FORMAL = re.compile(
    r"老师|导师|教授|长辈|上级|领导|老板|主管|总监|经理|院长|主任|"
    r"父母|爸妈|父亲|母亲|爸爸|妈妈|爷爷|奶奶|外公|外婆|姥爷|姥姥|"
    r"伯父|伯母|叔父|阿姨|姑姑|舅舅|岳父|岳母|公公|婆婆|"
    r"teacher|elder|manager|mentor|professor|boss|parent|grandparent",
    re.I,
)
FORMAL_NO_CUTESY = re.compile(
    r"来报到|塞颗糖|背我去|领个?小?任务|好不好|盼着[你您]平安|慢些走|路上小心|"
    r"小可爱|宝宝|乖乖|贴贴|抱抱|冲鸭|绝绝子|yyds|嘻嘻|嘿嘿|哇塞|哒[！!。~]?",
    re.I,
)
GENERIC = set("礼物 心意 礼盒 用品 朋友 教师 老师 生日 快乐 节日 生活 日常 祝福 时光 喜欢 这份 这个 专用 男女 小小 每天 幸福".split())


# Specific nouns must identify the object itself. Sharing a sport or a use is insufficient.
OBJECTS = {
    "羽毛球包": ("球包", "球拍包", "装拍的包", "羽毛球背包"),
    "羽毛球": ("羽毛球", "训练球", "比赛用球", "一筒球", "这筒球", "一颗球", "这颗球"),
    "羽毛球拍": ("球拍", "新拍", "拍子"),
    "羽毛球鞋": ("球鞋", "运动鞋"), "运动鞋": ("运动鞋", "球鞋", "跑鞋"),
    "握把带": ("手胶", "握把带", "吸汗带"), "球线": ("球线", "拍线", "球拍线"),
    "拾球器": ("拾球器", "捡球器", "收球器", "捡球", "拾球", "收球"),
    "蒸球器": ("蒸球器", "蒸球"), "护腕": ("护腕",), "运动毛巾": ("毛巾",),
    "运动袜": ("球袜", "运动袜", "袜子"), "球服": ("球服", "运动衫", "球衣", "运动服"),
    "咖啡滤杯": ("滤杯",), "咖啡秤": ("咖啡秤", "电子秤", "手冲秤", "小秤"),
    "分享壶": ("分享壶", "咖啡壶"), "手冲壶": ("手冲壶", "手冲咖啡壶", "细口壶"),
    "磨豆机": ("磨豆机", "磨豆器", "手磨"),
    "书签": ("书签",), "保温杯": ("保温杯", "水杯"), "相机包": ("相机包","摄影包"),
    "数码相机包": ("相机包", "摄影包"), "摄影包": ("摄影包", "相机包"),
    "三脚架": ("三脚架", "脚架"), "脚架": ("脚架", "三脚架"),
    "相机背带": ("背带", "肩带", "相机带"), "相机腕带": ("腕带", "手腕带"),
    "镜头清洁": ("镜头", "镜头布", "气吹", "镜头刷"),
    "滤纸": ("滤纸",), "咖啡杯": ("咖啡杯", "杯子", "马克杯"),
    "手冲套装": ("手冲", "冲咖啡"), "水彩颜料": ("水彩", "颜料"),
    "画笔": ("画笔", "笔尖", "笔刷"), "画册": ("画册",),
    "绘画本": ("画本", "画册", "绘画本", "速写本"),
    "书立": ("书立", "书挡"), "书灯": ("书灯", "阅读灯"),
    "笔记本": ("笔记本", "本子", "纸页"), "手账本": ("手账", "本子"),
    "耳机": ("耳机",), "蓝牙音响": ("音响", "音箱"),
    "茶叶": ("好茶", "茶叶", "茶礼", "这盒茶", "一盏茶"),
    "茶具": ("茶具", "茶杯", "茶壶", "盖碗"),
    "香薰": ("香薰", "扩香", "香气"),
    "香薰蜡烛": ("蜡烛", "香薰", "烛光"),
    "养生壶": ("养生壶", "煮茶壶", "小壶"),
    "筋膜枪": ("筋膜枪", "按摩枪"),
    "按摩仪": ("按摩仪", "护颈仪", "眼部按摩"),
    "护手霜": ("护手霜", "手霜"),
    "护肤礼盒": ("护肤", "礼盒", "面霜", "精华"),
    "围巾": ("围巾", "披肩"),
    "丝巾": ("丝巾", "方巾"),
    "钢笔": ("钢笔", "墨水笔", "签字笔"),
    "花瓶": ("花瓶", "花器"),
    "糕点": ("点心", "糕点", "茶点"),
}
USE_HINTS = {
    "羽毛球包": "拉上拉链、背包去球馆", "羽毛球": "发球、对打或一次往返",
    "咖啡秤": "称粉时跳动的数字", "咖啡滤杯": "热水穿过滤杯，咖啡慢慢滴下",
    "手冲壶": "手腕轻转、水流画圈", "分享壶": "把冲好的咖啡分杯",
    "相机包": "出门前装好相机", "脚架": "支起脚架，走进合影",
    "背带": "把相机背上，去街上走走", "书签": "合上书，给下一页留个记号",
    "画笔": "洗笔时水里晕开的颜色", "水彩": "等纸上的颜色慢慢干",
    "茶叶": "热水冲开茶叶、茶香慢慢散开", "茶具": "忙里偷闲泡上一壶热茶",
    "香薰": "点亮或打开时房间里柔和的气息", "香薰蜡烛": "夜里点起烛光、让房间慢下来",
    "养生壶": "桌上咕嘟咕嘟煮着热饮的片刻", "保温杯": "出门在外随时喝上一口热水",
    "筋膜枪": "运动或久坐后放松一下肩颈肌肉", "按摩仪": "下班靠在椅背上舒缓肩颈",
    "围巾": "起风出门时绕在颈间的暖意", "钢笔": "落笔写下新计划或随手记事",
}
OTHER_OBJECT = re.compile(r"小夜灯|夜灯|台灯|氛围灯|钥匙扣|挂件|摆件|抱枕|马克杯|手链|项链|香薰|音乐盒|毛绒玩具")


def _object_names(gift):
    category = str(gift.get("category") or "")
    title = str(gift.get("title") or "")
    if category in ("笔记本", "绘画本") and re.search("电脑|支架|内胆包|保护套", title):
        return ()
    if category in OBJECTS:
        return OBJECTS[category]
    if category == "球包" or "羽毛球包" in title:
        return OBJECTS["羽毛球包"]
    return ()


def _on_topic(line, gift):
    facts = " ".join(str(gift.get(k) or "") for k in ("title","display_title","category"))
    if any(noun not in facts for noun in OTHER_OBJECT.findall(line)):
        return False
    names = _object_names(gift)
    if names:
        if gift.get("category") == "羽毛球":
            line = re.sub("羽毛球(?:拍|包|鞋|服|袜|线|背包|挂饰|挂件|灯|筒|帽|护腕|毛巾|手胶|套|架|袋)", "", line)
        return any(noun in line for noun in names)
    anchors = set(re.findall(r"(?=([\u4e00-\u9fff]{2}))", facts)) - GENERIC
    return not anchors or any(a in line for a in anchors)


def _plain(value):
    return re.sub(r"[\W_]+", "", value).casefold()


def _fresh(line, history):
    text = _plain(line)
    for old in history:
        previous = _plain(old)
        match = SequenceMatcher(None, text, previous)
        same_ending = (line.rstrip().endswith(("?", "？")) and text[-5:] == previous[-5:])
        if (same_ending or match.ratio() >= .82 or match.find_longest_match().size >= 11
                or (len(text) >= 12 and text[:6] == previous[:6] and text[-5:] == previous[-5:])):
            return False
    return True


def _validate(answer, gift, formal, history):
    if not isinstance(answer, str):
        return ""
    text = re.sub(r"^(?:贺卡|正文|祝福语|随礼|轻松|温暖)[：:]\s*", "", answer.strip()).strip("“”「」\" ")
    if len(text.splitlines()) > 3 or NO_PROSE.search(text):
        return ""
    text = "".join(s.strip() for s in text.splitlines())
    if formal:
        if FORMAL_NO_CUTESY.search(text):
            return ""
        text = text.replace("你们", "各位").replace("你", "您")
    text = re.sub(r"[a-zA-Z]+\d+[A-Za-z]*", "", text)
    line = greeting(_note(text, ""), gift)
    if len(line) < 9 or not _fresh(line, history):
        return ""
    if not _on_topic(line, gift):
        return ""
    return line


def _request(gift, scene, style, history, attempt):
    scene = {key: scene[key][:80] for key in SCENE if isinstance(scene.get(key), str)}
    title = str(gift.get("title") or gift.get("display_title") or "")[:96]
    # Prefer a natural object name over the merchant listing including alphanumeric SKUs.
    plain = re.sub(r"[a-zA-Z0-9][a-zA-Z0-9_ +.\-/]*", "", title).strip(" （）()，、/·-_")
    category = str(gift.get("category") or "")
    if len(category) >= 3 and category in plain and not re.search("礼盒|套装|组合|用品|配件", plain):
        plain = category
    facts = {"product_id": gift["product_id"], "title": plain if len(plain) >= 2 else title}
    for k in ("category", "gift_type"):
        if gift.get(k):
            facts[k] = str(gift[k])[:96]
    formal = bool(FORMAL.search(" ".join(scene.values())))
    voice = "对师长一律用您，亲切有分寸。" if formal else "用你称呼收礼人，分寸符合双方关系。"
    names = _object_names(gift)
    noun = names[0] if names else ""
    subject = facts["title"][:48]
    hint = USE_HINTS.get(category) or USE_HINTS.get(noun)
    identify = ("礼物是「" + subject + "」。" +
                ("正文必须含「" + noun + "」。" if noun else "用礼物简称，保留名称中连续两个汉字。") +
                ("可写" + hint + "。" if hint else ""))
    question = "请代我写一则随礼贺卡。" + identify
    if attempt:
        # A fresh provider request with a server-written seed uses the advisor's card-only route.
        question = "请改写贺卡。原文：送上这份" + (noun or subject) + "，希望它为平常的日子添一点快乐。\n" + identify
    question += (voice + "按场合写给收礼人。只回一版中文正文。"
                 "不用称呼行、署名、解释、字母、数字、品牌、价格和功效。不提其他礼物，不编造共同经历。")
    if history:
        question += "已写过这些，请另换角度、开头和结尾。" + json.dumps(history[-3:],ensure_ascii=False)
    style_prompt = FORMAL_STYLES.get(style, STYLES[style]) if formal else STYLES[style]
    angles = FORMAL_ANGLES.get(style, ANGLES[style]) if formal else ANGLES[style]
    question += style_prompt + angles[(len(history)+attempt) % len(angles)]
    examples = FEW_SHOT.get((formal, style), ())
    if examples:
        pick = len(history) + attempt
        pair = [examples[pick % len(examples)], examples[(pick + 1) % len(examples)]]
        question += "可参考这种克制自然的语气（不要照抄其中的物件）：" + " / ".join(pair)
    if style == "casual" and not formal and history and history[-1].endswith(("?", "？")):
        question += "这次不要提问，用一个新点子收尾，最后使用感叹号。"
    return question, {"gift_id": gift["product_id"], "inquiry_gift": facts,
                      "requested_card_style": style, "preferences": scene}, formal


def generate(state, payload, call, current):
    """Resolve before and after inference. A late veto or session change invalidates a result."""
    pid, style = payload.get("product_id"), payload.get("style")
    if (not isinstance(style, str) or style not in STYLES or not isinstance(pid, str) or not pid
            or set(payload) != {"round_id","style","product_id"}):
        return {"error":"invalid_request"}, 400
    stale = ({"error":"gift_expired"}, 409)
    if not state or payload.get("round_id") != state.round_id:
        return stale
    with state.lock:
        gift = state.cards.get(pid)
        if not gift or not current(gift):
            return stale
        key = pid, style
        if key in state.card_busy:
            return {"error":"already_writing"}, 409
        if call is None:
            return {"error":"offline"}, 503
        scene = {k: state.preferences[k] for k in SCENE if k in state.preferences}
        history = list(state.card_history.get(pid, []))
        state.card_busy.add(key)
    try:
        for attempt in range(2):
            question, context, formal = _request(gift, scene, style, history, attempt)
            reply = call(question, context, user=state.user)
            if not isinstance(reply, dict) or not reply:
                return {"error":"provider_unavailable"}, 503
            line = _validate(reply.get("answer"), gift, formal, history)
            with state.lock:
                if (payload["round_id"] != state.round_id or state.cards.get(pid) != gift
                        or not current(gift)):
                    return stale
                history = list(state.card_history.get(pid, []))
                if line and _fresh(line, history):
                    state.card_history[pid] = (history + [line])[-12:]
                    return {"provider":"dify","round_id":state.round_id,"product_id":pid,
                            "style":style,"message":line}, 200
        return {"error":"no_new_copy"}, 422
    finally:
        with state.lock:
            state.card_busy.discard(key)
