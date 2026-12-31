"""表单与文本限制的共同核验，分别内联到规则和末端节点。"""
import re


_GUARD_NEVER = re.compile(
    r"别(?:再)?(?:推荐|送|选|买)|不(?:要|想要|想送|想买|能吃|能喝|接受|吃|喝|碰|用|送|推荐|需要|喜欢)"
    r"|不饮|忌口?[：:]?|避免|避开|排除|拒绝|禁用|谢绝|已(?:经)?有"
)
_GUARD_DENIED = re.compile(
    r"不需要(?:避开|避免|排除)|(?:不是|不用|无需|不必|并非)(?:不要|避开|避免|不喜欢|不接受)"
    r"|(?:不是对|没有|并非对).{0,8}?(?:过敏|敏感|不耐受)|(?:没有|不|不会|并不)(?:有)?(?:过敏|敏感|不耐受)"
)
_GUARD_ALLERGEN = re.compile(
    r"羽毛(?!球)|鸭毛|鹅毛|羽绒|花生|坚果|核桃|杏仁|腰果|开心果|牛奶|乳制品|乳糖|鸡蛋|蛋白|"
    r"大豆|小麦|海鲜|虾|蟹|麸质|芝麻|黄豆|土壤|花粉|乳胶|羊毛|猫毛|酒精|蜂蜜|芒果|草莓|猕猴桃"
)
_GUARD_FOOD = re.compile(
    r"食品|食物|点心|糕点|茶叶|茶包|咖啡豆|饮品|果干|奶油|牛奶|牛肉|黄油|饼干|曲奇|蛋糕|巧克力|坚果|"
    r"薯片|月饼|零食|小吃|糖果|威化|蜜饯|食用|面包|麦片|蛋黄酥|爆米花|杏仁|海苔|肉松|(?:红茶|绿茶|乌龙茶)(?!轴)|"
    r"\bfood\b|\bsnack\b"
)
_GUARD_ANIMAL = re.compile(
    r"猪肉|羊肉|牛肉|鸡肉|鸭肉|肉类|肉松|肉干|腊肉|猪油|火腿|海鲜|鱼肉|虾仁|乳制品|"
    r"牛奶|羊奶|奶粉|黄油|奶酪|奶油|炼乳|乳清|鸡蛋|蛋黄|蛋白(?!质|粉)|蜂蜜|明胶|蚕丝|羊毛|"
    r"动物制品|真皮|皮草|皮革|丝绸|鸭毛|鹅毛|羽绒|羽毛(?!球)|\b(?:animal_product|meat|milk|dairy|egg|fur|feather|wool|leather|silk)\b"
)
_GUARD_GROUPS = (
    ("相机包|摄影包|相机内胆包|镜头包", r"相机包|摄影包|内胆包|镜头包|镜头袋|相机(?:用)?(?:收纳|双肩|单肩|斜挎|保护|便携)包"),
    ("书签", r"书签|藏页角"), ("磨豆机|研磨机", r"磨豆机|研磨机|磨豆器"),
    ("三脚架|脚架", r"三脚架|脚架"), ("球包|拍包", r"球包|拍包|球袋|羽毛球背包"),
    ("咖啡杯|马克杯", r"咖啡杯|马克杯"), ("咖啡秤|电子秤|手冲秤", r"咖啡秤|电子秤|手冲秤|电子称|咖啡称"),
    ("球拍(?!包)", r"球拍(?!包|袋|套(?!装)|线|架|手胶)"),
    ("耳机", r"耳机(?!套|架|包)|耳塞"), ("护手霜", r"护手霜"),
    ("花生|坚果", r"坚果|花生|核桃|榛子|腰果|杏仁|开心果|巴旦木|松子|夏威夷果"),
    ("茶叶", r"茶叶(?!罐|盒|夹|袋|筒)|茶包|(?:红茶|绿茶|乌龙茶)(?!轴)|花茶|普洱|铁观音"),
    ("肉|肉类", r"肉干|肉松|猪肉|鸡肉|牛肉|羊肉|鸭肉|肉类|腊肉|火腿|肉脯|猪油"),
    ("食品|食物|吃的", _GUARD_FOOD.pattern),
    ("香味|香精|香氛|香薰|香水|avoid_fragrance|no_fragrance|fragrance_free", r"香薰|香氛|香精|香水|香味|香囊|精油|香膏|香熏|香包"),
)


def _guard_text(value):
    if isinstance(value, (tuple, list)):
        value = "，".join(t.strip() for t in value if isinstance(t, str))
    return value.strip().lower() if isinstance(value, str) else ""


def constraints(intent):
    raw = "，".join(_guard_text(intent.get(k)) for k in (
        "free_text", "relation_custom", "relation_label", "occasion_custom", "occasion_label"))
    raw = _GUARD_DENIED.sub("", re.sub(r"\s+", "", raw))
    hard = _guard_text(intent.get("hard_preferences"))
    avoid = _guard_text(intent.get("avoid_custom"))
    denied = [hard, avoid]
    allergens = set(filter(None, re.split(r"[,，;；、\n]+", _guard_text(intent.get("allergens_to_avoid")))))
    for part in re.split(r"[，。；！？,;!?\n]|但是?|然而|可是|(?<!不)喜欢|(?<!不)想要", raw):
        negative = _GUARD_NEVER.search(part)
        if negative and not re.search(r"(?:不要|不想要|不喜欢|不接受)(?:没有|不带|不含|无)(?:任何)?(?:香味|香精|香氛|香|味)", part):
            denied.append(part[negative.end():])
        if re.search(r"(?:不带|不含|没有)(?:任何)?(?:香味|香精|香氛)|无香(?:型|味|的)?", part) and not re.search(
                r"(?:不要|不想要|不喜欢|不接受)(?:没有|不带|不含|无)", part):
            denied.append("香味")
        if re.search(r"(?:过敏|敏感|不耐受)", part):
            allergens.update(_GUARD_ALLERGEN.findall(part))
            # 明确写出的非常见材料也要复核。
            target = re.search(r"对([^对，]{1,12}?)(?:比较|有点|很|特别|容易|有|严重)?(?:过敏|敏感|不耐受)", part)
            if target:
                allergens.update(s for s in re.split("[、和及或]", target[1]) if s)
    for text in (hard, avoid):
        if re.search(r"过敏|敏感|不耐受", text):
            allergens.update(_GUARD_ALLERGEN.findall(text))
    denied = "，".join(denied)
    if re.search("花生|坚果|no_nuts|nut_free|avoid_nuts", denied):
        allergens.add("坚果" if "花生" not in denied else "花生")
    if allergens.intersection({"牛奶", "乳糖", "乳制品"}):
        allergens.update(("牛奶", "乳制品", "奶粉", "乳清", "黄油", "奶油", "奶酪", "芝士", "酸奶", "炼乳"))
    child = intent.get("recipient_relation") in ("child", "kid", "children") or bool(
        re.search(r"小学生|初中生|未成年|小朋友|孩子|儿童|幼儿|宝宝|婴儿|小孩|小男孩|小女孩|(?<!\d)(?:[0-9]|1[0-7])周?岁", raw))
    return {
        "child": child, "allergens": allergens, "denied": denied,
        "groups": [b for a, b in _GUARD_GROUPS if re.search(a, denied)],
        "animal": bool(re.search("no_animal_products|vegan|动物制品|动物性成分|纯素", denied)),
        "alcohol": child or bool(re.search("no_alcohol|avoid_alcohol|non_alcoholic|酒", denied)),
        "cash": bool(re.search(r"(?:只要|只想送|只送|就要|仅送|只发)(?:个|一个)?红包", raw)),
    }


def _guard_flags(item):
    raw = item.get("taboo_flags")
    if isinstance(raw, list):
        return {str(x).strip().lower() for x in raw if str(x).strip()}
    if isinstance(raw, str) and raw.strip():
        return {x.strip().lower() for x in re.split(r"[|/,，,\s]+", raw) if x.strip()}
    return set()


def veto(item, policy):
    subject = " ".join(_guard_text(item.get(k)) for k in ("name", "title", "category", "materials", "tags", "taboo_flags"))
    flags = _guard_flags(item)
    structured = isinstance(item.get("is_food"), bool) and ("taboo_flags" in item)
    if policy["cash"]:
        return "只需要红包建议，不参与实物选品"
    if policy["child"] and re.search(r"成人版|成人用品|内衣|内裤|文胸|胸罩|情趣|香烟|电子烟|烟草|打火机|限18岁", subject):
        return "商品不适用于儿童场景"
    if policy["alcohol"]:
        if "alcohol" in flags:
            return "酒类与收礼对象或限制不符"
        if not structured and re.search(
            r"白酒|啤酒|红酒|葡萄酒|威士忌|香槟酒|烈酒|果酒|黄酒|米酒|酒类|\b(?:wine|beer|liquor|alcohol)\b",
            re.sub(r"(?:无酒精|无醇|零酒精)(?:啤酒|红酒|葡萄酒)?", "", subject),
        ):
            return "酒类与收礼对象或限制不符"
    if policy["animal"] and ("animal_product" in flags or _GUARD_ANIMAL.search(subject)):
        return "用户拒绝动物制品"
    if re.search("咖啡豆|豆子", policy["denied"]) and "咖啡豆" in subject and (
            "赠咖啡豆" in subject or not re.search("研磨机|磨豆机|磨粉机|磨豆器|豆罐|密封罐|电子秤|咖啡秤|滤杯|手冲壶|量勺", subject)):
        return "用户明确避开咖啡豆"
    for pattern in policy["groups"]:
        if re.search(pattern, re.sub(r"(?:不含|无|未添加)(?:香味|香精|香氛)", "", subject)):
            return "商品或材料与避开项冲突"
    allergens = policy["allergens"]
    if allergens:
        terms = subject + " " + " ".join(_guard_text(item.get(k)) for k in (
            "description", "ingredient_list", "allergen_statement", "allergens"))
        # 运动名称不能说明材质，球包、球拍和比赛用球分开判断。
        safe_name = re.sub(r"羽毛球", "", terms)
        if any(term in safe_name for term in allergens):
            return "商品或材料命中过敏限制"
        if allergens.intersection({"羽毛", "鸭毛", "鹅毛"}) and (
                re.search(r"鸭毛|鹅毛|羽毛(?!球)|天然毛", terms)
                or (re.search(r"羽毛球|训练球|比赛用球", subject)
                    and not re.search(r"球包|拍包|球拍|球鞋|球服|手胶|蒸球器|球网|背包", subject))):
            return "球体材料需确认"
        if _GUARD_FOOD.search(subject) and not (item.get("ingredient_list") and item.get("allergen_statement")):
            return "缺少可核实的配料及过敏原说明"
    return ""
