"""Round-scoped gift references. Never use a browser's quote or title as a product record."""
import re
import secrets
import threading
import time
from collections import OrderedDict
from decimal import Decimal

try:
    from dify import advisor_context as advisor  # A-05 also runs inside Chatflow.
except ImportError:
    advisor = None  # Earlier offline bundles still support the UI without Chatflow.


COOKIE = "giftright_round"
PREFERENCES = (
    "occasion", "occasion_label", "occasion_custom", "recipient_relation", "relation_label",
    "relation_custom", "recipient_gender", "budget_min", "budget_max", "gift_mode",
    "hard_preferences", "soft_preferences", "avoid_custom", "allergens_to_avoid",
    "free_text", "recipient_region", "user_region", "local_customs", "accepts_food_diy",
    "accepts_fragrance_diy",
)
FACTS = (
    "product_id", "title", "display_title", "gift_type", "category", "description",
    "catalog_reason", "check_note", "price", "price_band", "price_snapshot", "price_status",
    "price_note", "price_date", "observed_date", "source_label", "source_title", "source_url",
    "brand", "specifications", "specification", "model", "materials", "steps", "preservation",
    "difficulty", "prep_days", "allergens", "safety_notes", "experience",
)
CHOSEN = re.compile(r"我选|已选|选中|选定|我挑|我之前选")
LAST = re.compile(r"刚才|上一个|上一件|上一款|之前看的")
SHORT = re.compile(r"(?:那|还有|有没有|能不能)?(?:另[一外]?[个件款种份]|便宜(?:一点|点|些)?的?|更便宜的?|哪个便宜|哪个更合适)(?:呢|吗)?")
OTHER = re.compile(r"^(?:那|还有)?另(?:外)?一?[个件款种份](?:的)?(?=.+)")
PAIR = re.compile(r"^(?:请问|帮我|请帮我|那)?(?:这(?:两|2)[份件款个种样]|这俩|两者)")
COMPARE = re.compile(r"比较|对比|区别|差别|怎么选|比呢|比一比|哪一?[个件款份种](?:更|适合|合适|便宜|好)|二选一")
PAIR_CHOICE = re.compile(r"怎么挑|如何选|如何挑|选哪|挑哪|差价|相差|差多少|谁更|更适合|更合适")
FACT_QUESTION = re.compile(r"^(?:这[个件款份]|它|我选的|我挑的|已选的|刚才的|上一[件款]|(?:那)?另(?:外)?一?[个件款种份])?(?:那[个件款份])?(?:的)?"
                           r"(?:多少钱|价格|报价|来源|链接|在哪买|什么材料|材料|步骤|怎么做|怎么保存|场次|还有票|有货|库存|有现货|现在有货|有没有货)(?:呢|吗)?$")
BUDGET = re.compile(r"预算.{0,16}?(?:改成|改为|调到|改到|降到|提高到|调整为)")


def _fields(data, keys):
    out = {}
    if isinstance(data, dict):
        for name in keys:
            value = data.get(name)
            if isinstance(value, list):
                value = [s for s in value if isinstance(s, str)]
            elif not isinstance(value, (str, float, int, bool)):
                continue
            if value not in ("", []):
                out[name] = value
    return out


def normalize_reference(question):
    # “刚才选的” and “刚才看的” describe two different roles.
    return re.sub(r"(?:我)?刚(?:才)?选(?:中|定)?的", "我选的", question)


def _query(question):
    return re.sub(r"[\s？！?!。～，,]", "", question)


def _comparison(q):
    return SHORT.fullmatch(q) or COMPARE.search(q) or (PAIR.match(q) and PAIR_CHOICE.search(q)) or (
        (LAST.search(q) or CHOSEN.search(q)) and "比" in q)


def followup(question):
    q = _query(normalize_reference(question))
    return len(q) <= 60 and bool(re.fullmatch(r"(?:这个|这件|这款|它)?适合(?:新手|初学者)(?:吗|么|不)", q)
                                  or SHORT.fullmatch(q) or FACT_QUESTION.fullmatch(q) or (
        (PAIR.match(q) or re.match(r"这[个件款份]|它|和|跟|与|我选|已选|刚才|上一[个件款]|哪一?[个件款份种]", q))
        and _comparison(q)))


def _index(cards):
    return {c["product_id"]: {key: c[key] for key in FACTS if key in c}
            for c in cards if isinstance(c.get("product_id"), str) and c["product_id"]}


class Round:
    """One recommendation. Store the last two distinct lookups and pair, no transcript."""
    def __init__(self, preview, job_id, submitted=None):
        self.lock = threading.Lock()
        self.round_id = preview["trace_id"]
        self.revision = preview.get("_catalog_revision")
        self.user = "gift-" + secrets.token_hex(16)
        self.preferences = _fields(preview.get("intent"), PREFERENCES)
        # The UI can echo the submitted form after normalization has tightened
        # a budget or material restriction. Never use the echoed values to
        # replace normalized facts in the advisor context.
        raw = _fields(submitted, PREFERENCES)
        self.submitted = {k: v for k, v in raw.items() if k in self.preferences and self.preferences[k] != v}
        self.cards = _index(preview["candidates"])
        self.case_receipt = secrets.token_hex(32)
        self.case_ai = {c.get("product_id") for c in preview["candidates"] if c.get("is_llm_copy")}
        self.card_busy = set()
        self.card_history = {c["product_id"]: [c["card_message"]] for c in preview["candidates"]
                             if isinstance(c.get("card_message"), str) and c["card_message"]}
        self.job_id = self.poll_job_id = job_id
        self.current = self.previous = self.pair = None

    def promote(self, job_id, result):
        # Only replace the list once the matching browser has received the new result.
        with self.lock:
            if not job_id or job_id != self.job_id or result.get("trace_id") != self.round_id:
                return
            self.cards = _index(result["candidates"])
            self.case_ai = {c.get("product_id") for c in result["candidates"] if c.get("is_llm_copy")}
            for card in result["candidates"]:
                line = card.get("card_message")
                if isinstance(line, str) and line:
                    saved = self.card_history.setdefault(card["product_id"], [])
                    if line not in saved:
                        saved.append(line)
            self.job_id = None

    def bind(self, question, raw, prefs, eligible):
        # Resolve and advance references atomically. Never hold the lock for network I/O.
        with self.lock:
            if (raw.get("round_id", self.round_id) != self.round_id or
                    any(k in self.preferences and v != self.preferences[k] and v != self.submitted.get(k)
                        for k, v in prefs.items())):
                return {}

            def lookup(pid):
                item = self.cards.get(pid) if isinstance(pid, str) else None
                return item if item and eligible(item) else None

            def checked(key, pid):
                supplied = raw.get(key, {})
                if (not isinstance(supplied, dict) or supplied.get("product_id", pid) != pid
                        or supplied.get("round_id", self.round_id) != self.round_id):
                    return None
                return lookup(pid)

            pid = raw.get("gift_id")
            current = checked("inquiry_gift", pid)
            if not current:
                return {}
            ctx = {"preferences": self.preferences, "round_id": self.round_id,
                   "gift_id": pid, "inquiry_gift": current}
            if pid != self.current:
                self.previous, self.current, self.pair = self.current, pid, None
            key = "selected_diy" if current.get("gift_type") == "diy" else "selected_gift"
            summary = raw.get(key)
            chosen_id = summary.get("product_id") if isinstance(summary, dict) else None
            chosen = checked(key, chosen_id)
            if chosen and chosen.get("gift_type") == current.get("gift_type"):
                ctx[key] = chosen
            else:
                chosen_id = None

            if "previous_gift_id" in raw or "previous_gift" in raw:
                previous = checked("previous_gift", raw.get("previous_gift_id")) if (
                    raw.get("round_id") == self.round_id) else None
                self.previous = previous["product_id"] if previous else None
            previous = lookup(self.previous)
            if previous and self.previous != pid:
                ctx.update(previous_gift_id=self.previous,
                           previous_gift=dict(previous, round_id=self.round_id))
            q = _query(question)
            if _comparison(q):
                if LAST.search(q):
                    left = chosen_id if CHOSEN.search(q) else pid
                    self.pair = (left, ctx.get("previous_gift_id"))
                elif CHOSEN.search(q):
                    self.pair = (pid, chosen_id)
                elif PAIR.match(q) and chosen_id and chosen_id != pid:
                    # A new "这两份" question refers to the two items shown in
                    # the chat panel. Mere browsing history is not a selection.
                    self.pair = (pid, chosen_id)
                elif not self.pair:
                    ids = {ctx.get("previous_gift_id"), chosen_id} - {None, pid}
                    if len(ids) == 1:
                        self.pair = (pid, ids.pop())
            if self.pair:
                # A previous comparison can be between the selection and the previous
                # inquiry. Never silently substitute the currently open third card.
                left, right = self.pair
                available = {pid, chosen_id, ctx.get("previous_gift_id")} - {None}
                if left in available and right in available and left != right:
                    ctx["last_comparison"] = {"round_id": self.round_id, "gift_id": left,
                                              "other_id": right}
                elif _comparison(q):
                    self.pair = None
            if OTHER.match(q) and not _comparison(q):
                alternatives = {ctx.get("previous_gift_id"), chosen_id} - {None, pid}
                other_id = ctx.get("last_comparison", {}).get("other_id")
                if not other_id and not self.pair and len(alternatives) == 1:
                    other_id = alternatives.pop()
                other = lookup(other_id)
                if not other:
                    ctx["ambiguous_reference"] = True
                else:
                    ctx.update(gift_id=other_id, inquiry_gift=other, reference_resolved=True)
            return ctx


class RoundStore:
    """Bounded, process-local store. The random cookie is separate from public trace IDs."""
    def __init__(self, capacity=128, ttl=1800):
        self.capacity, self.ttl = capacity, ttl
        self.lock = threading.Lock()
        self.items = OrderedDict()

    def _expire(self):
        now = time.monotonic()
        while self.items and next(iter(self.items.values()))[0] <= now:
            self.items.popitem(last=False)

    def start(self, preview, job_id=None, old=None, *, submitted=None):
        state = Round(preview, job_id, submitted)
        token = secrets.token_urlsafe(32)
        with self.lock:
            self._expire()
            self.items.pop(old, None)
            self.items[token] = (time.monotonic() + self.ttl, state)
            if len(self.items) > self.capacity:
                self.items.popitem(last=False)
        return token

    def get(self, token):
        with self.lock:
            self._expire()
            entry = self.items.get(token)
            return entry[1] if entry else None


def prepare(question, raw, state, eligible):
    """Allow form facts, never an arbitrary client-supplied Dify user, history or draft."""
    raw = raw if isinstance(raw, dict) else {}
    prefs = _fields(raw.get("preferences"), PREFERENCES)
    if "gift_id" in raw or "inquiry_gift" in raw or "selected_gift" in raw or "selected_diy" in raw:
        ctx = state.bind(question, raw, prefs, eligible) if state else {}
        if not state:
            return {}, "本轮清单已失效，请重新提交选礼条件，再打开想咨询的礼物。"
        if not ctx:
            return {}, "这件礼物不在当前可核对的清单里。请从最新清单中重新选择想咨询的礼物。"
        if state and hasattr(state, "cards"):
            ctx["round_cards"] = list(state.cards.values()) if isinstance(state.cards, dict) else list(state.cards)
        return ctx, ""
    ctx = _fields(raw, ("occasion", "relation", "recipient_relation", "recipient_region", "avoid_custom", "local_customs"))
    if prefs:
        ctx["preferences"] = prefs
    return ctx, ""


def local_reply(text, *cards, label="本次选礼条件"):
    return {"scope": "gift_knowledge", "provider": "local", "refusal": False, "answer": text,
            "sources": [{"title": c["title"], "url": c.get("source_url") or ""} for c in cards]
                       or [{"title": label, "url": ""}],
            "related_gifts": [{"id": c["product_id"], "name": c["title"]} for c in cards]}


def target(question, ctx):
    if CHOSEN.search(question):
        return ctx.get("selected_gift") or ctx.get("selected_diy")
    if LAST.search(question):
        return ctx.get("previous_gift")
    return ctx.get("inquiry_gift")


def _amount(card):
    if (card.get("gift_type") != "purchased" or card.get("experience")
            or card.get("price_status") not in ("indexed", "reference", "fresh", "verified")
            or re.search(r"条件|券后|补贴|满减|起购|未确认|待核|待复核|过期|会员专享|批发",
                         card.get("price_note") or "")):
        return None
    value = card.get("price_band") or card.get("price") or card.get("price_snapshot")
    m = re.fullmatch(r"(?:约|参考价)?\s*[￥¥]?\s*(\d{1,7}(?:\.\d{1,2})?)\s*元?", str(value).strip())
    return Decimal(m[1]) if m and Decimal(m[1]) > 0 else None


def _compare(question, ctx):
    current = ctx["inquiry_gift"]
    previous = ctx.get("previous_gift")
    selected = ctx.get("selected_gift") or ctx.get("selected_diy")
    q = _query(question)
    pair = ctx.get("last_comparison", {})
    choices = {c["product_id"]: c for c in (current, previous, selected) if c}
    current = choices.get(pair.get("gift_id"))
    other = choices.get(pair.get("other_id"))
    if not current or not other:
        if "便宜" in q and ctx.get("inquiry_gift"):
            base_card = ctx["inquiry_gift"]
            base_amt = _amount(base_card)
            pool = ctx.get("round_cards") or []
            cheaper_list = []
            if base_amt:
                for cand in pool:
                    if cand.get("product_id") == base_card.get("product_id"):
                        continue
                    ca = _amount(cand)
                    if ca and ca < base_amt:
                        cheaper_list.append((base_amt - ca, ca, cand))
            cheaper_list.sort(key=lambda x: (-x[0], x[1]))
            if cheaper_list:
                picks = [f"「{c.get('display_title') or c['title']}」（参考价约 {ca} 元，便宜约 {format(d, '.2f').rstrip('0').rstrip('.')} 元）"
                         for d, ca, c in cheaper_list[:3]]
                return local_reply(
                    f"同轮合规清单里比当前更便宜的可选：{'；'.join(picks)}。下单前请核对实际报价。",
                    *[c for _, _, c in cheaper_list[:3]]
                )
        return local_reply("你想和已选的那件比，还是和上一件比？" if len(choices) == 3
                           else "你想拿这件和哪一件礼物比较？")
    if SHORT.fullmatch(q) and "另" in q:
        return local_reply("另一件是" + other["title"] + "。" + _detail(other), other)
    a, b = _amount(current), _amount(other)
    diff = ""
    if a and b:
        if a == b:
            diff = "两件的清单参考价相同。"
        else:
            cheaper = current if a < b else other
            delta = format(abs(a - b), ".2f").rstrip("0").rstrip(".")
            name = cheaper.get("display_title") or cheaper["title"]
            if current.get("category") != other.get("category") and cheaper.get("category") not in (None, "", "未分类"):
                name = cheaper["category"]
            diff = f"按清单参考价，{name}约便宜 {delta} 元。"
        diff += "下单前请核对实际报价。"
    if "便宜" in q:
        return local_reply(diff or "两件暂时没有能直接比较的参考价，请先核对规格、报价日期和优惠条件。", current, other)
    categories = {current.get("category"), other.get("category")}
    if (advisor and a and b and not categories.intersection({"球服", "蒸球器"})
            and current["product_id"] == ctx["gift_id"]):
        answer = advisor.local_answer(question, ctx)
        if answer:
            return local_reply(answer, current, other)
    lead = ""
    if re.search(r"经常|每周|频繁|常打", q) and categories == {"羽毛球包", "羽毛球"}:
        lead = "每周常打的话，我更推荐训练球，练习时消耗快。缺少携带装备的包时再选球包。"
    elif categories.intersection({"相机包", "摄影包"}) and re.search(r"适合|合适|好|选|挑|推荐", q):
        bag, camera = (current, other) if current.get("category") in {"相机包", "摄影包"} else (other, current)
        if camera.get("category") in {"相机", "数码相机", "运动相机"} or (
                camera.get("category") == "数码" and re.search("CCD相机|数码相机", camera["title"], re.I)
                and not re.search("相机包|相机套|保护套|专用|存储卡|读卡器", camera["title"])):
            scene = "想拍球友合照" if re.search("打球|打羽毛球|球馆", q) else "想随手拍照"
            device = (camera.get("display_title") or camera["title"]).split("（", 1)[0]
            carry = bag.get("display_title") or bag["title"]
            lead = (f"如果朋友{scene}，又没有相机，我会选「{device}」。"
                    f"如果已经有相机，只缺个包，选「{carry}」更实用，先确认机身和镜头装得下。")
    text = lead or " ".join((c.get("display_title") or c["title"]) + "，" + _detail(c) for c in (current, other))
    return local_reply(text + diff, current, other)


def _detail(card):
    return (card.get("catalog_reason") or card.get("description") or card.get("check_note")
            or "清单缺少具体用途说明，请核对商品页。").rstrip("。") + "。"


def direct_answer(question, ctx):
    """Deterministic facts and clarifications, shared by both HTTP transports."""
    q = _query(question)
    if BUDGET.search(q):
        suffix = BUDGET.split(q, maxsplit=1)[1]
        m = re.fullmatch(r"[￥¥]?(\d{1,7}(?:\.\d{1,2})?)元?(?:[-~—–至到][￥¥]?(\d{1,7}(?:\.\d{1,2})?)元?)?"
                         r"(?:再挑一次|重新挑选|重新选|再选一次|吧|可以吗)?", suffix)
        if not m or (m[2] and Decimal(m[1]) > Decimal(m[2])):
            return local_reply("想把预算改到多少元？可以给我一个上限或区间。")
        upper = float(m[2] or m[1])
        lower = float(m[1]) if m[2] else ctx.get("preferences", {}).get("budget_min")
        if isinstance(lower, (int, float)) and lower > upper:
            return local_reply("新上限低于原预算下限，想把预算范围改成多少？")
        amount = m[1] + ("–" + m[2] if m[2] else "")
        result = local_reply(f"要按 {amount} 元重新挑选吗？确认后请在表单中修改预算，原有偏好、避开项和选择都还没变。")
        result["pending_change"] = {"budget_max": upper}
        if m[2]:
            result["pending_change"]["budget_min"] = lower
        return result
    if re.search(r"送什么|送啥|选什么|推荐.{0,5}礼物|礼物怎么选|怎么选礼物", q):
        pref = ctx.get("preferences", {})
        if not any(k in pref for k in ("budget_min", "budget_max")) and not re.search(
                r"不限预算|预算不限|预算.{0,5}\d|\d+(?:元|块|以内|左右|[-~—–至到]\d)", q):
            return local_reply("这次打算花多少钱？给个大致范围就好。")
        if not (pref.get("free_text") or pref.get("soft_preferences")) and not re.search(r"喜欢|爱好|已有|不要", q):
            return local_reply("对方平时有什么爱好，或最近提过想要什么吗？")
    if not ctx.get("inquiry_gift"):
        return None
    if ctx.get("ambiguous_reference"):
        return local_reply("你指的是刚才比较的哪一件？请从清单中点开那件礼物后再问。")
    if _comparison(q) and (followup(question) or CHOSEN.search(q) or LAST.search(q)):
        return _compare(question, ctx)
    card = target(q, ctx)
    if not card and (CHOSEN.search(q) or LAST.search(q)):
        return local_reply("你指的是清单里的哪一件礼物？")
    if not card or not FACT_QUESTION.fullmatch(q):
        return None
    if re.search(r"多少钱|价格|报价", q):
        text = (card.get("price") or card.get("price_band") or "清单未提供报价")
        text = f"{card['title']}的清单参考价为{text}。" + (card.get("price_note") or "请核对实际报价。")
    elif re.search(r"有货|库存|现货|有没有货", q):
        text = "本地清单没有实时库存，请以商家页面的当前规格和库存为准。"
    elif re.search(r"来源|链接|在哪买", q):
        text = card.get("source_label") or card.get("source_title") or "请核对清单列出的来源。"
    elif re.search(r"场次|还有票", q):
        event = card.get("experience") or {}
        text = " ".join(str(event.get(k) or "") for k in ("city", "venue", "starts_at")).strip()
        text += "。场次及余票请以售票平台为准。" if text else "清单没有可核实的场次信息。"
    else:
        key = "materials" if "材料" in q else "preservation" if "保存" in q else "steps"
        value = card.get(key)
        text = "、".join(map(str, value)) if isinstance(value, list) else value
        text = text or "这件礼物的清单没有列出这项信息。"
    return local_reply(text, card)


# Monetary facts are resolved from the bound local round. Numeric mentions
# of user budgets or explicit reference prices remain useful in advice.
_MONEY = re.compile(r"[￥¥]\d+(?:\.\d+)?|(?:\d+(?:\.\d+)?|[零一二三四五六七八九十百千万两]+)(?:元|块钱|块(?=[。！!？?]|$))")
_COMMITMENT = re.compile(
    r"现价|到手价|券后价|折后价|当前售价|实时价格为|售价(?:为|是)?[¥￥\d]|"
    r"(?<!是否)有现货|(?<!是否)有货|无货|售罄|库存(?:为|有|充足|足够|仅剩|\d)|"
    r"(?:保证|确保|一定|肯定).{0,8}(?:有票|送达|到货|发货|到家|收到)|"
    r"(?:今天|明天|明早|今日|明日|次日|当天|\d+[天日小时]+内).{0,5}(?:送到|送达|到货|发货|能到|就到)|"
    r"放心(?:食用|吃)|安心(?:食用|吃)|不会过敏|保证安全|绝对安全|完全适合.{0,10}(?:过敏|敏感)|"
    r"https?://|www\."
)


def verified_reply(answer, question, context):
    """Block unverified commercial claims on both ordinary and streamed replies."""
    context = context if isinstance(context, dict) else {}
    clean = re.sub(r"[\s*_，,]", "", answer)
    if _COMMITMENT.search(clean) or re.search(r"(?:只需|仅需|只要|售价|现在卖|原价|价格是|价格为)[¥￥]?\d", clean):
        return False
    prefs = context.get("preferences") or {}
    allowed = {Decimal(str(prefs[k])) for k in ("budget_min", "budget_max")
               if isinstance(prefs.get(k), (float, int)) and not isinstance(prefs[k], bool)}
    if "预算" in question:
        allowed.update(Decimal(v) for v in re.findall(r"\d+(?:\.\d+)?", question))
    reference = _amount(context.get("inquiry_gift") or {})
    for mention in _MONEY.finditer(clean):
        number = re.search(r"\d+(?:\.\d+)?", mention[0])
        if not number:
            return False
        lead = clean[max(0, mention.start()-18):mention.start()]
        if "预算" in lead and Decimal(number[0]) in allowed:
            continue
        if reference is not None and "参考" in lead and Decimal(number[0]) == reference:
            continue
        return False
    return True
