"""Small offline writing helpers. Do not infer price, inventory or personal history."""
import re
from backend import kb_retriever

# Match the question before the active card. Specific accessories precede hobbies.
_WRAPPING = (
    (r"球包|球拍包|羽拍包|羽毛球背包",
     "球包可以直接当礼袋。把肩带收进包里，在提手上系一条布带，再把手写卡片露出一角。"),
    (r"蒸球器",
     "蒸球器保留原盒和使用说明，固定好配件，再用纸袋和小卡片一起装好。"),
    (r"护腕|球袜|运动袜|运动毛巾|手胶|握把带|吸汗带|球线|拍线",
     "保留原包装和规格标签，用薄纸包成扁平小包，纸带下夹一张写着下次约球时间的小卡。"),
    (r"球鞋|运动鞋|羽毛球鞋",
     "保留鞋盒和换码凭证，外面包一层素色纸。把约球卡夹在缎带下，拆开前就能读到。"),
    (r"羽毛球拍套|球拍套|拍套",
     "把拍套平放进长纸袋，保留尺寸标签。用布带收口，夹上一张小卡片。"),
    (r"球服|球衣|速干短袖",
     "把球服沿接缝叠好，用薄纸包一层再放进扁礼盒。保留吊牌和换码凭证，方便对方试穿。"),
    (r"羽毛球拍|羽拍",
     "球拍先放进拍套，手柄处系一条宽缎带。把小卡片挂在缎带上，别把胶带贴在拍框上。"),
    (r"羽毛球|球筒",
     "如果送的是一筒羽毛球，保留原球筒，在筒身围一圈彩纸，再用棉绳系上手写小卡。"
     "卡片可以写一句「挑个好日子，痛快打一场吧！」"),
    (r"咖啡秤|手冲秤|电子秤",
     "咖啡秤保留原盒，盒外用牛皮纸包好，绑一张手写冲煮记录卡。留几行空白，给对方记下喜欢的粉量和水量。"),
    (r"滤杯|分享壶|手冲壶|细口壶|手冲咖啡壶",
     "滤杯和壶这类器具保留原盒与缓冲衬垫。盒外系一圈棉线，穿上一张手写的咖啡邀请卡。"),
    (r"咖啡豆|咖啡粉|挂耳咖啡",
     "咖啡保留原来的密封包装和日期标签，用纸袋装好。夹一张小卡，写下想约对方喝咖啡的时间。"),
    (r"手冲|咖啡|滤杯|分享壶",
     "保留器具的原包装，把容易磕碰的部件分开固定。外面用素色纸和棉绳收口，再夹一张手写冲煮卡。"),
    (r"相机包|摄影包",
     "用薄纸轻轻撑起相机包，外面套一个布袋。把一张空白明信片放进侧袋，留给对方记录下一次出发。"),
    (r"相机背带|相机肩带|相机腕带|摄影背带",
     "把背带顺着原来的弯折轻轻盘好，扣件和织带之间隔一层纸。连同接口说明放进盒子，附上拍照邀约。"),
    (r"画笔|水彩笔|水彩颜料|水彩纸|调色盘|画册",
     "保留画材原包装，平放进硬纸盒。用一张自己画的小色卡做封签，背面写上祝福。"),
    (r"书签|手账|笔记本(?!电脑)|读书笔记|书籍|读物",
     "用素色纸折一条可抽取的书腰，正面手写一行想送给对方的话。用纸套收口，别把胶带粘在封面上。"),
    (r"相机|摄影|镜头|三脚架",
     "保留器材原盒和退换凭证，盒外加一道纸腰封。可以夹一张风景明信片，背面写上祝福。"),
    (r"曲奇|饼干",
     "曲奇先装进食品用密封袋，再放进大小合适的硬盒。附上配料、可能的过敏原和制作日期，彩带只系在外盒上。"),
    (r"演出|演唱会|门票",
     "可以做一张手写邀请卡，放进信封。注明时间和地点待确认，别把入场码或个人信息印在卡片上。"),
    (r"茶叶|茶礼|龙井|普洱|白茶|铁观音|乌龙茶|茶具|盖碗|茶杯",
     "茶礼和茶具保留原礼盒与内衬缓冲，装进挺括的素色手提袋即可。别用有浓香味的香卡或干花同装，免得串味，手写卡片夹在提袋内侧。"),
    (r"保温杯|马克杯|水杯|养生壶|玻璃杯|随行杯",
     "保留杯具原盒和防震泡沫，外面套一层素色包装纸或布袋。如果是玻璃或陶瓷材质，递送前摇一下确认不晃动，手写卡系在提手上。"),
    (r"香薰|蜡烛|扩香|护手霜|护肤|香水|身体乳|沐浴",
     "香薰与护肤品尽量保留原品牌礼盒和封口贴，防漏又显体面。外面加一条窄缎带或腰封，把小卡夹在缎带下，别额外喷洒其他香水。"),
    (r"围巾|丝巾|披肩|羊绒|手套|帽子",
     "把织物按折痕轻叠平整，用半透明拷贝纸包一层再放进扁礼盒，既防勾丝又有拆礼的层次感；贺卡放在拷贝纸最上面。"),
    (r"键盘|鼠标|耳机|音响|音箱|充电宝|支架|数码",
     "数码配件保留原塑封盒与保修凭证，外面用硬挺的素色纸袋装好即可。无需过度缠绕装饰纸，把小卡塞进纸袋提绳处更利落。"),
    (r"筋膜枪|按摩仪|护颈|眼部按摩|艾灸|足浴|养生",
     "按摩养生类保留原礼盒、说明书和售后卡，方便对方后续质保。用稳重色系的礼袋提装，卡片正面写句关心的话就很得体。"),
    (r"永生花|鲜花|花瓶|摆件|香插|工艺品",
     "花器与摆件优先使用原防震盒，在盒外系一条素色布带并附上小卡片；如果配鲜花，记得底部加蓄水棉并立放手提。"),
    (r"糕点|点心|巧克力|坚果|零食|甜品|月饼|糖果",
     "食品礼盒保留密封原包装与生产日期标签，注意避免挤压和高温直晒。在外盒腰封下夹一张小卡，提醒赏味期会更贴心。"),
)


_FORMAL_REL = re.compile(
    r"老师|导师|教授|长辈|上级|领导|老板|主管|总监|经理|院长|主任|"
    r"父母|爸妈|父亲|母亲|爸爸|妈妈|爷爷|奶奶|外公|外婆|姥爷|姥姥|"
    r"teacher|elder|manager|mentor|professor|boss|parent|grandparent",
    re.I,
)


def wrapping_advice(question, context):
    if not re.search(r"包装|怎么包|如何包|怎么打包", question):
        return None
    if re.search(r"过敏|忌讳|禁忌|习俗|风俗|保质|保存|保鲜|拆包装|包装上|原包装吗|含有", question):
        return None
    inquiry = context.get("inquiry_gift")
    subjects = [question]
    active_gift = None
    if isinstance(inquiry, dict) and (not context.get("gift_id") or context["gift_id"] == inquiry.get("product_id")):
        active_gift = inquiry
        subjects.append(" ".join(str(inquiry.get(k) or "") for k in ("title", "display_title", "category")))
    for subject in subjects:
        for pattern, advice in _WRAPPING:
            if re.search(pattern, subject):
                return advice
    extra = ""
    if active_gift:
        note = str(active_gift.get("check_note") or active_gift.get("specifications") or "").strip()
        if note:
            extra = f" 另外打包前建议对照商品页核对一下：{note[:40]}。"
    return "保留礼物的原包装，外面包一层素色纸，用收礼人喜欢的颜色做一条腰封。把手写小卡夹在腰封下，拆开前就能看到祝福。" + extra


def card_style_advice(question, context):
    """Offline guidance for choosing a greeting card tone/style."""
    if not re.search(r"贺卡|卡片|祝福语", question):
        return None
    if not re.search(r"风格|语气|怎么写|写什么|配什么|哪一种|选哪个", question):
        return None
    if re.search(r"润色|改写|改一改|修改|优化", question):
        return None
    prefs = context.get("preferences") if isinstance(context.get("preferences"), dict) else {}
    rel_text = " ".join(str(prefs.get(k) or "") for k in ("relation_label", "recipient_relation", "relation_custom"))
    formal = bool(_FORMAL_REL.search(question + " " + rel_text))
    inquiry = context.get("inquiry_gift") if isinstance(context.get("inquiry_gift"), dict) else None
    title = str(inquiry.get("display_title") or inquiry.get("title") or "").strip() if inquiry else ""
    prefix = f"送「{title[:18]}」时，" if title else ""
    if formal:
        return (
            f"{prefix}给师长、长辈或上级写贺卡，优先选「贴合礼物」或「温暖」两档，落落大方、称呼用「您」更得体。"
            "正文点出这件小物的使用场景，再补一句感谢与祝愿即可，避免过度俏皮或拟人卖萌。点底栏「直接写贺卡」就能直接生成并微调。"
        )
    return (
        f"{prefix}贺卡可以在「贴合礼物」（利落点题，约 20 字）、「温暖」（日常画面 + 关心，约 40 字）和「轻松」（俏皮口语，适合熟人朋友）三档里选。"
        "拿不准时先选「贴合礼物」最不容易出错；点底栏「直接写贺卡」即可一键切换试看。"
    )


def suitability_advice(question, context):
    """Offline etiquette & risk check for a bound gift."""
    if not re.search(r"合适吗|适合吗|得体吗|雷区|踩雷|注意什么|要注意|妥不妥|行不行", question):
        return None
    if re.search(r"包装|怎么包|过敏原|保质期|做法|步骤|材料", question):
        return None
    inquiry = context.get("inquiry_gift")
    if not isinstance(inquiry, dict):
        return None
    title = str(inquiry.get("display_title") or inquiry.get("title") or "").strip()
    if not title:
        return None
    prefs = context.get("preferences") if isinstance(context.get("preferences"), dict) else {}
    rel_label = str(prefs.get("relation_label") or "").strip()
    rel_text = " ".join(str(prefs.get(k) or "") for k in ("relation_label", "recipient_relation", "relation_custom"))
    formal = bool(_FORMAL_REL.search(question + " " + rel_text))
    parts = [f"「{title[:22]}」整体作为{rel_label or '日常'}礼物是稳妥的选择。"]
    reason = str(inquiry.get("reason") or inquiry.get("catalog_reason") or "").strip()
    if reason:
        parts.append(reason.rstrip("。") + "。")
    check = str(inquiry.get("check_note") or inquiry.get("watch_out") or "").strip()
    if check:
        parts.append("买前重点留意：" + check.rstrip("。") + "。")
    kb_hits = kb_retriever.retrieve_advisor_cards(question, context, max_chars=400)
    buyer = kb_hits.get("buyer_card")
    if isinstance(buyer, dict):
        pitfalls = str(buyer.get("pitfalls") or "").strip()
        ask = str(buyer.get("ask") or "").strip()
        if pitfalls and pitfalls[:10] not in check:
            parts.append("同类常见避坑：" + pitfalls.rstrip("。") + "。")
        if ask:
            parts.append("买前可顺手确认：" + ask.rstrip("。") + "。")
    taboos = kb_hits.get("taboo_cards") or []
    if taboos:
        top_t = taboos[0]
        t_label = top_t.get("subtitle") or top_t.get("scope") or "送礼安全"
        t_body = str(top_t.get("body") or "").strip()
        if t_body:
            parts.append(f"特别提醒（{t_label}）：{t_body.rstrip('。')}。")
    if formal:
        parts.append("送给师长、长辈或上级时，建议保留完整原包装、撕掉价格标签，并附一张语气克制的手写小卡。")
    else:
        parts.append("送出前记得撕掉价签，留好换货或电子凭证会更省心。")
    return "".join(parts)


def polish_letter(question):
    """Copyedit a supplied draft without mistaking the UI's quoted product for the draft."""
    if not re.search(r"贺卡|祝福语|卡片文案", question) or not re.search(r"润色|改写|改一改|修改|优化", question):
        return None
    draft = re.search(r"(?:原文|正文|原句)\s*(?:是|为)?\s*[:：]?\s*(.*)$", question, re.S)
    if not draft:
        draft = re.search(r"(?:贺卡|祝福语|文案)[^：:。！？\n]{0,12}[:：]\s*(.*)$", question, re.S)
    body = draft.group(1).strip() if draft else ""
    for start, end in (("「", "」"), ("“", "”"), ('"', '"')):
        if body.startswith(start) and body.endswith(end):
            body = body[1:-1].strip()
            break
    if not body or not re.search(r"\w", body):
        return "把想润色的贺卡原文发给我吧，例如「润色贺卡：毕业快乐，愿你一路顺风！」"
    original = body
    body = re.sub(r"[ \t]+", " ", body)
    body = re.sub(r"[！!]+", "！", body)
    body = re.sub(r"^((?:祝[你您]?)?(?:生日|毕业|节日|新年|纪念日)快乐)[，,。]\s*", r"\1！", body)
    body = re.sub(r"^祝([你您])生日快乐！$", r"生日快乐！愿\1在新的一岁，常有时间做喜欢的事。", body)
    body = re.sub(r"^生日快乐[！。]?$", "生日快乐！愿新的一岁，常有让你笑起来的小事。", body)
    body = re.sub(r"^毕业快乐[！。]?$", "毕业快乐！祝下一程走得自在，也走得尽兴。", body)
    body = body.replace("希望你可以", "愿你").replace("希望您可以", "愿您")
    body = re.sub(r"有空再约", "等有空了，再约", body)
    body = body.replace("常有闲暇慢慢", "常有空闲，能慢慢").replace("多拍几张自己喜欢的照片", "多拍些让自己心动的照片")
    if not body.endswith(("。", ".", "！", "？", "?", "…", "」", "”")):
        body = body.rstrip("，,") + "。"
    if not re.search(r"[。！？?]\s*\S", body):
        # Prefer the writer's own clauses to inventing extra details.
        revised = re.sub(r"[，,]\s*(?=愿|祝|希望|谢谢|感谢|新的一岁)", "。", body, count=1)
        if revised != body:
            body = revised
        elif re.search(r"场合是[^，。]*生日", question) and "生日" not in body:
            body = "生日快乐！" + body
        elif re.search(r"场合是[^，。]*毕业", question) and "毕业" not in body:
            body = "毕业快乐！" + body
    if body == original:
        # A polished greeting from the UI may already have two sentences.
        # Keep its message but give the writer a different cadence.
        body = re.sub(r"^(生日|节日|毕业|新年|纪念日)快乐[！。](.+)$", r"\2\1快乐！", body)
        if body == original:
            body = re.sub(r"^(.+[。！])(生日|节日|毕业|新年|纪念日)快乐[！。]$", r"\2快乐！\1", body)
    if body == original:
        return body + "\n（当前为离线模式，这句本身已较通顺；如需更换文风或深度改写，请切换联网顾问继续润色。）"
    return body

