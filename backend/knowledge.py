"""Local gift knowledge. Eligibility is checked before these relevance scores."""
import re


_DECLINED = re.compile(
    r"(?:不想再?(?:制作|手作|手工|做|买|送|要)|不要|不送|不做|别做|别送|别推荐|不用|不需要|无需|"
    r"不喜欢|不考虑|不吃|不在乎|不接受|讨厌|避免|避开|排除|拒绝|不是)"
    r"[^，。,；;！？!?\n]{0,64}?(?=但是|不过|改为|改送|想要|想送|想做|喜欢|[，。,；;！？!?\n]|$)"
)


def affirmative(text):
    return _DECLINED.sub(" ", str(text or ""))


def declined_diy(payload):
    """Respect an excluded design even when its alias is absent from the title."""
    exclusions = _DECLINED.findall(str(payload.get("free_text") or ""))
    exclusions.append(str(payload.get("avoid_custom") or ""))
    return " ".join(exclusions)


def wants_customs(payload):
    if "local_customs" in payload:
        return payload.get("local_customs") is True
    # Legacy callers without a checkbox can still make an explicit request.
    return bool(re.search(r"(?:参考|了解|考虑|想知道|遵循|尊重|看看|问问|注意|按|按照)"
                          r".{0,8}(?:习俗|风俗|礼俗|当地讲究)", affirmative(payload.get("free_text"))))


# Only these scopes occur in regional_variation_100.csv. A province is insufficient
# when the record is tied to a city, minority, festival or religious context.
_REGIONS = (
    ("清真/宗教饮食", ("清真", "回族", "穆斯林", "halal"), "清真|回族|halal|穆斯林"),
    ("潮汕地区", ("潮汕", "潮州", "汕头", "揭阳"), ""),
    ("客家地区", ("客家", "梅州", "河源", "东源", "赣南"), ""),
    ("广府/珠三角", ("广府", "广州", "深圳", "佛山", "东莞", "珠海", "中山", "广东"), ""),
    ("闽南地区", ("闽南", "厦门", "泉州", "漳州"), ""),
    ("闽东/福州", ("福州", "闽东", "福建"), ""),
    ("江浙沪", ("江浙沪", "上海", "南京", "苏州", "杭州", "宁波", "无锡", "常州", "绍兴", "温州", "江苏", "浙江"), ""),
    ("京津地区", ("京津", "北京", "天津"), ""),
    ("山东/齐鲁", ("山东", "齐鲁", "济南", "青岛", "烟台"), ""),
    ("东北地区", ("东北", "辽宁", "吉林", "黑龙江", "沈阳", "大连", "长春", "哈尔滨"), ""),
    ("川渝地区", ("川渝", "四川", "成都", "重庆"), ""),
    ("湘赣鄂", ("湖南", "长沙", "江西", "南昌", "湖北", "武汉"), ""),
    ("中原/河南", ("河南", "郑州", "洛阳", "长葛", "中原"), ""),
    ("西北/陕晋", ("陕西", "西安", "山西", "太原", "西北"), ""),
    ("新疆/甘宁青", ("新疆", "乌鲁木齐", "喀什", "宁夏", "银川", "甘肃", "兰州", "青海", "西宁"), ""),
    ("云贵桂/西南多民族", ("云南", "昆明", "大理", "丽江", "西双版纳", "贵州", "贵阳", "广西", "南宁", "桂林"), ""),
    ("西藏/高原地区", ("西藏", "拉萨", "日喀则", "林芝", "青藏"), ""),
    ("内蒙古/草原地区", ("内蒙古", "内蒙", "呼和浩特", "包头", "鄂尔多斯", "赤峰", "锡林浩特"), ""),
    ("海南/琼岛地区", ("海南", "海口", "三亚"), ""),
    ("徽皖/安徽地区", ("安徽", "合肥", "黄山", "芜湖", "安庆"), ""),
    ("燕赵/河北地区", ("河北", "石家庄", "保定", "唐山", "邯郸", "廊坊"), ""),
    ("港澳台地区", ("香港", "澳门", "台湾", "港澳", "港台", "港澳台"), ""),
)
_HINTS = ("潮汕","广府","广州","深圳","潮州","汕头","揭阳","佛山","东莞","珠海","中山",
          "厦门","泉州","漳州","福州","梅州","河源","东源","南京","苏州","杭州","宁波","无锡","绍兴","郑州","洛阳","长葛",
          "成都","重庆","长沙","南昌","武汉","济南","青岛","沈阳","大连","长春","哈尔滨","贵阳","昆明","大理","丽江","南宁","桂林",
          "拉萨","日喀则","林芝","乌鲁木齐","喀什","银川","兰州","西宁","呼和浩特","包头","鄂尔多斯","赤峰","海口","三亚",
          "合肥","黄山","芜湖","石家庄","保定","唐山","邯郸","西安","太原",
          "北京","天津","浙江","四川","湖南","湖北","山东","山西","广西","云南","西藏","内蒙古","内蒙","海南","河北",
          "江西","安徽","东北","香港","澳门","台湾","福建","广东","贵州","河南","江苏","陕西","上海","甘肃","宁夏","青海","新疆")
_NON_GEO = {"清真", "回族", "穆斯林", "halal"}
REGION_HINTS = tuple(dict.fromkeys(tuple(h for _, names, _ in _REGIONS for h in names) + _HINTS))
_SPECIFIC = {"北京", "上海", "天津", "香港", "澳门"} | set(REGION_HINTS) - set(_HINTS[_HINTS.index("北京"):]) - _NON_GEO


def region_in_text(text):
    # Prefer an explicit locality over its enclosing province, including
    # the case where that locality has no entry. Never substitute a neighbour.
    present = [hint for hint in REGION_HINTS if hint in text]
    geo_present = [hint for hint in present if hint not in _NON_GEO]
    pool = geo_present or present
    places = [hint for hint in pool if hint in _SPECIFIC]
    if len(places or pool) > 1:
        return "、".join(places or pool)
    return next(iter(places or pool), "")


def regional_notes(query, records):
    if not wants_customs(query):
        return []
    raw_region = str(query.get("recipient_region") or "").strip()
    if not raw_region:
        raw_region = region_in_text(str(query.get("free_text") or ""))
    if not raw_region:
        return []
    region = region_in_text(raw_region) or raw_region
    region_parts = [p for p in region.split("、") if p]
    text = affirmative(" ".join(str(query.get(k) or "") for k in
                               ("recipient_region","occasion_custom","occasion_label","free_text")))
    topics = [key for key, pattern in (
        ("packaging_color", "包装|颜色|配色|色彩|包纸"),
        ("gift_quantity", "数量|几个|双数|单数|几份|成双"),
        ("dietary_rule", "清真|回族|穆斯林|素食|宗教|halal"),
        ("festival_food", "节令食品|年货|月饼|粽子|元宵|节日食品"),
        ("food_label", "配料|保质期|标签|成分"),
    ) if re.search(pattern, text, flags=re.I)]
    scopes = {next((s for s, names, requirement in _REGIONS if part in names and
                     (not requirement or re.search(requirement, text, flags=re.I))), "")
              for part in region_parts}
    # Do not give one region's customs as advice for multiple different places.
    scope = next(iter(scopes)) if len(scopes) == 1 else ""
    if not topics:
        topics = ["family_preference"]
    picked = []
    seen_ids = set()
    if re.search(r"清真|回族|halal|穆斯林", text, flags=re.I) and scope != "清真/宗教饮食":
        halal_row = next((r for r in records if r.get("region_scope") == "清真/宗教饮食"), None)
        if halal_row and halal_row["entry_id"] not in seen_ids:
            seen_ids.add(halal_row["entry_id"])
            picked.append(dict(region="清真/宗教饮食", topic=halal_row.get("subtopic") or "dietary_rule",
                               note=halal_row["variation_statement"].split("：", 1)[-1],
                               action=halal_row.get("recommended_action", "ask_preference"),
                               source_url=halal_row.get("source_url", "").strip(),
                               entry_id=halal_row["entry_id"]))
    for topic in topics[:3]:
        row = next((r for r in records if r.get("region_scope") == scope and
                    r.get("subtopic") == topic and scope), None)
        if not row and scope:
            row = next((r for r in records if r.get("region_scope") == scope and
                        r.get("subtopic") == "family_preference"), None) or next(
                (r for r in records if r.get("region_scope") == scope), None)
        if row and row["entry_id"] not in seen_ids:
            seen_ids.add(row["entry_id"])
            picked.append(dict(region=scope, topic=row.get("subtopic") or topic,
                               note=row["variation_statement"].split("：", 1)[-1],
                               action=row.get("recommended_action", "ask_preference"),
                               source_url=row.get("source_url", "").strip(),
                               entry_id=row["entry_id"]))
    if picked:
        return picked
    note = "现有资料无法确认这份礼物在当地的具体讲究，建议先问收礼人或家人。"
    if "packaging_color" in topics:
        note = "没有核实到适用的当地包装颜色规定。可以选对方喜欢的颜色，正式场合先问主办方。"
    elif "gift_quantity" in topics:
        note = "没有查到适用的当地数量要求，先问家里是否在意单双数。"
    return [dict(region=region, topic="no_specific_match", note=note,
                 action="ask_preference", source_url="", entry_id="")]


DIY_ALIASES = {
    "diy-001": ("曲奇", "饼干", "烘焙", "烘培", "甜点", "甜品"),
    "diy-002": ("果酱", "果泥", "水果酱"),
    "diy-003": ("茶包", "花茶", "茶叶", "喝茶", "茶艺", "袋泡茶"),
    "diy-004": ("端午香囊", "艾草", "香囊"),
    "diy-005": ("布艺", "挂饰", "香囊", "香包"),
    "diy-006": ("手写信", "卡片盒", "贺卡", "回忆卡", "写信", "纪念意义"),
    "diy-007": ("干花", "相框", "压花", "花艺"),
    "diy-008": ("微景观", "绿植", "植物", "园艺", "盆栽", "苔藓"),
    "diy-009": ("手工皂", "香皂", "皂基", "肥皂"),
    "diy-010": ("香薰", "香氛", "蜡片"),
    "diy-011": ("手绘", "帆布袋", "绘画", "画画", "画笔", "涂鸦"),
    "diy-012": ("杯垫", "收纳篮", "编织", "收纳"),
    "diy-013": ("照片书", "相册", "影集", "相簿", "摄影", "拍照", "拍立得", "照片", "纪念意义"),
    "diy-014": ("祝福礼盒", "主题礼盒", "组合礼盒"),
    "diy-015": ('书签', '纸编', '阅读', '看书', '读书', '书迷', '纸艺'),
    "diy-016": ('咖啡记录', '风味记录', '手冲', '折册', '咖啡爱好者', '咖啡笔记'),
    "diy-017": ('羽毛球', '约球小册', '约球', '球友', '球搭子'),
    "diy-018": ('摄影散步', '摄影任务', '拍照任务', '任务口袋书', '扫街'),
    "diy-019": ('毕业纪念', '纪念册', '校园路线', '手风琴书', '手风琴纪念册', '毕业路线'),
}


def diy_match(item, text):
    if not text:
        return 0
    if item["name"] in text:
        return 120
    if item['id']=='diy-018' and re.search('摄影散步|扫街|摄影任务|拍照任务',text):
        return 110
    terms = list(DIY_ALIASES.get(item["id"], ()))
    for kw in (item.get("keywords") or ()):
        if isinstance(kw, str) and len(kw.strip()) >= 2:
            terms.append(kw.strip())
    cat = str(item.get("category") or "").strip()
    if len(cat) >= 2:
        terms.append(cat)
        if cat.endswith("手作") and len(cat) >= 4:
            terms.append(cat[:-2])
    return max((60 + len(t) + 12 * int(t in item["name"]) for t in terms
                if t in text), default=0)


# These are editorial affinities for the existing designs, not hard
# cultural rules. No default object is proposed for a funeral without a brief.
_SCENE_AFFINITIES = {
    "dragon_boat": ("diy-004", "diy-005"),
    "chinese_new_year": ("diy-014", "diy-003", "diy-001"),
    "mid_autumn": ("diy-003", "diy-014"),
    "lantern_festival": ("diy-011", "diy-014"),
    "teacher_day": ("diy-006", "diy-011", "diy-012"),
    "wedding": ("diy-013", "diy-007", "diy-012"),
    "engagement": ("diy-013", "diy-007"),
    "valentine": ("diy-007", "diy-013", "diy-006"),
    "graduation": ("diy-013", "diy-006", "diy-011"),
    "housewarming": ("diy-012", "diy-008"),
    "new_job": ("diy-008", "diy-012", "diy-011"),
    "apology": ("diy-006",),
    "qingming": ("diy-006", "diy-013"),
    "hospital_visit": ("diy-006", "diy-011", "diy-012"),
    "get_well": ("diy-006", "diy-011", "diy-012"),
}


def diy_priority(item, preference, keys, request):
    """Return None for unsupported situations; a stable score otherwise."""
    pid = item["id"]
    strength = diy_match(item, preference)
    if "condolence" in keys and not (strength and pid in {"diy-006","diy-007","diy-013"}):
        return None
    if {"hospital_visit", "get_well"}.intersection(keys) and set(item["tags"]).intersection(
            {"food", "tea", "fragrance", "plant", "flower"}):
        return None
    score = strength
    if pid == "diy-004" and "dragon_boat" not in keys and "艾草" not in preference:
        # Keep it available in the complete list without presenting a festival
        # theme as the default for unrelated occasions.
        score -= 40
    for key in keys:
        order = _SCENE_AFFINITIES.get(key, ())
        if pid in order:
            score += 18 - 4 * order.index(pid)
    if set(keys).intersection(item.get("occasions", [])) or request.get("occasion") in item.get("occasions", []):
        score += 16
    if request.get("recipient_relation") in item.get("relations", []):
        score += 5
    return score
