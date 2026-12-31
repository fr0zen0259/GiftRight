"""Single source of truth for GiftRight copy quality & separation rules.

Shared by:
  - assets_source/scripts/run_all_gates.py
  - catalog rewrite/cleanup scripts
  - backend validation checks
"""
import re

BANNED_CLICHES = [
    "拿得出手", "不踩雷", "很实用", "挺实用", "日常用得上", "有面子", "不会出错",
    "小巧精致", "质感在线", "颜值在线", "诚意满满", "心意满满", "仪式感", "闭眼入",
    "万能之选", "送礼佳品", "很体面", "挺体面", "挺实在", "很实在", "很讨喜", "挺讨喜",
    "不突兀", "刚刚好", "恰到好处",
]

# Robotic "don't buy it if you don't use it" filler that does NOT belong in 推荐理由.
DISCOURAGE_RE = re.compile(
    r"不用.{0,8}的人|会闲置|容易闲置|放着吃灰|容易吃灰|落灰|"
    r"不必考虑|没必要买|意义有限|未必用得上|未必习惯|大概无感|大概会觉得|"
    r"不喝.{0,6}就|只爱.{0,6}的人|只喝.{0,6}的人|用不上|不适合.{0,20}的人|"
    r"不太适合|挑嘴的人|懒得.{0,6}的人|不爱.{0,8}的人别选|就别硬凑|就别勉强|"
    r"纯功能的人|只追求.{0,6}的人"
)

# Safety / operational / storage cautions that belong strictly in 留意 (fit_note / caution_optimized).
CAUTION_IN_GR_RE = re.compile(
    r"孕妇|哺乳|过敏|敏感|呼吸道|哮喘|糖尿病|控糖|高血压|痛风|尿酸|双硫仑|药物|"
    r"避开|忌口|禁用|慎选|小心|防摔|防震|防潮|易碎|易磕碰|易氧化|需加固|"
    r"先确认|先问|核对|保修|清洗|存放|密封|低温|"
    r"保质期|临期|过期|误吞|窒息|烫伤|漏电|电压|功率|酒精|咖啡因"
)

NARROW_REL_RE = re.compile(
    r"送长辈|送女友|送男友|送老公|送老婆|送小孩|送同事|送朋友|送闺蜜|送妈妈|送爸爸"
)

WISH_RE = re.compile(r"(?<!不)愿(?!意)|祝您|祝你|送你|陪你")
PRICE_RE = re.compile(r"\d+\s*元|¥\s*\d+|￥\s*\d+")


def to_bullets(text):
    return [s.strip() for s in re.split(r"[。！？；\n]+", str(text or "")) if len(s.strip()) >= 2]
