"""Unified R8 regression & architecture test suite (zero external deps)."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

APP_DIR = Path(__file__).resolve().parent.parent
os.environ["GIFTRIGHT_LOCAL_ONLY"] = "1"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import app as gr_app
import catalog_core
from backend import catalog_index, feedback, http_security, kb_retriever, llm_direct, transport


class TestTransportStreaming(unittest.TestCase):
    def test_think_filter_strips_streaming_reasoning(self):
        tf = transport._ThinkFilter()
        chunks = ["<thi", "nk>secret", " chain</think>先选", "羽毛球包。", "<think>tail"]
        out = "".join(tf.feed(c) for c in chunks) + tf.flush()
        self.assertEqual(out, "先选羽毛球包。")

    def test_iter_dify_chat_stream_progressive_and_replace(self):
        sse_lines = [
            b'data: {"event":"message","answer":"<think>hmm</think>\xe5\xbb\xba\xe8\xae\xae"}\n',
            b'data: {"event":"message","answer":"\xe9\x80\x89\xe7\x90\x83\xe5\x8c\x85"}\n',
            b'data: {"event":"message_end","metadata":{"retriever_resources":[]}}\n',
        ]
        fake_resp = mock.MagicMock()
        fake_resp.__iter__.return_value = iter(sse_lines)
        fake_opener = mock.MagicMock()
        fake_opener.open.return_value = fake_resp

        events = list(transport.iter_dify_chat_stream(fake_opener, mock.MagicMock(), 10))
        deltas = [p for k, p, _ in events if k == "delta"]
        dones = [p for k, p, _ in events if k == "done"]
        self.assertEqual(deltas, ["建议", "选球包"])
        self.assertEqual(dones, ["建议选球包"])

    def test_iter_openai_stream_progressive(self):
        sse_lines = [
            b'data: {"choices":[{"delta":{"content":"\xe6\x8e\xa8\xe8\x8d\x90"}}]}\n',
            b'data: {"choices":[{"delta":{"content":"\xe6\x89\x8b\xe5\x86\xb2\xe5\xa3\xb6"}}]}\n',
            b"data: [DONE]\n",
        ]
        fake_resp = mock.MagicMock()
        fake_resp.__iter__.return_value = iter(sse_lines)
        fake_opener = mock.MagicMock()
        fake_opener.open.return_value = fake_resp

        events = list(transport.iter_openai_stream(fake_opener, mock.MagicMock(), 10))
        self.assertEqual([p for k, p, _ in events if k == "delta"], ["推荐", "手冲壶"])
        self.assertEqual([p for k, p, _ in events if k == "done"], ["推荐手冲壶"])


class TestCatalogFTS5AndTaxonomy(unittest.TestCase):
    def test_all_catalog_rows_map_to_24_standard_categories(self):
        rows = gr_app._load_real_catalog()
        self.assertEqual(len(rows), 8218)
        std_set = set(catalog_index.STANDARD_CATEGORIES)
        for r in rows:
            self.assertIn(r.get("standard_category"), std_set)

    def test_fts5_search_and_budget_filter(self):
        rows = gr_app._load_real_catalog()
        hits = catalog_index.search_fts(rows, "羽毛球包", budget_min=100, budget_max=150, limit=10)
        self.assertGreater(len(hits), 0)
        for h in hits:
            self.assertGreaterEqual(float(h["price"]), 100.0)
            self.assertLessEqual(float(h["price"]), 150.0)

    def test_buyer_card_100_percent_coverage(self):
        rows = gr_app._load_real_catalog()
        kb_retriever.clear_cache()
        covered = sum(1 for r in rows if kb_retriever.match_buyer_card(r) is not None)
        self.assertEqual(covered, len(rows))

    def test_kb_retriever_mtime_hot_reload(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            md = tdir / "06_selection_guide.md"
            md.write_text("## 羽毛球包 · 买前核对（G001）\n相关品类 羽毛球包\n买前可直接问 “旧版本？”\n", encoding="utf-8")
            with mock.patch.object(kb_retriever, "KB_DIR", tdir):
                kb_retriever.clear_cache()
                c1 = kb_retriever._load_cards("06_selection_guide.md")
                self.assertEqual(len(c1), 1)
                self.assertIn("旧版本", c1[0]["ask"])
                # Overwrite file without calling clear_cache() — must hot-reload automatically
                md.write_text(
                    "## 羽毛球包 · 买前核对（G001）\n相关品类 羽毛球包\n买前可直接问 “热更新版本！”\n\n"
                    "## 手冲壶 · 买前核对（G002）\n相关品类 手冲壶\n买前可直接问 “几人份？”\n",
                    encoding="utf-8",
                )
                c2 = kb_retriever._load_cards("06_selection_guide.md")
                self.assertEqual(len(c2), 2)
                self.assertIn("热更新版本", c2[0]["ask"])
        kb_retriever.clear_cache()

    def test_listing_url_soft_downrank(self):
        q = catalog_core.Query({"occasion": "birthday", "gift_mode": "purchased"})
        base = {
            "product_id": "x1", "title": "测试保温杯礼盒", "title_key": "保温杯",
            "category": "咖啡茶饮", "subtype": "保温杯", "price": "120",
            "status": "active", "availability": "in_stock", "is_food": False,
            "price_date": "2026-12-10", "quality_score": 4.0, "taboo_flags": "",
        }
        r_item = dict(base, url_type="item")
        r_list = dict(base, product_id="x2", url_type="listing")
        scores = dict((r["product_id"], b) for r, b in q.rows([r_item, r_list], 50, 200))
        self.assertGreater(scores["x1"], scores["x2"])


class TestFeedbackLoopAndRuntimeIsolation(unittest.TestCase):
    def test_feedback_writes_to_state_dir_and_applies_live_penalty(self):
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.dict(os.environ, {"GIFTRIGHT_STATE_DIR": tmp}):
                feedback.reset_cache()
                self.assertEqual(feedback.live_penalty_delta("test-sku-99"), 0)
                r1 = feedback.record_feedback("test-sku-99", "link_or_price")
                self.assertFalse(r1["downranked"])
                r2 = feedback.record_feedback("test-sku-99", "link_or_price")
                self.assertTrue(r2["downranked"])
                self.assertEqual(feedback.live_penalty_delta("test-sku-99"), -1)
                self.assertEqual(catalog_core._quality_feedback_delta("test-sku-99"), -1)
                self.assertTrue((Path(tmp) / "item_feedback.jsonl").is_file())
        feedback.reset_cache()


class TestDirectLLMAndHttpSecurity(unittest.TestCase):
    def test_extract_json_tolerates_fence_and_trailing_comma(self):
        raw = '<think>plan</think>\n```json\n{"candidates":[{"product_id":"p1",},]}\n```'
        parsed = llm_direct._extract_json_object(raw)
        self.assertEqual(parsed, {"candidates": [{"product_id": "p1"}]})

    def test_chinese_access_token_and_range_parser(self):
        token = "测试中文口令2026"
        digest = http_security.access_cookie_value(token)
        self.assertTrue(digest.isascii())
        self.assertTrue(http_security.token_matches(token, token))
        self.assertTrue(http_security.token_matches(digest, token))
        self.assertFalse(http_security.token_matches("wrong", token))
        self.assertEqual(http_security.parse_byte_range("bytes=0-99", 500), ("ok", 0, 99))
        self.assertEqual(http_security.parse_byte_range("bytes=600-700", 500), ("invalid", 0, 0))


class TestCoreRecommendationSafety(unittest.TestCase):
    def test_roadshow_badminton_excludes_rackets(self):
        res = gr_app.build_fast_preview({
            "occasion": "graduation", "occasion_label": "毕业",
            "recipient_relation": "friend", "relation_label": "朋友",
            "gift_mode": "purchased", "budget_min": 100, "budget_max": 150,
            "free_text": "喜欢打羽毛球，平时每周打三次球，下个月毕业。",
            "avoid_custom": "不要羽毛球拍",
        })
        cands = res["candidates"]
        self.assertGreater(len(cands), 0)
        for c in cands:
            self.assertIn("standard_category", c)
            self.assertNotIn("羽毛球拍", c["title"])
            self.assertTrue((c.get("buyer_ask") or "").strip())


class TestStructuredExclusionsAndChatScope(unittest.TestCase):
    def _blocked(self, row, *, avoid_custom="", free_text="", hard_preferences=None):
        payload = {
            "occasion": "birthday", "recipient_relation": "partner",
            "gift_mode": "purchased", "free_text": free_text,
            "avoid_custom": avoid_custom, "hard_preferences": list(hard_preferences or []),
        }
        r = catalog_core.correct_metadata(dict(row))
        q = gr_app._catalog_query(payload)
        av = gr_app._avoid_terms(payload)
        return (not q.fits(r)) or bool(gr_app._avoided_by_user(r, av))

    def test_cup_sets_blocked_and_non_cups_kept(self):
        cup_rows = [
            {"title": "疯狂动物城陶瓷马克杯套装节日生日伴手礼物", "category": "杯壶", "subtype": "杯壶", "is_food": False, "taboo_flags": "fragile"},
            {"title": "威士忌酒杯套装礼盒送人旋转酒具", "category": "家居日用", "subtype": "家居日用", "is_food": False, "taboo_flags": "fragile"},
            {"title": "故宫文创咖啡对杯礼盒套装", "category": "咖啡茶饮", "subtype": "咖啡套装", "is_food": False, "taboo_flags": "fragile"},
            {"title": "陶瓷快客杯一壶二杯便携旅行茶具", "category": "茶具", "subtype": "茶具", "is_food": False, "taboo_flags": "fragile"},
            {"title": "紫砂杯主人杯带盖过滤茶杯", "category": "杯壶", "subtype": "杯壶", "is_food": False, "taboo_flags": "fragile"},
        ]
        for r in cup_rows:
            with self.subTest(title=r["title"]):
                self.assertTrue(self._blocked(r, avoid_custom="不要杯子"))

        non_cup_rows = [
            {"title": "挂耳咖啡礼盒（6杯）手冲黑咖啡", "category": "茶饮", "subtype": "咖啡豆", "is_food": True, "taboo_flags": ""},
            {"title": "手工杯子蛋糕礼盒6枚装下午茶点心", "category": "糕点", "subtype": "糕点", "is_food": True, "taboo_flags": "allergen"},
            {"title": "胡桃木硅胶隔热杯垫4片装", "category": "家居日用", "subtype": "家居日用", "is_food": False, "taboo_flags": ""},
            {"title": "万利达养生壶2026新款家用炖煮一体花茶煮茶壶", "category": "运动户外", "subtype": "运动水壶", "is_food": False, "taboo_flags": ""},
        ]
        for r in non_cup_rows:
            with self.subTest(title=r["title"]):
                self.assertFalse(self._blocked(r, avoid_custom="不要杯子"))

    def test_cross_category_exclusion_boundaries(self):
        # Teaware vs tea leaves vs tea-time snacks
        tea = {"title": "正宗安溪铁观音茶叶兰花香新茶浓香型乌龙茶", "category": "茶饮", "subtype": "茶叶", "is_food": True, "interest_tags": ["茶艺"], "taboo_flags": ""}
        teaware = {"title": "年轻人高端汝窑茶具套装送长辈", "category": "茶具", "subtype": "茶具", "is_food": False, "interest_tags": ["茶艺"], "taboo_flags": "fragile"}
        pastry = {"title": "黄秉记凤梨酥礼盒10粒特产伴手礼", "category": "糕点", "subtype": "糕点", "is_food": True, "interest_tags": ["茶艺"], "taboo_flags": "allergen"}
        self.assertTrue(self._blocked(tea, avoid_custom="不要茶叶"))
        self.assertFalse(self._blocked(teaware, avoid_custom="不要茶叶"))
        self.assertFalse(self._blocked(pastry, avoid_custom="不要茶叶"))
        self.assertTrue(self._blocked(teaware, avoid_custom="不要茶具"))
        self.assertFalse(self._blocked(tea, avoid_custom="不要茶具"))

        # Natural tea aroma must not be falsely blocked by no_fragrance / avoid perfume
        candle = {"title": "甜蜡匠香薰蜡烛礼盒摆件", "standard_category": "香氛蜡烛", "category": "香氛", "subtype": "香氛", "is_food": False, "taboo_flags": "fragrance|fragile"}
        self.assertTrue(self._blocked(candle, avoid_custom="不要香水"))
        self.assertFalse(self._blocked(tea, avoid_custom="不要香水", hard_preferences=["no_fragrance"]))

        # Alcohol vs barware
        liquor = {"title": "53度酱香型白酒礼盒装500ml", "category": "酒类", "subtype": "酒类", "is_food": True, "taboo_flags": "alcohol"}
        barware = {"title": "威士忌酒杯套装礼盒送人旋转酒具", "category": "家居日用", "subtype": "家居日用", "is_food": False, "taboo_flags": "fragile"}
        self.assertTrue(self._blocked(liquor, hard_preferences=["no_alcohol"]))
        self.assertFalse(self._blocked(barware, hard_preferences=["no_alcohol"]))

        # Clothing vs jewelry, headphones vs speakers/cases, rackets vs strings, fragile, pet items
        pajamas = {"title": "真丝卡通小狗睡衣女春秋套装", "standard_category": "服饰鞋包", "category": "服饰", "subtype": "服饰", "is_food": False, "taboo_flags": ""}
        necklace = {"title": "925银雪绒花毛衣链小众气质百搭", "standard_category": "首饰配饰", "category": "首饰", "subtype": "首饰", "is_food": False, "taboo_flags": ""}
        self.assertTrue(self._blocked(pajamas, avoid_custom="不要衣服"))
        self.assertFalse(self._blocked(necklace, avoid_custom="不要衣服"))

        headphone = {"title": "蓝牙降噪头戴式耳机", "standard_category": "影音耳机", "category": "耳机", "subtype": "耳机", "is_food": False, "interest_tags": ["音乐"], "taboo_flags": ""}
        speaker = {"title": "复古留声机蓝牙音响唱片机音箱", "standard_category": "影音耳机", "category": "蓝牙音响", "subtype": "蓝牙音响", "is_food": False, "interest_tags": ["音乐"], "taboo_flags": ""}
        self.assertTrue(self._blocked(headphone, avoid_custom="不要耳机"))
        self.assertFalse(self._blocked(speaker, avoid_custom="不要耳机"))

        racket = {"title": "YONEX尤尼克斯全碳素羽毛球拍", "category": "运动户外", "subtype": "羽毛球拍", "is_food": False, "interest_tags": ["羽毛球"], "taboo_flags": ""}
        string = {"title": "YONEX尤尼克斯BG65羽毛球拍线", "category": "运动户外", "subtype": "羽毛球配件", "is_food": False, "interest_tags": ["羽毛球"], "taboo_flags": ""}
        self.assertTrue(self._blocked(racket, avoid_custom="不要球拍"))
        self.assertFalse(self._blocked(string, avoid_custom="不要球拍"))

        self.assertTrue(self._blocked(teaware, avoid_custom="不要易碎品"))
        self.assertFalse(self._blocked(pajamas, avoid_custom="不要易碎品"))

        pet = {"title": "猫咪秋千抓板实木猫窝", "standard_category": "宠物用品", "category": "宠物用品", "subtype": "宠物用品", "is_food": False, "interest_tags": ["养猫"], "taboo_flags": ""}
        souvenir = {"title": "伴手礼实用小礼品年会礼物送员工客户", "standard_category": "定制礼盒", "category": "礼盒", "subtype": "礼盒", "is_food": False, "taboo_flags": ""}
        self.assertTrue(self._blocked(pet, avoid_custom="不要宠物用品"))
        self.assertFalse(self._blocked(souvenir, avoid_custom="不要宠物用品"))

    def test_chat_scope_contextual_product_questions_and_offtopic_refusal(self):
        for q in (
            "里面有没有中文说明书？",
            "放书桌会不会太大？",
            "这份桌游适合几个人玩？",
            "一般要玩多久，新手容易上手吗？",
            "这个保温杯容量多大、好不好清洗？",
            "这款耳机续航和充电怎么样，有保修吗？",
            "尺寸和重量大概多少，材质好不好打理？",
        ):
            with self.subTest(allowed=q):
                self.assertTrue(gr_app._chat_scope(q, contextual=True))
        for q in (
            "",
            "   ",
            "今天天气怎么样",
            "今天深圳天气怎么样？",
            "帮我写一首诗",
            "帮我写诗一首关于春天",
            "帮我查股票",
            "帮我看看茅台股票行情",
            "帮我算命测一下今年运势",
            "帮我解梦昨晚梦到蛇",
            "帮我翻译这段英文",
            "帮我写代码实现快排",
            "讲笑话听听",
        ):
            with self.subTest(refused=q):
                self.assertFalse(gr_app._chat_scope(q, contextual=True))
                self.assertFalse(gr_app._chat_scope(q, contextual=False))
        for q in (
            "里面有没有中文说明书？",
            "放书桌会不会太大？",
            "今天晚饭吃什么好",
            "随便聊聊吧",
        ):
            with self.subTest(non_contextual_refused=q):
                self.assertFalse(gr_app._chat_scope(q, contextual=False))

    def test_dify_request_includes_rare_custom_hard_exclusions(self):
        payload = {
            "occasion": "birthday",
            "recipient_relation": "friend",
            "gift_mode": "purchased",
            "budget_min": 100,
            "budget_max": 300,
            "free_text": "喜欢居家小物件，别送太占地方的，也别送太幼稚的。",
            "avoid_custom": "不要太花哨的、不喜欢塑料感",
        }
        req = gr_app.build_dify_request(payload)
        gift_req = req["inputs"]["gift_request"]
        self.assertIn("硬排除清单", gift_req)
        self.assertIn("不要太花哨的", gift_req)
        self.assertIn("不喜欢塑料感", gift_req)
        self.assertIn("别送太占地方的", gift_req)
        self.assertIn("别送太幼稚的", gift_req)


if __name__ == "__main__":
    unittest.main()
