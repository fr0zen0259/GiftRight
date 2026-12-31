"""GiftRight v4: conservative, offline catalog metadata and query policy."""
import json
import os
from pathlib import Path
import re
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache

_FEEDBACK_FILE = Path(__file__).resolve().parent / "data" / "real_catalog" / "quality_feedback.json"


@lru_cache(maxsize=4)
def _read_feedback(path, mtime_ns, size):
    # Return both tables together. Readers never see a partially updated pair.
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        return {}, {}
    return tuple(raw.get(key) if isinstance(raw.get(key), dict) else {}
                 for key in ("adjustments", "scene_adjustments"))


def _feedback_snapshot():
    try:
        path = _FEEDBACK_FILE
        st = path.stat()
        return _read_feedback(path, st.st_mtime_ns, st.st_size)
    except (OSError, ValueError):
        return {}, {}


def _quality_feedback_delta(product_id, occasion="", relation="", *, snapshot=None):
    if not product_id:
        return 0
    adjustments, scenes = _feedback_snapshot() if snapshot is None else snapshot
    pid = str(product_id)
    occ = str(occasion or "").strip()
    rel = str(relation or "").strip()
    delta = 0
    if occ and rel:
        sitem = scenes.get(f"{occ}|{rel}|{pid}")
        if isinstance(sitem, dict) and isinstance(sitem.get("delta"), (int, float)):
            delta = max(0, min(2, int(sitem["delta"])))
    if delta == 0:
        item = adjustments.get(pid)
        if isinstance(item, dict) and isinstance(item.get("delta"), (int, float)):
            delta = max(-1, min(2, int(item["delta"])))
    try:
        from backend import feedback as _fb
        live_pen = _fb.live_penalty_delta(pid)
        if live_pen < 0:
            delta = min(delta, live_pen)
    except Exception:
        pass
    return delta

CN = timezone(timedelta(hours=8))
VERSION = 4
# Recheck intervals are maintenance policy, not promises of stock or price validity.
WINDOWS = {"数码": (21, 120), "食品": (14, 75), "通用": (30, 150), "时令": (7, 45)}


def today():
    return datetime.now(CN).date()


@lru_cache(maxsize=4096)
def day(value):
    if value:
        try:
            return datetime.strptime(value[:10], "%Y-%m-%d").date()
        except (TypeError, ValueError):
            pass
    return None


def pricing(row, now=None, *, for_ranking=False):
    """Do not refresh a price by rebuilding or loading a file."""
    if row.get("price_conflict"):
        return "blocked"
    now = now or today()
    if str(row.get("status", "")).casefold() in {"inactive", "expired", "deleted", "offline", "discontinued", "下架"} or str(row.get("availability","")).lower() in {"out_of_stock","unavailable","sold_out","缺货","下架"}:
        return "blocked"
    end = day(row.get("valid_until", ""))
    if row.get("valid_until") and (not end or now > end):
        return "expired"
    base = day(row.get("price_date") or row.get("observed_at") or row.get("index_as_of") or "")
    if not base:
        # A missing date is never silently renewed on rebuild.
        return "undated"
    age = (now - base).days
    check, limit = WINDOWS.get(row.get("cycle"), WINDOWS["通用"])
    if age < 0:
        return "review"
    if age > limit:
        return "review" if os.getenv("GIFTRIGHT_LOCAL_ONLY", "").strip() == "1" else "expired"
    if age > check or row.get("conditional_price") or (row.get("lookup_pending") and not for_ranking):
        return "review"
    return "indexed" if row.get("index_as_of") and not row.get("price_date") else "reference"


def evidence(row, now=None):
    kind = pricing(row, now)
    stamp = str(row.get("price_date") or row.get("observed_at") or "")[:10]
    if stamp:
        label = stamp + " 记录"
    elif row.get("retrieved_on"):
        label = row["retrieved_on"] + " 检索 · 报价日期未知"
    else:
        label = "历史记录 · 日期未知"
    if row.get("conditional_price"):
        label += " · 可能有优惠条件"
    if row.get("price_conflict"):
        label += " · 来源报价不一致"
    elif row.get("lookup_pending"):
        label += " · 本次未确认页面报价"
    if kind in ("undated", "review", "expired", "blocked"):
        label += " · 待复核"
    cn = row.get("fit_note") or row.get("check_note") or ""
    return {"price_status": kind, "price_note": label + "，请核对现价及库存",
            "source_label": row.get("source_platform") or "商品来源",
            "source_kind": row.get("source_kind", "item"), "source_url": row.get("source_url") or "",
            "url_type": row.get("url_type") or "", "decision_attrs": row.get("decision_attrs") or [],
            "interest_tags": row.get("interest_tags") or [], "check_note": cn}


# The topic is evidence of a use case. Subtypes drive display diversity and exclusions.
FALLBACK_CATEGORY = [
    ("数码配件","耳机|充电|音响|音箱|蓝牙|音频|电源|数据线|手表|手环|支架|键帽"),
    ("按摩用品","按摩|养生锤|捶背|护眼仪|筋膜枪|经络梳|艾草锤|足浴|揉肩|艾灸|热敷"),
    ("灯具","夜灯|台灯|氛围灯|装饰灯|小灯|灯串|落地灯|营地灯"),
    ("纺织品","毛毯|毯子|暖手|围巾|床品|枕头|抱枕|毛巾|丝巾|暖宫|护膝|手套|暖脚"),
    ("钟表","挂钟|怀表|台钟|手表|闹钟|座钟|电子钟"), ("箱包","双肩包|背包|挎包|单肩包|卡包|钱包|皮包"),
    ("随身配饰","钥匙扣|钥匙链|挂件|挂饰|发簪|饰品|胸针|发卡|耳饰|吊饰|戒指|领带|发夹"),
    ("手工套件","diy|微缩|拼接|拼豆|小屋|刺绣|编织"), ("文具","文具|本子|笔记本|信纸|信封|钢笔|贺卡|卡片|铅笔|中性笔|圆珠笔|签字笔|日历|印章|日程本|礼品笔|计划本"),
    ("杯壶","茶杯|杯子|杯壶|保温杯|水杯|马克杯|随行杯|玻璃杯|陶瓷杯|水壶|焖烧杯|吨吨桶"),
    ("厨餐具","碗|茶壶|盘子|锅具|不粘锅|筷子|餐具|饭盒|银勺|茶器|保温壶|调味罐"),
    ("个护","梳子|梳头|镜梳|镜子|吹风|洗发|沐浴|牙刷|牙膏|护理|剃须|美发|洁面|磨砂膏|润肤|洗护|乳霜|水乳|水肽乳|精华|面霜|护发|电推剪"),
    ("毛绒玩具","玩偶|毛绒|公仔|布娃娃|玩具|棉花娃娃|布偶"), ("家居","花瓶|地垫|挂画|闹钟|蜡烛|相框|储物|小风扇|收纳|纸巾盒|桌面|加湿器|抱枕|置物架|茶席"),
    ("户外用品","户外|帐篷|折叠椅|野炊|露营|登山|天幕"), ("运动用品","健身|护具|运动|球衣|训练|球包|球拍|球鞋|球袜"),
    ("纪念品","纪念|照片|奖杯|奖牌|雕刻|徽章|纪念币|定制|刻字|纪念册|冰箱贴|立牌|奖章|挂历"),
    ("礼品套装","套盒|礼盒|套装|伴手礼|大礼包|礼品盒|礼包"),
]
FALLBACK_CATEGORY = [(k,re.compile(rx,re.I)) for k,rx in FALLBACK_CATEGORY]
TOPICS = {
    "羽毛球": r"羽毛球|羽球|羽拍|羽线|羽毛拍|羽网拍",
    "手冲咖啡": r"手冲|手沖|v60|咖啡滤[杯纸]|咖啡分享壶|咖啡[计电]?子?秤|咖啡.*?磨豆|磨豆机|咖啡滴滤|滴滤.*咖啡|聪明杯",
    "咖啡": r"咖啡|磨豆|手冲|浓缩杯|espresso|coffee|v60",
    "摄影": r"摄影|拍照|照片打印机|相片打印机|照片冲印|相机|微单|单反|三脚架|独脚架|闪光灯|拍立得|instax|镜头(笔|布|包|纸|盖|清洁)|柔光灯|补光灯|相纸|快门线|摄影云台",
    "观星": r"天文|观星|双筒望远镜|星图|星盘仪",
    "篮球": r"篮球|斯伯丁", "足球": r"足球", "网球": r"(?<!羽)网球|网球包|网球拍",
    "乒乓球": r"乒乓", "台球": r"台球|斯诺克|桌球", "高尔夫": r"高尔夫",
    "跑步": r"跑步|跑者|马拉松|越野跑|跑鞋|跑团|夜跑|晨跑|慢跑|跑腰包",
    "健身": r"健身|哑铃|跳绳|弹力带|拉力带|筋膜枪|运动手表|运动水壶|运动耳机|运动手环|运动毛巾",
    "瑜伽": r"瑜伽|普拉提", "骑行": r"骑行|骑车|自行车|单车", "游泳": r"游泳|泳镜|泳帽|泳衣",
    "露营": r"露营|野营|帐篷|野餐|营地灯|天幕", "徒步": r"徒步|登山|爬山|登山包|登山杖",
    "攀岩": r"攀岩|抱石|指力板|镁粉袋", "滑板": r"滑板|陆地冲浪", "滑雪": r"滑雪|雪镜",
    "飞盘": r"飞盘", "阅读": r"阅读|书灯|看书|书立|书挡|书籍|读书|书签|电子书|kindle|书架",
    "钓鱼": r"钓鱼|垂钓|路亚|鱼竿|渔具|钓具|钓竿|钓箱",
    "绘画": r"绘画|画画|国画|画板|画架|画笔|数位板|水彩|油画棒|水粉|马克笔|素描|速写|彩铅|彩色铅笔|丙烯颜料|美术|写生|画材",
    "书法": r"书法|毛笔|文房四宝|砚台|字帖|宣纸", "手账": r"手账|手帐|日记本|手札|和纸胶带|笔记本子|钢笔",
    "吉他": r"吉他|尤克里里|变调夹|拨片", "钢琴": r"钢琴|节拍器|琴谱",
    "乐器": r"乐器|口琴|架子鼓|节拍器|鼓棒|吉他|钢琴|尤克里里|小提琴",
    "音乐": r"音乐|音箱|音响|耳机|八音盒|唱片|黑胶|麦克风|听歌|CD机|CD播放|回音壁",
    "桌游": r"桌游|桌面游戏|围棋|象棋|棋盘|卡牌游戏|剧本杀|五子棋",
    "游戏": r"游戏手柄|游戏耳机|游戏鼠标|游戏键盘|电竞|打游戏|电子游戏|游戏机|switch|主机游戏",
    "桌搭": r"桌搭|键盘|滑鼠|鼠标|显示器支架|桌面收纳|桌垫|腕托|屏幕挂灯|屏幕灯",
    "拼图": r"拼图|拼板", "积木": r"积木|乐高|lego", "模型": r"拼装|模型|高达|手办|模玩",
    "手工": r"手作|编织|钩针|刺绣|手工材料|羊毛毡|diy材料|陶艺|陶泥|手工制作",
    "烘焙": r"烤箱|做蛋糕|做面包|吐司盒|裱花嘴|烘焙|烤盘|烤碗|蛋糕模|烘培|裱花|打蛋器|面包模",
    "园艺": r"园艺|养花|种花|花盆|盆栽|浇水壶|多肉|绿植",
    "养猫": r"养猫|猫咪|猫爬|猫抓|猫玩具|猫窝|猫隧道|逗猫|猫主子|猫奴|猫砂|猫碗|猫粮",
    "养狗": r"养狗|遛狗|狗狗|狗玩具|狗窝|犬用|狗粮|狗子|狗碗|狗飞盘",
    "茶艺": r"喝茶|品茶|茶具|茶艺|茶壶|茶盘|茶杯|茶叶|乌龙茶|普洱|龙井|铁观音|绿茶|红茶|白茶",
    "电影": r"看电影|影迷|电影票根|电影海报|电影周边|电影收藏|影院|投影仪|投影机|投影幕|观影|回音壁",
    "动漫": r"二次元|动漫|漫画|动画周边|谷子立牌|亚克力立牌|番剧|景品|手办|模型展示盒|动画设定集|初音未来|米哈游|原神|文豪野犬|海贼王|咒术回战|排球少年",
    "香氛": r"香水|香薰|香氛|扩香|香膏|香囊",
    "鲜花": r"鲜花|花束|花艺|永生花|干花|插花|花瓶|永生玫瑰",
    "美妆": r"美妆|化妆|口红|眼影|眉笔|腮红|唇釉|彩妆|粉底",
    "护肤": r"护肤|面膜|防晒霜|护手霜|洁面|洗面奶|乳液|精华液|爽肤水|面霜|眼霜",
    "首饰": r"首饰|珠宝|项链|耳环|耳钉|戒指|吊坠|手链|手镯|银饰",
    "毛绒玩具": r"毛绒玩具|毛绒公仔|毛绒玩偶|布偶娃娃|玩偶公仔|毛绒娃娃",
    "文创": r"文创|博物院|博物馆|故宫|非遗|国风|国潮|文博",
    "烹饪": r"做饭|烹饪|炒锅|砂锅|汤锅|厨房秤|打蛋器|平底锅|焗饭|烹调|厨艺|厨具|下厨",
    "旅行": r"旅行|旅游|出差|行李箱|旅行箱|登机箱|洗漱包",
}
PATTERNS = [(key, re.compile(rx, re.I)) for key, rx in TOPICS.items()]
TYPES = [
    ("屏幕挂灯","屏幕挂灯|屏幕灯"), ("CD播放器","CD播放|CD机"), ("回音壁","回音壁"),
    ("登山杖","登山杖"), ("徒步背包","徒步.*?包|登山包"), ("户外帽","棒球帽|渔夫帽|针织帽"),
    ("照片打印机","照片打印机|相片打印机"), ("相册","票根册|相册本"), ("相框", "相框|画框"),
    ("烘焙模具", "烘焙.*?套装|烘焙工具|蛋糕模|烘焙模具|面包模|烤盘|模具盘|马芬|吐司盒|土司盒|裱花嘴"),
    ("打蛋器","打蛋器|打发器|搅拌器"), ("厨具","锅具|平底锅|汤锅|砂锅|炒锅|擀面杖"),
    ("颜料","水彩饼|水彩套装|油画棒"), ("咖啡滤纸","蛋糕滤纸|蛋糕型滤纸"),
    ("球拍胶皮","乒乓球胶皮|套胶|狂飙3"), ("乒乓球拍","乒乓球拍套装"), ("投影幕布","投影幕布|投影机幕|支架幕"),
    ("篮球包", "篮球包|篮球.*?背包"), ("骑行码表","骑行码表|自行车码表|GPS码表"),
    ("跑步腰包", "跑步腰包|运动腰包"), ("颜料", "水彩颜料|国画颜料|水粉颜料|丙烯颜料"),
    ("画笔", "水彩笔|画笔|水粉笔"), ("绘画本", "素描本|水彩本|速写本|手绘本"),
    ("厨房秤","厨房秤|烘焙秤"), ("旅行枕","旅行枕|颈枕|U型枕"), ("投影仪","投影仪|投影机"),
    ("羽毛球包", r"羽毛球包|羽毛球拍[袋包]|羽毛球.*?女包|羽毛球.*?双肩|羽毛球背包|羽拍包|球拍包|羽毛球袋|羽毛球矩形包|羽毛球.*?背包|羽毛球.*?拍包|拍套(?!装)|羽毛球.*?装备包"),
    ("拾球器", "收集器|捡球|拾球|收球器|收球神器"), ("蒸球器", "蒸球器"),
    ("球线", r"球拍线|羽线|羽毛球线|羽毛球拍.*?线|网球线"),
    ("握把带", r"手胶|握把|吸汗带|柄皮|缠带"), ("运动袜", "运动袜|球袜|羽毛球袜|毛巾袜"),
    ("运动鞋", "运动鞋|训练鞋|球鞋|羽毛球鞋|网球鞋|篮球鞋|跑鞋|羽毛球.*?比赛鞋"),
    ("球服", "短袖|球服|运动服|球衣|训练服|速干衣|球裤|球裙|运动T恤"),
    ("运动毛巾", "毛巾|冰巾"), ("护腕", "护腕|腕带吸汗"), ("训练器", "训练器|发球机|挥拍器|练习器|练球器"),
    ("羽毛球拍", "羽毛球拍|羽拍|羽毛拍|羽球拍"), ("羽毛球", "羽毛球|羽球"),
    ("手冲套装", r"(?:手冲|滤杯|咖啡).*(?:套装|件套|组合装)"), ("咖啡秤", r"咖啡.*?秤|秤.*?咖啡|手冲.*?秤"),
    ("磨豆机", "磨豆|手磨|咖啡研磨"), ("滤纸", "滤纸"), ("咖啡滤杯", "滤杯|聪明杯|滴滤杯"),
    ("分享壶", "分享壶|公道壶"), ("手冲壶", "细口壶|手冲壶|手冲咖啡壶|温控壶|细嘴壶|鱼嘴壶"),
    ("咖啡机", "咖啡机|咖啡器"), ("咖啡杯", "咖啡杯|浓缩杯"), ("咖啡豆", "咖啡豆"),
    ("相机背带", "相机.*?带|相机背带|微单肩带|摄影背带"), ("摄影包", "相机包|摄影包|内胆包|镜头包|相机保护套"),
    ("镜头清洁", "清洁套装|镜头笔|镜头纸|气吹|镜头清洁|清洁笔"), ("脚架", "三脚架|八爪鱼支架|独脚架"),
    ("拍摄灯", "摄影灯|补光灯|闪光灯|柔光灯"), ("相纸", "相纸|胶片卷"), ("相册", "相册|照片书"),
    ("相机", "相机|拍立得|instax"), ("运动水壶", "水壶|运动水杯"),
    ("书签", "书签"), ("书灯", "阅读灯|书灯"), ("书立", "书架|书立|书挡"),
    ("鼠标垫", "鼠标垫"), ("鼠标", "鼠标"), ("键盘", "键盘"), ("游戏手柄", "游戏手柄"),
    ("耳机", "耳机"), ("钢笔", "钢笔"), ("手账本", "手账本|手帐本|日记本"),
    ("瑜伽垫", "瑜伽垫"), ("飞盘", "飞盘"), ("茶具", "茶壶|茶杯|茶具"),
    ("拼图", "拼图"), ("积木", "积木"), ("糕点", "糕点|面包|蛋糕|曲奇|蛋卷|零食"),
    ("手作材料", "材料包|钩针|毛线"), ("摆件", "摆件|公仔"), ("收纳", "收纳"),
]
TYPES = [(key, re.compile(rx, re.I)) for key, rx in TYPES]
FOOD = re.compile(r"食品|糕点|坚果|特产|食物|零食|茶饮|食品礼盒|水果|酒类|保健相关|饮品|饮料|零嘴|糖果|饼干|面包|蛋糕(?!模)|巧克力|[果花]茶|鲜奶|茶叶|茶包|咖啡[豆粉]|挂耳咖啡|速溶|奶粉|果干|蜜饯|曲奇|即食|冲饮|小吃|食用|燕窝|阿胶|月饼|礼粽|粽子|牛肉干|榛果|花生|腰果|巴旦木|芝麻|干果|牛轧糖|松露|藕粉|肉松|饼礼|蛋黄酥|黄油|酸奶|蛋白粉|果酱|大闸蟹|肉脯|薯片|牛奶|坚果|海鲜|调味|果汁|蜂蜜|火腿|香肠|普洱|红茶|绿茶|白茶|龙井|铁观音|乌龙|花草茶")
TECH = re.compile(r"数码|手机|相机|摄影|键盘|耳机|鼠标|读卡器|存储卡|游戏手柄|电动|电器|音箱|音响|智能|移动硬盘|手表|麦克风|充电|录音笔|拍立得|阅读器|CD播放|回音壁|屏幕挂灯")
ANIMAL_MATERIAL = re.compile(r"(?<!仿)(?:真皮|牛皮(?!纸)|羊皮|猪皮|羊毛|羊绒|真丝|蚕丝|羽绒|皮草|貂皮|兔毛|鹅毛|鸭毛|天然羽毛|蜂蜡|蜂蜜|动物明胶)")
MEAT = re.compile(r"肉(?:类|松|脯|干|条|肠|铺|块|礼|酱|食)|[牛羊猪鸡鸭鹅鱼兔鹿蟹虾鲜扣]肉|腊肠|香肠|火腿|云腿|鸭脖|腊味|海鲜|海味|鸡爪|鸡翅|鱼干|鱼片|牛板筋|牛排|大闸蟹|虾仁|鱼油|猪油|牛油|明胶|阿胶|燕窝|鱼胶|花胶|骨髓|海参|鲍鱼(?!果)")
ANIMAL_FOOD = re.compile(r"奶|乳酪|乳脂|乳粉|乳清|乳制品|蛋(?:黄|清|白|酥|卷|糕|挞)|[鸡鸭鹅鲜]蛋|黄油|芝士|奶酪|蜂蜜|蜂王浆|蜂胶|蜂蜡|牛轧糖")
LIQUOR = re.compile(r"白酒|米酒|果酒|葡萄酒|黄酒|红酒|啤酒|威士忌|白兰地|洋酒|起泡酒|鸡尾酒|清酒|香槟酒|茅台酒|二锅头|高粱酒|青稞酒|汾酒|五粮液|习酒|酱香型|浓香型白酒|清香型白酒")
BARWARE = re.compile(r"酒[杯架具塞壶柜]|开瓶器|分酒器|啤杯|玻璃杯|咖啡杯|威士忌杯|醒酒器")
NONFOOD_OBJECT = re.compile(
    r"榨汁机|榨汁杯|磨豆机|填充物|食物罐|食品盒|餐具套装|牛奶[绒棉]|懒人沙发|小说书系|文具礼盒|书签礼盒|黄油小熊|水果帽|花生手链|"
    r"毛绒玩具|亚克力钥匙扣|拍照道具|摄影道具|桌游卡牌|按摩[仪器]|筋膜枪|护眼仪|护颈[Uu]型枕|参茸展示架|羊毛刷|"
    r"蛋糕(?:盒|杯|折纸|滤杯|手冲|秤)|零食架|茶几推车|生日蛋糕音乐盒|摆件|相框|音乐盒|投影仪|足浴|浴爆|泡脚|"
    r"精油球|浴盐|花篮|水果篮|手提篮|滤杯|滤纸|咖啡壶|手冲套装|马克杯|茶杯|护肤套装|生日蜡烛|沐浴露|插花桶|扎啤杯")
INEDIBLE = re.compile(r"小推车|收纳架|置物架|收纳柜|生日帽|礼品篮|手提篮|猫玩具|宠物玩具|嗅闻垫|攀爬架|漏食玩具|非食品|气动咖啡机|萃取气瓶|[切分]片器|保温箱|气泡水机|花盆|压模|[模磨]具|手冲壶|电子秤|厨房秤|量勺|香薰|香水|蜡烛|香囊|香袋|扩香石|台灯|夜灯|抱枕|发饰|收纳筐|调味罐|切割架|养生壶|茶具|机械键盘|[红茶青黑]轴键盘")
FRAGRANT = re.compile(r"香水|香精|香氛|香薰|精油|香囊|香味|香气|花香|果香|留香|扩香|香膏|体香|香料")
UNSCENTED = re.compile(r"无香(?:味|型|精)?|不含香精|未添加香精|无添加香精")
SNACK = re.compile(r"饼干|蛋卷|糕点|曲奇|酥饼|[松年蛋]糕|干果|坚果|果干|果脯|蜜饯|软糖|糖果|巧克力|威化|马卡龙|牛轧糖|薯片|肉脯|肉干|牛肉棒|辣条|麻花|仙贝|小吃|点心|果冻|糖豆|蛋黄酥|爆米花|雪花酥|凤梨酥|桃酥|蝴蝶酥|零食")
FLOWER = re.compile(r"干花|鲜花|花粉|压花|花材|花草|永生花|花束|玫瑰花|花瓣|植物香料|植物粉末|耐阴植物")
FEATHER_WORDS = {"羽毛", "羽绒", "鸭毛", "鹅毛", "鸭绒", "鹅绒", "鸟毛"}
CHILD_REQUEST = re.compile(
    r"(?:未满|不到|还没到|不满)\s*(?:18|十八)\s*周?岁|(?:18|十八)\s*周?岁以下|读小学|上小学|小学[一二三四五六1-6]年级|"
    r"儿童|(?<![男女])孩子|小孩|宝宝|小学生|小童|幼童|学龄|婴儿|子女|child|幼儿|小朋友|未成年|初中生|中学生|高中生|小宝贝|满月|百天|百日|抓周|六一|小儿子|小女儿|(?<![\d一二三四五六七八九十])周岁"
    r"|(?<![\d.])(?:[0-9]|1[0-7])\s*周?岁|(?<![零一二三四五六七八九十百])(?:[一二两三四五六七八九]|十[一二三四五六七]?)周?岁", re.I)


def is_child_request(payload):
    return bool(CHILD_REQUEST.search(" ".join(str(payload.get(k) or "") for k in (
        "occasion", "occasion_label", "occasion_custom", "recipient_relation",
        "relation_label", "relation_custom", "free_text"))))


def correct_metadata(row):
    """Correct imported and newly classified labels without modifying the source snapshot or price dates."""
    name = row.get("title", "") + " " + str(row.get("title_key") or "")
    flags = set(str(row.get("taboo_flags") or "").split("|")) - {""}
    tags = list(row.get("interest_tags") or [])
    if row.get("subtype") == "书签" and "设定集" in str(row.get("title_key") or ""):
        row.update(category="书籍", subtype="书籍")
    elif (row.get("subtype") == "糕点" and "香水" in str(row.get("title_key") or "")
          and "蜡烛" in name and "含食品" not in name):
        row.update(category="香氛", subtype="香氛", standard_category="香氛蜡烛", is_food=False)
        flags.add("fragrance")
        tags = [t for t in tags if t != "美食"]
        if "香氛" not in tags:
            tags.append("香氛")
    elif row.get("subtype")=="摄影包" and "相纸" in name and not re.search(r"镜头包|相纸收纳|相机包|摄影包",name):
        row.update(subtype="相纸", category="相纸", check_note="确认相机型号及相纸尺寸")
    elif row.get("subtype")=="摄影包" and "内胆包" in name and not CAMERA_BAG.search(name):
        tags = [k for k in tags if k!="摄影"]
        if re.search(r"电子书|电纸书|kindle|掌阅|阅读器|墨水屏|水墨屏",name,re.I):
            if "阅读" not in tags:
                tags.append("阅读")
            row.update(subtype="电子书保护套", category="电子书保护套", check_note="核对阅读器型号及机身尺寸")
        elif re.search(r"电脑包|笔记本电脑|Macbook|Thinkpad",name,re.I):
            row.update(subtype="电脑包", category="电脑包", check_note="核对电脑外部尺寸与内胆包内尺寸")
        else:
            row.update(subtype="内胆包", category="内胆包", check_note="请先核对收纳对象与内尺寸")
    elif re.search(r"鸡尾酒钢笔|红酒包装礼盒|啤酒蛋糕diy材料", name, re.I) and not re.search(r"\d+度|\d+%vol",name,re.I):
        flags.discard("alcohol")
        if "钢笔" not in name:
            row.update(category="包装用品", subtype="包装用品")
        row.update(is_food=False,check_note="")
    elif LIQUOR.search(name) and not (BARWARE.search(name) and not re.search(r"\d+度|\d+%vol",name,re.I)):
        # A book-shaped liquor box is neither a book nor a snack.
        flags.add("alcohol")
        tags = []
        row.update(is_food=True, category="酒类", subtype="酒类", check_note="核对品类和酒精度，仅适用于成年人")
    elif ("alcohol" in flags and (BARWARE.search(name) or re.search(r"酒店|下酒菜|酒柜",name))
          and not re.search(r"\d+度|\d+%vol",name,re.I)):
        flags.discard("alcohol")
        if BARWARE.search(name):
            row.update(is_food=False,category="杯壶",subtype="杯壶",check_note="确认容量和材质")
    elif re.search("手机支架|磁吸自拍杆|手机三脚架", name) and re.search("摄影|自拍|三脚架|拍摄|拍照", name):
        tags = ["摄影"]
        row.update(category="手机支架", subtype="手机支架", is_food=False, check_note="确认手机型号、手机壳和固定方式是否适配")
    elif re.search("内衣套装|文胸|内裤", name):
        tags = [t for t in tags if t != "首饰"]
        row.update(category="内衣", subtype="内衣")
    elif re.search(r"画笔记本|油画笔记", name):
        tags = [t for t in tags if t != "绘画"]
        row.update(category="文具", subtype="手账本")
    elif (row.get("is_food") and (INEDIBLE.search(name) or NONFOOD_OBJECT.search(name) or BARWARE.search(name))
          and not re.search(r"含咖啡豆|套装带原料|赠咖啡豆|预拌粉|含茶叶|茶叶茶具套装|茶包(?!装)|冷泡包|香袋[装泡]",name)):
        if "键盘" in name:
            tags = [t for t in tags if t != "茶艺"]
            row.update(category="键盘", subtype="键盘")
        elif re.search(r"台灯|夜灯",name):
            row.update(category="灯具",subtype="灯具")
        elif re.search(r"置物架|收纳架|小推车|收纳柜",name):
            row.update(category="家居",subtype="收纳")
        elif re.search(r"填充物|碎纸丝",name):
            row.update(category="包装用品",subtype="包装用品")
        elif re.search(r"水果篮|手提篮|花篮|果篮",name):
            row.update(category="家居",subtype="收纳篮")
        elif row.get("subtype") in {"食品饮品","糕点","咖啡豆"}:
            category=next((k for k,rx in FALLBACK_CATEGORY if rx.search(name)),"综合礼品")
            row.update(category=category, subtype=category)
        row.update(is_food=False,check_note="")
    elif row.get("subtype") == "运动水壶" and re.search(r"养生壶|煎药壶|烧水壶|电热水壶|煮茶壶|煮茶器", name) and not re.search(r"保温杯|水杯|运动杯|随行杯|吸管杯", name):
        row.update(category="厨房小电", subtype="养生壶")
    elif re.search(r"黑?枸杞|鱼油|海参|蛋白粉|燕窝|阿胶糕|黄酒|保健品礼盒", name) and not re.search(r"护肤|精华|面膜|洗发|足浴|洗护|美妆|沐浴|香薰|展示架|礼盒架|盒架|空盒|收纳架",name):
        row.update(is_food=True, check_note="购买前核对配料、过敏原和保质期")
    elif "钓鱼" not in tags and re.search(TOPICS["钓鱼"], name):
        tags.append("钓鱼")
    else:
        return row
    # Apply the shorter food window conservatively. Never extend the original
    # snapshot's validity by recategorising a non-edible object.
    if row.get("is_food") and row.get("cycle") == "通用":
        row["cycle"] = "食品"
    row.update(interest_tags=tags, taboo_flags="|".join(sorted(flags)), derived_tags="|".join(sorted(flags.union(tags))))
    family = str(row.get("product_family_key") or "")
    if "|" in family and row.get("subtype"):
        row["product_family_key"] = family.rsplit("|",1)[0] + "|" + row["subtype"]
    return row
SYNTHETIC_SHUTTLE = re.compile(r"尼龙球|塑料球|尼龙羽毛球|塑料羽毛球|人造羽毛球")
ROMANTIC = re.compile("情侣对|情侣款|对戒|对链|定情|表白|告白|求婚|送[男女]友|[男女]朋友|爱人专属|爱情信物|结婚纪念")
CHILD = re.compile("儿童|幼儿|宝宝|小学生|小童|小朋友|学龄|婴儿|幼童|儿童款")
# A broad reading tag also occurs on technical manuals, drawing references
# and unrelated products with book-themed packaging. Require a youth reading
# signal or a reading aid unless another requested interest fits directly.
YOUTH_READING = re.compile(
    r"儿童|少儿|青少年|中小学|小学|小朋友|孩子|幼儿|童书|童话|绘本|注音|分级阅读|课外(?:书|读物|阅读)|"
    r"故事(?:书|集|大全)|百科|科普|立体书|翻翻书|启蒙|[一二三四五六1-6]年级")
READING_AID = re.compile(
    r"书签|书立|书挡|书夹|书架|阅读架|读书架|看书架|阅读支架|看书支架|阅读灯|读书灯|书灯|台灯|"
    r"电子书阅读器|墨水屏阅读器")
READING_MATERIAL = re.compile(
    r"童书|童话|绘本|故事|小说|注音|连环画|漫画|分级阅读|课外(?:书|读物|阅读)|"
    r"立体书|翻翻书|科普|百科|图书|书籍|读物|文学|丛书|画报|杂志")
OFF_TOPIC_READING = re.compile(
    r"人体结构|人体绘画|真人摄影|写真集|美院|绘画技法|临摹画集|素描集|美术设定集|"
    r"自驾游|大学生|研究生|考研|考公|高考|送给?老师|教师节|推车|厨卫|收音机|随身听|趴睡枕|床头靠垫|喂奶|随机选书|书籍盲盒|党建版")
PRIMARY_READER = re.compile(r"小学|(?<!\d)(?:[6-9]|1[01])\s*周?岁|(?<![一二三四五六七八九十])(?:[六七八九]|十一?)周?岁")
OUTSIDE_PRIMARY_READING = re.compile(
    r"幼儿画报|学龄前|幼儿园专用|(?<!\d)[0-5]\s*[-~至到]\s*[1-6]岁|"
    r"初[一二三中]|高中|(?<![一二三四五六1-6\-至到])[七八九7-9]年级")
EVENT_DATED = re.compile(r"(20\d{2})\s*(?:年(?:款)?[^\d]{0,3})?(?:台历|挂历|日历|周历|年历|月历|计划本|日程本|年计划)")
CHECK_NOTES = {
    "摄影": "核对相机型号、接口或承重要求", "羽毛球": "核对常用规格和训练习惯",
    "手冲咖啡": "核对已有器具与滤杯规格", "养猫": "核对宠物体型与材质",
    "养狗": "核对宠物体型与材质", "桌搭": "核对设备接口和桌面尺寸",
    "游戏": "核对设备平台和接口", "乐器": "核对乐器型号和使用习惯",
}


def topics(text):
    return [name for name, rx in PATTERNS if rx.search(text)]


def classify(row):
    name = row["title"]
    old = row.get("category") or ""
    text = name + " " + old
    tags = topics(text)
    # V60 can be coffee equipment, an SD speed class or part of a model number.
    if "咖啡" in tags and not re.search("咖啡|手冲|手沖|coffee|espresso|磨豆|滤杯|滴滤|聪明杯|浓缩杯|hario", text,re.I):
        tags = [t for t in tags if t not in ("手冲咖啡","咖啡")]
    if "绘画" in tags and re.search("键盘|轴体|键帽|鼠标|水粉色|粉色耳机",text):
        tags.remove("绘画")
    if "摄影" in tags and not re.search("三脚架|相机|照片打印机|相片打印机|照片冲印|补光|快门|闪光|镜头|云台|相纸|拍立得|摄影包|单反|微单|instax|摄影灯|摄影器材|摄影器具", text,re.I):
        tags.remove("摄影")
    if "手冲咖啡" in tags and "咖啡" not in tags:
        tags.append("咖啡")
    if "摄影" in tags and re.search(r"摄影服务|写真馆|拍摄服务|摄影棚出租|约拍服务|摄影写真|摄影师上门", name):
        tags.remove("摄影")
    if "烘焙" in tags and re.search("饼干|零食|咖啡豆|面包片|糕点", name):
        tags.remove("烘焙")
    subtype = next((k for k, rx in TYPES if rx.search(text)), "")
    if subtype == "羽毛球包" and "羽毛球" not in tags:
        subtype = "球拍包"
    if subtype == "手冲套装" and "手冲咖啡" not in tags:
        subtype = "咖啡套装"
    if "羽毛球" in tags and re.search("球包|[单双]肩包|拍包|背包|球拍套(?!装)|装备包",name):
        subtype="羽毛球包"
    if "羽毛球" in tags and re.search("摆件|钥匙扣|吊坠|挂件",name):
        subtype = "运动周边"
    if "摄影" in tags and re.search("相机.*?包|摄影.*?背包|微单.*?包",name):
        subtype = "摄影包"
    if "摄影" in tags and re.search("相机.*?(?:背带|肩带|腕带|挂绳)",name):
        subtype = "相机背带"
    if "手冲咖啡" in tags and re.search("手柄|咖啡压粉|布粉器|压粉锤|接粉环",name) and not re.search("手冲|滤杯|磨豆",name):
        tags.remove("手冲咖啡")
    if not old or old in ("unknown", "其他", "体验类") or ("羽毛球" in tags or "手冲咖啡" in tags):
        row["category"] = subtype or (tags[0] if tags else "综合礼品")
    if row["category"] == "综合礼品":
        row["category"]=next((k for k,rx in FALLBACK_CATEGORY if rx.search(name+" "+row["title_key"])),row["category"])
    row["subtype"] = subtype or row["category"]
    row["interest_tags"] = tags
    row["is_food"] = bool(FOOD.search(text + " " + str(row.get("title_key") or "")) or
                          re.search("干货|肉干|奶酪|沙琪玛|烧饼|燕麦|曲奇|点心|抹茶粉|酒类|白酒|红酒|果酒|葡萄酒|米酒|含片|茶饼|枸杞|土特产|辣条|食材|可可粉|花果茶|金骏眉|大红袍|碧螺春|茉莉花茶|速食|果仁|蛋挞|雪花酥|酥饼|西梅|草莓|车厘子|苹果礼盒|营养品|补品|参片|虫草|糕礼|礼品茶|豆礼盒|咖啡粉|咖啡饮|咖啡礼盒",text))
    if row["is_food"] and not re.search("食品|零食|糕点|营养|即食|可食用|含咖啡豆|送咖啡豆|附赠|组合装",text):
        # Similar words describe nonfood items, e.g. a fluted coffee filter.
        food_text = re.sub(r"花生日|蛋糕(?=滤|型滤|过滤|键帽|模型|装饰|纸杯|模具)|牛奶杯|果汁机|果汁杯|糖果色|咖啡豆(?=专用|称|秤|克称|研磨|磨粉)|蛋糕v60", "", text, flags=re.I)
        if not FOOD.search(food_text) and not re.search("茶|粉剂|饼|食|果仁|糖|酒|干货|肉干|奶酪|坚果|鲜|营养|补品|糕|咖啡礼盒|蔬菜|蜜|礼粽",food_text):
            row["is_food"] = False
    if row["subtype"] in {"颜料","打蛋器","烘焙模具","厨房秤","咖啡秤","咖啡滤杯","咖啡滤纸","滤纸","画笔","绘画本","厨具"} and not re.search("食品礼盒|预拌粉|食材包|含咖啡豆|赠咖啡豆|附赠|食用|零食|含奶油|套装带原料",text):
        row["is_food"]=False
    if row["category"] in {"综合礼品","礼品套装"} and row["is_food"]:
        row["category"]=row["subtype"]="食品饮品"
    row["cycle"] = "食品" if row["is_food"] else "数码" if TECH.search(text) else "通用"
    if re.search("鲜花速递|生鲜|冷链|花店配送|同城速递", name):
        row["cycle"] = "时令"
        if not row.get("observed_at") and not row.get("index_as_of"):
            row["status"] = "inactive"
    dated = EVENT_DATED.search(name)
    if not dated and not re.search("万年历|电子日历|时钟",name) and re.search("台历|挂历|日历|周计划|月计划|日程本|年历|周计本|年计划",name):
        dated = re.search(r"(20\d{2})",name)
        if not dated and not row.get("valid_until"):
            row["status"]="inactive"
    if dated and not row.get("valid_until"):
        row["valid_until"] = dated.group(1) + "-12-31"
    flags = set(re.split(r"[/,|]", row.get("taboo_flags") or "")) - {""}
    for flag, rx in (("allergen", "坚果|花生|榛果|腰果|杏仁|芝麻|蛋黄|牛奶|乳制品|小麦|核桃"),
                     ("fragrance", "香水|香薰|香氛|精油"), ("clock", "闹钟|挂钟|座钟"),
                     ("fragile", "陶瓷|玻璃"), ("shoes", "球鞋|跑鞋|运动鞋"), ("umbrella","雨伞|遮阳伞")):
        if re.search(rx, text):
            flags.add(flag)
    if ANIMAL_MATERIAL.search(text):
        flags.add("animal_product")
    row["taboo_flags"] = "|".join(sorted(flags))
    row["derived_tags"] = "|".join(sorted(flags.union(tags)))
    if ROMANTIC.search(name):
        row["relation_tags"] = "伴侣"
    elif not row.get("relation_tags") and tags:
        row["relation_tags"] = "朋友/同学/伴侣" if not CHILD.search(name) else "子女"
    if not row.get("occasion_tags") and tags:
        row["occasion_tags"] = "生日/毕业/答谢"
    note = next((CHECK_NOTES[t] for t in tags if t in CHECK_NOTES), "")
    if row["is_food"]:
        note = "购买前核对配料、过敏原和保质期"
    elif re.search(r"(?<!薰)衣|袜|裤|裙|鞋|手套|球服|短袖", name):
        note = "购买前确认尺码"
    elif "定制" in name:
        note = "确认定制周期和交付时间"
    row["check_note"] = note
    correct_metadata(row)
    if row["cycle"] != "时令":
        row["cycle"] = "食品" if row["is_food"] else "数码" if TECH.search(text) else "通用"
    return row


NEG = r"(?:别(?:再)?(?:推荐|送|买|选|挑|给)|不推荐|不爱|不吃|不喝|不想要|不[想要]再?[买送]?|(?:他|她|家里|手头)?有(?:一[台副支把个])?(?=(?:羽毛)?球拍|相机|咖啡机|磨豆机|拍子|手冲壶)|已经买过|买过|不送|不喜欢|不要再|避免|避开|除了|不需要|排除|已经有了?|已有|有了|不用|不考虑|不能吃|忌口|不碰|讨厌)"
SENSITIVE = re.compile(r"(?<!不)(?:过敏|不耐受)|(?<!不)敏感(?!肌|度)")
COMMON_ALLERGEN = re.compile(
    r"牛奶|乳制品|乳糖|坚果|花生|鸡蛋|蛋类|小麦|麸质|海鲜|鱼类|鱼虾|大豆|芝麻|杏仁|核桃|腰果|开心果|牛肉|羊肉|"
    r"羽绒|鸭绒|鹅绒|鸭毛|鹅毛|鸟毛|羽毛(?!球)|羊毛|羊绒|猫毛|狗毛|动物毛|皮革|金属|镍|"
    r"香精|香味|精油|花粉|鲜花|花草|花材|艾草|土壤|霉菌|植物|油漆|染料|胶黏剂|颜料|酒精")


def normalized_text(text):
    # Do not turn "不需要避开" or "不喜欢无香" into a prohibition.
    text = re.sub(r"(?:不是|并非|不需要|不用|无需|不必|不)(?:不要|不想要|不喜欢|不爱|不接受|避开|避免|讨厌|拒绝|排斥)", "", text)
    text = re.sub(r"(?:不要|不想要|不喜欢|不接受)(?:没有|不带|不含|无)(?:任何)?(?:香味|气味|香精|味道|味儿|香|味)", "", text)
    return re.sub(r"(?:没有|并无|不是对)[^，,。；;！!\n]{0,10}?(?:过敏|不耐受|敏感)(?:史|反应)?","",text)


def request_text(payload):
    return normalized_text("，".join(str(payload.get(k) or "") for k in ("free_text","occasion_custom","relation_custom")))


def allergens(payload):
    values = payload.get("allergens_to_avoid") or []
    terms = [t.strip() for t in values if isinstance(t,str) and t.strip()] if isinstance(values,list) else []
    text = request_text(payload) + "，" + str(payload.get("avoid_custom") or "")
    for clause in re.split(r"[，,。；;！!?？\n]|但是|不过(?=对)",text):
        if not SENSITIVE.search(clause):
            continue
        source = re.split("对|但|而且",clause)[-1]
        terms.extend(COMMON_ALLERGEN.findall(source))
        subject = re.search(r"(?:^|对)([\u4e00-\u9fffA-Za-z]{1,10}?)(?:有点|严重|容易|会|非常|很)?(?:过敏|不耐受|敏感)",source)
        if subject and subject[1] not in {"不","没有","并不","容易","皮肤","有点"}:
            terms.append(subject[1])
    return list(dict.fromkeys(terms))


def positive_text(value):
    # Preserve the requested activity even if "对…过敏" is appended without punctuation.
    value = normalized_text(value)
    value = re.sub(r"对[^，,。；;！!、\s]{1,22}?(?:过敏|不耐受|敏感)", " ", value)
    value = re.sub(r"[^，,。；;！!、\s]{1,12}?(?:过敏|不耐受|敏感)", " ", value)
    return re.sub(NEG + r"[^，,。！；、\s]*(?=[，,。！；、\s]|$)", " ", value)


def amount_cap(text):
    amounts = re.findall(r"(?<![\d.])(\d{1,7}(?:\.\d{1,2})?)\s*(?:元|块钱?|人民币)\s*(?:以内|以下|封顶|之内)", text)
    amounts.extend(re.findall(r"(?:预算(?:上限)?|不(?:要)?超过|最多|上限)\s*(?:为|是|控制在|不超过)?\s*[¥￥]?\s*(\d{1,7}(?:\.\d{1,2})?)(?![\d.万千到~-])\s*(?:元|块钱?|人民币|以内|以下|封顶|$|[，。；,;])",text))
    return min(map(float,amounts),default=None)


def requested_city(text, cities=()):
    result = re.search(r"(?:只能去|只能在|仅限|只去|限在|只在|地点在)\s*([\u4e00-\u9fff]{2,8}?)(?:市|的|参加|看|演唱会|演出|音乐节|附近|[，。！、；,;\s]|$)",text)
    if result and result[1] not in {"演唱会","演出","音乐会","音乐节","话剧","脱口秀"}:
        return result[1]
    # For implicit destinations distinguish city names from artist names.
    for city in sorted(set(cities), key=lambda item:(-len(item), item)):
        if city and re.search(re.escape(city) + r"(?:市|站)?(?:的|看|听)?(?:演唱会|音乐会|音乐节|演出|脱口秀|话剧|音乐剧|展览|站|$)",text):
            return city
    return ""


# Keep drinkware distinct from filter cups, lens cups, coasters, cup sleeves and cupcake moulds.
# Note: (?!...|套(?!装|盒)) protects standalone "杯套" (cup sleeve) while still matching "马克杯套装" / "酒杯套盒".
_CUP_SUFFIX_GUARD = r"(?!垫|架|刷|盖|袋|蛋糕|套(?!装|盒))"
DRINKWARE = (
    r"(?:主人杯|品茗杯|公道杯|压手杯|马克杯|茶杯|水杯|保温杯|陶瓷杯|玻璃杯|运动杯|"
    r"咖啡杯|随行杯|办公杯|便携杯|酒杯|杯具|杯子|对杯|情侣杯|快客杯|盖碗|吸管杯|学饮杯|鸭嘴杯|"
    r"吨吨桶|焖烧杯|高脚杯|红酒杯|威士忌杯|啤酒杯|扎啤杯|清酒杯|白酒杯|骨瓷杯|紫砂杯|建盏|"
    r"泡茶杯|茶水分离杯|双层杯|变色杯|恒温杯|暖暖杯|烧水杯|果汁杯|冷饮杯|梅森杯|钛杯)" + _CUP_SUFFIX_GUARD
)
DRONE_ONLY = re.compile(r"无人机|航拍|御\s*[1234]|Mavic|(?:DJI|大疆)\s*(?:Air|Mini|Phantom|Avata)\s*\d", re.I)
CAMERA_BAG = re.compile("相机|单反|微单|镜头|摄影|机身|照相|一机[两二三四]镜|数码相片")
CAT_GEAR = re.compile("猫窝|猫屋|猫垫|逗猫|猫爬|猫隧道|猫抓|磨爪|猫砂|猫玩具|猫碗|喂食|猫咪用品|猫粮|梳毛|宠物玩具|饮水机|猫笼")

_DRINKWARE_RX = re.compile(DRINKWARE, re.I)
_CUP_ACCESSORY_RX = re.compile(
    r"杯垫|杯架|杯刷|杯盖|杯袋|杯套(?!装|盒)|洗杯|沥水|滤纸|杯子蛋糕|蛋糕杯|纸杯蛋糕|"
    r"奖杯|欧洲杯|世界杯|挂耳咖啡|咖啡豆|咖啡粉|冻干咖啡|咖啡液|滤杯|聪明杯|滴滤杯|"
    r"手冲壶|分享壶|烧水壶|养生壶|电热水壶|开水壶|冷水壶|保温壶|热水壶|收纳盒|礼品盒空盒"
)
_KETTLE_RX = re.compile(r"养生壶|煎药壶|烧水壶|电热水壶|开水壶|煮茶器|保温壶|冷水壶")
_TEA_CUP_RX = re.compile(r"(?:茶杯|品茗杯|主人杯|压手杯|公道杯|盖碗|快客杯|紫砂杯|建盏|泡茶杯|茶水分离杯|功夫茶杯)" + _CUP_SUFFIX_GUARD)
_THERMOS_RX = re.compile(r"(?:保温杯|水杯|随行杯|运动杯|吸管杯|学饮杯|鸭嘴杯|吨吨桶|焖烧杯|运动水壶|便携杯|办公杯|茶水分离杯|恒温杯|暖暖杯|钛杯|烧水杯)" + _CUP_SUFFIX_GUARD)
_MUG_RX = re.compile(r"(?:马克杯|陶瓷杯|骨瓷杯|对杯|情侣杯|变色杯)" + _CUP_SUFFIX_GUARD)
_COFFEE_CUP_RX = re.compile(r"(?:咖啡杯|浓缩杯|拿铁杯|拉花杯|咖啡对杯)" + _CUP_SUFFIX_GUARD)
_WINE_CUP_RX = re.compile(r"(?:酒杯|高脚杯|红酒杯|威士忌杯|啤酒杯|扎啤杯|清酒杯|白酒杯|分酒器|醒酒器|酒具|酒壶)" + _CUP_SUFFIX_GUARD)
_TEAWARE_RX = re.compile(r"茶具|功夫茶|旅行茶具|快客杯|盖碗|紫砂壶|紫砂杯|品茗杯|主人杯|公道杯|建盏|茶杯|泡茶杯")
_TEA_DRINK_RX = re.compile(r"茶叶|茶包|茶饼|绿茶|红茶|乌龙|普洱|龙井|白茶|岩茶|铁观音|茉莉花茶|金骏眉|大红袍|碧螺春|花茶|花草茶|果茶|冷泡茶|白毫银针|正山小种|安吉白茶|陈皮茶|咸榄茶|八宝茶|茶粉")
_COFFEE_FOOD_RX = re.compile(r"咖啡豆|挂耳咖啡|咖啡粉|冻干咖啡|咖啡液|速溶咖啡|冷萃咖啡|胶囊咖啡|咖啡礼盒|黑咖啡|奶咖|拿铁.*(?:咖啡|速溶)")
_FRAGILE_RX = re.compile(r"陶瓷|瓷器|骨瓷|紫砂|玻璃|水晶|琉璃|花瓶|建盏|青瓷|白瓷|汝窑|景德镇")
_CLOTHING_RX = re.compile(r"衣服|服装|外套|卫衣|毛衣(?!链)|针织衫|衬衫|短袖|T恤|连衣裙|长裤|短裤|运动裤|球服|球衣|运动服|睡衣|家居服|内衣|文胸|内裤|羽绒服|冲锋衣|夹克|风衣|马甲|球裙|速干衣|卫裤|家居套装", re.I)
_SHOES_RX = re.compile(r"运动鞋|跑鞋|球鞋|篮球鞋|羽毛球鞋|网球鞋|训练鞋|帆布鞋|皮鞋|布鞋|拖鞋|凉鞋|雪地靴|马丁靴|短靴|板鞋|老爹鞋|鞋子")
_BAG_RX = re.compile(r"背包|双肩包|单肩包|斜挎包|挎包|手提包|托特包|帆布包|帆布袋|钱包|卡包|球包|拍包|腰包|胸包|旅行包|相机包|摄影包|电脑包|内胆包|洗漱包|书包|手拿包|腋下包|水桶包|化妆包")
_HEADPHONE_RX = re.compile(r"耳机|耳麦|AirPods|入耳式|头戴式|骨传导|蓝牙耳塞", re.I)
_SPEAKER_RX = re.compile(r"音箱|音响|蓝牙喇叭|回音壁|音柱")
_LAMP_RX = re.compile(r"台灯|夜灯|小夜灯|氛围灯|装饰灯|落地灯|床头灯|阅读灯|书灯|看书灯|夹书灯|屏幕挂灯|营地灯|露营灯|补光灯|摄影灯|灯串|串灯|吊灯|壁灯|护眼灯")
_STATIONERY_RX = re.compile(r"文具|笔记本(?!电脑|支架|内胆|保护|收纳|散热|包)|手账|手帐|钢笔|签字笔|圆珠笔|中性笔|铅笔|笔袋|文具盒|便利贴|胶带|印章|书签|尺子|橡皮|记事本|日程本|计划本|信纸|信封")
_CLOCK_RX = re.compile(r"手表|腕表|闹钟|挂钟|台钟|座钟|电子钟|时钟|怀表")
_UMBRELLA_RX = re.compile(r"雨伞|遮阳伞|晴雨伞|折叠伞|太阳伞|黑胶伞|克纳拉伞")
_CAMERA_RX = re.compile(r"数码相机|运动相机|拍立得(?!相纸|相册)|微单相机|单反相机|卡片机|ccd相机|instax(?!.*相纸)", re.I)
_CAMERA_ACC_RX = re.compile(r"相机包|摄影包|保护套|保护壳|背带|肩带|腕带|相纸|胶卷|贴膜|电池|充电器|镜头盖|三脚架|独脚架|清洁|相册|收纳本|卡册")
_RACKET_ACC_RX = re.compile(r"球拍包|羽拍包|拍包|拍套(?!装)|球拍袋|手胶|吸汗带|球线|拍线|护线管|贴纸|避震器")


def _row_t(row):
    return str(row.get("title") or row.get("name") or "") + " " + str(row.get("title_key") or "")


def _row_flags(row):
    raw = row.get("taboo_flags") or ""
    if isinstance(raw, (list, tuple, set)):
        return {str(x).strip().lower() for x in raw if str(x).strip()}
    return {x.strip().lower() for x in re.split(r"[|/,，,\s]+", str(raw)) if x.strip()}


def _is_drinkware(row):
    txt = _row_t(row)
    if row.get("is_food") or row.get("subtype") in ("茶叶", "茶包", "咖啡豆", "咖啡滤杯", "滤纸", "咖啡滤纸", "手冲壶", "分享壶", "糕点", "零食"):
        return False
    if _KETTLE_RX.search(txt) and not re.search(r"水杯|保温杯|马克杯|茶杯|吸管杯|学饮杯|对杯", txt):
        return False
    if _CUP_ACCESSORY_RX.search(txt) and not _DRINKWARE_RX.search(txt):
        return False
    if re.search(r"杯子蛋糕|蛋糕杯|纸杯蛋糕|挂耳咖啡|奖杯|欧洲杯|世界杯|茶包|榨汁机|料理机|豆浆机", txt):
        return False
    return (
        row.get("category") in ("杯壶", "玻璃杯")
        or row.get("subtype") in ("杯壶", "咖啡杯", "玻璃杯", "运动水壶")
        or bool(_DRINKWARE_RX.search(txt))
    )


def _is_teaware(row):
    txt = _row_t(row)
    if row.get("is_food") or re.search(r"收纳盒|礼盒空盒|茶宠|茶巾|茶席|键盘|轴体|手冲咖啡壶|咖啡滤杯|蛋糕滤纸|养生壶|煎药壶|烧水壶|电热水壶", txt):
        return False
    return row.get("category") == "茶具" or row.get("subtype") == "茶具" or bool(_TEAWARE_RX.search(txt))


def _is_teacup(row):
    txt = _row_t(row)
    if row.get("is_food") or re.search(r"杯垫|杯架|杯刷|杯套(?!装|盒)|杯盖|茶盘(?!.*杯)|茶席|茶巾|茶叶罐|茶宠|收纳盒", txt):
        return False
    return bool(_TEA_CUP_RX.search(txt))


def _is_thermos(row):
    txt = _row_t(row)
    if row.get("is_food") or re.search(r"杯垫|杯架|杯刷|杯套(?!装|盒)|杯盖|杯袋|洗杯|榨汁机|料理机|豆浆机", txt):
        return False
    if _KETTLE_RX.search(txt) and not re.search(r"保温杯|水杯|吸管杯|学饮杯|随行杯|运动杯", txt):
        return False
    if re.search(r"啤酒杯|扎啤杯|威士忌杯|红酒杯|高脚杯", txt) and not re.search(r"保温杯|随行杯|运动杯|吸管杯", txt):
        return False
    return (row.get("subtype") == "运动水壶" and not _KETTLE_RX.search(txt)) or bool(_THERMOS_RX.search(txt))


def _is_mug(row):
    txt = _row_t(row)
    if row.get("is_food") or re.search(r"杯垫|杯架|杯刷|杯套(?!装|盒)|杯盖|滤杯", txt):
        return False
    return bool(_MUG_RX.search(txt))


def _is_coffee_cup(row):
    txt = _row_t(row)
    if row.get("is_food") or re.search(r"杯垫|杯架|杯刷|杯套(?!装|盒)|杯盖|滤杯|挂耳咖啡|咖啡豆|咖啡粉", txt):
        return False
    return row.get("subtype") == "咖啡杯" or bool(_COFFEE_CUP_RX.search(txt))


def _is_wine_cup(row):
    txt = _row_t(row)
    if row.get("is_food") or re.search(r"杯垫|杯架|杯刷", txt):
        return False
    return bool(_WINE_CUP_RX.search(txt))


def _is_tea_leaves(row):
    txt = _row_t(row)
    if not row.get("is_food") and row.get("subtype") not in ("茶叶", "茶包"):
        return False
    if re.search(r"茶叶罐|茶具(?!.*茶叶)|茶盘|茶宠|茶席|茶巾|键盘|轴体|香薰|香水|护手霜|面膜|洗发|沐浴|茶杯|保温杯|水杯", txt):
        return False
    if _COFFEE_FOOD_RX.search(txt) and not _TEA_DRINK_RX.search(txt):
        return False
    return (
        row.get("subtype") in ("茶叶", "茶包")
        or (row.get("category") == "茶饮" and not _COFFEE_FOOD_RX.search(txt))
        or bool(_TEA_DRINK_RX.search(txt))
    )


def _is_coffee_food(row):
    txt = _row_t(row)
    if not row.get("is_food") and row.get("subtype") != "咖啡豆":
        return False
    if row.get("subtype") in ("咖啡秤", "厨房秤", "手冲壶", "磨豆机", "咖啡机", "咖啡滤杯", "滤纸", "咖啡滤纸", "分享壶"):
        return False
    return bool(_COFFEE_FOOD_RX.search(txt)) or row.get("subtype") == "咖啡豆"


def _is_coffee_machine(row):
    txt = _row_t(row)
    if re.search(r"配件|清洁|除垢|滤纸|压粉|布粉|接粉|手柄", txt) and row.get("subtype") != "咖啡机":
        return False
    return row.get("subtype") == "咖啡机" or bool(re.search(r"咖啡机|摩卡壶|意式浓缩机", txt))


def _is_coffee_scale(row):
    txt = _row_t(row)
    return row.get("subtype") == "咖啡秤" or bool(re.search(r"咖啡.*?[秤称]|手冲.*?[秤称]", txt))


def _is_pour_over_kettle(row):
    txt = _row_t(row)
    return row.get("subtype") == "手冲壶" or bool(re.search(r"手冲壶|细口壶|细嘴壶|鱼嘴壶|温控手冲", txt))


def _is_grinder(row):
    txt = _row_t(row)
    if row.get("subtype") == "咖啡滤杯" or (re.search(r"滤杯", txt) and not re.search(r"磨豆机", txt)):
        return False
    return row.get("subtype") == "磨豆机" or bool(re.search(r"磨豆机|手磨咖啡|咖啡研磨机|电动磨豆|手摇磨豆", txt))


def _is_fragrance_item(row):
    txt = _row_t(row)
    if UNSCENTED.search(txt):
        return False
    return (
        row.get("standard_category") == "香氛蜡烛"
        or "fragrance" in _row_flags(row)
        or bool(re.search(r"香水|香氛|香薰|扩香|香膏|香囊|精油(?!球)", txt))
    )


def _is_food_item(row):
    return bool(row.get("is_food"))


def _is_fragile_item(row):
    return "fragile" in _row_flags(row) or bool(_FRAGILE_RX.search(_row_t(row)))


def _is_clothing(row):
    txt = _row_t(row)
    if re.search(r"衣架|衣柜|收纳袋|洗衣|防尘罩|挂钩|玩偶|娃娃|公仔|毛绒|人偶|万圣节.*头套|cos南瓜帽|胸针|徽章|毛衣链|项链|吊坠", txt, re.I):
        return False
    return row.get("subtype") in ("球服", "内衣") or bool(_CLOTHING_RX.search(txt))


def _is_shoes(row):
    txt = _row_t(row)
    if re.search(r"鞋柜|鞋架|鞋垫|鞋带|鞋油|鞋刷|鞋拔|鞋盒|鞋袋|擦鞋|除臭|毛线|冰条线|编织线|勾拖鞋|钩拖鞋", txt):
        return False
    return "shoes" in _row_flags(row) or row.get("subtype") == "运动鞋" or bool(_SHOES_RX.search(txt))


def _is_bag(row):
    txt = _row_t(row)
    if re.search(r"茶包|材料包|礼包|包邮|包装|面包|香包|零食包|胸针|徽章|挂件|吊坠", txt) and row.get("category") not in ("箱包", "相机包", "羽毛球包"):
        if not re.search(r"背包|双肩包|单肩包|斜挎包|手提包|托特包|帆布包|帆布袋|钱包|卡包|球包|拍包|腰包|胸包|旅行包|相机包|摄影包|电脑包|内胆包|洗漱包|书包|化妆包", txt):
            return False
        if re.search(r"胸针|徽章|挂件|吊坠", txt):
            return False
    return (
        row.get("subtype") in ("羽毛球包", "篮球包", "徒步背包", "摄影包", "电脑包", "内胆包", "跑步腰包", "球拍包")
        or row.get("category") in ("箱包", "相机包", "羽毛球包")
        or bool(_BAG_RX.search(txt))
    )


def _is_headphone(row):
    txt = _row_t(row)
    if re.search(r"保护套|保护壳|耳机套|耳机壳|收纳包|耳机架|耳机支架|耳塞套|清洁笔|防尘贴|挂绳", txt) and row.get("subtype") != "耳机":
        return False
    return row.get("subtype") == "耳机" or row.get("category") == "耳机" or bool(_HEADPHONE_RX.search(txt))


def _is_speaker(row):
    txt = _row_t(row)
    if re.search(r"支架|保护套|收纳包|防尘罩", txt) and row.get("subtype") not in ("蓝牙音响", "回音壁"):
        return False
    return row.get("category") == "蓝牙音响" or row.get("subtype") in ("蓝牙音响", "回音壁") or bool(_SPEAKER_RX.search(txt))


def _is_lamp(row):
    txt = _row_t(row)
    if re.search(r"灯笼摆件|灯罩单买", txt):
        return False
    return (
        row.get("category") in ("灯具", "台灯")
        or row.get("subtype") in ("灯具", "台灯", "书灯", "拍摄灯", "屏幕挂灯")
        or bool(_LAMP_RX.search(txt))
    )


def _is_stationery(row):
    txt = _row_t(row)
    return (
        row.get("category") in ("文具", "手账")
        or row.get("subtype") in ("文具", "手账", "手账本", "钢笔", "书签", "画笔", "绘画本", "颜料")
        or (row.get("standard_category") == "文具书画" and bool(_STATIONERY_RX.search(txt)))
    )


def _is_pet_item(row):
    return row.get("standard_category") == "宠物用品" or bool(set(row.get("interest_tags") or []).intersection({"养猫", "养狗"}))


def _is_racket(row):
    txt = _row_t(row)
    if _RACKET_ACC_RX.search(txt) and row.get("subtype") not in ("羽毛球拍", "乒乓球拍", "网球拍"):
        return False
    return row.get("subtype") in ("羽毛球拍", "乒乓球拍", "网球拍") or bool(re.search(r"球拍|羽拍|羽毛拍|羽球拍|网球拍|乒乓球拍", txt))


def _is_camera_bag(row):
    txt = _row_t(row)
    if re.search(r"电子书|电纸书|kindle|掌阅|阅读器|墨水屏|水墨屏", txt, re.I) and not CAMERA_BAG.search(txt):
        return False
    return row.get("subtype") == "摄影包" or row.get("category") == "相机包" or bool(re.search(r"相机包|摄影包|镜头包|相机内胆包", txt))


def _is_camera(row):
    txt = _row_t(row)
    if _CAMERA_ACC_RX.search(txt) and row.get("subtype") != "相机":
        return False
    if re.search(r"相纸|相册|收纳本|卡册", txt) and not re.search(r"相机套装|含相机|带相机", txt):
        return False
    return row.get("subtype") == "相机" or row.get("category") == "拍立得" or bool(_CAMERA_RX.search(txt))


def _is_tripod(row):
    txt = _row_t(row)
    return row.get("subtype") == "脚架" or row.get("category") == "三脚架" or bool(re.search(r"三脚架|独脚架|八爪鱼支架|手机脚架", txt))


def _is_dried_flower(row):
    txt = _row_t(row)
    if re.search(r"花茶|花草茶|干花茶", txt):
        return False
    return bool(re.search(r"干花|压花|花标本|永生花", txt))


def _is_clock(row):
    txt = _row_t(row)
    if re.search(r"表带|表壳|表膜|表盒|充电器", txt) and "clock" not in _row_flags(row):
        return False
    return "clock" in _row_flags(row) or row.get("category") == "钟表" or bool(_CLOCK_RX.search(txt))


def _is_umbrella(row):
    return "umbrella" in _row_flags(row) or bool(_UMBRELLA_RX.search(_row_t(row)))


# Structured exclusion registry: (trigger_keyword_rx, reject_types, diy_fallback_rx, structured_predicate)
STRUCTURED_EXCLUSIONS = [
    (r"杯子(?!蛋糕)|杯具", set(), DRINKWARE, _is_drinkware),
    (r"茶具", set(), r"茶具|功夫茶|旅行茶具|快客杯|盖碗|茶壶|茶杯|品茗杯|主人杯|公道杯|紫砂壶|紫砂杯|建盏", _is_teaware),
    (r"茶杯|品茗杯", set(), r"(?:茶杯|品茗杯|主人杯|压手杯|公道杯|盖碗|快客杯|紫砂杯|建盏)" + _CUP_SUFFIX_GUARD, _is_teacup),
    (r"保温杯|水杯", set(), r"(?:保温杯|水杯|运动杯|随行杯|吸管杯|学饮杯|吨吨桶|焖烧杯)" + _CUP_SUFFIX_GUARD, _is_thermos),
    (r"马克杯|陶瓷杯", set(), r"(?:马克杯|陶瓷杯|骨瓷杯|对杯|情侣杯)" + _CUP_SUFFIX_GUARD, _is_mug),
    (r"咖啡杯", set(), r"(?:咖啡杯|浓缩杯|拿铁杯|拉花杯|咖啡对杯)" + _CUP_SUFFIX_GUARD, _is_coffee_cup),
    (r"酒杯|酒具", set(), r"(?:酒杯|高脚杯|红酒杯|威士忌杯|啤酒杯|扎啤杯|清酒杯|白酒杯|分酒器|醒酒器|酒具|酒壶)", _is_wine_cup),
    (r"音箱|音响", set(), r"音箱|音响|音柱|回音壁", _is_speaker),
    (r"猫窝", set(), r"猫窝|猫屋|猫床|宠物窝", lambda r: bool(re.search(r"猫窝|猫屋|猫床|宠物窝", _row_t(r)))),
    (r"猫抓板", set(), r"猫抓板|磨爪板|猫抓柱", lambda r: bool(re.search(r"猫抓板|磨爪板|猫抓柱", _row_t(r)))),
    (r"宠物用品|宠物", set(), r"猫窝|猫抓板|逗猫|猫玩具|狗玩具|宠物", _is_pet_item),
    (r"书灯|阅读灯", {"书灯"}, r"阅读灯|书灯|看书灯|夹书灯", lambda r: r.get("subtype") == "书灯" or bool(re.search(r"阅读灯|书灯|看书灯|夹书灯", _row_t(r)))),
    (r"摄影灯|补光灯|拍摄灯", {"拍摄灯"}, r"摄影灯|补光灯|拍摄灯|柔光灯|闪光灯", lambda r: r.get("subtype") == "拍摄灯" or bool(re.search(r"摄影灯|补光灯|拍摄灯|柔光灯|闪光灯", _row_t(r)))),
    (r"灯具|台灯|夜灯", {"灯具", "台灯", "书灯", "拍摄灯", "屏幕挂灯"}, r"台灯|夜灯|小夜灯|氛围灯|落地灯|阅读灯|书灯|灯串", _is_lamp),
    (r"书签", {"书签"}, r"书签", lambda r: r.get("subtype") == "书签" or bool(re.search(r"书签", _row_t(r)))),
    (r"颜料", {"颜料"}, r"颜料|水彩饼|水粉套装|油画棒", lambda r: r.get("subtype") == "颜料" or bool(re.search(r"颜料|水彩饼|水粉套装|油画棒|丙烯颜料|国画颜料|水彩颜料|水彩套装", _row_t(r)))),
    (r"文具", {"文具", "手账", "手账本", "钢笔", "书签"}, r"文具|笔记本|手账|钢笔|签字笔|书签", _is_stationery),
    (r"干花|永生花", set(), r"干花|压花|花标本|永生花", _is_dried_flower),
    (r"茶叶|茶包", {"茶叶", "茶包"}, r"茶包|茶叶(?!罐|盒|架|勺|筛|袋)|茶饼|绿茶|红茶|乌龙|普洱|龙井|茶粉|茉莉花茶|金骏眉|白茶|岩茶|铁观音", _is_tea_leaves),
    (r"鸭毛球|鸭毛", set(), r"鸭毛|鸭绒", lambda r: bool(re.search(r"鸭毛|鸭绒", _row_t(r)))),
    (r"鹅毛球|鹅毛", set(), r"鹅毛|鹅绒", lambda r: bool(re.search(r"鹅毛|鹅绒", _row_t(r)))),
    (r"球拍|羽拍|拍子", {"羽毛球拍", "网球拍", "乒乓球拍"}, r"球拍(?!包|套|线|袋|手胶)|羽拍(?!包|套)|拍子", _is_racket),
    (r"相机包|摄影包|镜头包|内胆包", {"摄影包"}, r"相机包|摄影包|镜头包|相机内胆包", _is_camera_bag),
    (r"相机背带|相机肩带|相机腕带|摄影背带", {"相机背带"}, r"相机背带|摄影背带|相机肩带|相机腕带|微单肩带", lambda r: r.get("subtype") == "相机背带" or bool(re.search(r"相机背带|摄影背带|相机肩带|相机腕带|微单肩带", _row_t(r)))),
    (r"相机(?!包|背带|肩带|腕带)|机身", {"相机"}, r"数码相机|运动相机|拍立得(?!相纸|相册)", _is_camera),
    (r"咖啡豆|豆子", {"咖啡豆"}, r"咖啡豆(?!研磨|磨豆)|挂耳咖啡|咖啡粉", _is_coffee_food),
    (r"咖啡机", {"咖啡机"}, r"咖啡机(?!配件)", _is_coffee_machine),
    (r"耳机|耳麦", {"耳机"}, r"耳机|耳麦", _is_headphone),
    (r"香水|香薰|香味|香氛", set(), r"香水|香氛|香薰|香精|扩香|香膏|香囊", _is_fragrance_item),
    (r"吃的|食品|食物|零食", {"食品"}, r"零食|食物|食品", _is_food_item),
    (r"易碎品?", set(), r"陶瓷|瓷器|玻璃|水晶|琉璃|花瓶", _is_fragile_item),
    (r"衣服|服装|衣裤|球服", {"球服", "内衣"}, r"衣服|服装|运动服|短袖|衬衫|运动裤|球衣|球服|睡衣|内衣|外套|卫衣|毛衣", _is_clothing),
    (r"鞋子?|尺码|尺寸", {"运动鞋"}, r"球鞋|跑鞋|鞋子|运动鞋|皮鞋|布鞋|拖鞋|凉鞋|帆布鞋", _is_shoes),
    (r"球包|背包|拍包|双肩包|单肩包|斜挎包|手提包|托特包|帆布包|钱包|箱包|包袋|包包", {"羽毛球包", "篮球包", "徒步背包", "球拍包"}, r"球包|拍包|背包|双肩包|单肩包|斜挎包|手提包|托特包|帆布包|钱包|箱包|包袋", _is_bag),
    (r"咖啡秤|咖啡电子秤|手冲秤|咖啡称", {"咖啡秤"}, r"咖啡秤|咖啡电子秤|手冲秤|咖啡称", _is_coffee_scale),
    (r"手冲壶", {"手冲壶"}, r"手冲壶|细口壶", _is_pour_over_kettle),
    (r"磨豆机", {"磨豆机"}, r"磨豆机|手磨咖啡", _is_grinder),
    (r"滤杯", {"咖啡滤杯"}, r"滤杯|聪明杯|滴滤杯", lambda r: r.get("subtype") == "咖啡滤杯" or bool(re.search(r"滤杯|聪明杯|滴滤杯", _row_t(r)))),
    (r"脚架|三脚架", {"脚架"}, r"三脚架|独脚架", _is_tripod),
    (r"钟表|手表|腕表|闹钟|挂钟|时钟", set(), r"手表|腕表|闹钟|挂钟|台钟|座钟|电子钟|时钟|怀表", _is_clock),
    (r"雨伞|遮阳伞|晴雨伞|折叠伞", set(), r"雨伞|遮阳伞|晴雨伞|折叠伞|太阳伞", _is_umbrella),
]

# Legacy 3-tuple view preserved for backwards compatibility with any external callers.
EXCLUSIONS = [(kw, types, rx) for kw, types, rx, _ in STRUCTURED_EXCLUSIONS]
SUBJECTS = {"咖啡": ["手冲咖啡"], "乐器": ["钢琴", "吉他"], "健身": ["瑜伽", "跑步", "羽毛球", "篮球"], "手工": ["手账", "积木", "拼图"]}

# Specific item nouns that must NOT escalate into banning their whole hobby topic via topics().
_SPECIFIC_AVOID_RX = re.compile(
    r"(?:羽毛球拍|网球拍|乒乓球拍|羽拍|球拍|拍子|球包|拍包|背包|鸭毛球?|鹅毛球?|"
    r"相机包|摄影包|镜头包|内胆包|相机背带|相机肩带|相机腕带|摄影背带|相机|机身|脚架|三脚架|"
    r"咖啡豆|豆子|咖啡粉|挂耳咖啡|咖啡机|咖啡秤|咖啡电子秤|手冲秤|咖啡称|手冲壶|磨豆机|滤杯|滤纸|分享壶|咖啡杯|"
    r"茶具|茶杯|品茗杯|茶叶|茶包|杯子|杯具|保温杯|水杯|马克杯|陶瓷杯|酒杯|酒具|"
    r"耳机|耳麦|音箱|音响|书灯|阅读灯|摄影灯|补光灯|拍摄灯|台灯|夜灯|灯具|书签|颜料|文具|"
    r"猫窝|猫抓板|干花|永生花|衣服|服装|衣裤|球服|鞋子?|尺码|尺寸|易碎品?|钟表|手表|闹钟|雨伞)"
)

_STRUCTURED_AVOID_STRIP_RX = re.compile(
    "|".join(
        [kw for kw, _, _, _ in STRUCTURED_EXCLUSIONS]
        + [r"护肤(?:品|套装)?", r"护?手霜", r"酒精", r"酒类", r"酒(?!杯|具|壶|架|塞|柜)", r"动物制品"]
    ),
    re.I,
)


def narrow_avoid(text):
    return _SPECIFIC_AVOID_RX.sub(" ", str(text or ""))


def strip_structured_avoid(text):
    """Strip terms already handled precisely by STRUCTURED_EXCLUSIONS so substring fallback won't over-block."""
    return _STRUCTURED_AVOID_STRIP_RX.sub(" ", str(text or ""))


# Parse coordinated exclusions once. Stop at a change of intent so that
# “不要杯子但想要护肤品” does not accidentally filter the second item.
_SKIN_ITEM = re.compile(TOPICS["护肤"] + r"|手霜|水乳|身体乳|润肤乳|保湿霜")
_SKIN_GROUP = re.compile(r"护肤(?!品?收纳|品?整理|品?展示)")
_HAND_CREAM = re.compile(r"护?手霜")
_NEG_LIST = re.compile(NEG)
_BREAK_LIST = re.compile(r"[，。,；;！!？?\n]|但是|不过|但|而是|换成|改成|只要|更想|想要|想买|希望|可以送|喜欢|偏爱|首选")


def excluded_items(free, avoid):
    parts = [avoid]
    for match in _NEG_LIST.finditer(free):
        # Match only the cue so a second exclusion after 但 remains visible.
        phrase = _BREAK_LIST.split(free[match.end():match.end() + 48], 1)[0]
        parts.append(phrase)
    # Reverse wording, e.g. 护肤品已经有了.
    parts.extend(re.findall(r"(护肤(?:品|套装)?|护?手霜|香水)(?:我|他|她)?(?:已经|早就)?(?:有了|买过|不要|不需要|不考虑)",free))
    return "，".join(parts)


# Relation tags in the catalog are Chinese even for code-only requests.
_RELATIONS = {
    "friend": "朋友", "classmate": "同学", "colleague": "同事",
    "family": "家人", "elder": "长辈", "partner": "伴侣",
    "teacher": "老师", "boss": "领导", "client": "客户",
}
_DEFAULT_USE = {
    "伴侣": re.compile("相册|相框|音乐盒|夜灯|文创|对杯|巧克力|曲奇"),
    "同学": re.compile("书签|笔记本|手账|文具|笔袋|桌面收纳|书立|随行杯"),
    "朋友": re.compile("桌游|文创|曲奇|饼干|糕点|蛋卷|相册|手账"),
    "长辈": re.compile("茶具|茶杯|茶叶|红茶|白茶|保温杯|坚果|糕点|餐具|果干"),
    "家人": re.compile("坚果|糕点|茶具|餐具|果干|保温杯|蛋卷"),
}
_PERSONAL_CATEGORY = frozenset({"美妆护肤", "香氛蜡烛", "首饰配饰", "服饰鞋包"})
_PERSONAL_TITLE = re.compile(
    r"护肤|手霜|香水|香薰|香氛|扩香|精油|口红|唇釉|眼影|彩妆|项链|手镯|戒指|"
    r"血压计|血糖仪|奖杯|奖牌|西洋参|人参|阿胶|滋补|燕窝|鱼油|壮骨粉|保健品|蛋白粉|运动鞋|球服"
)
_WINE_TOOLS = re.compile(r"酒杯|酒具|酒壶|醒酒器|开瓶器|威士忌杯")
# Literal requests take precedence over broad category and relation matches.
_ITEM_WORD = re.compile(
    r"血压计|血糖仪|奖杯|奖牌|象棋|围棋|五子棋|棋盘|口红|唇釉|眼影|项链|戒指|手镯|香水|香氛|香薰|面膜|面霜|护手霜|"
    r"白酒|红酒|黄酒|啤酒|葡萄酒|威士忌|酒杯|酒具|西洋参|阿胶|滋补|燕窝|鱼油|手表"
)


@lru_cache(maxsize=12288)
def _needs_preference(title, standard, category, flags):
    if "alcohol" in flags or category == "酒类":
        return "alcohol"
    if _WINE_TOOLS.search(title):
        return "barware"
    if standard in _PERSONAL_CATEGORY or category in {"护肤", "美妆", "香氛", "保健相关"}:
        return "personal"
    if "fragrance" in flags or _PERSONAL_TITLE.search(title):
        return "personal"
    if standard in {"运动户外", "摄影装备", "电脑外设", "宠物用品", "按摩健康"} or re.search("设定集|摄影集|乐谱|手冲壶|咖啡滤杯|咖啡秤|磨豆机|水彩颜料", title):
        return "specialist"
    return ""


_GIFT_MOODS = {
    "日常实用": re.compile("保温杯|随行杯|水壶|收纳|台灯|笔记本|签字笔|鼠标垫|笔袋|钥匙包|托特包|帆布袋|杯垫|纸巾盒|书立|折叠伞"),
    "留作纪念": re.compile("纪念册|相册|相框|相片|照片|定制|刻字|明信片|手账|留言册|纪念章|纪念币|回忆录|手写信"),
    "一起分享": re.compile("分享装|桌游|双人|多人|曲奇|饼干|巧克力|糕点|点心|蛋糕|坚果礼盒|零食礼盒|茶点"),
}


class Query:
    def __init__(self, payload):
        self.now = today()
        self.occasion_label = str(payload.get("occasion_label") or payload.get("occasion") or "").strip()
        self.relation_label = str(payload.get("relation_label") or payload.get("recipient_relation") or "").strip()
        hard = set(payload.get("hard_preferences") or [])
        self.no_animal = bool(hard.intersection({"no_animal_products","vegan"}))
        self.no_food_diy = payload.get("accepts_food_diy") is False
        self.no_scent_diy = payload.get("accepts_fragrance_diy") is False
        free = normalized_text(str(payload.get("free_text") or ""))
        avoid = str(payload.get("avoid_custom") or "")
        self.no_animal = self.no_animal or bool(
            re.search(r"(?:避免|避开|不送|不要|拒绝|不用|不含|不接受|不想要|不喜欢|排除)(?:任何|含有?|使用)?动物制品", free + " " + avoid)
            or re.fullmatch(r"\s*动物制品\s*", avoid))
        restrictions = request_text(payload) + "，" + avoid
        self.allergens = set(allergens(payload))
        self.no_animal |= bool(re.search(r"纯素|不[吃用]动物制品|不[吃用]任何动物制品|全素",restrictions))
        self.no_meat = self.no_animal or "vegetarian" in hard or bool(re.search(r"素食|吃素|不吃(?:任何)?肉|忌荤",restrictions))
        self.pregnant = bool(re.search(r"孕妇|孕妈|怀孕|备孕|哺乳期", restrictions))
        self.no_fragrance = self.pregnant or bool(hard.intersection({"avoid_fragrance","no_fragrance","fragrance_free"})) or bool(
            re.search(r"(?:不带|不要|不想|不喜欢|不希望|不能|没有|不含|避免|避开|无)(?:有|带有?|含有?)?(?:任何|一点)?(?:香味|香精|香气|香氛|香型|气味|香(?:的|款|[，,]|$))",restrictions)
            or re.search(r"香味|香水|香精|香氛|香薰|精油",avoid) or self.allergens.intersection({"香味","香精","精油","香水","香氛","香薰"}))
        self.child = is_child_request(payload)
        self.school_age = self.child and bool(re.search(
            r"小学生|小[学班]|中学生|高中生|初中生|(?<!\d)(?:[6-9]|1[0-7])\s*周?岁",
            request_text(payload) + str(payload.get("relation_label") or "")))
        self.no_alcohol = self.child or self.pregnant or bool(hard.intersection({"non_alcoholic","no_alcohol","halal"})) or bool(
            re.search(r"(?:不含|拒绝|避免|不要|不喝|不送|不碰|不带|无|不吃|忌)(?:有|含有)?酒|酒精过敏", restrictions)
            or re.search(r"(?:不能|不可|不宜|禁止|别|不要|不想|不)(?:再)?(?:送|买|选|带|喝|推荐)?"
                         r"(?:任何|含有?)?酒(?!杯|具|壶|架|塞|柜|瓶盖)", restrictions))
        self.feathers = self.no_animal or bool(self.allergens.intersection(FEATHER_WORDS | {"动物毛"}))
        self.ban_flowers = bool(self.allergens.intersection({"鲜花","花材","花粉","花草"}))
        self.cash_only = bool(re.search(r"只(?:送|要|发|想送|想发)(?:一个|个)?红包|不(?:想)?送实物",free))
        self.cap = amount_cap(free)
        self.city = requested_city(free)
        self.region = str(payload.get("recipient_region") or "").strip()
        self.city_conflict = bool(self.city and self.region and not self.region.removesuffix("市").endswith(self.city))
        self.mode = payload.get("gift_mode")
        positive = self.positive = positive_text(free)
        self.topics = set(topics(positive))
        excluded = excluded_items(free, avoid)
        self.skip_skin = bool(_SKIN_GROUP.search(excluded))
        self.skip_hand_cream = bool(_HAND_CREAM.search(excluded))
        if self.skip_skin:
            self.topics.discard("护肤")
        if self.no_fragrance or re.search(r"香水|香氛|香薰", excluded):
            self.topics.discard("香氛")
        if "手冲咖啡" in self.topics and re.search("滤杯|咖啡|手冲|hario|磨豆",positive,re.I):
            self.topics.discard("烘焙")
        if "手冲" in positive and "手冲咖啡" in self.topics:
            self.topics.discard("咖啡")
        if "手冲" in free and "咖啡" in self.topics:
            self.topics.add("手冲咖啡")
        for key, narrower in SUBJECTS.items():
            if self.topics.intersection(narrower):
                self.topics.discard(key)
        if "摄影" in self.topics and "手冲咖啡" in self.topics and "拍" not in positive and "相机" not in positive and "摄影" not in positive:
            self.topics.discard("摄影")
        # Excluding a specific item must not implicitly ban its whole hobby.
        ban = " ".join(re.findall(r"(?:不喜欢|讨厌|不爱|不打|不玩|别送我|不想要)[^，。；、\s]{1,10}",free))
        self.avoid_topics = set(topics(narrow_avoid(avoid+" "+ban))) - self.topics
        if "咖啡" in self.avoid_topics and re.search("咖啡豆|咖啡机",avoid) and not re.search("咖啡(?!豆|机)",avoid):
            self.avoid_topics.discard("咖啡")
        if "手冲咖啡" in self.topics and not re.search("咖啡(?!豆|机|秤|称|电子秤|滤杯|分享壶|壶|杯)", avoid + " " + ban):
            self.avoid_topics.discard("咖啡")
        self.reject_types = set()
        self.reject_text = []
        self.reject_preds = []
        self.reject_diy_text = []
        for keyword, types, rx, pred in STRUCTURED_EXCLUSIONS:
            if (re.search(keyword, avoid) or re.search(NEG + r"[^，。,、；\s]{0,6}(?:" + keyword + ")", free)
                    or re.search("(?:" + keyword + r")(?:我|他|她|家里)?(?:已经|早就|都|也)?(?:有了?|买过|不要|不用|不需要|不缺|别送|不考虑)",free)):
                self.reject_types.update(types)
                self.reject_preds.append(pred)
                self.reject_diy_text.append(re.compile(rx, re.I))
        if self.skip_skin:
            self.reject_text.append(_SKIN_ITEM)
            self.avoid_topics.add("护肤")
        if self.skip_hand_cream:
            self.reject_text.append(_HAND_CREAM)
        if "香水" in excluded and not self.no_fragrance:
            self.reject_text.append(re.compile("香水"))
        self.allergy = bool(self.allergens or SENSITIVE.search(restrictions) or re.search(
                            r"忌口|无[乳麸]|不能吃|(?:不吃|不碰|忌|避免|不含|不要|避开|无|不带|别推荐|不要推荐|不允许|不能有)(?:含有?|带有?)?(?:任何)?(?:坚果|花生|海鲜|牛奶|乳制品|鸡蛋|小麦|乳糖|麸质)", restrictions) or
                            set(payload.get("hard_preferences") or []).intersection({"avoid_nuts","nut_free","no_nuts","allergy_free","no_allergen"}))
        relation = " ".join(str(payload.get(k) or "") for k in ("recipient_relation", "relation_label","relation_custom"))
        role = _RELATIONS.get(str(payload.get("recipient_relation") or ""), "")
        self.relation_text = relation + " " + role
        self.default_use = next((rx for name, rx in _DEFAULT_USE.items()
                                 if name in self.relation_text), None)
        self.takes_notes = bool(re.search(r"会议记录|会议纪要|开会记笔记|记会议笔记", positive))
        self.item_words = set(_ITEM_WORD.findall(positive))
        if "下棋" in positive:
            self.item_words.update(("象棋", "围棋", "五子棋", "棋盘"))
        self.wants_barware = bool(_WINE_TOOLS.search(positive))
        self.wants_alcohol = not self.no_alcohol and not self.wants_barware and bool(
            LIQUOR.search(positive) or re.search(r"喝酒|送酒|瓶酒|酒类", positive))
        self.platonic = bool(re.search("friend|classmate|colleague|client|teacher|同学|同事|朋友|客户|老师|导师|领导", relation) and not re.search("伴侣|[男女]朋友|对象|partner",relation))
        self.colleague = bool(re.search(r"colleague|manager|mentor|client|teacher|同事|领导|老师|客户|上级",relation))
        self.explicit = set(k for k, rx in TYPES if rx.search(positive)) - {"羽毛球","相机"}
        self.free = free
        self.camera_kit = ("摄影" in self.topics and "相机" in self.reject_types
                           and not re.search("拍立得|胶片|相纸|instax|宝丽来|手机", positive, re.I))
        self.equipment = bool(re.search("器具|工具|设备|配件|装备",positive))
        self.event_only = bool(re.search("演唱会|音乐会|音乐节|演出门票|脱口秀|话剧|音乐剧|舞台剧|看演出|看展览|演奏会", positive))
        self.child_reading = self.child and "阅读" in self.topics
        self.primary_reader = self.child_reading and bool(PRIMARY_READER.search(
            request_text(payload) + " " + str(payload.get("relation_label") or "")))
        self.other_topics = self.topics - {"阅读"}
        self.drone = bool(re.search("航拍|无人机|大疆|DJI|Mavic|飞行器", positive, re.I))
        self.night_reader = "阅读" in self.topics and bool(re.search("睡前|夜读|床头|晚上|每晚|夜里|深夜", positive))
        self.reading_focus = self.topics == {"阅读"} and not self.child_reading
        self.cat_gear = self.topics == {"养猫"} and bool(re.search("养猫|家有猫|给猫|猫用|猫咪用|猫主子", positive))
        self.listen = self.topics == {"音乐"} and not re.search("录音|话筒|麦克风|唱歌|K歌|黑胶|唱片|CD|学英语",positive,re.I)
        self.snack = bool(re.search("吃零食|零食大礼包|爱吃零食|想送零食", positive)) and not self.topics
        self.specific = next((term for term in ("保温杯","护手霜","篮球包","画笔","鲜花","拼图","玩具") if term in positive), "")
        if self.specific == "护手霜" and (self.skip_skin or self.skip_hand_cream):
            self.specific = ""
        self.red_tea = "红茶" in positive
        self.no_tea = bool(re.search(r"茶叶|茶包",avoid) or re.search(NEG + r"[^，。；,;]{0,5}(?:茶叶|茶包)",free))
        self.focus = ("羽毛球包" if re.search("羽毛球(?:拍)?包|羽拍包",positive) and "羽毛球包" not in self.reject_types else
                      "羽毛球拍" if "羽毛球拍" in positive and "羽毛球拍" not in self.reject_types else
                      "摄影包" if re.search("相机包|摄影包", positive) and "摄影包" not in self.reject_types else
                      "咖啡滤杯" if "滤杯" in positive and "咖啡滤杯" not in self.reject_types else "")
        self.formal_rel = bool(re.search(
            r"teacher|boss|elder|colleague|client|老师|导师|领导|上司|老板|长辈|父母|同事|客户",
            " ".join(str(payload.get(k) or "") for k in ("recipient_relation", "relation_label", "relation_custom")),
            re.I,
        ))
        self.generic = not (self.topics or self.explicit or self.specific or self.child or self.snack)
        self.mood = next((_GIFT_MOODS[key] for key in payload.get("soft_preferences") or []
                          if isinstance(key, str) and key in _GIFT_MOODS), None)
        self.use_defaults = self.generic and not (self.takes_notes or self.item_words or self.wants_alcohol or self.wants_barware)
        self.no_extra = bool(self.topics or self.event_only or self.snack or self.specific or self.cash_only)

    def nonfood_only(self, row):
        # Shared by preview, workflow candidate pool and the final card check.
        tags = row.get("tags") or []
        if self.cash_only:
            return True
        name = str(row.get("title") or row.get("name") or "")
        material = name + " " + str(row.get("title_key") or "") + " " + str(row.get("materials") or "")
        flags = row.get("taboo_flags") or ""
        flag_tokens = {tok.strip().lower() for tok in (flags if isinstance(flags, (list, tuple, set)) else re.split(r"[|/,，,\s]+", str(flags))) if tok and str(tok).strip()}
        structured = isinstance(row.get("is_food"), bool) and ("taboo_flags" in row)
        food = bool(row.get("is_food") or "food" in tags or "tea" in tags)
        if self.no_alcohol and ("alcohol" in flag_tokens or "alcohol" in tags or (not structured and LIQUOR.search(material))):
            return True
        if self.no_fragrance:
            if "fragrance" in tags or "fragrance" in flag_tokens or row.get("standard_category") == "香氛蜡烛":
                return True
            cleaned_mat = UNSCENTED.sub("", material)
            if not food and FRAGRANT.search(cleaned_mat):
                return True
            if food and re.search(r"香水|香氛|香薰|扩香|香精|香膏|香囊|精油", cleaned_mat):
                return True
        if self.pregnant and re.search(r"口红|唇釉|唇膏|扩香石|香薰|精油|香水", material):
            return True
        if self.ban_flowers and FLOWER.search(material + str(row.get("allergens") or "")):
            return True
        if self.no_meat and MEAT.search(material):
            return True
        if self.no_animal:
            # The retail snapshot has no complete ingredient declarations. Do not
            # claim a packaged food is free of animal products by title alone.
            if food and ("diy" not in tags or ANIMAL_FOOD.search(material) or "取决于组合" in str(row.get("allergens"))):
                return True
            if ("animal_product" in (row.get("taboo_flags") or "") or "animal_product" in tags
                    or ANIMAL_MATERIAL.search(material)):
                return True
        if self.feathers:
            # A shuttle with no material listed may contain feathers. This does
            # not apply to a racket, bag or shirt merely named after the sport.
            subtype = row.get("subtype") or row.get("category")
            if (subtype == "蒸球器" or (subtype == "羽毛球" and not SYNTHETIC_SHUTTLE.search(material))
                    or re.search(r"羽毛(?!球)|鹅绒|鸭绒|羽绒|鹅毛|鸭毛",material)):
                return True
        if self.no_tea and ("tea" in tags or _is_tea_leaves(row)):
            return True
        if row.get("gift_type") == "diy" or "materials" in row or "diy" in tags:
            if any(rx.search(material) for rx in self.reject_text) or any(rx.search(material) for rx in self.reject_diy_text):
                return True
            if self.no_food_diy and ("food" in tags or row.get("is_food") or row.get("category") == "自制食品"):
                return True
            if self.no_scent_diy and ("fragrance" in tags or row.get("category") == "自制香氛"):
                return True
        if not (self.allergy or "食品" in self.reject_types):
            return False
        if row.get("is_food") or "food" in (row.get("tags") or []):
            return True
        if row.get("gift_type") == "diy" or "materials" in row:
            return bool(FOOD.search(str(row.get("name")) + str(row.get("materials"))))
        if "is_food" not in row:
            return bool(FOOD.search(str(row.get("category")) + str(row.get("title") or row.get("name"))))
        return False

    def excluded_by_struct(self, row):
        return any(pred(row) for pred in self.reject_preds)

    def fits(self, row):
        tags = row.get("interest_tags") or []
        if self.skip_skin and (row.get("category") == "护肤" or row.get("subtype") == "护肤"):
            return False
        if self.event_only or self.cash_only or row.get("category") == "包装用品":
            return False
        raw_title = str(row.get("title") or row.get("name") or "")
        if re.search(r"轮椅|拐杖|助听器|护理床", raw_title) and not re.search(r"轮椅|拐杖|助听器|护理床", getattr(self, "positive", "") or ""):
            return False
        if re.search(r"桌面[,，]|拉格开普|床架|衣柜|衣橱|餐桌|沙发床|双人床|床垫|鞋柜|橱柜|门板", raw_title):
            return False
        if self.snack and not row.get("is_food"):
            return False
        if self.equipment and row.get("is_food"):
            return False
        if "摄影" in self.topics and "摄影" in tags:
            name = row.get("title") or row.get("name") or ""
            if not self.drone and DRONE_ONLY.search(name):
                return False
            if (row.get("subtype") == "摄影包" and re.search("电脑|笔记本|平板|iPad|Macbook",name,re.I)
                    and not CAMERA_BAG.search(name)):
                return False
        if self.camera_kit and "摄影" in tags:
            name = row.get("title") or row.get("name") or ""
            if row.get("subtype") == "相纸":
                return False
            if (re.search("手机|自拍杆", name) and not re.search("相机|微单|单反|摄影机", name)):
                return False
        if self.focus and row.get("subtype") != self.focus:
            return False
        if self.topics and not self.topics.intersection(tags):
            return False
        name = str(row.get("title") or row.get("name") or "")
        short = str(row.get("title_key") or name)
        if self.cat_gear and not (CAT_GEAR.search(name) or CAT_GEAR.search(short)):
            return False
        if self.reading_focus and re.search("厨卫|折叠小推车|相机包|摄影包|随身听|收音机|趴睡枕|趴枕|MP[34]|手账礼盒|授权牌|聘书|毛绒挂件|商务礼品定制|摆件公司|迎客松|相片书|照片书|相框", short, re.I):
            return False
        if self.child_reading and "阅读" in tags and not self.other_topics.intersection(tags):
            # Do not treat a bonus bookmark, a school stationery tag or a
            # promotional mention of “children” as a readable book.
            if OFF_TOPIC_READING.search(short) or OFF_TOPIC_READING.search(name):
                return False
            if not READING_AID.search(short):
                if self.primary_reader and OUTSIDE_PRIMARY_READING.search(short):
                    return False
                if not (YOUTH_READING.search(short) or YOUTH_READING.search(name)):
                    return False
                if row.get("subtype") != "书籍" and not (READING_MATERIAL.search(short) or READING_MATERIAL.search(name)):
                    return False
        if self.snack and (not SNACK.search(short) or "alcohol" in (row.get("taboo_flags") or "")
                           or re.search(r"裱花专用|烘焙原料|烘焙专用|淡奶油|奶油原料|蛋糕预拌|代餐粉",short)):
            return False
        if self.specific == "鲜花" and (not re.search(r"鲜花|鲜切花",short)
                or re.search(r"永生花|人造|仿真|干花|毛线|丝绒|香皂|礼盒|花篮|玩具|陶瓷|香氛|水果|摆件|食品|花瓶|花桶|鲜花饼|蛋糕|毛毯|编织|针织|包装",short)):
            return False
        if self.specific == "玩具" and not re.search("玩具|积木|拼图|益智|乐高|玩偶|公仔",short):
            return False
        if self.specific == "护手霜" and self.no_fragrance and not UNSCENTED.search(name):
            return False
        if self.specific == "拼图" and re.search(r"相框|裱框|收纳|装裱|拼图框|画框|挂框",short):
            return False
        if self.specific in ("画笔","篮球包") and self.specific != row.get("subtype"):
            return False
        if self.specific in ("护手霜","保温杯") and self.specific not in short:
            return False
        if self.red_tea and SNACK.search(short):
            return False
        if self.colleague and re.search("床头柜|订婚|情侣|结婚|新婚|婚纱|爱人|双人床|内衣|睡衣|定情|求婚|婚庆|婚礼|婚房",short):
            return False
        if self.child and "拼图" in self.topics and not CHILD.search(name):
            return False
        if self.child and re.search(r"成人|成[年人]款|成年礼|男士|女士|轻奢|钻戒|内裤|文胸|[红白啤洋]酒|保健品",short):
            return False
        if self.school_age and re.search(r"新生儿|婴儿|婴幼儿|满月|抓周|周岁礼|百日|百天|幼儿园|宝宝|学步",short):
            return False
        if self.child and "首饰" in self.topics and not CHILD.search(short):
            return False
        if self.avoid_topics.intersection(tags) or self.nonfood_only(row):
            return False
        if self.excluded_by_struct(row):
            return False
        if self.reject_text or self.platonic or not self.child:
            if any(rx.search(name) or rx.search(short) for rx in self.reject_text):
                return False
            if self.platonic and ROMANTIC.search(name):
                return False
            if not self.child and CHILD.search(name):
                return False
        return True

    def mood_bonus(self, title):
        return 8 if self.mood and self.mood.search(title or "") else 0

    def preference_bonus(self, row):
        """Soft ranking only. Never drop an eligible gift or override a hard constraint."""
        title = row.get("title") or ""
        if self.takes_notes:
            display = row.get("title_key") or title
            if _paper_notebook(display):
                return 26
            if re.search("钢笔|签字笔|中性笔|书写套装", display):
                return 16
        if self.item_words and any(word in title for word in self.item_words):
            # A whisky glass is not a bottle of whisky.
            if not self.wants_alcohol or "alcohol" in (row.get("taboo_flags") or ""):
                # Sparse catalog tags can cost nine points for a missing relation.
                # A named item should still beat a high-quality generic preset.
                return 24
        if not self.generic:
            return 0
        kind = _needs_preference(title, row.get("standard_category"), row.get("category"),
                                 str(row.get("taboo_flags") or ""))
        if kind == "alcohol" and self.wants_alcohol:
            return 10
        if kind == "barware" and self.wants_barware:
            return 10
        if kind == "specialist":
            return -5
        if kind:
            return -18
        default = 6 if self.use_defaults and self.default_use and self.default_use.search(title) else 0
        return default + self.mood_bonus(title)

    def rows(self, rows, low, high):
        # A single file version per ranking. Live penalties still apply per SKU.
        feedback = _feedback_snapshot()
        for row in rows:
            try:
                price = float(row["price"])
            except (KeyError, TypeError, ValueError):
                continue
            if (low is not None and price < low) or (high is not None and price > high) or not self.fits(row):
                continue
            # Page lookup status affects the price disclosure, never the ranking.
            state = pricing(row, self.now, for_ranking=True)
            if state in {"expired", "blocked"}:
                continue
            bonus = {"reference": 2, "indexed": 1, "review": -2, "undated": -3}[state]
            if row.get("url_type") == "listing":
                bonus -= 2
            quality_score = row.get("quality_score")
            fb_delta = _quality_feedback_delta(
                row.get("product_id") or row.get("id"),
                occasion=self.occasion_label,
                relation=self.relation_label, snapshot=feedback,
            )
            if isinstance(quality_score, (int, float)):
                base_q = min(5.0, max(1.0, float(quality_score)))
                bonus += int((base_q - 3) * 3)
            # Add feedback bonus independently so quality_score=5 items still benefit from scene popularity.
            if fb_delta:
                bonus += int(fb_delta * 3)
            if row.get("subtype") in self.explicit:
                bonus += 10
            if self.red_tea and row.get("is_food") and "红茶" in row.get("title_key",""):
                bonus += 16
            if self.child and CHILD.search(row.get("title","")):
                bonus += 15
            if self.formal_rel and re.search(r"设定集|画集|设计稿|收藏卡|插画集|漫画周边|盲盒|二次元|cosplay", row.get("title", ""), re.I):
                bonus -= 12
            if self.colleague and self.use_defaults:
                if re.search("保温杯|随行杯|咖啡杯|笔记本|签字笔|桌面收纳|文具套装",row.get("title_key","")):
                    bonus += 8
            if self.topics:
                if self.reading_focus:
                    if READING_AID.search(row.get("title_key") or row.get("title", "")):
                        bonus += 7
                    if self.night_reader and re.search("阅读灯|看书灯|书灯|夹书灯|台灯", row.get("title", "")):
                        bonus += 12
                    if re.search("设定集|画集|设计稿|收藏卡|插画集|漫画周边|盲盒|人体绘画|自驾游", row.get("title", "")):
                        bonus -= 9
                if self.listen:
                    if re.search("音箱|音响|耳机|八音盒|音乐盒", row.get("title", "")):
                        bonus += 4
                    elif re.search("麦克风|话筒|学英语|收纳盒", row.get("title", "")):
                        bonus -= 10
                if row.get("subtype") in {"球服", "运动鞋", "运动袜","运动周边"} and not self.explicit:
                    bonus -= 3
                if "羽毛球" in self.topics and row.get("subtype") in {"羽毛球包","羽毛球","握把带","拾球器"}:
                    bonus += 3
                if "手冲咖啡" in self.topics and row.get("subtype") in {"手冲壶","咖啡滤杯","分享壶","手冲套装","咖啡秤","磨豆机"}:
                    bonus += 4
                if "摄影" in self.topics and row.get("subtype") in {"摄影包","镜头清洁","相机背带","脚架","拍摄灯"}:
                    bonus += 3
            elif row.get("batch") == "public" and not self.explicit:
                # Specialty accessories need a positive signal.
                bonus -= 4
            yield row, bonus + self.preference_bonus(row)


# Guidance is attached to a product class. It is not a seller claim.
USAGE = {
    "猫抓板": ("放在猫咪常磨爪或睡醒后活动的地方，平时也方便替换。", "核对猫咪体型、材质和底座是否稳固"),
    "猫隧道": ("留一段空地给猫咪钻藏或追逐，用完可以收进角落。", "确认通道直径和家里可用空间"),
    "逗猫棒": ("可以在居家互动时带着猫咪追逐，玩完收好。", "确认连接牢固，避免小部件脱落"),
    "电子阅读器": ("出门可以把多本书带在身边，适合经常换着读的人。", "核对可用书源、屏幕尺寸与保修"),
    "音箱": ("把常听的歌放给朋友一起听，也可以留在书桌边使用。", "确认供电方式、音源接口和摆放空间"),
    "耳机": ("通勤或独处时听歌，不用占用公共空间。", "确认接口、佩戴习惯与设备兼容性"),
    "手冲咖啡": ("可以在日常冲煮时使用，适合已有手冲习惯的人。", "先确认具体用途和现有器具是否重复"),
    "手机支架": ("可以在桌边固定手机，拍合照或记录日常。", "确认手机型号、手机壳和固定方式是否适配"),
    "屏幕挂灯": ("桌面空间有限时，可以把阅读灯装在显示器上。", "核对屏幕厚度、曲率和供电接口"),
    "CD播放器": ("如果对方收藏实体唱片，可以把常听的专辑放回桌边播放。", "确认光盘格式与音频输出方式"),
    "回音壁": ("常在家看电影时，可以搭配电视使用。", "核对电视接口与摆放宽度"),
    "登山杖": ("适合已有用杖习惯的徒步者，收起后可随包携带。", "核对长度、收纳方式和单支或成对出售"),
    "徒步背包": ("短途徒步可以集中收纳水壶和备用衣物。", "确认日常负重、背长与容量"),
    "户外帽": ("户外活动时方便随身带着。", "先确认头围、帽型和季节"),
    "羽毛球包": ("去球馆时可以把球拍和随身物品一起带走。", "确认拍数、拍长和背负方式"),
    "羽毛球": ("常打球会消耗训练用球，补上常用的一筒就能带去下一场。", "核对球速、材质和每筒数量"),
    "握把带": ("手胶会磨损，备几条可以在下次训练前换掉。", "确认喜欢干性还是黏性手感"),
    "球线": ("重新穿线时可以直接用上，适合知道对方常用线型时送。", "确认线径、线型和穿线需求"),
    "羽毛球拍": ("球拍手感差异很大，知道对方惯用的重量和握把规格时更好选。", "确认重量、平衡点和握把规格"),
    "拾球器": ("练习多球时可以集中收球，减少来回弯腰捡球的次数。", "确认球馆场地和携带尺寸"),
    "蒸球器": ("适合干燥环境中有养球习惯的球友。", "先确认对方是否使用天然羽毛球"),
    "运动毛巾": ("训练时可以放在场边，休息时方便擦汗。", "确认尺寸与面料"),
    "咖啡秤": ("手冲时能记录粉量和注水量，方便下次复现喜欢的风味。", "确认秤面放得下常用分享壶"),
    "咖啡滤杯": ("换一个滤杯，可以用同一支豆子比较不同的萃取效果。", "确认杯型、冲煮份量与适配滤纸"),
    "手冲壶": ("细水流更容易控制落点，适合练习分段注水。", "确认容量和加热方式"),
    "手冲套装": ("刚开始练习手冲时，成套器具可以少花些时间分别选配。", "逐项核对套装内容，避免买重"),
    "分享壶": ("冲好后可以先混匀咖啡，再分给一起喝的人。", "确认容量和滤杯底座尺寸"),
    "磨豆机": ("可以在冲煮前现磨，也能按豆子和滤杯调整研磨方案。", "确认研磨档位和单次容量"),
    "滤纸": ("经常手冲会持续消耗滤纸，买对型号就用得上。", "核对滤杯形状和号数"),
    "摄影包": ("外出拍摄时可以分开收纳机身和配件，换地点时更好拿取。", "对照机身和最长镜头确认内尺寸"),
    "镜头清洁": ("外拍回来可以用来清理器材表面的灰尘。", "确认适用部位和清洁方式"),
    "相机背带": ("走街串巷拍照时，背带或腕带能让相机随手可取。", "核对连接口和整套器材的重量"),
    "脚架": ("拍夜景、长曝光或合照时，可以固定机位。", "核对接口、承重和收纳长度"),
    "拍摄灯": ("拍人像或静物时，补光可以改善暗部细节。", "核对机身接口、电源和触发方式"),
    "相纸": ("喜欢拍立得的人可以在下次出门时直接补充耗材。", "先确认相机型号和相纸规格"),
    "篮球包": ("去球场时方便把篮球和随身物品一起带走。", "核对常用篮球的尺寸"),
    "旅行枕": ("长途出行时，可以在车上或飞机上用来支撑颈部。", "核对收纳体积和高度"),
    "颜料": ("可以用来尝试新的配色，也能补充常用色。", "确认常用媒介和色号"),
    "画笔": ("不同笔型能画出不同的笔触，适合搭配常用画材。", "确认常用画材与笔型"),
    "绘画本": ("随身带着方便记录路上看到的构图。", "确认纸张克重和常用画材"),
    "运动鞋": ("运动时鞋底和脚感很重要，知道对方惯穿的鞋款时更好挑。", "确认尺码、脚宽和场地类型"),
    "电子书保护套": ("阅读器放进通勤包时，可以减少与其他物品的摩擦。", "核对阅读器型号及机身尺寸"),
    "书灯": ("晚上读书时可以单独照亮书页。", "确认固定方式、亮度和充电接口"),
    "书签": ("读到一半就能标记进度，随书附上一句题赠也合适。", "确认材质和厚度"),
    "书立": ("书桌上的常用书能立起来收好，随手就能翻阅。", "确认书架深度和书本高度"),
    "瑜伽垫": ("适合在家或带去练习室做地面动作。", "确认厚度、防滑材质和收纳长度"),
    "拼图": ("如果喜欢慢慢拼出完整画面，可以一起留个周末完成它。", "确认片数和拼好后的尺寸"),
    "键盘": ("常用电脑时，键位布局和按键手感会直接影响日常体验。", "确认布局、连接方式和轴体偏好"),
    "游戏手柄": ("适合经常玩支持手柄操作的游戏。", "先核对平台和游戏的兼容性"),
    "茶具": ("平时在家或办公室泡茶都能用上，成套礼盒摆出来也比较得体。", "核对材质、套组件数和易碎包装防护"),
    "茶饮": ("日常待客或独处小憩都能冲泡，独立包装更方便取用和保存。", "确认茶叶品类、生产日期和对方饮茶习惯"),
    "糕点": ("适合下午茶或全家分享，礼盒装拿在手里体面又不易出错。", "核对保质期、配料表及坚果/蛋奶过敏原"),
    "花礼": ("摆在客厅或书桌边能立刻提亮氛围，兼具仪式感和观赏性。", "确认花材保存方式、礼盒尺寸及是否对花粉敏感"),
    "摆件": ("放在玄关、书架或办公桌上做点缀，不挑尺码也不易闲置。", "核对材质重量、摆放尺寸和装修风格是否协调"),
    "首饰": ("日常通勤或聚会都能搭配佩戴，小巧精致且有纪念意义。", "确认材质是否易过敏、链长/戒圈尺码及退换政策"),
    "家居日用": ("每天居家或办公都会高频用到，属于实用又耐看的稳妥选择。", "确认容量规格、材质安全及是否与现有用品重复"),
    "家居": ("能直接提升居家舒适度，适合乔迁、节日或日常贴心慰问。", "核对尺寸规格、颜色风格和家居空间适配度"),
    "护肤": ("日常护理消耗快、实用度高，成套礼盒更显用心。", "确认肤质适用范围、是否含香精及保质期"),
    "香氛": ("点亮居家或车内氛围，下班回家闻到柔和香气很放松。", "先确认对方对香调的偏好，避开对气味敏感人群"),
    "相框": ("把珍贵合照或纪念瞬间装裱起来，摆在桌边每天都能看到。", "核对适配照片尺寸、摆放方式和材质质感"),
    "收纳": ("帮书桌或居家空间归置杂物，整洁顺手且不挑个人尺码。", "确认外部尺寸、分格结构与摆放位置是否合适"),
    "保健相关": ("适合表达对长辈或亲友日常健康的关心，温和实用。", "核对适用人群、配料说明及长辈饮食禁忌"),
    "综合礼品": ("礼盒搭配完整，拆箱有仪式感，适合节日或正式场合送礼。", "核对礼盒内具体包含件数与实用匹配度"),
    "相机": ("方便随手记录旅行和日常片段，留住有温度的影像。", "核对成像素质、配套存储卡/相纸及保修说明"),
    "鼠标": ("每天办公或娱乐都会握在手里，顺手度和静音表现很加分。", "确认手型大小、连接方式（蓝牙/接收器）与系统兼容"),
    "服饰": ("换季或日常穿搭实用，选经典色和宽松版型更稳妥。", "提前核对尺码、面料成分及是否支持退换"),
    "球服": ("常去球馆训练换洗需求高，速干透气面料实战很实用。", "确认身高体重对应尺码及袖型版型"),
    "台灯": ("书桌工作或床头夜读都能护眼补光，实用周期长。", "确认供电方式（插电/充电）、色温调节与底座占地"),
    "照片打印机": ("手机里喜欢的合照随时就能印出来留作纪念，聚会也很出片。", "核对配套相纸规格、耗材成本和手机连接方式"),
    "植物花盆": ("给居家窗台或阳台添一抹绿意，适合爱养花草或刚搬新家的人。", "核对盆口直径、是否有排水孔及搬运防碎包装"),
    "休闲毯": ("客厅追剧、午休小憩或空调房盖腿都舒服，四季实用。", "确认尺寸大小、面料手感及是否支持机洗"),
    "蓝牙音响": ("居家放歌或桌面陪伴都很惬意，体积小巧不占地方。", "确认续航时长、连接稳定性与音质取向"),
    "咖啡套装": ("成套配齐冲煮器具，不用自己东拼西凑，送人很有整体感。", "核对套装包含配件清单，避免和已有器具重复"),
    "投影幕布": ("在家看电影时能明显提升画面平整度和观影氛围。", "核对房间墙面宽度、安装方式（免打孔/支架）和尺寸"),
    "现代装饰画": ("挂在客厅或卧室墙面能快速提升空间格调。", "核对画面尺寸、画框材质及墙面悬挂方式"),
    "书籍": ("适合安静独处或通勤翻阅，能长久留在书架上。", "确认对方是否已读过同册，并核对装帧版本"),
    "母婴": ("围绕宝宝日常起居与成长阶段设计，实用消耗快。", "核对适用月龄/尺码、安全认证及材质亲肤性"),
    "数码": ("日常工作娱乐高频使用，属于质感明显的实用升级。", "确认设备接口、系统兼容性与官方保修范围"),
    "定制品": ("带有专属刻字或纪念信息，心意独一无二。", "确认定制文字拼写无误、制作工期与不可退换规则"),
    "文具": ("学习或办公每天都能顺手用到，颜值高也不挑尺码。", "确认笔尖粗细、纸张克重或套装具体件数"),
    "礼品套装": ("礼盒搭配齐全、拆箱体面，适合节日或正式拜访。", "核对礼盒内每件单品清单，避免实用性落空"),
    "相册": ("用来收纳珍贵合照或纪念票根，越翻越有温度。", "确认可容纳照片尺寸、页数及内页材质"),
    "纪念品": ("自带城市或文化IP印记，轻巧好带且具收藏意义。", "核对材质做工、礼袋包装与场景寓意是否得体"),
    "按摩用品": ("下班或运动后用来放松肩颈腰背，长辈和上班族都受用。", "确认力度档位、供电方式及适用人群禁忌"),
    "绘画": ("适合日常速写、水彩或解压创作，消耗快不易闲置。", "确认对方常用画材媒介与纸张/颜料规格"),
    "运动水壶": ("跑步、球馆训练或通勤随时补水，实用度很高。", "确认容量大小、防漏设计与材质是否耐热水"),
    "烘焙模具": ("周末在家做点心可以直接用上，耐用好清洗。", "确认尺寸是否放进常见家用烤箱及涂层安全"),
    "食品礼盒": ("适合全家或办公室分享，包装得体且心意直白。", "核对保质期、配料表与坚果/蛋奶/酒精等禁忌"),
    "鼠标垫": ("立刻提升书桌整洁度和操作顺滑感，颜值也加分。", "确认桌面可用尺寸、厚度及是否锁边防起翘"),
    "麦克风": ("线上会议、K歌或录播都能明显改善收音清晰度。", "确认连接接口（USB/Type-C/3.5mm）与设备兼容"),
}


_PAPER_NOTE = re.compile(r"记事本|笔记本(?!电脑|支架|内胆|保护|收纳|散热|包)|手账本|会议本")


def _paper_notebook(name):
    return _PAPER_NOTE.search(name) and not re.search("电脑|支架|扩展坞|内胆|散热|键盘|鼠标|转接|保护壳", name)


_UNSUPPORTED = re.compile(
    r"保证|绝对|一定会|零风险|无副作用|包治|根治|治愈失眠|舒缓疼痛|缓解疼痛|改善睡眠|不过敏|无刺激|锁水|美白|祛痘|抗皱|抗衰|降血|疗效|"
    r"比普通|比一般|全网|最低价|次日达|立刻见效|更耐用|提升免疫|稳固不易|不易散落"
)
# These are suggestions, not promises about an undocumented spec or outcome.
_TITLE_USES = (
    (r"国际象棋", "可以约一局国际象棋。送之前先问清对方平时下的是哪种棋。"),
    (r"围棋|象棋|五子棋|棋盘", "适合和家人朋友对弈，先核对棋种和棋盘规格。"),
    (r"香水.*身体乳", "套装名里同时有香水和身体乳，适合想试同系列不同单品的人。先核对每件的容量。"),
    (r"香水.*蜡烛", "品名同时提到香水和蜡烛，先核对套装内容，再问问对方是否也用香氛蜡烛。"),
    (r"车载香薰挂件", "适合已经习惯在车里用香氛的人。先看看是否有合适的位置悬挂，不能影响视线。"),
    (r"车载香薰", "如果车主常用车载香薰，可以先确认安装方式，也要问问同车的人能否接受香味。"),
    (r"扩香石", "适合想在固定角落放香氛的人。下单前核对是否附香液、香调能否自选。"),
    (r"便携香水", "适合把常用香水带出门补香，先核对香型和每瓶的容量。"),
    (r"香水|香薰|香氛|扩香石", "香味很看个人偏好，可以先对照对方常用的香调，再决定选哪款。"),
    (r"手霜", "可以放在洗手台旁或办公桌上，洗手后顺手取用。选之前先确认是否偏好无香款。"),
    (r"水乳.*洁面", "适合想把洁面和后续护肤一起补齐的人。先确认对方是否用这一系列。"),
    (r"视黄醇.*水乳", "品名标有视黄醇，适合按对方指定的系列补货。不清楚肤质和常用款时，先问清再买。"),
    (r"水乳", "水乳套装适合按常用系列补货。先核对肤质、具体版本和各款容量。"),
    (r"护肤|修护套装|面霜|面膜|精华液", "如果对方已有常用的护肤系列，可以按原款补充。先确认肤质和具体款式。"),
    (r"口红|唇釉|唇膏", "可以对照对方常用的色号挑选，先确认偏好的颜色和质地。"),
    (r"蛋糕滤杯", "这是手冲咖啡用的滤杯，先核对滤纸的形状、尺寸和冲煮份量。"),
    (r"咖啡滤杯|手冲滤杯|滴滤杯", "手冲咖啡时用来放滤纸和咖啡粉。先核对滤纸形状和每次冲几杯。"),
    (r"智能咖啡秤", "可以称量咖啡粉和水。若对方想用手机记录冲煮过程，先确认这款是否支持连接。"),
    (r"咖啡秤", "手冲时可以称咖啡粉和注水量，方便下次复现同一杯的粉水比例。"),
    (r"书签.*花瓶", "喜欢中式图案的话，可以把这枚花瓶主题的书签夹在一本诗集里送出。"),
    (r"晶石书签", "晶石书签可以搭配一本画册。若经常把书放进背包，先看装饰部分会不会压到纸页。"),
    (r"镂空书签", "镂空图案适合搭配一本书一起送，先看边缘是否平整，避免勾到书页。"),
    (r"黄铜书签", "适合给习惯读纸质书的人标记进度。夹在薄书页里之前，可以先试试书签的厚度。"),
    (r"书签", "可以把书签夹在想分享的那一页，附上一句写给对方的话。"),
    (r"手账文具|文具手账", "可以用来做每周计划，也可以把你们约好的下次见面日期写进手账。"),
    (r"文具礼盒", "适合做笔记或整理手账，挑选时可以先看看套装里有哪些文具。"),
    (r"对杯", "可以一人一只，见面时一起喝杯茶或咖啡。"),
    (r"干湿分离.*包", "运动后可以把换下的衣物分开放，先看看分隔袋能不能装下常带的装备。"),
    (r"经典桌游", "如果朋友平时常组桌游局，先问问有没有这款基础版，再决定要不要送。"),
    (r"聚会桌游", "适合带去朋友聚会，挑选时可以按常见人数和单局时长来判断。"),
    (r"桌游|聚会卡牌", "下次聚会可以直接拿出来玩，先看看常来的几个人能不能一起参加。"),
    (r"保温杯.*显温|显温.*保温杯", "想在喝之前先看水温，可以考虑显温款。下单前确认杯盖的清洗和供电方式。"),
    (r"保温杯.*刻字|刻字.*保温杯", "杯身可以考虑刻一句短祝福。下单前确认刻字范围、交期和退换条件。"),
    (r"温控.*手冲壶", "适合想对比不同水温冲煮效果的人。先核对温度调节范围和容量。"),
    (r"保温杯", "适合把饮品带到教室或办公室，先看看容量和杯口是否合用。"),
    (r"白毫银针", "如果对方常喝白茶，可以和家人一起泡一壶。挑选前核对产地、年份和净重。"),
    (r"茶水分离杯", "可以按自己的口味决定泡多久，再把茶叶和茶汤分开。"),
    (r"陶瓷旅行茶具", "可以带去短途旅行时泡茶。陶瓷件打包时要留意杯壶之间有没有隔层。"),
    (r"旅行茶具", "出门也想泡茶时可以带上一套，挑选前先看收好后的尺寸和重量。"),
    (r"坚果.*罐|罐装.*坚果", "罐装坚果适合放在家里待客，先看看每罐的种类和配料。"),
    (r"坚果.*无果干", "品名注明无果干，适合只想吃坚果的人。先核对实际配料和过敏原。"),
    (r"纯坚果", "如果对方偏爱纯坚果，可以比较果仁种类、调味方式和每份的重量。"),
    (r"每日坚果", "可以分几次当作工作或学习间隙的小食，先看每份的配料和包装方式。"),
    (r"坚果", "适合分给家人一起尝，先确认有没有需要避开的坚果。"),
)
_TITLE_USES = tuple((re.compile(pattern), message) for pattern, message in _TITLE_USES)


def _grounded_use(row, query):
    name = str(row.get("title_key") or row.get("title") or "")
    if "花盆" in name:
        size = re.search(r"(\d+(?:\.\d+)?)\s*厘米", str(row.get("title") or ""))
        note = str(row.get("fit_note") or "")
        if "内盆" in note:
            return "可以考虑把现有的育苗盆套进去，先核对内径和排水方式，避免积水。"
        if "排水孔" in note:
            return "如果打算直接装土种植，先确认底部有排水孔，摆在室内还要考虑接水托盘。"
        if "易碎" in note:
            return "送给常在窗台打理绿植的人，可以先量窗台宽度。寄送前问清防撞包装和破损补寄方式。"
        if "盆体较大" in note:
            return "如果想给阳台上的大盆绿植换个外盆，先量好摆放位置，给搬动和浇水留些空间。"
        if size and "现有植物盆" in note:
            return "当作装饰外盆送，可以先问对方现有花盆最宽处的尺寸，再核对这款的内径。"
        if size:
            return f"商品标题标有 {size[1]} 厘米，先确认指的是口径还是高度，再和现有花盆比一比。"
        return "想给现有绿植换个外盆，可以先量内盆，再确认底部是否有排水孔。"
    if "坚果" in name:
        portions = re.search(r"(\d+)包", name)
        if portions:
            return f"品名标有 {portions[1]} 包，适合分给几个人尝。先核对每包的配料和过敏原。"
    if _paper_notebook(name):
        return ("做会议记录时，可以把决定、负责人和截止日期分栏记下来，散会后逐项跟进。"
                if query.takes_notes else "可以用来记笔记、列待办，或写下每周计划。")
    if query.takes_notes and re.search("钢笔|签字笔|中性笔", name):
        return "做会议记录时可以随手标出重点，和一本常用的笔记本搭配。"
    if "下棋" in query.positive and re.search("象棋|围棋|五子棋|棋盘", name):
        if "国际象棋" in name:
            return "你提到了下棋。这套是国际象棋，先确认棋种，再约个下午一起对弈。"
        return "这款可以用来对弈。挑选时问问对方平时下哪种棋、习惯用多大的棋盘。"
    for rx, message in _TITLE_USES:
        if rx.search(name):
            return message
    return ""


def use_case(row, query):
    custom_reason = str(row.get("gift_reason") or "").strip()
    custom_note = str(row.get("fit_note") or "").strip()
    subtype = row.get("subtype")
    reason, caution = USAGE.get(subtype, ("", ""))
    final_reason = _grounded_use(row, query) or custom_reason or reason
    if _UNSUPPORTED.search(final_reason):
        final_reason = reason if reason and not _UNSUPPORTED.search(reason) else (
            "先核对这款的规格和用途，再看看对方手边有没有同类物品。")
    final_caution = custom_note or caution
    if not final_reason:
        return "", ""
    if not custom_reason and query.topics and not query.topics.intersection(row.get("interest_tags") or []) and subtype not in {
        "茶具", "茶饮", "糕点", "花礼", "摆件", "首饰", "家居日用", "家居", "护肤", "香氛",
        "相框", "收纳", "保健相关", "综合礼品", "台灯", "植物花盆", "休闲毯", "蓝牙音响", "咖啡套装",
        "书籍", "礼品套装", "相册", "纪念品", "按摩用品", "食品礼盒", "定制品", "文具"
    }:
        return "", ""
    return final_reason, final_caution
