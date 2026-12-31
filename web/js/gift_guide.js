// Two-question local intake guide. Shares payloads with the main form
// and never starts a Dify job or replaces the active recommendation round.
function createGiftGuide() {
  const MAX_ASKS = 2;
  const RELATION_RULES = [
    ["partner", "伴侣", /伴侣|男朋友|女朋友|老公|老婆|爱人|对象|未婚夫|未婚妻/],
    ["teacher", "老师/导师", /老师|导师|教授|师长|师傅|教练/],
    ["colleague", "同事", /同事|领导|上司|老板|搭档|客户|前辈/],
    ["family", "家人", /家人|父母|爸妈|爸爸|妈妈|父亲|母亲|爷爷|奶奶|外公|外婆|长辈|亲戚|姐姐|妹妹|哥哥|弟弟|孩子|儿子|女儿|表哥|表姐|表弟|表妹|嫂子/],
    ["friend", "朋友", /朋友|闺蜜|兄弟|死党|发小|同学|室友|好友/],
  ];
  const MOOD_RULES = [
    ["日常实用", /日常实用|实用|好用|常用|每天用|刚需/],
    ["稳妥体面", /稳妥体面|稳妥|得体|大方|体面|不出错|不踩雷/],
    ["一点小惊喜", /一点小惊喜|小惊喜|特别|有新意|创意|浪漫|惊喜/],
    ["留个纪念", /留个纪念|纪念|有意义|心意|仪式感/],
  ];
  const GUIDE_TRIGGER_RE = /(?:不知道|拿不准|没想好)(?:该|要|怎么)?(?:送|买|挑)什么|(?:帮我|给我|帮忙)?(?:再)?(?:挑|选|推荐)(?:个|份|点|挑|一些)?(?:礼物|礼品)?|(?:给|送).{1,12}(?:送|买|挑)什么(?:好|合适)?/;
  const FACT_QUERY_RE = /多少钱|什么价|价格|在.{0,4}预算内|我的预算|预算是多少|复述|我填|条件是什么|怎么选|比较|对比|需要什么材料|材料与步骤|怎么包装|怎么包|写张?贺卡|有什么讲究|忌讳|有什么特点|合适吗/;
  const SKIP_RE = /^(?:跳过|不知道|不清楚|都可以|随便|都行|直接推荐|直接看|没想好|无所谓)[。！!，,]*$/;

  let session = null;
  let reqSeq = 0;
  let activeCtrl = null;

  function esc(v) {
    return escapeHtml(String(v ?? ""));
  }

  function extractFromText(raw, expectedField) {
    const text = String(raw || "").trim();
    const out = {};
    if (!text) return out;
    if (SKIP_RE.test(text)) {
      out._skip = true;
      return out;
    }

    for (const [val, label, re] of RELATION_RULES) {
      if (re.test(text)) {
        out.recipient_relation = val;
        out.relation_label = label;
        break;
      }
    }

    // Budget range (e.g. 100到200元, 100-200)
    const range = text.match(/(\d+(?:\.\d+)?)\s*(?:到|至|-|~|～|—|–)\s*(\d+(?:\.\d+)?)\s*(?:元|块|rmb|RMB)?/);
    if (range) {
      out.budget_min = Math.round(Number(range[1]));
      out.budget_max = Math.round(Number(range[2]));
    } else {
      const maxHit =
        text.match(/(?:不超过|最多|预算(?:大概|大约|在)?|大概|大约|约|上限)\s*(\d+(?:\.\d+)?)\s*(?:元|块|rmb|RMB)?/) ||
        text.match(/(\d+(?:\.\d+)?)\s*(?:元|块|rmb|RMB)?\s*(?:以内|以下|左右|上下|封顶)/);
      const minHit = text.match(/(\d+(?:\.\d+)?)\s*(?:元|块|rmb|RMB)?\s*(?:以上|起)/);
      if (maxHit) {
        out.budget_max = Math.round(Number(maxHit[1]));
      } else if (minHit) {
        out.budget_min = Math.round(Number(minHit[1]));
      } else if (expectedField === "budget") {
        const bare = text.match(/^\s*(\d+(?:\.\d+)?)\s*(?:元|块|rmb|RMB)?\s*$/);
        if (bare) out.budget_max = Math.round(Number(bare[1]));
      }
    }

    for (const [label, re] of MOOD_RULES) {
      if (re.test(text)) {
        out.soft_preferences = [label];
        break;
      }
    }

    // Keep meaningful constraints/interests in free_text for /api/guide parser
    const hasExtra = /不要|别送|避开|不含|忌|过敏|喜欢|爱喝|爱看|爱玩|咖啡|茶|阅读|书|香|运动|羽毛球|摄影|手作|美食|零食|办公/.test(text);
    if (hasExtra) {
      out._free = text;
    }
    if (/喜欢|爱喝|爱看|爱玩|咖啡|茶|阅读|书|运动|羽毛球|摄影|手作/.test(text)) {
      out._hasInterest = true;
    }
    if (/自己做|手作|DIY|diy/.test(text)) {
      out.gift_mode = "diy";
    } else if (/现成|买礼物|成品/.test(text)) {
      out.gift_mode = "purchased";
    }
    return out;
  }

  function mergeKnown(target, patch) {
    if (!patch) return target;
    if (patch.recipient_relation) {
      target.recipient_relation = patch.recipient_relation;
      if (patch.relation_label) target.relation_label = patch.relation_label;
    }
    if (patch.budget_min !== undefined) target.budget_min = patch.budget_min;
    if (patch.budget_max !== undefined) target.budget_max = patch.budget_max;
    if (patch.budget_min !== undefined && patch.budget_max === undefined && !Object.prototype.hasOwnProperty.call(target, "budget_max")) {
      target.budget_max = null;
    }
    if (patch.budget_max !== undefined && patch.budget_min === undefined && !Object.prototype.hasOwnProperty.call(target, "budget_min")) {
      target.budget_min = null;
    }
    if (patch.soft_preferences?.length) target.soft_preferences = [...patch.soft_preferences];
    if (patch.gift_mode) target.gift_mode = patch.gift_mode;
    if (patch._free) {
      const prev = String(target.free_text || "").trim();
      target.free_text = prev && !prev.includes(patch._free) ? prev + "；" + patch._free : (prev || patch._free);
    }
    if (patch._hasInterest) target._hasInterest = true;
    return target;
  }

  function baseKnown(context) {
    const prefs = (context && context.preferences) || {};
    const onResults = state.lastGiftView === "purchasedView" || state.lastGiftView === "diyView";
    const known = {};
    if (onResults) {
      if (prefs.recipient_relation) {
        known.recipient_relation = prefs.recipient_relation;
        if (prefs.relation_label) known.relation_label = prefs.relation_label;
      }
      if (prefs.budget_min != null) known.budget_min = prefs.budget_min;
      if (prefs.budget_max != null) known.budget_max = prefs.budget_max;
      if (prefs.occasion) known.occasion = prefs.occasion;
      if (prefs.occasion_label) known.occasion_label = prefs.occasion_label;
      if (prefs.gift_mode) known.gift_mode = prefs.gift_mode;
      if (prefs.avoid_custom) known.avoid_custom = prefs.avoid_custom;
      if (prefs.hard_preferences?.length) known.hard_preferences = [...prefs.hard_preferences];
      if (prefs.allergens_to_avoid?.length) known.allergens_to_avoid = [...prefs.allergens_to_avoid];
      if (prefs.soft_preferences?.length) known.soft_preferences = [...prefs.soft_preferences];
      if (prefs.free_text) known.free_text = prefs.free_text;
      if (typeof prefs.accepts_food_diy === "boolean") known.accepts_food_diy = prefs.accepts_food_diy;
      if (typeof prefs.accepts_fragrance_diy === "boolean") known.accepts_fragrance_diy = prefs.accepts_fragrance_diy;
      if (typeof prefs.local_customs === "boolean") known.local_customs = prefs.local_customs;
    }
    known._onResults = onResults;
    return known;
  }

  function nextQuestionField(s) {
    if (s.asks >= MAX_ASKS) return null;
    if (!s.known.recipient_relation) return "relation";
    if (s.known.budget_max == null && s.known.budget_min == null) return "budget";
    if (s.known._onResults && !s.known.soft_preferences?.length && !s.known._hasInterest) return "mood";
    return null;
  }

  function buildPayload(known) {
    const payload = {
      gift_mode: known.gift_mode || "purchased",
      recipient_relation: known.recipient_relation || "other",
      budget_min: known.budget_min != null ? known.budget_min : null,
      budget_max: known.budget_max != null ? known.budget_max : null,
    };
    if (known.occasion) payload.occasion = known.occasion;
    if (known.occasion_label) payload.occasion_label = known.occasion_label;
    if (known.relation_label) payload.relation_label = known.relation_label;
    if (known.avoid_custom) payload.avoid_custom = known.avoid_custom;
    if (known.hard_preferences?.length) payload.hard_preferences = known.hard_preferences;
    if (known.allergens_to_avoid?.length) payload.allergens_to_avoid = known.allergens_to_avoid;
    if (known.soft_preferences?.length) payload.soft_preferences = known.soft_preferences;
    if (known.free_text) payload.free_text = known.free_text;
    if (typeof known.accepts_food_diy === "boolean") payload.accepts_food_diy = known.accepts_food_diy;
    if (typeof known.accepts_fragrance_diy === "boolean") payload.accepts_fragrance_diy = known.accepts_fragrance_diy;
    if (typeof known.local_customs === "boolean") payload.local_customs = known.local_customs;
    return payload;
  }

  function disableActiveAsk() {
    const el = document.querySelector("#chatMessages [data-guide-ask]");
    if (!el) return;
    el.removeAttribute("data-guide-ask");
    el.querySelectorAll("button").forEach(b => { b.disabled = true; });
  }

  function questionSpec(field) {
    if (field === "relation") {
      return {
        text: "这份礼物打算送给谁？",
        options: ["朋友", "伴侣", "家人", "同事", "老师/导师"],
      };
    }
    if (field === "budget") {
      return {
        text: "预算大概在什么范围？（可直接输入如 100到200元，或点下面）",
        options: ["100元以内", "100到200元", "200到400元", "400元以上"],
      };
    }
    return {
      text: "这次更偏向哪种感觉？",
      options: ["日常实用", "稳妥体面", "一点小惊喜", "留个纪念"],
    };
  }

  function renderAsk(s, field) {
    disableActiveAsk();
    s.asks += 1;
    s.pendingField = field;
    const spec = questionSpec(field);
    const messages = document.getElementById("chatMessages");
    const optsHtml = spec.options
      .map(label => `<button type="button" class="prompt-chip" data-guide-answer="${esc(label)}">${esc(label)}</button>`)
      .join("");
    const html = `
      <div class="chat-guide-ask" data-guide-ask="${esc(field)}">
        <div class="guide-ask-text">${esc(spec.text)}</div>
        <div class="guide-ask-options">${optsHtml}<button type="button" class="prompt-chip guide-skip" data-guide-skip>跳过，直接推荐</button></div>
      </div>`;
    messages.insertAdjacentHTML("beforeend", renderAssistantMsg(html));
    messages.scrollTop = messages.scrollHeight;
  }

  function applyKnownToWizard(known) {
    if (known.recipient_relation) {
      const btn = document.querySelector(`#relationChoices [data-value="${known.recipient_relation}"]`);
      if (btn) state.relation = selectChoice("#relationChoices", btn);
    }
    if (!state.occasion.value) {
      const other = document.querySelector('#occasionChoices [data-value="other"]');
      if (other) state.occasion = selectChoice("#occasionChoices", other);
    }
    const minEl = document.getElementById("budgetMin");
    const maxEl = document.getElementById("budgetMax");
    if (minEl && !minEl.disabled) minEl.value = known.budget_min != null ? String(known.budget_min) : "";
    if (maxEl) maxEl.value = known.budget_max != null ? String(known.budget_max) : "";
    if (known.free_text) {
      const ft = document.getElementById("freeText");
      if (ft) ft.value = known.free_text;
    }
    if (known.soft_preferences?.length) {
      const mood = document.getElementById("giftMood");
      if (mood) mood.value = known.soft_preferences[0];
    }
    if (known.gift_mode === "diy" || known.gift_mode === "purchased") {
      state.giftModes = [known.gift_mode];
    }
    if (typeof trailSync === "function") trailSync();
  }

  function pickTwoDiverse(items) {
    const picked = [];
    const seenIds = new Set();
    const seenKeys = new Set();
    for (const item of items) {
      if (!item || !item.product_id || seenIds.has(item.product_id)) continue;
      if (window.skippedGift?.(item.gift_type, item.product_id)) continue;
      const key = String(item.title || "").slice(0, 4);
      if (picked.length === 1 && seenKeys.has(key)) continue;
      seenIds.add(item.product_id);
      seenKeys.add(key);
      picked.push(item);
      if (picked.length >= 2) break;
    }
    if (!picked.length && items.length) {
      const first = items.find(i => i && !window.skippedGift?.(i.gift_type, i.product_id)) || items[0];
      if (first) picked.push(first);
    }
    return picked;
  }

  async function finishGuide(s) {
    disableActiveAsk();
    s.pendingField = null;
    if (!s.known.recipient_relation) {
      s.known.recipient_relation = "other";
      s.known.relation_label = "其他";
    }
    const knownSnapshot = JSON.parse(JSON.stringify(s.known));
    const payload = buildPayload(knownSnapshot);
    const id = ++reqSeq;
    if (activeCtrl) { try { activeCtrl.abort(); } catch {} activeCtrl = null; }
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    activeCtrl = ctrl;
    const messages = document.getElementById("chatMessages");
    const pending = document.createElement("div");
    pending.className = "chat-message assistant pending";
    pending.innerHTML = `${assistantAvatar}<div class="chat-bubble"><span class="wait-dot" aria-hidden="true"></span> <span>正在从本地商品库挑候选…</span></div>`;
    messages.appendChild(pending);
    messages.scrollTop = messages.scrollHeight;
    lockChat(true);

    try {
      const resp = await fetch(`${API_BASE}/api/guide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (id !== reqSeq) return;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        pending.classList.remove("pending");
        pending.innerHTML = assistantBubble(
          `<div class="chat-guide-done" data-guide-done><p>${esc(data.message || "条件需要调整一下，请检查预算范围。")}</p><button type="button" class="prompt-chip guide-review" data-guide-review>核对条件</button></div>`
        );
        pending.querySelector("[data-guide-review]")?.addEventListener("click", () => {
          applyKnownToWizard(knownSnapshot);
          navigateToGiftView(true, 3);
        });
        return;
      }
      const list = pickTwoDiverse(Array.isArray(data.candidates) ? data.candidates : []);
      let bodyHtml;
      if (!list.length) {
        bodyHtml = `<p>当前条件下暂时没有完全符合的候选，没有放宽你的避开项。可以点下方调整预算或条件。</p>`;
      } else {
        const cardsHtml = list.map(c => {
          const price = c.gift_type === "diy" ? (c.cost || c.price_band || "材料费待确认") : (c.price_band || "价格待确认");
          const reason = c.catalog_reason || c.description || "符合你目前的送礼条件。";
          const note = c.check_note ? `<div class="guide-card-note">留意：${esc(c.check_note)}</div>` : "";
          return `<div class="guide-card"><div class="guide-card-head"><strong>${esc(c.title)}</strong><span>${esc(price)}</span></div><div class="guide-card-reason">${esc(reason)}</div>${note}</div>`;
        }).join("");
        bodyHtml = `<p class="guide-done-lead">先给你挑了 ${list.length} 件用途不同的参考（不替换当前清单）：</p>${cardsHtml}`;
      }
      pending.classList.remove("pending");
      pending.innerHTML = assistantBubble(
        `<div class="chat-guide-done" data-guide-done>${bodyHtml}<div class="guide-done-actions"><button type="button" class="prompt-chip guide-review" data-guide-review>核对条件</button></div></div>`
      );
      pending.querySelector("[data-guide-review]")?.addEventListener("click", () => {
        applyKnownToWizard(knownSnapshot);
        navigateToGiftView(true, 4);
      });
    } catch {
      if (id !== reqSeq) return;
      pending.classList.remove("pending");
      pending.innerHTML = assistantBubble(
        `<div class="chat-guide-done" data-guide-done><p>本地候选暂时没取到，你可以稍后重试或直接修改条件。</p><button type="button" class="prompt-chip guide-review" data-guide-review>核对条件</button></div>`
      );
    } finally {
      if (id === reqSeq) {
        activeCtrl = null;
        session = null;
        lockChat(false);
        messages.scrollTop = messages.scrollHeight;
      }
    }
  }

  function advance(s) {
    const field = nextQuestionField(s);
    if (field) {
      renderAsk(s, field);
      return true;
    }
    finishGuide(s);
    return true;
  }

  function handleMessage(question, context) {
    const q = String(question || "").trim();
    if (!q) return false;

    // Explicit factual/recap/comparison question always takes priority and exits guide mode
    if (FACT_QUERY_RE.test(q)) {
      if (session?.pendingField) {
        disableActiveAsk();
        session = null;
      }
      return false;
    }

    const messages = document.getElementById("chatMessages");
    const input = document.getElementById("chatInput");

    if (session && session.pendingField) {
      messages.insertAdjacentHTML("beforeend", renderUserMsg(q));
      if (input) input.value = "";
      const patch = extractFromText(q, session.pendingField);
      if (patch._skip) {
        finishGuide(session);
        return true;
      }
      mergeKnown(session.known, patch);
      advance(session);
      return true;
    }

    if (!GUIDE_TRIGGER_RE.test(q)) return false;

    const known = baseKnown(context);
    const patch = extractFromText(q, null);
    mergeKnown(known, patch);
    messages.insertAdjacentHTML("beforeend", renderUserMsg(q));
    if (input) input.value = "";
    session = { known, asks: 0, pendingField: null };
    if (patch._skip) {
      finishGuide(session);
      return true;
    }
    advance(session);
    return true;
  }

  function bind() {
    const messages = document.getElementById("chatMessages");
    if (!messages) return;
    messages.addEventListener("click", (e) => {
      const skip = e.target.closest("[data-guide-skip]");
      if (skip) {
        if (!session || !session.pendingField || skip.disabled) return;
        messages.insertAdjacentHTML("beforeend", renderUserMsg("跳过，直接推荐"));
        finishGuide(session);
        return;
      }
      const ans = e.target.closest("[data-guide-answer]");
      if (ans) {
        if (!session || !session.pendingField || ans.disabled) return;
        const val = ans.dataset.guideAnswer || ans.textContent.trim();
        messages.insertAdjacentHTML("beforeend", renderUserMsg(val));
        const patch = extractFromText(val, session.pendingField);
        mergeKnown(session.known, patch);
        advance(session);
      }
    });
  }

  function reset() {
    reqSeq += 1;
    if (activeCtrl) { try { activeCtrl.abort(); } catch {} activeCtrl = null; }
    if (session?.pendingField) disableActiveAsk();
    session = null;
    if (typeof lockChat === "function") lockChat(false);
  }

  bind();
  return { handleMessage, reset, active: () => Boolean(session?.pendingField) };
}
