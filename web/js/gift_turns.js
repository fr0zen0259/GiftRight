// Six round-scoped multi-turn actions mapped to the shared terrace state:
// exclude item/category, cheaper, similar, next batch, undo, compare shortlist.
function createGiftTurns() {
  const UNDO_RE = /^(?:帮我|请)?(?:撤销|撤回|退回|回到)(?:上一步|刚才(?:的|那个)?(?:操作)?)?(?:吧|呀|啊)?[。！!，,]*$|^(?:算了|不排除了|恢复)(?:吧|上一步)?[。！!，,]*$/;
  const CHEAP_RE = /(?:再|有没有|能不能|帮我|换(?:个|一件|一款)?)?(?:更)?便宜(?:一点|点|些|的)?|^太贵(?:了|点)?[。！!]*$/;
  const SIMILAR_RE = /(?:找|换|看|来|推荐|有没有|还有没有)(?:个|一件|一款|点)?(?:类似|差不多|相近|同款|同类)(?:的)?/;
  const NEXT_BATCH_RE = /(?:换一批|换几个|换一件|换一款|再看看(?:别的|其他)|看(?:看)?(?:别的|其他的?|下一批)|下一批|换个别的)/;
  const COMPARE_RE = /(?:这几件|这俩|这两件|对比(?:清单)?|已加的|选的这几个).{0,6}(?:怎么选|怎么挑|比一比|对比|比较|哪个好)|^对比(?:一下)?[。！!]*$/;
  const OWNED_RE = /(?:这件|这个|这款|它)?(?:我)?(?:已经)?有了[。！!]*$/;
  const EXCLUDE_SELF_RE = /^(?:不要|别推荐|不想要|跳过|不喜欢|不感兴趣)(?:这件|这个|这款|它)(?:了)?[。！!]*$/;
  const EXCLUDE_TERM_RE = /^(?:不要|别送|别推荐|不想要|排除|去掉|避开)(?:任何|所有|那些)?([^，,。？?!！]{1,12}?)(?:了|吧|啊|呀)?[。！!]*$/;

  function esc(v) {
    return escapeHtml(String(v ?? ""));
  }

  function classify(question) {
    const q = String(question || "").trim();
    if (!q || q.length > 40) return null;
    if (UNDO_RE.test(q)) return { action: "undo" };
    if (COMPARE_RE.test(q)) return { action: "compare" };
    if (OWNED_RE.test(q)) return { action: "owned" };
    if (EXCLUDE_SELF_RE.test(q)) return { action: "exclude_current" };
    if (CHEAP_RE.test(q)) return { action: "cheap" };
    if (SIMILAR_RE.test(q)) return { action: "similar" };
    if (NEXT_BATCH_RE.test(q)) return { action: "next_batch" };
    const m = q.match(EXCLUDE_TERM_RE);
    if (m) {
      const term = m[1].trim();
      if (term && !/^(?:了|的|吧|太贵|礼物|推荐|了)$/.test(term)) {
        return { action: "exclude_term", term };
      }
    }
    return null;
  }

  function handleMessage(question) {
    const onResults = state.lastGiftView === "purchasedView" || state.lastGiftView === "diyView";
    if (!onResults) return false;
    const cmd = classify(question);
    if (!cmd) return false;
    if (typeof window.terraceAction !== "function") return false;

    const messages = document.getElementById("chatMessages");
    const input = document.getElementById("chatInput");
    messages.insertAdjacentHTML("beforeend", renderUserMsg(question));
    if (input) input.value = "";

    const res = window.terraceAction(cmd.action, cmd);
    const extraBtn = res.openCompare
      ? `<div class="guide-done-actions"><button type="button" class="prompt-chip" data-turn-compare-open>打开对比表</button></div>`
      : (res.ok && cmd.action !== "undo" && cmd.action !== "compare"
          ? `<div class="guide-done-actions"><button type="button" class="prompt-chip" data-turn-undo>撤销上一步</button></div>`
          : "");
    const html = `<div class="chat-turn-reply" data-turn-action="${esc(cmd.action)}"><div>${res.message}</div>${extraBtn}</div>`;
    messages.insertAdjacentHTML("beforeend", renderAssistantMsg(html));
    messages.scrollTop = messages.scrollHeight;
    if (typeof syncChatContext === "function") syncChatContext();
    return true;
  }

  function bind() {
    const messages = document.getElementById("chatMessages");
    if (!messages) return;
    messages.addEventListener("click", (e) => {
      if (e.target.closest("[data-turn-undo]")) {
        const res = window.terraceAction?.("undo");
        if (res) {
          messages.insertAdjacentHTML("beforeend", renderAssistantMsg(`<div class="chat-turn-reply" data-turn-action="undo">${res.message}</div>`));
          messages.scrollTop = messages.scrollHeight;
          syncChatContext?.();
        }
        return;
      }
      if (e.target.closest("[data-turn-compare-open]")) {
        assistantDialog.close();
        giftCompare?.open?.();
      }
    });
  }

  bind();
  return { handleMessage, classify };
}
