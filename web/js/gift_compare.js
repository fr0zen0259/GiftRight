// Shared across gift modes, scoped to the current recommendation.
// Resolve facts on refresh so late ranking changes never reuse a stale product.
function createGiftComparison() {
  const dialog = document.getElementById("giftCompare");
  const scroll = dialog.querySelector(".gc-scroll");
  const summary = dialog.querySelector(".gc-summary");
  const limit = 4;
  let stamp = -1, ids = [], revision = 0;
  const card = id => state.result?.candidates?.find(g =>
    g.product_id === id && isCurrentOption(g) && !window.skippedGift?.(g.gift_type,id));
  const title = g => g.title || g.display_title || g.category || "礼物";
  const esc = text => escapeHtml(String(text ?? ""));
  const opener = () => document.querySelector(".workspace-view.active [data-compare-open]");

  function button(g) {
    return '<button type="button" class="gc-add" data-compare-id="'+esc(g.product_id)+
      '" aria-label="对比 '+esc(title(g))+'" aria-pressed="false">＋ 对比</button>';
  }

  function paintButtons(root=document) {
    for(const btn of root.querySelectorAll("[data-compare-id]")) {
      const on = ids.includes(btn.dataset.compareId);
      btn.setAttribute("aria-pressed",String(on));
      btn.disabled = !on && ids.length >= limit;
      const text = on ? "✓ 对比" : "＋ 对比";
      if(btn.textContent !== text) btn.textContent = text;
      btn.title = btn.disabled ? "最多对比 4 件，请先移除一件" : on ? "移出对比" : "加入对比";
    }
  }

  function paintBars() {
    const names = ids.map(id=>title(card(id)));
    for(const bar of document.querySelectorAll(".gc-bar")) {
      bar.hidden = !ids.length;
      const start = bar.querySelector("[data-compare-open]");
      start.disabled = ids.length < 2;
      start.textContent = "对比 "+ids.length+" 件";
      bar.querySelector(".gc-count").textContent =
        ids.length===1 ? "再选一件即可对比" : ids.length===limit ? "已满 4 件" : "还可加 "+(limit-ids.length)+" 件";
      const namesEl = bar.querySelector(".gc-names");
      namesEl.textContent = names.join(" / ");
      namesEl.title = namesEl.textContent;
    }
    paintButtons();
  }

  function setArrows() {
    const end = scroll.scrollWidth-scroll.clientWidth;
    dialog.querySelector(".gc-pages").hidden = end<2;
    dialog.querySelector("[data-gc-prev]").disabled = scroll.scrollLeft<2;
    dialog.querySelector("[data-gc-next]").disabled = scroll.scrollLeft>=end-2;
  }

  function paintTable(message="") {
    const active = document.activeElement;
    const previous = active?.closest("[data-compare-col]")?.dataset.compareCol;
    const action = active?.hasAttribute("data-gc-view") ? "[data-gc-view]" : "[data-gc-remove]";
    const oldX=scroll.scrollLeft, oldY=scroll.scrollTop;
    const facts = comparisonFacts(ids);
    const gifts = ids.map(card);
    const anyDiy = gifts.some(g=>g.gift_type==="diy");
    const allDiy = gifts.every(g=>g.gift_type==="diy");
    let note = anyDiy && !allDiy ? "手作只计材料费，制作时间另列。" : "参考价以实际购买时为准。";
    const cents = facts.map(f => {
      const match = f.display_price.match(/^(?:约\s*)?¥(\d+(?:\.\d{1,2})?)$/);
      return match ? Math.round(Number(match[1])*100) : null;
    });
    if(!anyDiy || allDiy) {
      if(cents.every(Number.isFinite)) {
        const low=Math.min(...cents), high=Math.max(...cents);
        const kind=allDiy?"材料费":"参考价";
        if(low===high) note=kind+"相同。";
        else if(cents.length===2) note="两件"+kind+"相差约 "+(high-low)/100+" 元。";
        else note=kind+"从 "+low/100+" 元到 "+high/100+" 元。";
      }
    }
    summary.textContent = message || note;
    dialog.querySelector("#gcTitle").textContent = "礼物对比 · "+ids.length+" 件";
    const columns=gifts.map(g=>{
      const selected = state.selected[g.gift_type]===g.product_id;
      return '<th scope="col" data-compare-col="'+esc(g.product_id)+'">'+
        '<div class="gc-col-top"><span>'+(g.gift_type==="diy"?"手作":g.experience?"体验":"现成")+(selected?" · 已选":"")+
        '</span><button type="button" data-gc-remove aria-label="移出对比 '+esc(title(g))+'">×</button></div>'+
        '<button type="button" data-gc-view title="'+esc(title(g))+'" aria-label="查看 '+esc(title(g))+'">'+
        '<span class="gc-art" aria-hidden="true">'+detailProduct(g)+'</span>'+
        '<span class="gc-title">'+esc(title(g))+'</span></button></th>';
    }).join("");
    const row=(label,get,cls="")=>'<tr class="'+cls+'"><th scope="row">'+label+'</th>'+
      gifts.map((g,i)=>'<td>'+esc(get(g,facts[i])||"未提供")+'</td>').join("")+'</tr>';
    const features=g=>[g.category,...(Array.isArray(g.decision_attrs)?g.decision_attrs.slice(0,4):[])].filter(Boolean).join(" · ");
    const preparation=g=>g.gift_type==="diy"
      ? [g.difficulty,giftDisplayCopy(g.fulfillment_estimate)].filter(Boolean).join(" · ") || "制作时间待确认"
      : g.experience ? [g.experience.city,g.experience.date_time].filter(Boolean).join(" · ") || "场次待确认"
      : giftDisplayCopy(g.fulfillment_estimate) || "到货时间待确认";
    const body=[
      row("参考价",(g,f)=>(g.gift_type==="diy"?"材料费 ":g.experience?"票价 ":"")+f.display_price,"gc-price"),
      row("特点",features),
      row("推荐理由",(g,f)=>isAiCard(g)&&giftDisplayCopy(g.why_this).trim().length>=16?giftDisplayCopy(g.why_this):f.reason),
      gifts.some(g=>g.gift_type==="diy" || g.experience || giftDisplayCopy(g.fulfillment_estimate))
        ? row("准备",preparation) : "",
      row("留意",(g,f)=>[...new Set([isAiCard(g)?giftDisplayCopy(g.caution_optimized):"", f.check].filter(Boolean))].join("；") || "暂无具体提醒"),
      anyDiy ? row("材料",g=>g.gift_type==="diy"?(g.materials||[]).join("、"):"—") : "",
      row("全名",title,"gc-full")
    ].join("");
    scroll.innerHTML='<table aria-label="礼物逐项对比" style="--gc-size:'+gifts.length+'"><thead><tr><th scope="col">礼物</th>'+
      columns+'</tr></thead><tbody>'+body+'</tbody></table>';
    const full=scroll.querySelector(".gc-full");
    full.hidden=![...scroll.querySelectorAll(".gc-title")].some(el=>el.scrollHeight>el.clientHeight+1);
    scroll.scrollLeft=oldX;
    scroll.scrollTop=oldY;
    if(previous) {
      const th=[...scroll.querySelectorAll("[data-compare-col]")].find(n=>n.dataset.compareCol===previous);
      (th?.querySelector(action)||dialog.querySelector("[data-gc-close]")).focus({preventScroll:true});
    }
    setArrows();
  }

  function sync() {
    if(stamp!==state.resultStamp) {
      stamp=state.resultStamp;
      ids=[];
      revision++;
    }
    const old=ids.length;
    ids=ids.filter(card);
    paintBars();
    if(!dialog.open)return;
    if(ids.length<2) {
      dialog.close();
      showAppToast("不足两件，请再加入一件礼物。");
      return;
    }
    if(old!==ids.length)paintTable("推荐已更新，已移除不再可选的礼物。");
    else paintTable();
  }

  function change(id) {
    if(ids.includes(id)) ids=ids.filter(x=>x!==id);
    else if(ids.length<limit && card(id)) ids.push(id);
    else return;
    revision++;
    sync();
  }

  function skip(entry) {
    const index=ids.indexOf(entry.id);
    if(index<0)return;
    ids.splice(index,1);
    entry.comparison={index, revision};
  }
  function undo(entry) {
    const saved=entry.comparison;
    if(saved && saved.revision===revision && ids.length<limit && !ids.includes(entry.id) && card(entry.id))
      ids.splice(saved.index,0,entry.id);
  }

  function mount(panel) {
    const bar=document.createElement("div");
    bar.className="gc-bar";
    bar.hidden=true;
    bar.innerHTML='<span class="gc-count" role="status"></span><span class="gc-names"></span>'+
      '<button type="button" data-compare-clear>清空</button>'+
      '<button type="button" data-compare-open aria-haspopup="dialog"></button>';
    panel.querySelector(".gr-eight").before(bar);
    panel.addEventListener("click",event=>{
      const btn=event.target.closest("button");
      if(!btn)return;
      if(btn.hasAttribute("data-compare-id")) {
        const listItem=btn.closest(".gc-item");
        const oldY=listItem?.getBoundingClientRect().top;
        change(btn.dataset.compareId);
        // The first addition and last removal resize the bar above the list.
        if(listItem) {
          const delta=listItem.getBoundingClientRect().top-oldY;
          if(delta) (panel.closest("main.gr-split")||document.scrollingElement).scrollBy({top:delta,behavior:"instant"});
        }
      }
      if(btn.hasAttribute("data-compare-clear")) {
        ids=[];revision++;sync();
        panel.querySelector(".gr-adjust .gc-add")?.focus({preventScroll:true});
      }
      if(btn.hasAttribute("data-compare-open")&&ids.length>=2) {
        dialog.showModal();
        paintTable();
        scroll.scrollTo(0,0);
        setArrows();
      }
    });
  }

  dialog.addEventListener("click",event=>{
    const btn=event.target.closest("button");
    if(!btn)return;
    const id=btn.closest("[data-compare-col]")?.dataset.compareCol;
    if(btn.hasAttribute("data-gc-close"))dialog.close();
    if(btn.hasAttribute("data-gc-remove"))change(id);
    if(btn.hasAttribute("data-gc-view")) {
      const g=card(id);
      if(!g)return sync();
      dialog.close();
      if(state.activeView!==g.gift_type+"View")setView(g.gift_type+"View");
      window.terraceFocus(g.gift_type,id,true);
      document.querySelector(".workspace-view.active .t-titlebox h2")?.focus({preventScroll:true});
    }
    if(btn.closest(".gc-pages")) {
      const step=scroll.querySelector("[data-compare-col]").getBoundingClientRect().width;
      scroll.scrollBy({left:step*(btn.hasAttribute("data-gc-next")?1:-1),behavior:"instant"});
      setArrows();
    }
  });
  dialog.addEventListener("close",()=>{
    if(dialog.open)return;
    scroll.replaceChildren();
    if(opener()?.disabled && document.activeElement===document.body)
      document.querySelector(".workspace-view.active .gr-adjust .gc-add")?.focus({preventScroll:true});
  });
  scroll.addEventListener("scroll",setArrows,{passive:true});
  new ResizeObserver(setArrows).observe(scroll);
  return {mount,button,paintButtons,sync,skip,undo,getIds:()=>[...ids],open:()=>{if(ids.length>=2){dialog.showModal();paintTable();scroll.scrollTo(0,0);setArrows();return true;}return false;}};
}
