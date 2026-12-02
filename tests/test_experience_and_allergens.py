import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import _avoid_terms, _avoided_by_user, _load_experiences, _matching_experiences


class ExperienceAndAllergenTests(unittest.TestCase):
    def test_allergens_to_avoid_expands_aliases_and_matches_ingredients(self):
        payload = {"allergens_to_avoid": ["牛奶", "坚果"], "avoid_custom": "不要香水"}
        terms = _avoid_terms(payload)
        self.assertIn("乳制品", terms)
        self.assertIn("核桃", terms)
        self.assertIn("香水", terms)
        row = {"title": "曲奇礼盒", "ingredient_list": "低筋面粉、乳制品、核桃仁"}
        self.assertIsNotNone(_avoided_by_user(row, terms))
        self.assertIsNotNone(_avoided_by_user({"title": "马卡龙礼盒（黄油夹心饼干）"}, terms))

    def test_experiences_load_and_match_concert_or_movie(self):
        events = _load_experiences()
        self.assertTrue(len(events) > 0)
        results = _matching_experiences(
            {"free_text": "想看演唱会", "budget_min": 0, "budget_max": 2000},
            limit=5,
            include_directory=True,
            include_history=True,
        )
        self.assertTrue(len(results) > 0)
        self.assertTrue(all("experience" in item for item in results))

    def test_diy_mode_skips_experiences(self):
        results = _matching_experiences(
            {"gift_mode": "diy", "free_text": "想看演唱会", "budget_max": 2000},
            limit=5,
        )
        self.assertEqual(results, [])

    def test_free_text_snack_preference_does_not_crash(self):
        from app import build_fast_preview
        preview = build_fast_preview({
            "occasion": "birthday",
            "occasion_label": "生日",
            "recipient_relation": "friend",
            "relation_label": "朋友",
            "free_text": "朋友喜欢吃零食",
            "gift_mode": "purchased",
        })
        self.assertTrue(len(preview.get("candidates", [])) > 0)

        concert_preview = build_fast_preview({
            "occasion": "birthday",
            "occasion_label": "生日",
            "recipient_relation": "friend",
            "relation_label": "朋友",
            "free_text": "想看演唱会",
            "budget_min": 0,
            "budget_max": 2000,
            "gift_mode": "purchased",
        })
        self.assertTrue(any(c.get("experience") for c in concert_preview.get("candidates", [])))

    def test_regional_customs_only_triggered_when_requested_and_not_per_card(self):
        from app import _scene_taboo_summary
        from engine import _item_taboo_notes
        card_notes = _item_taboo_notes(
            {"name": "保温杯", "category": "日用", "description": "便携水杯", "tags": []},
            {"recipient_region": "广东", "occasion_label": "生日"},
        )
        self.assertFalse(any("地方提醒" in n.get("keyword", "") for n in card_notes))

        summary_plain = _scene_taboo_summary({
            "recipient_region": "广东",
            "occasion_label": "生日",
            "free_text": "朋友喜欢喝茶",
        })
        self.assertFalse(any("地方习俗" in i.get("keyword", "") for i in summary_plain.get("items", [])))

        summary_custom = _scene_taboo_summary({
            "recipient_region": "广东",
            "occasion_label": "生日",
            "local_customs": True,
        })
        gd_items = [i for i in summary_custom.get("items", []) if "广东地方习俗" in i.get("keyword", "")]
        self.assertTrue(gd_items)
        self.assertNotIn("。；", gd_items[0].get("note", ""))

    def test_compound_protection_photography_synonyms_and_beauty_car_penalty(self):
        from app import _beauty_car_penalty, _text_terms
        badminton_terms = _text_terms("朋友喜欢打羽毛球")
        self.assertIn("羽毛球", badminton_terms)
        self.assertNotIn("羽毛", badminton_terms)

        photo_terms = _text_terms("他喜欢摄影")
        self.assertIn("相机", photo_terms)
        self.assertIn("拍立得", photo_terms)

        self.assertLess(_beauty_car_penalty("送女朋友化妆品", "车载香薰新款"), 0)
        self.assertEqual(_beauty_car_penalty("送女朋友化妆品", "YSL口红礼盒"), 0)

        aesthetic_terms = _text_terms("朋友喜欢美感设计感高的，不需要实用性，喜欢日本风")
        self.assertNotIn("实用", aesthetic_terms)
        self.assertIn("摆件", aesthetic_terms)
        self.assertIn("和风", aesthetic_terms)
        self.assertLess(_beauty_car_penalty("不需要实用性，重设计感", "美的电饭锅家用"), 0)
        self.assertLess(_beauty_car_penalty("不需要实用性，重设计感", "四季棉被"), 0)

        self.assertNotIn("摆件", _text_terms("不要摆件"))
        self.assertNotIn("甜食", _text_terms("不喜欢甜食"))
        laptop_terms = _text_terms("想送笔记本电脑")
        self.assertIn("笔记本电脑", laptop_terms)
        self.assertNotIn("笔记本", laptop_terms)
        kb_terms = _text_terms("想送机械键盘")
        self.assertIn("机械键盘", kb_terms)
        self.assertNotIn("机械", kb_terms)

    def test_taboo_keyword_ignores_homonym_false_positives(self):
        from engine import _taboo_keyword_matches
        self.assertFalse(_taboo_keyword_matches("玉/翡翠", "五粮液金支玉液浓香型白酒"))
        self.assertFalse(_taboo_keyword_matches("玉/翡翠", "上好佳玉米卷80g"))
        self.assertFalse(_taboo_keyword_matches("玉/翡翠", "石斛梨蔗清润茶雪梨无花果玉竹"))
        self.assertTrue(_taboo_keyword_matches("玉/翡翠", "和田玉佩礼盒"))
        self.assertFalse(_taboo_keyword_matches("刀/剪刀", "沧州化妆刷套装眼影刷刀锋眼线刷"))
        self.assertTrue(_taboo_keyword_matches("刀/剪刀", "家用水果刀套装"))
        self.assertFalse(_taboo_keyword_matches("鞋", "招财猫玄关钥匙收纳摆件入户鞋柜"))
        self.assertTrue(_taboo_keyword_matches("鞋", "透气运动鞋礼盒"))
        self.assertFalse(_taboo_keyword_matches("钟/手表", "一见钟情香薰礼盒"))
        self.assertTrue(_taboo_keyword_matches("钟/手表", "桌面LED电子时钟"))
        self.assertFalse(_taboo_keyword_matches("花生", "迷你毛线针织花束手工玫瑰花生日礼物"))
        self.assertTrue(_taboo_keyword_matches("花生", "进口花生酱夹心饼干"))
        self.assertFalse(_taboo_keyword_matches("刀/剪刀", "卫龙辣条大刀肉麻辣小零食"))
        self.assertFalse(_taboo_keyword_matches("化妆品/香水/口红", "车载香薰2026新款汽车留香水"))


if __name__ == "__main__":
    unittest.main()
