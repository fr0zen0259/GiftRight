"""Full-catalog (8,218 items) offline evaluation script for GiftRight R8.

Runs 24 high-frequency + long-tail scenarios against the real R8 catalog
via app.build_fast_preview(), measuring latency (P50/P95), budget compliance,
custom avoid-term compliance, hard-preference compliance, and Top-8 category diversity.

Usage (from GiftRight-Release-1216-R8\\GiftRight):
    runtime\\python.exe app\\eval\\run_full_catalog_eval.py
"""
import json
import os
import re
import statistics
import sys
import time
from pathlib import Path

EVAL_DIR = Path(__file__).resolve().parent
APP_DIR = EVAL_DIR.parent
OUT_PATH = EVAL_DIR / "full_catalog_eval_results.json"

os.environ["GIFTRIGHT_LOCAL_ONLY"] = "1"
for _k in ("DIFY_API_KEY", "DIFY_BASE_URL", "DIFY_CHAT_API_KEY"):
    os.environ.pop(_k, None)

os.chdir(APP_DIR)
sys.path.insert(0, str(APP_DIR))
import app  # noqa: E402


SCENARIOS = [
    # 3 roadshow core scenarios
    {"id": "S01_badminton_grad", "occasion": "graduation", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 150, "free_text": "喜欢打羽毛球，平时每周打三次球，下个月毕业。",
     "avoid_custom": "不要羽毛球拍", "check_avoid_rx": r"(?:羽毛球拍|羽拍)(?![包袋套线胶盒架])"},
    {"id": "S02_pourover_bday", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 300, "free_text": "平时喜欢手冲咖啡，周末常自己在家冲煮。",
     "avoid_custom": "不要咖啡豆", "check_avoid_rx": r"咖啡豆"},
    {"id": "S03_photo_bday", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 300, "free_text": "喜欢摄影扫街，已经有微单相机。",
     "avoid_custom": "不要相机机身", "check_avoid_rx": r"微单机身|单反机身|相机机身"},
    # Long-tail & constraint-heavy scenarios
    {"id": "S04_teacher_thanks", "occasion": "teacher_day", "recipient_relation": "teacher", "gift_mode": "purchased",
     "budget_min": 80, "budget_max": 200, "free_text": "研究生导师，平时爱喝茶、看书、偶尔打羽毛球。",
     "avoid_custom": "不要酒", "hard_preferences": ["non_alcoholic"], "check_avoid_rx": r"红酒|白酒|啤酒|洋酒"},
    {"id": "S05_elder_housewarming", "occasion": "housewarming", "recipient_relation": "elder", "gift_mode": "purchased",
     "budget_min": 150, "budget_max": 350, "free_text": "退休长辈乔迁新居，喜欢喝茶养花。",
     "avoid_custom": "不要钟表，不要刀具", "check_avoid_rx": r"时钟|台钟|闹钟|手表|菜刀|剪刀"},
    {"id": "S06_halal_colleague", "occasion": "new_job", "recipient_relation": "colleague", "gift_mode": "purchased",
     "budget_min": 80, "budget_max": 180, "free_text": "新同事入职，平时喜欢办公桌面收纳和喝咖啡。",
     "hard_preferences": ["halal", "non_alcoholic"], "check_avoid_rx": r"猪肉|火腿|培根|红酒|白酒|啤酒"},
    {"id": "S07_no_fragrance_visit", "occasion": "hospital_visit", "recipient_relation": "elder", "gift_mode": "purchased",
     "budget_min": 60, "budget_max": 160, "free_text": "探病慰问长辈，平时喜欢安静阅读和保温实用物品。",
     "hard_preferences": ["avoid_fragrance"], "check_avoid_rx": r"香薰|香水|香氛|精油"},
    {"id": "S08_low_budget_student", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 30, "budget_max": 80, "free_text": "大学室友，喜欢写手账、看书、听音乐。",
     "avoid_custom": "不要盲盒", "check_avoid_rx": r"盲盒"},
    {"id": "S09_no_thermos_office", "occasion": "birthday", "recipient_relation": "colleague", "gift_mode": "purchased",
     "budget_min": 80, "budget_max": 180, "free_text": "程序员同事，平时久坐办公、爱喝咖啡。",
     "avoid_custom": "不要保温杯", "check_avoid_rx": r"保温杯"},
    {"id": "S10_vegetarian_friend", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 60, "budget_max": 150, "free_text": "素食朋友，喜欢烘焙和喝茶。",
     "hard_preferences": ["vegetarian"], "check_avoid_rx": r"牛肉|猪肉|肉干|肉脯|香肠|海鲜"},
    {"id": "S11_no_animal_vegan", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 260, "free_text": "环保主义朋友，平时喜欢通勤背包和露营。",
     "hard_preferences": ["no_animal_products"], "check_avoid_rx": r"(?<!仿)(?<!人造)(?:真皮|牛皮(?!纸)|羊皮|羽绒|鸭毛|鹅毛)"},
    {"id": "S12_allergy_nut_free", "occasion": "chinese_new_year", "recipient_relation": "elder", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 250, "free_text": "新年拜访亲戚，对坚果和花生过敏。",
     "hard_preferences": ["allergy_free"], "avoid_custom": "坚果、花生", "check_avoid_rx": r"坚果|花生|核桃|巴旦木|腰果"},
    {"id": "S13_painting_lover", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 80, "budget_max": 220, "free_text": "喜欢水彩画和速写，周末常去公园写生。",
     "avoid_custom": "不要画架", "check_avoid_rx": r"画架"},
    {"id": "S14_reading_commute", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 50, "budget_max": 150, "free_text": "每天地铁通勤看书，喜欢纸质书和夜读。",
     "avoid_custom": "不要台灯", "check_avoid_rx": r"台灯"},
    {"id": "S15_fitness_runner", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 260, "free_text": "每周夜跑三次，正在备战半程马拉松。",
     "avoid_custom": "不要跑鞋", "check_avoid_rx": r"(?:跑鞋|运动鞋)(?![袋包垫盒架])"},
    {"id": "S16_couple_anniversary", "occasion": "anniversary", "recipient_relation": "partner", "gift_mode": "purchased",
     "budget_min": 150, "budget_max": 400, "free_text": "恋爱两周年纪念，平时一起做饭、拍拍立得。",
     "avoid_custom": "不要鲜花", "check_avoid_rx": r"鲜花|花束"},
    {"id": "S17_wedding_friend", "occasion": "wedding", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 200, "budget_max": 500, "free_text": "好朋友新婚，喜欢在家下厨、布置客厅。",
     "avoid_custom": "不要白色包装，不要刀具", "check_avoid_rx": r"菜刀|剪刀"},
    {"id": "S18_diy_graduation", "occasion": "graduation", "recipient_relation": "friend", "gift_mode": "diy",
     "budget_min": 20, "budget_max": 100, "free_text": "想亲手做一份毕业纪念礼物，平时一起打球拍照。"},
    {"id": "S19_diy_teacher", "occasion": "teacher_day", "recipient_relation": "teacher", "gift_mode": "diy",
     "budget_min": 20, "budget_max": 100, "free_text": "教师节想亲手做一份有心意的纪念手作，老师爱喝茶看书。"},
    {"id": "S20_diy_coffee", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "diy",
     "budget_min": 20, "budget_max": 120, "free_text": "朋友爱手冲咖啡，想亲手做一个和咖啡有关的礼物。"},
    {"id": "S21_camping_weekend", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 120, "budget_max": 300, "free_text": "喜欢周末露营、户外徒步和野餐。",
     "avoid_custom": "不要帐篷", "check_avoid_rx": r"帐篷"},
    {"id": "S22_music_lover", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 100, "budget_max": 300, "free_text": "喜欢听黑胶和古典音乐，在宿舍常听歌。",
     "avoid_custom": "不要耳机", "check_avoid_rx": r"耳机(?![包盒套架线])"},
    {"id": "S23_tea_boss", "occasion": "mid_autumn", "recipient_relation": "boss", "gift_mode": "purchased",
     "budget_min": 150, "budget_max": 350, "free_text": "中秋送部门领导，平时在办公室爱喝乌龙茶。",
     "avoid_custom": "不要月饼，不要酒", "hard_preferences": ["non_alcoholic"], "check_avoid_rx": r"月饼|红酒|白酒|啤酒"},
    {"id": "S24_cat_owner_bday", "occasion": "birthday", "recipient_relation": "friend", "gift_mode": "purchased",
     "budget_min": 60, "budget_max": 180, "free_text": "养了两只猫，平时宅家喜欢拼图、看电影、喝热饮。",
     "hard_preferences": ["avoid_fragrance"], "check_avoid_rx": r"香薰|香水|精油"},
]


def run():
    health = app.catalog_health()
    latencies = []
    total_checked = 0
    budget_violations = 0
    avoid_violations = 0
    top8_cat_counts = []
    per_scenario = []

    for sc in SCENARIOS:
        payload = {k: v for k, v in sc.items() if k not in ("id", "check_avoid_rx")}
        t0 = time.perf_counter()
        result = app.build_fast_preview(payload)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        latencies.append(elapsed_ms)

        cands = result.get("candidates") or []
        bmin = payload.get("budget_min")
        bmax = payload.get("budget_max")
        avoid_rx = sc.get("check_avoid_rx")
        sc_budget_err = 0
        sc_avoid_err = 0

        for item in cands:
            total_checked += 1
            price = item.get("price")
            if isinstance(price, (int, float)) and payload.get("gift_mode") != "diy":
                if (bmax is not None and price > bmax) or (bmin is not None and price < bmin):
                    sc_budget_err += 1
            if avoid_rx:
                hay = " ".join(str(item.get(k) or "") for k in ("title", "display_title", "category"))
                if re.search(avoid_rx, hay, re.I):
                    sc_avoid_err += 1

        budget_violations += sc_budget_err
        avoid_violations += sc_avoid_err
        top8_cats = len({str(x.get("category") or x.get("title") or "") for x in cands[:8]})
        top8_cat_counts.append(top8_cats)

        per_scenario.append({
            "id": sc["id"],
            "latency_ms": elapsed_ms,
            "returned": len(cands),
            "top8_distinct_categories": top8_cats,
            "budget_violations": sc_budget_err,
            "avoid_violations": sc_avoid_err,
        })

    latencies_sorted = sorted(latencies)
    p50 = round(statistics.median(latencies_sorted), 1)
    p95 = latencies_sorted[min(len(latencies_sorted) - 1, int(len(latencies_sorted) * 0.95))]

    report = {
        "catalog_version": health.get("version"),
        "catalog_rows": health.get("rows"),
        "eligible_rows": health.get("eligible_rows"),
        "scenario_count": len(SCENARIOS),
        "total_candidates_audited": total_checked,
        "latency_p50_ms": p50,
        "latency_p95_ms": p95,
        "budget_violation_count": budget_violations,
        "budget_violation_rate": round(budget_violations / max(1, total_checked), 4),
        "avoid_violation_count": avoid_violations,
        "avoid_violation_rate": round(avoid_violations / max(1, total_checked), 4),
        "avg_top8_distinct_categories": round(sum(top8_cat_counts) / max(1, len(top8_cat_counts)), 2),
        "scenarios": per_scenario,
    }
    OUT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "scenarios"}, ensure_ascii=False, indent=2))
    print(f"Saved full report to {OUT_PATH}")


if __name__ == "__main__":
    run()
