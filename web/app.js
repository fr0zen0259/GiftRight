/* Core state & utils loaded via js/core_utils.js; SSE reader via js/sse_client.js */

const SCENE_STEPS = {
  1: { question: "这次是什么日子？", help: "过生日、道谢，还是刚好想送？" },
  2: { question: "是送给谁的？", help: "新朋友和老朋友，送法会有点不同。" },
  3: { question: "买一份，还是自己做？", help: "手作的预算只算材料费。" },
  4: { question: "对方最近迷上了什么？", help: "不了解喜好也可以直接看推荐。" },
};

function trailSync() {
  for (const button of $$(".choice")) button.setAttribute("aria-pressed", button.classList.contains("selected"));
  const diyOnly = state.giftModes.length === 1 && state.giftModes[0] === "diy";
  $("#budgetMin").disabled = diyOnly;
  $(".toggle-grid").hidden = !state.giftModes.includes("diy");
  $(".mode-help-budget").hidden = !state.giftModes.includes("diy");
  $(".budget-shortcuts").hidden = diyOnly;
  const diyQuick = $(".diy-budget-shortcuts");
  if (diyQuick) {
    diyQuick.hidden = !diyOnly;
    for (const b of $$("[data-diy-budget]", diyQuick)) {
      b.setAttribute("aria-pressed", String(b.dataset.diyBudget === $("#budgetMax").value));
    }
  }
  for (const b of $$("[data-budget]")) {
    b.setAttribute("aria-pressed", b.dataset.budget === [$("#budgetMin").value, $("#budgetMax").value].join(","));
  }
  const list = $("#trailList");
  // 逐项回显的每一行文案。空值一律显示「还没填」，不用占位符假装有内容。
  const rows = {};

  // 第 1 步：场合（选了具体说法就带上）
  const occasionCustom = ($("#occasionCustom")?.value || "").trim();
  rows[1] = occasionCustom
    ? `${state.occasion?.label || "未选"} · ${occasionCustom}`
    : state.occasion?.label || "未选";

  // 第 2 步：对象 + 性别倾向
  const relationCustom = ($("#relationCustom")?.value || "").trim();
  const relationText = relationCustom
    ? `${state.relation?.label || "未选"} · ${relationCustom}`
    : state.relation?.label || "未选";
  const genderText = state.recipientGender?.label || "不指定";
  rows[2] = state.recipientGender.value ? [relationText, genderText].join(" · ") : relationText;

  // 第 3 步：方式 + 预算
  const min = $("#budgetMin")?.value;
  const max = $("#budgetMax")?.value;
  const modeText =
    state.giftModes.length === 2
      ? "成品 + 手作"
      : state.giftModes[0] === "diy"
        ? "自己手作"
        : "现成礼物";
  const budgetText = diyOnly ? (max ? `不超过 ${max} 元` : "未设上限") : min || max ? `${min || "0"}–${max || "不限"} 元` : "预算未填";
  const regionLabel = ($("#recipientRegion")?.value || "").trim();
  rows[3] = regionLabel ? `${modeText} · ${budgetText} · ${regionLabel}` : `${modeText} · ${budgetText}`;

  // 第 4 步：补充信息 + 避讳与限制
  const freeText = ($("#freeText")?.value || "").trim();
  const avoidCustom = ($("#avoidCustom")?.value || "").trim();
  const avoid = $$("#preferenceChoices input:checked").map((input) =>
    input.parentElement.textContent.trim()
  );
  if (selectedAllergens().length) avoid.push(selectedAllergens().join("、"));
  const owned = ownedItems();
  const parts4 = [$("#giftMood").value, owned.length ? "已有" + owned.join("、") : ""].filter(Boolean);
  for (const button of $$("#briefSummary [data-brief]")) {
    const step = Number(button.dataset.brief);
    const text = step === 1 && rows[1] === "其他" ? "场合不限" : rows[step];
    button.textContent = text;
    button.setAttribute("aria-label", "修改" + ["", "场合", "收礼人", "预算与方式"][step] + "，当前" + text);
  }
  if (freeText) parts4.push(freeText.length > 18 ? `${freeText.slice(0, 18)}…` : freeText);
  if (avoid.length) parts4.push(avoid.join("、"));
  if (avoidCustom) parts4.push(avoidCustom.length > 18 ? `${avoidCustom.slice(0, 18)}…` : avoidCustom);
  rows[4] = parts4.length ? parts4.join(" · ") : "还没填";

  // 写入 DOM；空值的行弱化，当前步高亮
  if (list) {
    $$("[data-trail-value]").forEach((el) => {
      const step = Number(el.dataset.trailValue);
      const text = rows[step] || "还没填";
      el.textContent = text;
      if (step === 3) {
        el.dataset.short = diyOnly ? (max ? "≤ ¥" + max : "不限") : (max || min ? "¥" + (min || 0) + "–" + (max || "不限") : "未填写");
      }
      if (step === 4) el.dataset.short = parts4.length ? "已填写" : "选填";
      el.closest("[data-trail]").title = text;
      // 「还没填」是空态，不是内容，单独标出来好让样式弱化它
      el.classList.toggle("is-empty", text === "还没填" || text === "未选");
    });
    $$("[data-trail]").forEach((el) => {
      const step = Number(el.dataset.trail);
      el.classList.toggle("is-current", step === wizardStep);
      el.classList.toggle("is-done", step < wizardStep);
    });
  }

}

$$("#sceneEntries .scene").forEach(button => {
  button.addEventListener("click", () => applyPreset(button.dataset.preset));
});

// 助手始终覆盖在当前选礼步骤或清单上。重排照常按商品 ID 维护下层视图。
const assistantDialog = $("#chatView");
const assistantTriggers = $$('[data-assistant], .top-link[data-view="chatView"], #dockAdvisorBtn');
let assistantPrefill = "";
let assistantPrefillTopic = "";
let activeAssistantTopic = "";
function chatTopic(gift) {
  return gift ? JSON.stringify([state.resultStamp, gift.gift_type, gift.product_id]) : "";
}
function releaseAssistantPrefill() {
  assistantPrefill = assistantPrefillTopic = "";
}

function assistantNotice(text = "") {
  const notice = $("#assistantNotice");
  if (notice) notice.textContent = text;
}

let lastDiscussion = "";
function openAssistant(prefill = "") {
  const input = $("#chatInput");
  assistantNotice();
  syncChatContext();
  {
    assistantDialog.classList.add("active");
    showFloatingAssistant();
    assistantTriggers.forEach(button => button.setAttribute("aria-expanded", "true"));
    const messages = $("#chatMessages");
    const target = buildChatContext().inquiry_gift;
    const key = chatTopic(target);
    if (target && key !== lastDiscussion && messages.childElementCount > 1) {
      const name = target.display_title || target.title;
      const line = [target.is_selected ? "已选中「" + name + "」。" : "一起看看「" + name + "」。", target.reason || giftDisplayCopy(target.description)].filter(Boolean);
      messages.insertAdjacentHTML("beforeend", renderAssistantMsg(line.map(escapeHtml).join("<br>")));
    }
    lastDiscussion = key;
    messages.scrollTop = messages.scrollHeight;
  }
  window.shopStory?.chat();
  if (!prefill) return;
  if (input.value.trim() && input.value !== assistantPrefill) {
    assistantNotice("没发出去的话还在输入框里。");
  } else {
    assistantPrefillTopic = activeAssistantTopic;
    assistantPrefill = prefill;
    input.value = prefill;
  }
  focusChatDraft(input);
}

assistantTriggers.forEach(button => {
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", "chatView");
  button.setAttribute("aria-expanded", "false");
});
$$("[data-assistant]").forEach(button => button.addEventListener("click", () => openAssistant()));
assistantDialog.addEventListener("close", () => {
  if (assistantDialog.open) return;
  assistantDialog.classList.remove("active");
  assistantTriggers.forEach(button => button.setAttribute("aria-expanded", "false"));
  giftGuide.reset();
});
$("#chatInput").addEventListener("input", () => {
  releaseAssistantPrefill();
  assistantNotice();
});

function setView(viewId, options = {}) {
  if (viewId === "chatView") return openAssistant();
  if(state.activeView!==viewId || options.resetWizard)clearCounterEffects();
  state.activeView = viewId;
  state.lastGiftView = viewId;
  $$(".workspace-view").forEach((view) => view.classList.toggle("active", view.id === viewId));
  // 顶栏导航高亮：结果页都算「挑礼物」
  $$(".top-link").forEach((item) => item.classList.toggle("active",
    item.dataset.view === viewId
    || (viewId === "purchasedView" && item.dataset.view === "basicView")
    || (viewId === "diyView" && item.dataset.view === "basicView")));

  if (viewId === "basicView" && options.resetWizard) {
    document.body.classList.remove("wizard-active");
    wizardStep = 1;
    wizardSync({ initial: true });
  }
  if (viewId === "purchasedView") renderCategoryPage("purchased");
  if (viewId === "diyView") renderCategoryPage("diy");
  if (assistantDialog.open) syncChatContext();

  // 助手打开时仅通过 CSS 隐藏操作条，保留其尺寸供阅读位置计算。
  if (!["purchasedView","diyView"].includes(viewId)) updateSelectionDock(null, null);
  window.scrollTo({ top: 0, behavior: "instant" });
  if(viewId==="basicView" && options.resetWizard) window.shopStory?.hello();
  if (viewId === "purchasedView" || viewId === "diyView") turnShelf($("#"+viewId+" .cards"));
}

function navigateToGiftView(forceEdit = false, targetStep = 1) {
  if (!forceEdit && assistantDialog.open) assistantDialog.close();
  if (forceEdit) {
    setView("basicView");
    document.body.classList.add("wizard-active");
    wizardStep = targetStep;
    wizardSync();
  }
}

$(".brand").addEventListener("click", () => {
  $("#presetConfirmBar").classList.add("hidden");
  setView("basicView", {resetWizard: true});
});

// 外观只控制画面。换画风时保留原来的 DOM、草稿、选择和滚动位置。
// 24 格微型像素图，图形由手绘的色块、轮廓和叠色构成。相同图案复用已生成的 SVG。
const counterArt = (() => {
  const cache = new Map();
  const palette = {
    k:"482a2b", b:"88503b", d:"ac633a", o:"de8843", y:"ffc24e", j:"ffdf83", l:"fff2b9",
    p:"e8b979", c:"ffdeaa", w:"fff4d8", f:"fffdf4",
    v:"812c35", a:"b5373f", r:"df4c41", s:"ff7860", t:"ffb493",
    n:"24383c", g:"265951", h:"418872", m:"7cba8a", u:"c1df9a",
    i:"466483", z:"81afb9", x:"c6e6da"
  };
  const atelier = {...palette,k:"51302b",b:"80513a",s:"ee765c",r:"ce4a3c",h:"428571",m:"76aa88",y:"f5b54b"};
  function draw(key,skin) {
    const id = key+"-"+skin;
    if (cache.has(id)) return cache.get(id);
    const ink = skin === "atelier" ? atelier : palette;
    const grid=Array.from({length:24},()=>Array(24).fill(""));
    function dot(color,x,y) { if(x>=0&&x<24&&y>=0&&y<24)grid[y][x]=color; }
    function rect(color,x,y,endX=x,endY=y) {
      for(let j=y;j<=endY;j++)for(let i=x;i<=endX;i++)dot(color,i,j);
    }
    function line(color,x,y,u,v) {
      const count=Math.max(Math.abs(x-u),Math.abs(y-v))||1;
      for(let i=0;i<=count;i++)dot(color,Math.round(x+(u-x)*i/count),Math.round(y+(v-y)*i/count));
    }
    function oval(color,x,y,w,h=w) {
      for(let j=-h;j<=h;j++) {
        const dx=Math.round(w*Math.sqrt(1-j*j/((h+.25)**2)));
        rect(color,x-dx,y+j,x+dx,y+j);
      }
    }
    function tile(x,y,rows) {
      rows.forEach((row,j)=>[...row].forEach((c,i)=>{if(c!==".")dot(c,x+i,y+j)}));
    }
    const smallHeart=(x,y)=>tile(x,y,[".ss.rr.","sftsrrr","stsrraa",".rrraa.","..raa..","...a..."]);
    const heart=(x,y)=>tile(x,y,[
      "..sss...rrr..",".sttts.rrrra.","stfftsrrrrraa","stftsrrrrrraa","stssrrrrrraav",
      ".srrrrrrraav.","..srrrrraav..","...rrrraav...","....rraav....",".....rav.....","......v......"]);
    const shine=(x,y,c="y")=>{rect(c,x-2,y,x+2,y);rect(c,x,y-2,x,y+2);dot("l",x,y)};
    const clasp=(x,y)=>tile(x,y,["kkkkk","kljyk","kjdyk","koyok","bkkkb"]);
    function book(x,y,w,color,light,shade) {
      rect("k",x+1,y,x+w-1,y+5);rect("k",x,y+1,x+w,y+4);
      rect(color,x+1,y+1,x+w-1,y+4);rect(light,x+2,y+1,x+w-2,y+1);
      rect(shade,x+2,y+4,x+w-1,y+4);
      rect("k",x+3,y+2,x+w-1,y+3);rect("w",x+4,y+2,x+w-1,y+2);rect("p",x+4,y+3,x+w-1,y+3);
      dot("j",x+1,y+2);
    }
    function cup(x,y,body,high,shade,mirror=false) {
      tile(x+(mirror?-2:7),y+1,[".kk.","kcck","k..k","k..k","kcck",".kk."]);
      rect("k",x,y,x+8,y+6);rect("k",x+1,y+7,x+7,y+7);rect("k",x+2,y+8,x+6,y+8);
      rect(body,x+1,y+1,x+7,y+5);rect(shade,x+6,y+2,x+7,y+5);
      rect(shade,x+2,y+6,x+6,y+6);rect("w",x+1,y+1,x+7,y+1);
      rect(high,x+2,y+2,x+2,y+5);dot("f",x+2,y+2);rect("b",x+2,y+1,x+6,y+1);
      rect("j",x+3,y+7,x+5,y+7);
    }
    function candle(x,y) {
      tile(x,y,["..o..",".oy..",".ojo.","..b..",".kkk.",".kwk.",".krk.",".kwk.",".krk.",".kkk."]);
    }
    switch(key) {
      case "birthday":
        rect("g",3,19,20,20);rect("m",2,19,21,19);rect("h",5,21,18,21);rect("x",3,19,9);
        rect("k",4,10,19,18);rect("o",5,11,18,17);rect("p",5,12,16,17);
        rect("w",5,14,18,15);rect("r",5,15,18);rect("v",16,15,18);rect("j",5,16,16);
        tile(4,9,["..wwwwwwwwwwcc..",".wffffffffffwwc.","wwwwwwwwwwwwwwcc","wwccwwcccccwwccc","wc..wc..cc.wc..c"]);
        candle(5,2);candle(14,2);tile(10,7,["..h.",".ssr","sfrv",".ra."]);
        break;
      case "thank_you":
        rect("o",2,6,21,18);rect("c",2,6,20,17);rect("w",2,6,20,14);
        for(let x=2;x<=21;x++) {
          const y=Math.round(6+Math.min(x-2,21-x)*.8);
          rect("p",x,7,x,y+1);rect("w",x,6,x,y);dot("b",x,y);
        }
        line("d",3,17,9,12);line("d",20,17,14,12);line("w",4,17,9,13);line("w",19,17,14,13);
        smallHeart(9,10);shine(19,4);break;
      case "graduation":
        rect("n",6,10,17,16);rect("n",8,17,15);rect("g",7,11,14,16);
        rect("h",8,13,10,16);rect("y",6,15,17);rect("j",8,15,10);
        for(let x=2;x<=21;x++){
          const d=Math.floor(Math.abs(11.5-x)/2);
          rect("k",x,4+d,x,14-d);rect("g",x,4+d,x,12-d);
          dot("h",x,4+d);
        }
        line("m",4,8,10,5);line("y",12,8,20,10);rect("y",20,10,20,15);
        tile(19,14,[".j.","kyk","ojo","ojo","odo","d.d"]);
        rect("j",11,7,12,8);dot("l",11,7);break;
      case "onboarding":
        rect("b",8,4,15,7);rect("o",9,4,14);rect("",10,6,13,7);rect("y",7,7,9);rect("y",14,7,16);
        rect("b",2,9,21,18);rect("b",3,8,20,19);rect("d",3,9,19,18);rect("o",4,10,18,17);
        rect("b",3,13,20,14);rect("k",3,13,20);rect("d",3,9,20,12);
        rect("o",3,9,18,11);rect("j",4,9,17);rect("p",4,10,4,11);
        rect("b",6,9,6,18);rect("b",17,9,17,18);clasp(10,11);
        rect("j",3,17,4,18);rect("y",19,17,20,18);break;
      case "celebration":
        tile(3,9,["...kkk......","...ksrkk....","..klsrrrk...","..kjlsrrrk..","..krjlsrrak.",".ksrrjlsaavk",".kssrrjlaavk",".klssrrjkkk.","kjjlrkkk....","krskk.......","kkk........."]);
        tile(13,3,["...hhm.","..hm.h.","..h..g.","..g....",".gg....","g......"]);
        tile(14,11,["..rsss.","rr...a.",".....v.","....rv."]);
        shine(8,5);shine(19,7);rect("r",3,4,4,5);rect("j",12,16,13,17);dot("g",10,9);dot("r",12,3);
        break;
      case "holiday":
        rect("o",11,1,12,4);rect("b",7,4,16,5);rect("j",8,4,15);
        oval("v",12,11,9,6);oval("a",12,10,8,5);oval("r",11,10,7,5);
        tile(5,5,["..av..a...a...",".as..sa....a..","ats.sta..s..a.","st..sta..s..av","ss..sra..s..av","sr..rra..r..av","rr..rra..r..av","ra..rra..r..av",".a..rra..r.a..","..a..ra..ra...","...a..a..a...."]);
        rect("k",8,16,16,17);rect("y",9,16,15);rect("j",10,16,12);dot("b",12,18);
        rect("a",11,19,13,21);rect("y",11,19,13);rect("s",11,20,11,21);
        break;
      case "other":
        tile(2,3,[".....o.....",".....j.....","....jjo....","....jjo....","...jljyo...",".ojlffjjyo.","...jljyo...","....jyo....","....jyo....",".....o.....",".....o....."]);
        tile(12,11,["....h....","....m....","...umh...","..uummh..","hmufummhg","..ummhh..","...mhh...","....h....","....g...."]);
        shine(17,5,"s");dot("b",6,18);break;
      case "friend":
        cup(4,11,"h","u","g",true);cup(11,9,"r","t","a");
        tile(8,3,[".y...y.","..o.o..","...d..."]);rect("s",11,2,11,4);break;
      case "partner":
        tile(11,3,[".hmm..mh.","hmumhhmmg","muummmmhg","hmmmmmhhg",".hmmmhhg.","..hmhhg..","...ghg...","....g...."]);
        heart(3,8);shine(19,16);break;
      case "mentor":
        book(3,15,17,"h","m","g");book(4,10,15,"a","s","v");
        tile(9,2,["..b..mh.","...bmh..",".ssbrra.","sttsrrra","sftsrrra","stsrraav",".srraaav",".raavaa."]);break;
      case "colleague":
        rect("g",3,18,19);rect("h",5,19,17);rect("j",3,17,19);
        tile(16,9,["kkk..","kwck.","k..pk","k..pk","k.pb.","kb..."]);
        tile(4,8,["kkkkkkkkkkkkk","kwbbbbbbbbbwk","kwfwwwwwwwwpk","kwffffwwwwcpk","kwfwwwwwwccpk",".kxhhhmhhmgk.",".kwfwwwwwcpk.","..kcwwwwcpk..","...kpppppk..."]);
        tile(7,2,["..d..o.",".p..j..",".o..p..","..p..o.","..d..p."]);
        break;
      case "manager":
        tile(3,12,["..kkkkkkk..","..kjyyydk..","...kgggk...",".kkhhhhgkk.","khmmhhhhggk","kmfhnhhhggk","kmhhhhgggnk","khhgggggnnk",".knnnnnnnk."]);
        tile(8,2,["..........hhm","........hmmuh","......hhmuuhg",".....hmmuuhgg","....hmmuuhgg.","...hmfuuhgg..","..hmfuuhg.g..","..hmuuhgg....",".hmuuhgg.....",".huuhgg......",".jhhgg.......","yj...........","o............"]);
        break;
      case "family":
        rect("p",5,10,18,19);rect("w",6,10,16,18);
        rect("b",15,5,17,9);rect("s",15,5,17);
        for(let i=0;i<10;i++){
          const y=3+Math.round(i*.8);
          for(let x of [11-i,12+i]){rect("v",x,y,x,y+2);rect("r",x,y,x,y+1);dot("s",x,y)}
        }
        rect("g",9,13,13,19);rect("h",10,14,12,18);dot("j",12,16);
        rect("b",14,12,16,15);rect("j",14,13,15,14);
        tile(3,15,[".m..","umh.","mmhg",".hg.","ggg."]);rect("d",4,20,19);break;
      case "classmate":
        rect("b",9,3,14,6);rect("",10,4,13,5);rect("k",5,7,18,20);
        rect("g",4,9,19,19);rect("g",6,6,17,20);rect("h",6,7,16,18);rect("m",7,7,16);rect("m",6,8,6,13);
        rect("k",7,13,16,19);rect("d",8,14,15,18);rect("o",8,14,14,17);rect("j",8,14,15);dot("w",9,15);
        rect("k",9,9,14,11);rect("c",10,9,13,10);
        rect("k",3,14,5,19);rect("m",3,14,4,18);rect("k",18,14,20,19);rect("h",19,14,20,18);break;
      case "purchased":
        rect("b",4,10,19,20);rect("p",5,10,18,19);rect("w",5,10,16,18);rect("c",5,14,16);
        rect("k",3,8,20,12);rect("j",4,9,19,11);rect("l",4,9,16,10);
        rect("a",10,9,13,20);rect("r",10,9,12,18);rect("s",10,9,10,18);rect("v",10,12,13);
        tile(5,3,[".ssr......ssr.","st..r....s..ra","s...ra..sr...a","rs...rvvr...aa",".arraasraaraa.","...vvrrrsvv..."]);break;
      case "diy":
        line("b",5,5,15,18);line("y",6,5,16,18);
        line("b",18,3,8,16);line("j",19,3,9,16);
        tile(3,3,[".hh.","hmhg",".gg."]);tile(17,2,[".hh.","hmhg",".gg."]);
        line("a",16,16,20,20);rect("v",19,20,21);
        oval("v",11,14,7,7);oval("r",11,13,7,6);
        tile(5,8,["....ssrsr....","..sstsrsarv..",".stfsraarsr..","stfsraarstsr.","stsraarstssrr","ssraarstssaar","sraarstssaarv","raaartssaarav","srraraaaarav.",".ssrrararav..","..aassraav...","....avaa....."]);
        break;
      case "coin":
        oval("b",12,12,9,9);oval("o",11,11,8,8);oval("j",11,11,8,7);
        oval("d",11,11,6,6);oval("y",11,11,6,5);
        tile(8,7,["b.....b",".b...b.","..b.b..","...b...",".bbbbb.","...b...",".bbbbb.","...b...","...b..."]);
        rect("l",4,8,5,10);rect("l",7,5,9);break;
      case "pencil":
        for(let i=0;i<15;i++){
          const fill = i<10 ? "jlyyooddb" : i===10 ? "mmxxhhggg" : i===11 ? "hhhggggnn" : "tssrrraav";
          for(let j=0;j<9;j++){
            dot(fill[j],3+i+Math.floor(j/2),16-i+Math.ceil(j/2));
          }
        }
        tile(2,16,[".wj...",".cwjy.",".pcco.","nnppo.","nnp..."]);
        break;
      case "bookmark":
        rect("v",6,3,17,19);rect("a",7,3,16,18);rect("r",8,3,14,17);
        rect("s",8,4,8,17);rect("j",7,4,16);
        for(let i=0;i<6;i++) {
          rect("",6+i,21-i,6+i,21);rect("",17-i,21-i,17-i,21);
          dot("v",6+i,20-i);dot("v",17-i,20-i);
        }
        tile(9,7,["..j...","..jj..","jjlljj",".jllj.","..jj..","...j.."]);break;
      case "check":
        for(let x=3;x<=20;x++) {
          const y=16-Math.abs(x-9);
          rect("g",x,y-1,x,y+2);rect("h",x,y-1,x,y);dot("m",x,y-1);
        }
        break;
      case "heart":
        heart(5,6);shine(18,5);break;
      case "bag":
        oval("b",11,8,5,5);oval("",11,8,4,4);
        rect("d",5,8,18,20);rect("o",4,12,19,19);rect("p",5,9,16,19);rect("c",6,9,16,18);rect("w",6,9,15);
        rect("j",6,10,6,18);rect("b",7,8,7,10);rect("b",15,8,15,10);
        smallHeart(8,12);break;
      default: return "";
    }
    const paths = new Map();
    function pixel(x,y) {
      return grid[y][x] || (grid[y][x-1]||grid[y][x+1]||grid[y-1]?.[x]||grid[y+1]?.[x] ? "k" : "");
    }
    for(let y=0;y<24;y++){
      for(let x=0;x<24;){
        const color=pixel(x,y);
        let end=x+1;
        while(end<24&&pixel(end,y)===color)end++;
        if(ink[color])paths.set(color,(paths.get(color)||"")+"M"+x+" "+y+"h"+(end-x)+"v1H"+x+"Z");
        x=end;
      }
    }
    let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="32" height="32" aria-hidden="true" focusable="false" shape-rendering="crispEdges">';
    for(const [color,path] of paths)svg+='<path fill="#'+ink[color]+'" d="'+path+'"/>';
    svg+="</svg>";
    cache.set(id,svg);
    return svg;
  }
  return draw;
})();
// 海边文具店。笔迹、铺色和白纸留边分层绘制，供页面与离线贺卡共用。
function inkIcon(key) { return seasideDrawings(key, false); }
function inkGift(key, fallback="") {
  const art = seasideDrawings(key, true);
  if (art || !fallback) return art;
  const palette = {
    "#503C33":"#294d68", "#796151":"#42637d", "#B7906D":"#bb8a5d", "#F2D4A0":"#ffe6ae",
    "#C96852":"#da7656", "#F4AE8D":"#f5b8a0", "#F0C55F":"#efbe61", "#8CB099":"#7fa895",
    "#467966":"#456e7b", "#A6CAD1":"#b5d8df", "#537993":"#4e7d9c", "#3E5156":"#2d4965",
    "#DDD3C5":"#d5e2e5", "#87969A":"#7d9cb5", "#C8D4B4":"#c2d4a0", "#654537":"#60869b"
  };
  return fallback.replace(/#[A-Fa-f0-9]{6}\b/g, c=>palette[c.toUpperCase()]||c);
}
const seasideDrawings = (() => {
  const ink = "#294d68", blue = "#4e7d9c", mist = "#b5d8df", paper = "#fffcf1";
  const vermilion = "#da7656", blush = "#f5b8a0", ochre = "#efbe61", cream = "#ffe6ae";
  const leaf = "#7fa895", sprout = "#c2d4a0", brown = "#986143";
  const line = (d, w=1.78, c=ink) => '<path d="'+d+'" stroke="'+c+'" stroke-width="'+w+'"/>';
  const tint = (c,d,a=1) => '<path d="'+d+'" opacity="'+a+'" fill="'+c+'"/>';
  const shape = (c,d,w=1.72,s=ink) => '<path d="'+d+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+w+'"/>';
  const blob = (x,y,rx,ry,c,s="none",w=1.65) => '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+w+'"/>';
  const group = (tf,s) => '<g transform="'+tf+'">'+s+'</g>';
  const tilt = (angle,s) => group("rotate("+angle+" 24 24)",s);
  const shine = d => line(d,1.9,paper);
  const desk = tint("#6c99ac","M6 41Q9 39 18 39L30 39Q42 39 44 41T33 43L13 43Q2 43 6 41",.2);
  const heart = shape(vermilion,"M24 39Q0 24 7 14Q14 4 24 15C29 5 41 8 41 17Q42 25 24 39Z")+tint(blush,"M8 15Q14 6 23 16L27 22Q19 29 13 28Q5 20 8 15Z",.58)+shine("M11 18q0-4 5-5M11 22l.5.5");
  const parcel = desk + tilt(-4,
    shape(paper,"M8 21L39 21L38 40Q24 41 9 40Z")+
    tint(mist,"M8 29L29 28L28 23L39 25L38 40L28 40L28 38L34 37L34 29L13 31L9 36Z")+
    shape(mist,"M5 16L41 16L42 24Q24 25 5 24Z")+
    tint(blue,"M30 17L41 16L41 24L31 24Z",.52)+
    shape(vermilion,"M20 16L27 16L27 40L20 40Z",1.3)+
    shape(blush,"M22 16C12 16 8 12 11 7S20 7 23 14Q30 1 35 7Q40 14 25 16Z")+
    line("M16 10Q20 11 22 15M25 15Q29 10 32 10",1.4,vermilion)+
    shape(vermilion,"M20 16L21 12Q24 11 26 12L27 16Z",1.25)+
    line("M22 19V23M11 19L17 19M11 34V32",1.6,paper)+
    line("M28 27H35M12 37L16 37M37 18V22",1.25,blue));
  const books = desk+tilt(3,
    shape(blue,"M7 31L40 30Q38 36 41 40L9 41Q3 38 7 31Z")+
    shape(paper,"M12 33L39 32L40 38L12 39Q8 37 12 33Z",1.3)+
    line("M16 36L30 35M33 35H37",1.05,blue)+
    shape(vermilion,"M35 21Q41 25 37 31L5 32Q8 27 6 22Z")+
    shape(cream,"M32 24L7 24L6 29L32 29Q36 27 32 24Z",1.2)+
    shape(ochre,"M13 26L18 26L18 35L15 33L12 35Z",1.2)+
    tilt(-13, shape(leaf,"M13 11L40 10Q37 15 40 20L13 21C7 21 7 11 13 11Z")+
       shape(paper,"M17 14L39 13V18L16 19Q12 16 17 14Z",1.2)+line("M18 16L32 15",1.05,blue)))+
    line("M6 10L9 13M13 4L14 8",1.7,vermilion);
  const cup = desk+
    shape(mist,"M4 35Q23 28 44 34Q42 40 25 41Q9 42 4 35Z")+
    line("M9 36Q23 41 39 35",1.35,blue)+
    line("M33 22C47 13 47 32 33 30",4.9)+line("M33 22C47 13 47 32 33 30",2,paper)+
    shape(paper,"M8 18Q9 35 17 36Q23 38 29 35Q35 32 35 18Z")+
    tint(mist,"M10 21Q17 26 33 20Q33 37 18 36L13 33L21 34Q13 32 12 25Z",.72)+
    blob(21.5,18,13.5,4,paper,ink)+blob(21.5,19,10,2.2,brown)+
    line("M16 27Q21 32 28 26",1.8,blue)+
    line("M17 12Q12 9 17 5M25 11Q22 8 27 4",1.8,vermilion);
  const fruit = desk+
    shape(ochre,"M7 24Q11 16 22 20Q30 20 32 27C31 46 0 45 7 24Z")+
    tint(vermilion,"M6 28Q15 39 26 28L26 37Q11 45 6 31Z",.55)+
    shape(leaf,"M15 21Q4 17 5 8Q15 7 18 18Q21 6 31 8Q28 19 17 20L22 22L16 24L10 22Z",1.5)+
    shape(vermilion,"M23 26C25 20 29 21 33 22Q46 21 43 32Q41 39 32 40Q19 40 23 26Z")+
    tint(blush,"M24 27Q25 22 32 24L40 24Q37 30 25 34Z",.56)+
    shape(sprout,"M32 22Q34 14 43 14Q42 20 35 22L39 24L32 25L28 22Z",1.48)+
    line("M9 12L16 20M33 22L31 17",1.4)+shine("M9 29L11 26M26 31L28 28");
  const bag = desk + tilt(-4, shape(cream,"M6 18Q8 15 12 15L38 16Q42 16 42 22L41 37Q39 40 35 40H9Q5 40 6 35Z")+
    tint(ochre,"M6 24L26 31L41 24L41 38L36 39L10 40L6 37Z")+
    shape(blush,"M6 19Q6 15 12 15L38 16Q44 16 42 24L24 30L6 24Z")+
    line("M16 15Q16 8 20 8H28Q33 9 32 15",3.4)+
    shape(paper,"M21 26H27V32L21 33Z",1.4)+line("M10 19L31 19M10 32V35",1.6,paper));
  const stitch = desk+
    line("M14 5L33 34M37 8L12 35",2.8)+
    blob(14,6,3,3,ochre,ink)+blob(37,8,3,3,leaf,ink)+
    shape(blush,"M10 27C9 10 36 10 36 26C38 45 11 47 10 27Z")+
    tint(vermilion,"M11 28Q21 39 36 24Q38 35 28 40Q12 45 11 28Z",.56)+
    line("M12 22Q18 17 24 16M10 28Q20 18 30 18M11 33Q19 24 34 21M15 30Q19 37 30 39M20 26Q24 33 34 34M25 24Q28 29 36 30M31 21Q32 23 35 24",1.35)+
    line("M30 39C42 46 46 34 39 35Q35 37 43 39",1.7,vermilion);
  const art = {
    parcel, books, cup, persimmons:fruit, teacup:cup, citrus:fruit, purchased:parcel, bag, heart, diy:stitch,
    birthday: desk+
      shape(cream,"M8 23L40 22V38Q24 42 8 39Z")+
      line("M9 33Q25 35 39 32",3.4,vermilion)+
      shape(paper,"M8 27Q11 32 16 26Q21 32 25 27Q29 34 35 26Q41 30 41 24C44 15 3 14 7 24Z")+
      shape(leaf,"M14 21L14 12H18L18 21Z",1.4)+shape(blush,"M29 21L28 11H32L33 21Z",1.4)+
      tint(vermilion,"M15 3Q21 9 16 10Q11 10 15 3M30 2Q35 8 30 9Q26 8 30 2")+
      line("M4 39Q25 44 44 38",2.35,blue),
    thank_you: tilt(-9,
      shape(paper,"M4 12L43 11L44 37Q28 38 5 37Z")+tint(mist,"M5 32L21 22L29 22L43 31L43 37L5 37Z",.74)+
      line("M5 36L19 23M30 23L43 35",1.35,blue)+
      shape(cream,"M4 12L24 27L43 11Z",1.55)+
      group("translate(15 16) scale(.39)",heart))+
      line("M35 7L36 3M40 9L44 7",1.75,vermilion),
    graduation: tilt(-7,
      shape(blue,"M11 20L12 32Q24 39 36 32L37 20Z")+
      line("M13 29Q24 35 35 29",2,ochre)+
      shape(mist,"M3 19L24 9L45 19L24 28Z")+
      tint(blue,"M4 19Q24 18 43 19L24 27Z",.6)+
      line("M24 19L39 22L40 33",2,brown)+blob(24,19,2.3,1.8,ochre,ink,1.3)+
      shape(ochre,"M40 30Q43 32 43 39L38 39Q38 32 40 30Z",1.25)),
    onboarding:bag,
    celebration:
      shape(cream,"M6 41L13 15L32 33Z")+
      tint(vermilion,"M11 26L24 36L18 38L9 31ZM7 37L12 40L6 41Z")+
      shape(blush,"M13 16Q15 10 26 21T31 33Q27 35 18 25Q12 19 13 16Z")+
      line("M26 19C41 15 33 6 29 13Q27 19 41 9M9 12L7 8",2.05,vermilion)+
      line("M18 14Q17 9 23 5M33 26Q38 22 43 27",2,leaf)+blob(41,18,2.5,2.5,ochre)+blob(36,38,2,2,blue),
    holiday: tilt(4,line("M24 3V10M24 33V42",2.1,brown)+
      shape(vermilion,"M14 12C1 17 7 35 18 34H30C43 32 46 15 32 12Z")+
      tint(blush,"M16 12Q8 23 17 33H24L22 12Z",.72)+
      line("M18 12Q11 23 18 34M24 12V34M30 12Q37 23 30 34",1.45,brown)+
      shape(ochre,"M14 8L34 8L33 12H14ZM16 33H32V37H16ZM24 38L27 44H21Z",1.45)+shine("M12 20L11 22")),
    other: tilt(-10, shape(mist,"M4 24Q5 9 25 10Q43 9 44 23Q44 39 21 37L11 43L12 35Q5 33 4 24Z")+
      tint(paper,"M6 22Q10 8 34 13Q40 16 40 22L38 29Q21 35 6 27Z",.87)+
      blob(15,23,2.25,2.25,blue)+blob(24,23,2.25,2.25,vermilion)+blob(33,23,2.25,2.25,blue)),
    friend: desk+
      line("M11 23C1 19 1 33 11 32M37 18C47 15 47 29 37 29",2.7)+
      shape(mist,"M8 17L24 20L21 38Q15 40 8 36Z")+
      shape(blush,"M24 19L40 13L40 33Q34 37 28 35Z")+
      line("M9 21L22 23M25 23L39 17",1.4)+shine("M12 26V31M30 25L31 30")+
      line("M16 9L19 12M24 6L24 11M32 8L29 11",2,vermilion),
    partner: group("translate(14 0) scale(.77)",heart)+group("translate(0 13) scale(.78)",shape(blush,"M24 39Q0 24 7 14Q14 4 24 15C29 5 41 8 41 17Q42 25 24 39Z")+shine("M11 18q0-4 5-5")),
    mentor: desk+
      shape(paper,"M5 19Q16 17 24 23Q33 17 43 18L43 38Q34 37 24 42Q17 38 5 39Z")+
      tint(mist,"M6 32L18 33L24 36L42 31L42 37L24 41L7 38Z")+
      line("M24 23V41M10 24L18 26M10 29L18 31M30 25L38 23M30 30L38 28",1.45)+
      shape(vermilion,"M24 11Q14 7 15 14Q15 21 23 21Q31 21 32 14Q32 7 24 11Z",1.5)+
      shape(leaf,"M24 10Q24 4 31 4Q30 10 24 10Z",1.4),
    colleague:cup,
    manager: tilt(3,
      shape(mist,"M9 39L13 26L31 7Q35 3 39 8Q43 11 39 15L21 33Z")+
      shape(blue,"M17 22L32 6Q37 3 41 10L24 28Z")+
      shape(ochre,"M9 39L12 28L21 34Z",1.5)+
      line("M10 38L15 33M23 17L30 23",1.6)+line("M18 20L29 9",1.5,paper)+line("M20 42Q28 39 40 41",1.7,vermilion)),
    family: desk+
      shape(cream,"M9 20L23 9L39 21V39L9 40Z")+
      shape(vermilion,"M4 22L23 5L44 21L41 24L23 11L7 25Z")+
      shape(mist,"M15 40V30Q15 25 19 25Q23 25 23 30V40Z")+
      group("translate(21 18) scale(.38)",heart),
    classmate:desk+tilt(-6,
      line("M18 12Q18 4 24 4Q30 4 30 11",2.8)+
      shape(leaf,"M9 37L10 20Q11 11 23 10Q37 10 38 21L39 37Q38 41 35 41H12Q8 40 9 37Z")+
      shape(sprout,"M14 38L15 28Q17 24 24 25Q34 24 34 28L35 38Z",1.55)+
      shape(ochre,"M19 16L28 16V20L19 21Z",1.4)+
      line("M15 30L33 30M28 30V33",1.38)),
    coin: blob(24,24,19,19,ochre,ink,2)+blob(23,23,15,15,cream,brown,1.5)+line("M16 15L23 23L30 15M16 24H30M16 28H30M23 24V33",2.4,brown)+shine("M11 16L13 14"),
    pencil: shape(ochre,"M6 42L9 30L34 5Q38 3 43 12L17 38Z")+shape(blush,"M30 9L36 4Q41 5 44 11L38 17Z")+shape(paper,"M6 42L9 30L17 38Z",1.5)+line("M6 42L10 38M14 31L30 15",1.6),
    bookmark: tilt(8,shape(blush,"M12 5L35 5L35 42L23 34L12 42Z")+tint(vermilion,"M29 6H34V40L29 36Z")+blob(23,15,3,3,paper,ink)),
    check: shape(sprout,"M6 25L12 20L21 28L38 8L44 13L21 40Z")
  };
  const shop = {gift:parcel, books, cup, fruit, yarn:stitch, letter:art.thank_you, bookmark:art.bookmark, bagpack:art.classmate, pen:art.manager};

  // 羽毛球和收纳用品。
  shop.bird = desk + group("translate(1 3) scale(.92) rotate(36 24 24)",
    shape(paper,"M17 31L9 9Q8 3 16 7Q20 2 24 7Q29 3 32 7Q40 3 39 10L31 32Z")+
    tint(mist,"M32 8L38 7L30 32L18 31Q26 24 27 18Z",.84)+
    line("M16 7L20 29M24 7L24 31M32 7L28 29M13 17Q22 20 36 17M15 23Q26 26 34 23",1.25,blue)+
    shape(cream,"M16 30Q24 33 32 30Q32 43 24 43Q15 43 16 30Z")+
    shape(vermilion,"M15 28Q24 31 33 28L32 33Q22 35 16 33Z",1.42)+
    shine("M19 36L21 39"))+line("M7 19L13 12M5 24L9 20",1.45,blue);
  shop.kitbag=desk+
    line("M13 22Q16 4 24 6Q33 7 36 21",4,ink)+
    line("M13 22Q16 4 24 6Q33 7 36 21",1.2,cream)+
    shape(blue,"M4 34Q3 18 12 16L33 15Q45 15 45 35Q43 42 28 41L8 40Q4 40 4 34Z")+
    shape(mist,"M4 31Q4 20 10 18L25 18Q33 18 33 31L33 39L7 39Q3 39 4 31Z")+
    tint(blue,"M5 29L29 26L28 31L11 38L5 37Z",.47)+
    line("M31 18Q39 19 40 36M12 20L26 20M33 25L35 38",1.3,paper)+
    line("M11 18L11 38M26 18L26 38",3.1)+
    shape(paper,"M13 25L24 24L25 35L13 35Z",1.35)+line("M14 28L24 28M22 28L22 30",1.2)+
    line("M7 38L31 38",2.4,vermilion);
  shop.spool = desk+tilt(-12,
    shape(mist,"M5 18L5 33C10 44 37 39 38 31L38 18Z")+
    tint(blue,"M7 23Q15 30 28 25L28 37Q12 43 7 33Z",.47)+
    blob(21.5,18,16.5,9,paper,ink)+blob(21.5,18,9,4.5,blue,ink)+
    shape(vermilion,"M18 28C29 31 36 22 43 26L43 36Q39 34 31 37L18 39Z",1.5)+
    line("M23 30V36M28 29V35M33 27V33M38 27V32",1.28,cream)+shine("M10 28L10 32"));
  shop.shirt=desk+
    shape(paper,"M5 17L12 8L18 6Q24 9 30 6L37 9L44 19L37 24L34 21L34 41L13 41L14 21L10 24L4 19Z")+
    tint(mist,"M14 10L18 7L29 7L35 9L32 34L20 39L15 38Z")+
    tint(blue,"M14 28L33 20L33 39L14 39Z",.87)+
    line("M6 17L12 21M35 20L42 17M14 38L33 38",1.65,vermilion)+
    shape(paper,"M17 6Q24 9 31 6Q24 20 17 6Z",1.45)+shine("M17 15V21M26 18H30");
  shop.bottle=desk+tilt(7,
    shape(mist,"M16 14L31 13Q34 16 34 20L34 39Q27 44 14 40L14 17Z")+
    tint(blue,"M29 15Q34 22 32 39L26 41L16 39L28 38Z",.72)+
    shape(paper,"M14 22L34 22L34 32L14 33Z",1.4)+
    line("M18 15L18 18",1.85,paper)+
    shape(blue,"M16 14V7Q17 4 24 5L31 6L32 14Z")+
    line("M18 10H30",1.6,cream)+group("translate(18 21) scale(.25)",heart));
  shop.socks=desk+tilt(10,
    shape(mist,"M17 8H35L35 27Q35 34 24 38L16 42Q8 42 7 36Q6 32 17 27Z")+
    shape(paper,"M17 5L36 5L36 13L16 13Z",1.58)+
    line("M17 9L35 9",2.3,vermilion)+
    shape(cream,"M27 26L35 26Q36 31 31 34Q26 32 27 26ZM12 30Q5 33 8 38Q10 42 16 42Q17 35 12 30Z",1.32)+
    shine("M21 17L21 24"));
  // 咖啡与餐桌。
  shop.scale=desk+tilt(-6,
    shape(blue,"M6 30L11 10L38 10L42 36Q41 41 36 41H11Q4 41 6 30Z")+
    shape(mist,"M6 31L9 10Q9 7 14 7L35 7Q39 6 39 12L42 33Q41 37 36 37L10 37Q5 37 6 31Z")+
    blob(24,17,14,8,paper,ink)+blob(24,16,13.7,7.4,cream,ink,1.42)+
    line("M14 15Q16 12 22 12M15 18L15 18",1.85,paper)+
    shape(ink,"M17 27H31V34H17Z",1.3)+
    line("M19 29H21V32H19ZM24 30V32M27 29H29V32H27Z",1,paper)+
    blob(12.5,30,2,2,vermilion,ink,1.15)+blob(35.5,30,2,2,paper,ink,1.15));
  shop.kettle = desk+
    line("M34 17Q46 13 44 22Q44 30 36 31",4.9)+
    line("M34 17Q46 13 44 22Q44 30 36 31",1.72,blush)+
    shape(mist,"M18 16L32 16L39 36Q38 42 14 40L12 36Q6 36 6 25Q6 18 2 16Q10 15 10 24Q10 31 14 30Z")+
    tint(blue,"M28 17Q37 32 38 37Q27 41 14 38Q28 38 30 32Z",.79)+
    shape(cream,"M15 15Q24 4 35 15Z")+
    line("M25 8V6M16 36L35 35",2)+blob(25,6,3,2.5,vermilion,ink)+
    shine("M20 20L18 25M18 29L17 30");
  shop.grinder=desk+tilt(4,
    shape(blue,"M13 14L34 14L33 39Q28 43 14 41Z")+
    shape(cream,"M13 30L34 30V39Q23 44 13 40Z",1.36)+
    tint(ochre,"M28 31H33V39L25 41Z",.87)+
    blob(23.5,14,11,3,paper,ink)+line("M23 14L23 10L38 7",2.75)+
    blob(38,6.5,4.5,3,vermilion,ink)+shine("M17 20L17 26M17 33V37")+
    blob(26,23,3,3,ochre,ink,1.3));
  shop.server=desk+
    line("M33 17C47 12 47 34 34 33",4.2)+line("M33 17C47 12 47 34 34 33",1.45,blush)+
    shape(paper,"M9 10L34 10L32 18Q47 42 24 42Q4 44 9 29L15 17Z")+
    tint(mist,"M17 11L29 11L30 19L36 30L28 30L24 18L15 16Z",.75)+
    tint(brown,"M11 28Q19 25 23 28L36 27Q42 41 24 41Q5 42 11 28Z")+
    line("M14 17H32",3.2,blue)+line("M27 23H31M28 28H34M29 33H34",1.33,paper)+shine("M16 23L13 32");
  shop.filter=desk+
    line("M34 12Q46 9 43 18Q40 26 32 19",4.8)+line("M34 12Q46 9 43 18Q40 26 32 19",1.73,blush)+
    shape(mist,"M5 12L37 11L26 32L27 34H36L37 38L8 39L7 35H16L16 32Z")+
    tint(blue,"M26 14L36 12L25 32L26 36H35L35 38H22Z",.66)+
    line("M11 15L18 29M17 15L21 29M25 15L24 29M31 14L26 29",1.18)+
    blob(21,11,16,4,paper,ink)+blob(21,11.7,12,2,brown)+shine("M11 37H20");
  shop.beans=desk+tilt(-5,
    shape(cream,"M9 7L33 7L36 39L32 41L5 40L8 26Z")+
    tint(ochre,"M26 11L33 10L36 38L29 40L27 27Z")+
    line("M9 11L33 11M8 35L26 35",1.5,brown)+
    shape(paper,"M12 17L28 16L28 31H11Z",1.4)+
    blob(19,24,3.5,5,brown,ink,1.2)+line("M19 20Q16 25 20 27",1.32,cream)+
    tilt(24,blob(38,23,5.5,7,brown,ink)+line("M38 18Q35 23 39 28",1.4,cream)));
  shop.ticket=tilt(-14,
    shape(paper,"M4 12L43 11L43 20Q36 24 43 27V36L5 37V28Q11 23 4 21Z")+
    tint(blush,"M31 12L42 12L42 19Q35 24 42 28L42 35H31Z")+
    line("M31 13V17M31 20V24M31 27V31M31 34V35",1.4)+
    line("M18 28V18L26 17L26 25M18 21L26 20",2.1,blue)+
    blob(15,28,3.6,2.7,blue)+blob(23,25,3.6,2.7,blue)+
    line("M35 16V24M38 16V19M35 28V31",1.2));

  // 影像、随手写的日记和卡片。
  shop.camera=desk+tilt(-6,
    shape(vermilion,"M8 11H15V16H8Z")+
    shape(cream,"M5 16L16 15L20 9L31 9L34 15L42 15L43 39Q20 41 5 39Z")+
    shape(blue,"M5 21L43 20V36L5 37Z",1.33)+
    line("M10 24V33M23 12L28 12M35 18H39",1.68,cream)+
    blob(25,27,11,11,paper,ink)+blob(25,27,8,8,blue,ink)+blob(25,27,5.5,5.5,ink)+
    blob(21.5,23,2.4,2.4,paper)+blob(28,28,1.2,1.2,mist));
  shop.frame=desk+tilt(7,
    shape(cream,"M4 9L43 9L44 39L4 40Z")+
    shape(paper,"M7 12L40 12L41 36L7 37Z",1.35)+
    tint(mist,"M10 15H37V33L11 34Z")+
    blob(30,20,3,3,ochre)+
    tint(blue,"M10 31L19 21L31 33L10 34Z")+
    tint(leaf,"M19 34L31 24L37 31L37 33Z")+
    line("M4 9L7 12M44 39L41 36M4 40L7 37M43 9L40 12",1.2));
  shop.album=desk+tilt(-7,
    shape(blue,"M9 7L38 6L39 41L9 42Z")+
    shape(mist,"M8 6L37 5L38 38L8 39Z")+
    line("M6 11H12M6 18H12M6 25H12M6 33H12",2.8)+
    shape(paper,"M16 11H33L33 31H16Z",1.35)+
    tint(blue,"M18 25L18 13H31V25Z",.62)+blob(28,16,1.9,1.9,cream)+
    tint(leaf,"M18 25L23 18L27 22L30 20L31 25Z")+
    line("M18 35H28",1.5,blue));
  shop.notebook=desk+tilt(7,
    shape(paper,"M10 5L38 5L38 42L10 43Z")+
    shape(blush,"M10 6L38 5L38 38L10 39Z")+
    tint(vermilion,"M11 7H17L16 38L11 38Z")+
    shape(cream,"M20 12L33 11L33 21L20 22Z",1.34)+line("M23 16H30",1.35)+
    line("M7 12L13 12M7 19L13 19M7 26L13 26M7 33L13 33",2.7)+
    shape(leaf,"M26 35L31 35V45L29 43L26 45Z",1.2));
  shop.sachet=desk+tilt(-4,
    shape(blush,"M17 13L13 6Q23 9 30 6L28 14Q48 38 24 41Q-1 39 17 13Z")+
    tint(vermilion,"M27 16Q38 27 35 34Q30 41 19 39Q34 35 27 16Z")+
    line("M16 14H30M17 17L12 26M27 18C42 7 46 27 31 29",2.05,ink)+
    line("M23 23V34M17 29L29 28M19 25L27 32M27 25L19 32",2.3,paper)+blob(23,28.5,2,2,ochre));
  shop.candle=desk+
    shape(cream,"M10 20L38 20V39Q23 45 10 39Z")+
    tint(ochre,"M32 22L37 21V38L26 41Z",.84)+blob(24,20,14,4,paper,ink)+
    shape(vermilion,"M24 16Q16 12 24 3Q34 13 24 16Z",1.5)+line("M24 20V15",1.8)+
    shape(paper,"M15 27L32 26L32 36L15 37Z",1.27)+
    line("M19 31L28 30M21 34L25 33",1.37,blue);
  shop.beauty=desk+
    shape(blush,"M8 9L29 8L25 34H13Z")+
    shape(paper,"M8 7H29V12L8 12ZM13 34L25 34V41H13Z",1.4)+
    line("M13 17H23M15 20H21",1.45)+
    shape(mist,"M27 22L38 22Q42 23 42 28L42 40Q34 43 25 41L24 26Q24 23 27 22Z")+
    shape(cream,"M28 16L38 16L38 22H28Z",1.4)+
    shape(paper,"M27 27H39V36H27Z",1.33)+line("M30 31H36",1.45,vermilion);
  const memo = new Map();
  return (key, product) => {
    const source = product ? shop : art;
    if (!Object.hasOwn(source,key)) return "";
    const picture=source[key];
    if (!memo.has(picture)) memo.set(picture,'<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" viewBox="0 0 48 48" fill="none" stroke-linejoin="round" stroke-linecap="round">'+picture+'</svg>');
    return memo.get(picture);
  };
})();

function paintPaper() {
  const blue = skin()==="atelier";
  for (const item of $$(".scene .scene-icon,.brand .monogram")) {
    if (!item.dataset.icon) {
      item.dataset.icon = item.querySelector('use').getAttribute('href').slice(1);
      item.insertAdjacentHTML('afterend','<span class="ink-mini" aria-hidden="true">'+inkIcon(item.dataset.icon)+'</span>');
    }
  }
  for(const n of $$(".trail-step,.step-flag")){
    n.dataset.no = String(n.closest('[data-step],[data-trail]').dataset.trail || n.closest('[data-step]').dataset.step).padStart(2,'0');
  }
  const shape = '<path d="M1.5 7H19m-6-5.3L19 7l-6 5.3" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"/>';
  for(const a of $$(".scene-go,#startPair svg,.wizard-actions svg")){
    if(blue){a.setAttribute("viewBox","0 0 21 14"); a.innerHTML=shape;}
    else {a.removeAttribute("viewBox"); a.innerHTML='<use href="#forward"/>';}
  }
}

function counterIcon(key,skin) { return (skin==="atelier" && inkIcon(key)) || counterArt(key,skin); }

// 工作台的原画和小物件共用主题。数字用方格字形，正文沿用系统字体。
function counterNumber(value) {
  const chars = ["75557","26227","71747","71717","55711","74717","74757","71111","75757","75717"];
  let path = "";
  String(value).split("").forEach((digit,index) => {
    [...chars[Number(digit)]].forEach((bits,y) => {
      for(let x=0;x<3;x++) if(Number(bits)&(4>>x)) path += "M"+(index*4+x)+" "+y+"h1v1h-1z";
    });
  });
  const w = String(value).length*4-1;
  return '<svg class="number-art" aria-hidden="true" viewBox="0 0 '+w+' 5" shape-rendering="crispEdges"><path fill="currentColor" d="'+path+'"/></svg>';
}
function paintCounter() {
  for (const i of $$("[data-trinket]")) i.innerHTML = counterIcon(i.dataset.trinket, skin());
}
function prepareCounter() {
  for (const b of $$("#occasionChoices .choice,#relationChoices .choice,#giftModeChoices .choice")) {
    const spot = document.createElement("span");
    spot.className = "menu-art";
    spot.setAttribute("aria-hidden","true");
    spot.dataset.trinket = b.dataset.value;
    b.prepend(spot);
  }
  for (const step of $$(".wizard-step")) {
    const n = step.dataset.step;
    const q = step.querySelector(".wizard-question");
    q.insertAdjacentHTML("afterbegin",'<span class="step-flag" aria-hidden="true">'+counterNumber("0"+n)+'</span>');
    step.querySelectorAll(".choice").forEach((b,i) => b.style.setProperty("--beat",String(i%8)));
  }
  for (const item of $$("[data-trail]")) {
    const counter = item.querySelector(".trail-step");
    counter.innerHTML = counterNumber(item.dataset.trail);
  }
  $(".wizard-aside .notetaker").insertAdjacentHTML("beforeend",'<span class="talk-tip" aria-hidden="true"><svg><use href="#bubble"/></svg> 问店主</span>');
  for (const part of $$(".results-intro")) {
    const status = part.nextElementSibling;
    part.querySelector(".results-heading").append(status);
  }
  $(".dock-info").insertAdjacentHTML("afterbegin",'<span id="pickedArt" aria-hidden="true"></span>');
  for (const label of $$(".budget-shortcuts button")) label.insertAdjacentHTML("afterbegin",'<span class="coin-art" data-trinket="coin" aria-hidden="true"></span>');
  paintCounter();
}

// 点击动作只用短时覆盖层。后台重排、首屏恢复和辅助阅读模式不播放入场动作。
function clearCounterEffects() {
  for(const el of $$(".parcel-flight,.counter-glint,.t-scene .gr-away,.t-scene .gr-arrival")){
    for(const a of el.getAnimations({subtree:true}))a.cancel();
    if(el.classList.contains("gr-arrival"))el.classList.remove("gr-arrival");
    else el.remove();
  }
  for(const a of document.getAnimations()){
    if(a.id==="feedback" && a.effect?.target?.closest(".workspace-view,#selectionDock,#chatView"))a.cancel();
  }
}
function counterMotion() {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
// Keep one transient response per element. Reading all animations here forces
// a layout between each text change on slower first visits to the wizard.
const feedbackAnimations = new WeakMap();
function stopFeedback(el) {
  feedbackAnimations.get(el)?.cancel();
  feedbackAnimations.delete(el);
}
function playFeedback(el,frames,duration,options={}) {
  if (!el || !el.animate) return;
  stopFeedback(el);
  if (!counterMotion()) return;
  const current = el.animate(frames,{duration,id:"feedback",easing:"cubic-bezier(.2,.7,.3,1)",...options});
  feedbackAnimations.set(el,current);
  const release = () => {
    if (feedbackAnimations.get(el) === current) feedbackAnimations.delete(el);
  };
  current.addEventListener("finish",release,{once:true});
  current.addEventListener("cancel",release,{once:true});
  return current;
}
function bounceArt(el) {
  if (skin() === "atelier") return playFeedback(el,[{transform:"translateY(1px)"},{transform:"translateY(-2px)",offset:.5},{transform:"none"}],240);
  playFeedback(el, [
    {transform:"translateY(0) rotate(0)"}, {transform:"translateY(2px) scale(.94)",offset:.14},
    {transform:"translateY(-7px) rotate(-8deg)",offset:.44},
    {transform:"translateY(0) rotate(4deg)",offset:.72}, {transform:"translateY(-1px) rotate(-2deg)",offset:.86},
    {transform:"none"}
  ],480,{easing:skin()==="pixel" ? "steps(14,end)" : "ease-out"});
}
function shineOn(icon,host) {
  if (!icon || !host || !counterMotion() || skin() === "atelier") return;
  const a = icon.getBoundingClientRect(), b = host.getBoundingClientRect();
  const x = a.left + a.width/2 - b.left - host.clientLeft;
  const y = a.top + a.height/2 - b.top - host.clientTop;
  for (const old of host.querySelectorAll(".counter-glint"))old.remove();
  for (const [dx,dy,delay] of [[-.61,-.19,0],[.44,-.37,65],[.61,.24,128]]) {
    const glint = document.createElement("i");
    glint.className = "counter-glint";
    glint.setAttribute("aria-hidden","true");
    glint.style.left = (x+dx*a.width-4)+"px";
    glint.style.top = (y+dy*a.height-3)+"px";
    host.append(glint);
    const far = "translate("+dx*16+"px,"+(dy*8-9)+"px)";
    const a1 = glint.animate([{transform:"scale(0)",opacity:0},{transform:"scale(1.28)",opacity:1,offset:.35},
      {transform:far+" scale(.55)",opacity:.9,offset:.8},{transform:far+" scale(0)",opacity:0}],
      {duration:370,delay,easing:skin()==="pixel"?"steps(8)":"ease-out",fill:"backwards"});
    a1.onfinish = a1.oncancel = () => glint.remove();
  }
}
function animateDesk(next,previous) {
  const forward = next >= previous;
  const step = $(".wizard-step.active");
  const active = $(".trail-item.is-current");
  for (const item of $$("[data-trail]")) {
    if (item === active) item.setAttribute("aria-current","step");
    else item.removeAttribute("aria-current");
  }
  if (!counterMotion() || !document.body.classList.contains("wizard-active")) return;
  playFeedback(step,[{transform:"translateX("+(forward?20:-20)+"px)",opacity:.35},{transform:"none",opacity:1}],275);
  playFeedback(active?.querySelector(".trail-step"),[{transform:"scale(.8)"},{transform:"scale(1.17)",offset:.58},{transform:"scale(1)"}],350);
  playFeedback($("#asideQuestion"),[{opacity:.2,transform:"translateY(5px)"},{opacity:1,transform:"none"}],285);
  playFeedback(step.querySelector(".step-flag"),[{transform:"translateY(-12px)"},{transform:"translateY(3px)",offset:.67},{transform:"none"}],350);
}
function turnShelf(section,sign=0) {
  if (!counterMotion() || !section) return;
  const rows = [...section.querySelectorAll(".gift-card")].filter(el => el.getBoundingClientRect().top<innerHeight+100);
  rows.forEach((row,i)=>{
    const start = sign ? "translateX("+sign*26+"px)" : "translateY(15px)";
    playFeedback(row,[{opacity:.35,transform:start},{opacity:1,transform:"none"}],320,{delay:i*55,fill:"backwards"});
  });
}
function deliverGift(type,id) {
  // 连续改选或撤销时立刻收回上一次投递，底栏只反馈当前选择。
  for (const layer of $$(".parcel-flight")) layer.remove();
  stopFeedback($("#pickedArt"));
  if (!counterMotion() || !id || document.querySelector("dialog:modal")) return;
  if (assistantDialog.open && !assistantDialog.classList.contains("is-minimized")) {
    bounceArt($("#chatGiftIcon"));
    return;
  }
  const stage=$("#"+type+"View .t-stage");
  const same=stage?.querySelector("[data-t=pick]")?.dataset.id===id;
  const slot=$$("#"+type+"View .gr-slot").find(b=>b.dataset.id===id);
  const source=same?[...stage.querySelectorAll(".t-scene .gr-object")].find(n=>n.getClientRects().length):slot?.querySelector(".gr-object");
  const target = $("#pickedArt");
  if (!source || !source.getClientRects().length || !target || !target.offsetWidth) return;
  const a = source.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const dock = $("#selectionDock");
  const arrival = b.y + b.height/2 + (innerHeight - dock.getBoundingClientRect().bottom);
  playFeedback(same?stage.querySelector("[data-t=pick]"):slot,[{transform:"scale(.94)"},{transform:"scale(1.045)",offset:.62},{transform:"none"}],300);
  shineOn(source,source.parentElement);
  if (a.bottom<0 || a.top>=innerHeight || Math.abs(arrival-a.y)<60) return bounceArt(target);
  const flying = document.createElement("span");
  flying.setAttribute("aria-hidden","true");
  flying.className = "parcel-flight";
  flying.append(source.cloneNode(true));
  const size = Math.min(a.width,68);
  const x = a.left+a.width/2-size/2, y = a.top+a.height/2-size/2;
  const destX = b.x+b.width/2-size/2-x, destY = arrival-size/2-y;
  const arc = Math.min(58,innerWidth-x-size-10);
  Object.assign(flying.style,{width:size+"px",height:size+"px",left:x+"px",top:y+"px"});
  document.body.append(flying);
  const motion = flying.animate([
    {transform:"none",opacity:.5},
    {transform:"translate("+arc*.5+"px,-23px) rotate(6deg) scale(.96)",offset:.23,opacity:1},
    {transform:"translate("+(arc+.4*destX)+"px,"+(.32*destY)+"px) rotate(13deg) scale(.8)",offset:.54,opacity:1},
    {transform:"translate("+destX+"px,"+destY+"px) scale("+(b.width/size)+")",opacity:.85}
  ],{duration:550,easing:"cubic-bezier(.25,.37,.39,1)"});
  playFeedback(target,[{opacity:0},{opacity:1,transform:"scale(1.22)",offset:.45},{transform:"none"}],240,{delay:478,fill:"backwards"});
  motion.onfinish = motion.oncancel = () => flying.remove();
}
document.addEventListener("click",event=>{
  if (!counterMotion()) return;
  const button = event.target.closest(".choice,[data-budget],.examples button");
  if (button) {
    const icon = button.querySelector(".menu-art,.coin-art");
    if (icon && button.getAttribute("aria-pressed")==="true") {
      bounceArt(icon);
      shineOn(icon,button);
    } else playFeedback(button,[{transform:"scale(.96)"},{transform:"none"}],240);
  }
  const detail = event.target.closest(".card-footer summary,.regions summary");
  if (detail) requestAnimationFrame(()=>{
    if(detail.parentElement.open) for(const child of [...detail.parentElement.children].slice(1)){
      playFeedback(child,[{opacity:0,transform:"translateY(-5px)"},{opacity:1,transform:"none"}],220);
    }
  });
});
document.addEventListener("change",event=>{
  const option = event.target.closest(".tag-option,.toggle-option");
  if (option) playFeedback(option,[{transform:"translateY(1px)"},{transform:"translateY(-3px)",offset:.5},{transform:"none"}],300);
});

window.grInventory={"0":{"i":0,"name":"家居日用","count":309,"type":"home","example":"小土豆儿童保温杯幼儿园316不锈钢好用吗 实测体验来了","a":"/assets/img/99a36b484c3fc6.svg","p":"/assets/img/d2c51cf494fe04.png","box":[[30,10,123,131],[30,10,124,132]]},"1":{"i":1,"name":"家居","count":279,"type":"home","example":"西屋空气炸锅不锈钢无刷6L容量多功能可视双热源蒸汽嫩烤H10Ultra","a":"/assets/img/eb5ef53d0ec8b7.svg","p":"/assets/img/ee54745145f779.png","box":[[12,23,131,127],[11,23,132,127]]},"2":{"i":2,"name":"首饰","count":240,"type":"home","example":"昕时月光石蝴蝶项链｜999纯银锁骨链小众轻奢圣诞礼物","a":"/assets/img/85878113204c45.svg","p":"/assets/img/647434e4c9e0e0.png","box":[[22,15,121,128],[21,14,122,129]]},"3":{"i":3,"name":"护肤","count":216,"type":"home","example":"【3CE/三熹玉】九宫格眼影盘 芋泥盘橘棕盘哑光持久显白多用正品","a":"/assets/img/5900378605e343.svg","p":"/assets/img/2d2218e0bf0a89.png","box":[[14,9,126,130],[14,8,127,131]]},"4":{"i":4,"name":"数码","count":200,"type":"tech","example":"pingu联名数码相机ccd高清儿童生日礼物实用送女生女孩小型学生党","a":"/assets/img/7c3985034a6485.svg","p":"/assets/img/0d7491fc91d37f.png","box":[[10,25,133,111],[10,24,133,112]]},"5":{"i":5,"name":"糕点","count":184,"type":"food","example":"良品铺子坚果零食混合礼盒送礼罐装干果中秋礼品过节日团购大礼包","a":"/assets/img/74a21aa564fb12.svg","p":"/assets/img/09924510b26bfd.png","box":[[13,17,130,127],[14,18,129,126]]},"6":{"i":6,"name":"摆件","count":180,"type":"home","example":"【栖于山野】甜蜡匠扩香石香薰蜡烛礼盒摆件乔迁生日结婚新婚礼物","a":"/assets/img/c97e365ca2ebe9.svg","p":"/assets/img/645af38ee785c9.png","box":[[22,12,132,131],[21,11,132,132]]},"7":{"i":7,"name":"综合礼品","count":165,"type":"home","example":"摇椅家用休闲懒人椅沙发椅2026新款客厅阳台躺椅办公室午休午睡椅","a":"/assets/img/c498524748e1d6.svg","p":"/assets/img/ad9366b68b42d6.png","box":[[17,19,126,132],[16,19,127,132]]},"8":{"i":8,"name":"定制品","count":158,"type":"home","example":"个人写真相册照片书高端定制结婚纱照影集纪念册设计打印制作成册","a":"/assets/img/58b1c0ed2436bc.svg","p":"/assets/img/c9f0f863a7b7a7.png","box":[[19,13,130,134],[18,13,130,134]]},"9":{"i":9,"name":"香氛","count":157,"type":"home","example":"许愿树小熊香薰礼盒生日礼物女生送女朋友情人节教师节礼物","a":"/assets/img/6b57244c0dd6f9.svg","p":"/assets/img/f3d17f2bbefaa2.png","box":[[25,9,113,130],[24,9,113,130]]},"10":{"i":10,"name":"食品礼盒","count":150,"type":"food","example":"大白兔海盐太妃糖散装结婚喜事喜糖伴手礼办公室分享糖果小零食","a":"/assets/img/04d4db24669fb5.svg","p":"/assets/img/3858c8939ae0dd.png","box":[[9,24,134,124],[10,24,133,123]]},"11":{"i":11,"name":"文具","count":134,"type":"culture","example":"笔记本本子礼盒定制奖励全班学生文具套装手账本毕业伴手礼日记本记事本送闺蜜实用生日礼物新年仪式感小礼品","a":"/assets/img/9b9c9f8ce9a966.svg","p":"/assets/img/cf442f3a51da4e.png","box":[[9,13,131,127],[8,13,131,127]]},"12":{"i":12,"name":"茶饮","count":118,"type":"food","example":"小罐花茶桑葚黑枸杞红枣玫瑰人参八宝茶包菊花枸杞罐茶小养生礼盒","a":"/assets/img/eacaf6118f0ea7.svg","p":"/assets/img/98fd679abf91d5.png","box":[[13,7,133,125],[11,8,129,124]]},"13":{"i":13,"name":"母婴","count":117,"type":"home","example":"春节必备 山东女童拜年服套装","a":"/assets/img/9e10d58aeeba45.svg","p":"/assets/img/651e76fb37e611.png","box":[[10,16,133,123],[10,16,133,123]]},"14":{"i":14,"name":"花礼","count":115,"type":"home","example":"假花仿真花摆设花艺花束花瓶餐桌花摆花入户玄关家居卧室桌面摆件","a":"/assets/img/9de0f2e09e1f4b.svg","p":"/assets/img/bc64eaba96f0c0.png","box":[[13,8,130,131],[13,8,130,132]]},"15":{"i":15,"name":"地方特产","count":114,"type":"food","example":"元朗蛋卷王454原味鸡蛋卷酥广东广州特产澳门手信糕点零食礼盒","a":"/assets/img/7d20aa6f88aa64.svg","p":"/assets/img/320c6b35b217b0.png","box":[[9,30,134,117],[10,31,133,116]]},"16":{"i":16,"name":"服饰","count":114,"type":"home","example":"多栋比格犬毛毯生日礼物女生男生闺蜜女朋友实用抽象搞怪毯子披肩","a":"/assets/img/67247afc2ab79a.svg","p":"/assets/img/03350b48b1c914.png","box":[[9,13,134,127],[8,13,135,127]]},"17":{"i":17,"name":"保健相关","count":103,"type":"home","example":"艾乐语十二味足浴包不打粉礼盒装艾草肉桂暖身暖足男女通用泡脚","a":"/assets/img/deb7e471cd58c0.svg","p":"/assets/img/d8b1dc7953d778.png","box":[[16,25,122,129],[15,24,123,129]]},"18":{"i":18,"name":"书籍","count":98,"type":"culture","example":"青葫芦正版格林童话中国经典故事一千零一夜3d立体剧场书礼盒装女孩生日礼物3到6岁儿童白雪公主小红帽阿里巴巴十","a":"/assets/img/5acf6a3432cc0a.svg","p":"/assets/img/44252379087436.png","box":[[8,14,135,124],[11,17,132,125]]},"19":{"i":19,"name":"坚果","count":98,"type":"food","example":"年货优选 宴味皇坚果大礼包","a":"/assets/img/9aff73adb29c19.svg","p":"/assets/img/9c81ddc7df1c30.png","box":[[9,14,127,121],[17,15,133,123]]},"20":{"i":20,"name":"相机包","count":96,"type":"tech","example":"宝罗BL1311 bl-1313大号黑色 相机包","a":"/assets/img/b56d142b8c4bda.svg","p":"/assets/img/a3ad51d6dbe08d.png","box":[[10,18,134,122],[9,18,133,122]]},"21":{"i":21,"name":"文创书籍","count":92,"type":"culture","example":"loveyou生日情人节爱心拼图录音贺卡七夕送女友礼物发光藏字表白","a":"/assets/img/bbbbbe2d848d36.svg","p":"/assets/img/58718520a724ca.png","box":[[17,8,125,135],[22,12,119,131]]},"22":{"i":22,"name":"鼠标","count":92,"type":"tech","example":"戴尔WM615无线鼠标","a":"/assets/img/48cae04942fa46.svg","p":"/assets/img/d9e992a2503cdd.png","box":[[23,13,121,129],[27,13,116,130]]},"23":{"i":23,"name":"食品饮品","count":90,"type":"food","example":"元朗高端糕点饼干礼盒送礼长辈广东特产深圳手信伴手礼零食大礼包","a":"/assets/img/f2d7bffc436418.svg","p":"/assets/img/6c131a2b99b90a.png","box":[[20,15,133,130],[11,15,122,129]]},"24":{"i":24,"name":"机械键盘","count":80,"type":"tech","example":"RK R87全键热插拔RGB版机械键盘 茶轴","a":"/assets/img/907ab2482b2e4b.svg","p":"/assets/img/f4685c32e7fffa.png","box":[[7,27,136,118],[10,34,133,111]]},"25":{"i":25,"name":"三脚架","count":76,"type":"tech","example":"百诺T800EX 三脚架","a":"/assets/img/afddc485a42013.svg","p":"/assets/img/baf8006e3dc0c0.png","box":[[24,18,123,133],[23,17,124,134]]},"26":{"i":26,"name":"礼品套装","count":66,"type":"home","example":"吉昶百喜毯特别新婚礼物送新人高级实用闺蜜结婚订婚有意义的礼物","a":"/assets/img/aa5097884c9622.svg","p":"/assets/img/2b062dd4ea69f4.png","box":[[8,21,135,131],[7,21,135,132]]},"27":{"i":27,"name":"纪念品","count":65,"type":"home","example":"帆布袋定制LOGO广告帆布包手提环保购物袋加急定做企业广告棉布袋","a":"/assets/img/4b908809495921.svg","p":"/assets/img/cf5c2c30235749.png","box":[[13,30,130,126],[13,30,130,126]]},"28":{"i":28,"name":"按摩用品","count":62,"type":"home","example":"伴手礼实用小礼品年会礼物送员工客户2026新款养生艾草锤商务礼盒","a":"/assets/img/79a6a3a1ca5558.svg","p":"/assets/img/500041761e12c1.png","box":[[34,10,133,122],[34,9,133,122]]},"29":{"i":29,"name":"绘画","count":62,"type":"culture","example":"8088儿童绘画涂鸦文具套装礼盒 幼儿园生日礼品六一文具礼包动物","a":"/assets/img/b33ced8bd7187a.svg","p":"/assets/img/fbcf5404475fe3.png","box":[[14,21,123,122],[13,21,124,123]]},"30":{"i":30,"name":"蓝牙音响","count":57,"type":"tech","example":"纽曼BT52 蓝牙音响","a":"/assets/img/5c74ae9b1a3a1e.svg","p":"/assets/img/1775cce4cd7476.png","box":[[12,11,131,115],[11,11,132,116]]},"31":{"i":31,"name":"耳机","count":53,"type":"tech","example":"马克图布HelloKitty屏幕耳机蓝牙入耳式降噪生日礼物送女生实用","a":"/assets/img/58e533476c29c1.svg","p":"/assets/img/12c7646d6aad9c.png","box":[[16,14,127,126],[16,13,128,127]]},"32":{"i":32,"name":"羽毛球","count":48,"type":"sport","example":"正品尤尼克斯尼龙球羽毛球耐打","a":"/assets/img/8cfec557178891.svg","p":"/assets/img/5032963c7ae196.png","box":[[35,7,133,128],[8,6,112,127]]},"33":{"i":33,"name":"麦克风","count":48,"type":"tech","example":"isr HT0797 长杆代表话筒 麦克风","a":"/assets/img/dd19c2e0409755.svg","p":"/assets/img/17d0beebdce31e.png","box":[[29,9,114,133],[29,8,114,133]]},"34":{"i":34,"name":"读卡器","count":48,"type":"tech","example":"金士顿MLPM 读卡器","a":"/assets/img/ef88dac6e59035.svg","p":"/assets/img/703ed517a71e25.png","box":[[9,45,133,115],[8,44,133,115]]},"35":{"i":35,"name":"羽毛球包","count":47,"type":"sport","example":"川崎新款专业羽毛球包包3支装男女款单肩背包6支装手提羽毛球拍包","a":"/assets/img/b34e13876a529a.svg","p":"/assets/img/d679159ae1fe18.png","box":[[14,7,130,133],[13,10,130,131]]},"36":{"i":36,"name":"天文望远镜","count":47,"type":"tech","example":"星特朗80DX天文望远镜专业观星观天高倍高清深空太空小学生EQ","a":"/assets/img/8d65b3e0419104.svg","p":"/assets/img/91e3c187bbfa84.png","box":[[14,7,125,132],[11,10,127,133]]},"37":{"i":37,"name":"水果","count":46,"type":"food","example":"新年送礼必备 大连车厘子5/2斤礼盒","a":"/assets/img/38207f7061b3e0.svg","p":"/assets/img/842ce22f1f2f2f.png","box":[[13,11,130,118],[14,12,129,118]]},"38":{"i":38,"name":"拍立得","count":46,"type":"tech","example":"乐魔Lomo’Instant Automat（复古红色皮革限量版） 拍立得","a":"/assets/img/7195b1365ef89f.svg","p":"/assets/img/b8d18ea1d4b44a.png","box":[[18,16,125,130],[17,15,126,130]]},"39":{"i":39,"name":"电子阅读器","count":46,"type":"tech","example":"BOOX Poke4S 标准版 电子阅读器","a":"/assets/img/900d9bea598835.svg","p":"/assets/img/fccd1a08499e60.png","box":[[22,12,121,131],[27,15,116,128]]},"40":{"i":40,"name":"数码相框","count":45,"type":"tech","example":"金陵声宝jlsb809 数码相框","a":"/assets/img/e688ddba8990aa.svg","p":"/assets/img/c2852b09e8c735.png","box":[[9,25,134,118],[8,24,135,119]]},"41":{"i":41,"name":"数位板","count":45,"type":"tech","example":"Wacom Bamboo Spark（CDS600CG） 数位板","a":"/assets/img/693477803cd447.svg","p":"/assets/img/5d41ba8031281f.png","box":[[10,28,133,116],[10,27,133,117]]},"42":{"i":42,"name":"充电宝","count":45,"type":"tech","example":"zjev ：Max+20000mah 尊享·顶配版:超级快充+进口电芯 充电宝","a":"/assets/img/b456c18fedf279.svg","p":"/assets/img/e1c2c73460c55b.png","box":[[25,8,117,131],[26,8,116,131]]},"43":{"i":43,"name":"筋膜枪","count":45,"type":"sport","example":"yingerjian（英尔健）YEJ-Q5 筋膜枪","a":"/assets/img/15fffb56bb3753.svg","p":"/assets/img/7161dcce4053cd.png","box":[[12,22,128,129],[18,16,135,129]]},"44":{"i":44,"name":"电动牙刷","count":45,"type":"home","example":"欧乐B D100Kid 星球大战款 电动牙刷","a":"/assets/img/785c0b25dace03.svg","p":"/assets/img/f7d1af3497dcbf.png","box":[[36,10,102,130],[35,10,103,131]]},"45":{"i":45,"name":"降噪耳机","count":45,"type":"tech","example":"QQ音乐H1 降噪耳机","a":"/assets/img/d9824a6d170331.svg","p":"/assets/img/16b6a3711ed1ef.png","box":[[12,7,131,120],[12,7,131,121]]},"46":{"i":46,"name":"摄影包","count":44,"type":"tech","example":"阅读器布艺水墨屏收纳包kindle Kpw6文石leaf掌阅汉王内胆包","a":"/assets/img/dc39a2baefad32.svg","p":"/assets/img/0188f933358bc5.png","box":[[18,8,125,129],[17,8,126,129]]},"47":{"i":47,"name":"运动手表","count":44,"type":"tech","example":"联想Watch Fit 运动手表","a":"/assets/img/ec06318a6fba46.svg","p":"/assets/img/fb2d013904ff7d.png","box":[[37,9,106,134],[36,8,107,135]]},"48":{"i":48,"name":"羽毛球拍","count":43,"type":"sport","example":"YONEX尤尼克斯全碳素羽毛球拍NF700/AX77/ARC7初学进攻型超轻单拍","a":"/assets/img/ba9ff222b3c760.svg","p":"/assets/img/825ab4804c4a16.png","box":[[20,14,119,127],[23,15,123,126]]},"49":{"i":49,"name":"鼠标垫","count":43,"type":"tech","example":"赛睿Qck Heavy电竞游戏专业鼠标垫滑面细加厚办公电脑fps桌垫专用","a":"/assets/img/3829af473b0f31.svg","p":"/assets/img/f4ca3ea759519b.png","box":[[10,33,133,111],[10,33,133,112]]},"50":{"i":50,"name":"智能手环","count":43,"type":"tech","example":"华为手环7（NFC版） 智能手环","a":"/assets/img/2bb40da8c2fc12.svg","p":"/assets/img/dd40412a35432b.png","box":[[51,9,92,134],[50,8,93,135]]},"51":{"i":51,"name":"手冲壶","count":42,"type":"food","example":"SIMPSTUBB 辛普图布手冲壶, 50 厘升","a":"/assets/img/b51e7ca87db957.svg","p":"/assets/img/87099c44d32ddd.png","box":[[7,21,135,124],[8,22,134,123]]},"52":{"i":52,"name":"电脑包","count":42,"type":"home","example":"戴尔高级内胆包(M) 电脑包","a":"/assets/img/839f1e9b634cad.svg","p":"/assets/img/413f85229afb57.png","box":[[14,23,128,122],[14,23,129,122]]},"53":{"i":53,"name":"篮球","count":41,"type":"sport","example":"FIBA篮联认证7号5号青少年篮球","a":"/assets/img/ff25a524cbba05.svg","p":"/assets/img/789170bfe754f7.png","box":[[16,16,127,127],[16,16,127,127]]},"54":{"i":54,"name":"智能手表","count":41,"type":"tech","example":"华为WATCH GT 5(46mm/托帕蓝复合编织表带) 智能手表","a":"/assets/img/9634d336dc47af.svg","p":"/assets/img/68562c508b450f.png","box":[[35,9,114,134],[34,8,114,135]]},"55":{"i":55,"name":"收纳","count":40,"type":"home","example":"简约电影票收藏册情侣纪念册票据票根集册票夹票根卡册照片收纳册","a":"/assets/img/fb6f0e09bbc6a7.svg","p":"/assets/img/a2da7dbef1ccbe.png","box":[[12,35,131,121],[11,34,132,122]]},"56":{"i":56,"name":"智能眼镜","count":40,"type":"tech","example":"华为第三代智能眼镜 方形全框款","a":"/assets/img/1f676d85e6c44e.svg","p":"/assets/img/e5ccb8aaf9cf78.png","box":[[12,26,132,97],[11,26,132,97]]},"57":{"i":57,"name":"运动相机","count":40,"type":"tech","example":"yzzcam A100 黑色标准版 配64G内存卡 运动相机","a":"/assets/img/c75dc1d654d741.svg","p":"/assets/img/fb1f33a258d503.png","box":[[12,23,131,123],[11,23,132,123]]},"58":{"i":58,"name":"运动耳机","count":40,"type":"tech","example":"雅兰仕XT-16 运动耳机","a":"/assets/img/d8f45a35b0f861.svg","p":"/assets/img/b9b8b71642fa44.png","box":[[7,18,136,130],[7,18,136,130]]},"59":{"i":59,"name":"网球","count":39,"type":"sport","example":"Wilson威尔网球散装训练球耐打","a":"/assets/img/7953d293157e33.svg","p":"/assets/img/768322e551dbc9.png","box":[[16,16,127,127],[15,16,127,127]]},"60":{"i":60,"name":"美妆个护","count":38,"type":"home","example":"【送礼甄选】欧舒丹香薰蜡烛香氛生日礼物礼盒闺蜜伴娘新婚礼物","a":"/assets/img/87de96309f0c41.svg","p":"/assets/img/f19dfb93954cc5.png","box":[[16,22,126,127],[16,21,126,127]]},"61":{"i":61,"name":"咖啡滤杯","count":38,"type":"food","example":"HARIO玻璃聪明杯滴滤式滤杯","a":"/assets/img/386016ee83440d.svg","p":"/assets/img/066091149daf47.png","box":[[10,20,133,120],[11,21,132,119]]},"62":{"i":62,"name":"毛绒玩具","count":36,"type":"home","example":"小鲨鱼手偶手套互动玩偶毛绒玩具圣诞节鲨臂生日礼物情侣整蛊学生","a":"/assets/img/9d5a3995857789.svg","p":"/assets/img/f517e78e0ea4fb.png","box":[[18,12,125,131],[17,11,126,132]]},"63":{"i":63,"name":"录音笔","count":36,"type":"tech","example":"aigo R6511（16GB） 录音笔","a":"/assets/img/6c29a5288f2e0e.svg","p":"/assets/img/b57f493b4824ff.png","box":[[32,10,106,132],[32,9,107,133]]},"64":{"i":64,"name":"咖啡秤","count":34,"type":"food","example":"黑镜mini咖啡电子秤泰摩","a":"/assets/img/b134d84f0acf41.svg","p":"/assets/img/bac6d98995a33f.png","box":[[10,30,133,118],[11,31,132,118]]},"65":{"i":65,"name":"电风扇","count":34,"type":"home","example":"力好佳F62 电风扇","a":"/assets/img/49f4116e4110d7.svg","p":"/assets/img/21584db818cc29.png","box":[[22,9,121,131],[21,8,122,132]]},"66":{"i":66,"name":"手冲套装","count":33,"type":"food","example":"Mongdio手冲咖啡壶套装礼盒手磨咖啡机生日礼物手冲咖啡器具套装","a":"/assets/img/62d60c65ece8fb.svg","p":"/assets/img/afa21b7c9aef2f.png","box":[[7,14,135,131],[9,15,134,130]]},"67":{"i":67,"name":"模型","count":33,"type":"culture","example":"情侣照片定制3D打印手办女生生日礼物结婚纪念品真人人像人偶像坊","a":"/assets/img/3c4e36d639038b.svg","p":"/assets/img/9bde2ca81b1abe.png","box":[[22,33,121,134],[21,32,122,135]]},"68":{"i":68,"name":"运动鞋","count":33,"type":"sport","example":"赛普狼篮球鞋包收纳包定制","a":"/assets/img/de88245ee222de.svg","p":"/assets/img/ca5812bc949a07.png","box":[[12,36,128,117],[16,34,135,119]]},"69":{"i":69,"name":"存储卡","count":33,"type":"tech","example":"竹典相机通用TF卡 TF读卡器 128GB 存储卡","a":"/assets/img/7a8bdaa9bea3fd.svg","p":"/assets/img/5e25c0e196fa52.png","box":[[21,8,118,133],[30,13,113,128]]},"70":{"i":70,"name":"颜料","count":32,"type":"culture","example":"周年纪念礼物手工diy油画棒画结婚恋爱纪念日送男女朋友成品定制","a":"/assets/img/9f5b15c84f81cd.svg","p":"/assets/img/0a9f0e57eedcda.png","box":[[14,21,126,120],[13,21,127,119]]},"71":{"i":71,"name":"茶具","count":30,"type":"food","example":"年轻人高端汝窑茶具套装送长辈2026新款乔迁生日寿宴送礼领导朋友","a":"/assets/img/944582a67c716b.svg","p":"/assets/img/9731d70ff9a112.png","box":[[11,8,132,128],[12,9,131,127]]},"72":{"i":72,"name":"运动水壶","count":29,"type":"sport","example":"苏泊尔烧水壶家用新型电热水壶2026新款保温一体不锈钢开水电水壶","a":"/assets/img/c0206765b4ed40.svg","p":"/assets/img/65f8989d4c652d.png","box":[[37,13,117,134],[40,10,107,134]]},"73":{"i":73,"name":"脚架","count":29,"type":"tech","example":"奥姆顿磁吸手机摄影支架三脚架","a":"/assets/img/1bad0292254593.svg","p":"/assets/img/762924fdb188d8.png","box":[[24,9,119,133],[23,8,120,134]]},"74":{"i":74,"name":"数码配件","count":27,"type":"tech","example":"复古留声机蓝牙音响唱片机音箱法式客厅摆件新居搬家暖房乔迁礼物","a":"/assets/img/2c13020c159151.svg","p":"/assets/img/bdf237038a7ead.png","box":[[12,18,130,123],[13,18,130,123]]},"75":{"i":75,"name":"音乐","count":27,"type":"culture","example":"华强北蓝牙音响曼哈顿无线音箱琉璃2026新款台式桌面低音炮电脑大","a":"/assets/img/c45c27d97d6833.svg","p":"/assets/img/51854422cbdc3d.png","box":[[19,9,132,131],[19,8,132,132]]},"76":{"i":76,"name":"文创","count":26,"type":"culture","example":"苏绣真丝围巾女绒花胸针礼盒中国风商务伴手礼桑蚕丝丝巾送妈妈","a":"/assets/img/9de0625637f25d.svg","p":"/assets/img/c2c905b275623c.png","box":[[29,13,124,135],[23,12,120,132]]},"77":{"i":77,"name":"桌游","count":26,"type":"culture","example":"新版璀璨宝石Splendor聚会桌游中文卡牌Asmodee正版益智儿童版","a":"/assets/img/7f863d150c6e54.svg","p":"/assets/img/552b10e5546d81.png","box":[[22,9,127,132],[22,9,127,132]]},"78":{"i":78,"name":"磨豆机","count":25,"type":"food","example":"【礼物】格米莱云象One3828A/B冷热萃半自动研磨一体咖啡机现磨豆","a":"/assets/img/c05c8b60a35078.svg","p":"/assets/img/9a7c9544d6b204.png","box":[[25,12,125,131],[18,13,118,132]]},"79":{"i":79,"name":"运动毛巾","count":25,"type":"sport","example":"国风毛巾结婚伴手礼生日满月回礼擦手巾活动小礼品刺绣流苏小方巾","a":"/assets/img/cf447e3a5ba61c.svg","p":"/assets/img/0648655b52551c.png","box":[[14,19,127,124],[14,19,128,124]]},"80":{"i":80,"name":"书签","count":25,"type":"culture","example":"电影锯齿票根收纳册六宫格票夹收藏册收集册卡册收纳册活页书签周边收纳册音乐剧纪念票根收纳册车票收纳夹","a":"/assets/img/e7ef90d5df0a8e.svg","p":"/assets/img/cf058abc7b635d.png","box":[[31,14,114,134],[42,12,111,130]]},"81":{"i":81,"name":"相机背带","count":25,"type":"tech","example":"MAMEN单反相机牛皮手腕带绳插扣快拆通用佳能M50II富士XT5 4 XS10 20索尼A7RM4/M3 ","a":"/assets/img/0b19dea9e166f3.svg","p":"/assets/img/d430f58e609509.png","box":[[7,18,127,120],[7,18,127,121]]},"82":{"i":82,"name":"游戏手柄","count":25,"type":"tech","example":"北通鲲鹏20游戏手柄无线xbox电脑","a":"/assets/img/509f4084728a30.svg","p":"/assets/img/998f6eceead983.png","box":[[10,30,133,115],[9,29,134,116]]},"83":{"i":83,"name":"烘焙工具","count":24,"type":"food","example":"SJÖRUDA 索陆达烘焙刮刀, 18 厘米","a":"/assets/img/790ae81670fdbd.svg","p":"/assets/img/32126915efa8d5.png","box":[[26,11,118,125],[25,12,117,125]]},"84":{"i":84,"name":"烘焙模具","count":24,"type":"food","example":"数字翻糖切模烘焙模具英文字母蛋糕装饰HappyBirthday压模DIY用品","a":"/assets/img/edc3a475bc1b07.svg","p":"/assets/img/1ebdd9668af3df.png","box":[[11,29,134,124],[12,30,134,123]]},"85":{"i":85,"name":"吉他","count":24,"type":"culture","example":"科音AW-LT100G电木吉他调音器","a":"/assets/img/7f6e9c2ca772f1.svg","p":"/assets/img/d3b16d1635a88e.png","box":[[9,13,119,135],[11,10,115,137]]},"86":{"i":86,"name":"闪光灯","count":24,"type":"tech","example":"胖牛PU529B 标准 闪光灯","a":"/assets/img/25bcb7addd9059.svg","p":"/assets/img/1d527eaf27cddb.png","box":[[28,13,115,128],[27,13,116,129]]},"87":{"i":87,"name":"书立","count":23,"type":"culture","example":"新中式迎客松发财树摆件禅意茶桌书架酒柜办公室招财装饰开业礼物","a":"/assets/img/efa7ae19b908ef.svg","p":"/assets/img/3a56f7914d7049.png","box":[[9,17,134,126],[8,17,135,126]]},"88":{"i":88,"name":"储物盒","count":23,"type":"home","example":"UPPSNOFSAD 乌普诺萨附盖储物盒, 35x25x14 厘米/9 公升","a":"/assets/img/d5b920d57c5278.svg","p":"/assets/img/e75d572a155a3f.png","box":[[12,35,131,121],[11,34,132,122]]},"89":{"i":89,"name":"手工","count":22,"type":"culture","example":"朋克机器人diy全套材料科幻趣味创意手工制作蒸汽朋克风潮玩礼物","a":"/assets/img/57ce9b01326690.svg","p":"/assets/img/fadf48e8968ccf.png","box":[[22,10,136,131],[21,10,136,131]]},"90":{"i":90,"name":"纺织品","count":22,"type":"home","example":"成品玫瑰毯子送女生生日礼物闺蜜新婚礼物教师节礼物送长辈实用","a":"/assets/img/d8a71f1f445344.svg","p":"/assets/img/c49a4f5a00c4a4.png","box":[[19,27,127,126],[18,27,127,126]]},"91":{"i":91,"name":"相框","count":22,"type":"culture","example":"樱花树积木相框拼装永生花束手工diy拼图摆件圣诞节礼物送女朋友","a":"/assets/img/aebfa6f7221572.svg","p":"/assets/img/9a05f217c414f6.png","box":[[8,15,135,126],[11,16,132,125]]},"92":{"i":92,"name":"休闲毯","count":22,"type":"home","example":"PÅFÅGELSTRÄD 帕法格斯特休闲毯, 120x160 厘米","a":"/assets/img/7560563abe2bae.svg","p":"/assets/img/a53e348f0ecc64.png","box":[[15,23,127,125],[14,23,127,125]]},"93":{"i":93,"name":"台灯","count":22,"type":"home","example":"SOLKLINT 索尔克林台灯, 28 厘米","a":"/assets/img/381d143e5a3fae.svg","p":"/assets/img/e4f9a19cabdf21.png","box":[[22,15,121,128],[21,15,122,129]]},"94":{"i":94,"name":"植物花盆","count":22,"type":"home","example":"BUSKVERK 布斯维克装饰用花盆, 9 厘米","a":"/assets/img/1978b2dbe670ee.svg","p":"/assets/img/a930138aaa3c40.png","box":[[22,13,121,128],[21,13,122,129]]},"95":{"i":95,"name":"球线","count":22,"type":"sport","example":"YONEX尤尼克斯羽毛球线拍线网线BG65Ti yy BG80P XB68 66u线高弹","a":"/assets/img/013e1d9d13e832.svg","p":"/assets/img/7421eb71fdc840.png","box":[[25,27,134,113],[23,26,113,130]]},"96":{"i":96,"name":"训练器","count":22,"type":"sport","example":"CLBMEYS木质攀岩岩点训练半球半圆把手指力板木头木球圆球训练器","a":"/assets/img/bfad72613091ce.svg","p":"/assets/img/320e3dece55089.png","box":[[8,13,135,116],[7,13,137,119]]},"97":{"i":97,"name":"握把带","count":22,"type":"sport","example":"taan泰昂龙骨手胶打孔羽毛球拍吸汗带透气防滑鱼竿缠把带专业减震","a":"/assets/img/d889fc18210f56.svg","p":"/assets/img/553297d6af72e6.png","box":[[16,24,132,118],[19,22,121,121]]},"98":{"i":98,"name":"杯壶","count":21,"type":"food","example":"星巴马克杯子高端保温杯伴手礼盒公司实用商务礼品闺蜜生日礼物","a":"/assets/img/403432957f8f43.svg","p":"/assets/img/8768af59392658.png","box":[[21,16,124,124],[20,17,121,123]]},"99":{"i":99,"name":"健身","count":21,"type":"sport","example":"礼物女生朋友年会商务会议伴手礼生日实用高级感送员工同事筋膜枪","a":"/assets/img/edb0dc896e9320.svg","p":"/assets/img/9b65c8780870cc.png","box":[[14,21,129,122],[13,25,131,118]]},"100":{"i":100,"name":"储物篮","count":21,"type":"home","example":"BRÄNNBOLL 布朗伯篮筐, 30x33x30 厘米","a":"/assets/img/91083349051b5c.svg","p":"/assets/img/09df0b2604a1a4.png","box":[[12,10,131,125],[11,10,132,125]]},"101":{"i":101,"name":"露营","count":20,"type":"sport","example":"焦点氛围棒户外露营防风约会节日聚会拍照便携礼盒款送女朋友礼物","a":"/assets/img/330845f4d1dc74.svg","p":"/assets/img/272d4da1a6cf63.png","box":[[10,15,134,127],[10,14,134,128]]},"102":{"i":102,"name":"键盘","count":20,"type":"tech","example":"Keychron渴创J5Ultra机械键盘三模无线双8K客制化热插拔游戏办公","a":"/assets/img/3e5165f6eb1c04.svg","p":"/assets/img/3f864fd7f348a4.png","box":[[7,27,135,112],[10,34,133,105]]},"103":{"i":103,"name":"书法","count":20,"type":"culture","example":"乾星2025年新款飘漆镂空宣纸团扇","a":"/assets/img/bd1ea6390d211b.svg","p":"/assets/img/21c4a4009d0a3b.png","box":[[21,11,122,132],[35,18,108,125]]},"104":{"i":104,"name":"显示器支架","count":20,"type":"tech","example":"慧想BL101 显示器支架","a":"/assets/img/74e43c49b5fd16.svg","p":"/assets/img/84bb8f8145f64e.png","box":[[15,12,132,131],[14,11,133,132]]},"105":{"i":105,"name":"人造花","count":19,"type":"home","example":"SMYCKA 思米加人造花, 74 厘米","a":"/assets/img/11fe2de913188d.svg","p":"/assets/img/d93b1140c17e72.png","box":[[17,8,122,127],[17,8,122,127]]},"106":{"i":106,"name":"滤纸","count":19,"type":"food","example":"手冲咖啡滤杯免滤纸不锈钢咖啡过滤漏斗折叠咖啡滤网双层过滤器","a":"/assets/img/d782e71e2c915e.svg","p":"/assets/img/be8f535959b991.png","box":[[20,12,135,116],[9,13,122,116]]},"107":{"i":107,"name":"运动袜","count":19,"type":"sport","example":"1.0升级款防滑纱羽毛球袜COOLMAX排汗防水泡中筒加厚10A抗菌","a":"/assets/img/6a2fc4bff3de4e.svg","p":"/assets/img/8a03179b64de85.png","box":[[20,18,136,131],[20,17,137,131]]},"108":{"i":108,"name":"音箱","count":19,"type":"tech","example":"漫步者R208PF 音箱","a":"/assets/img/1aa4c015caa558.svg","p":"/assets/img/8fb6a688167f02.png","box":[[10,26,133,117],[9,26,134,117]]},"109":{"i":109,"name":"花瓶","count":18,"type":"home","example":"KOPPARBJÖRK 蔻帕布约花瓶, 21 厘米","a":"/assets/img/8c13fe21cffa69.svg","p":"/assets/img/707eeefbc7e17c.png","box":[[32,13,111,130],[32,13,111,130]]},"110":{"i":110,"name":"杯子和马克杯","count":18,"type":"food","example":"STRUTSALLAT 斯鲁萨拉杯碟, 30 厘升","a":"/assets/img/891173fe2ef7a4.svg","p":"/assets/img/a6cbee7283771e.png","box":[[9,26,127,128],[17,27,133,127]]},"111":{"i":111,"name":"桌游卡牌","count":18,"type":"culture","example":"璀璨宝石商人正版桌游基础款拓展","a":"/assets/img/506272bf4a4868.svg","p":"/assets/img/e272b639f55cd7.png","box":[[12,10,130,129],[12,9,130,129]]},"112":{"i":112,"name":"园艺","count":17,"type":"home","example":"发财树盆栽室内招财绿植办公室植物盆景马上发财乔迁新居开业礼物","a":"/assets/img/d9c465c83f0afd.svg","p":"/assets/img/6589e8ef4e2f6a.png","box":[[22,11,121,128],[21,11,122,129]]},"113":{"i":113,"name":"服饰配饰","count":17,"type":"home","example":"老北京布鞋男春秋季休闲千层底布鞋防滑轻便一脚蹬工作休闲黑布鞋","a":"/assets/img/2a5c156e17bae5.svg","p":"/assets/img/0f2f4be7bbaa7f.png","box":[[28,10,121,133],[27,10,122,133]]},"114":{"i":114,"name":"飞盘","count":17,"type":"sport","example":"飞盘扇定制logo宣传应援团扇可爱卡通款小圆扇广告扇折叠扇反光板","a":"/assets/img/8882a263fbc386.svg","p":"/assets/img/88e721aab34054.png","box":[[13,27,128,120],[14,28,131,119]]},"115":{"i":115,"name":"相册","count":17,"type":"culture","example":"diy相册照片定制礼物胶卷相册定制纪念日情侣礼物生日礼物钥匙扣","a":"/assets/img/59fed9fdfc0e6a.svg","p":"/assets/img/58d7193484e94b.png","box":[[10,8,125,135],[15,12,119,131]]},"116":{"i":116,"name":"观星","count":17,"type":"tech","example":"女表新款女士休闲表轻奢镶钻海星图案表盘皮带石英表串珠手链套装","a":"/assets/img/596fc7fd5e810c.svg","p":"/assets/img/72ad9b62d19261.png","box":[[22,6,121,131],[21,6,122,132]]},"117":{"i":117,"name":"闹钟","count":17,"type":"home","example":"LÖVGRODA 略弗格君达钟, 22x20x4 厘米","a":"/assets/img/11db8c30de0e3d.svg","p":"/assets/img/06dc01ee6cab00.png","box":[[12,12,131,129],[12,11,131,129]]},"118":{"i":118,"name":"小摆件","count":17,"type":"home","example":"FÖSSTA 弗斯达窗户装饰品, 2 个","a":"/assets/img/7b358bc244b1d1.svg","p":"/assets/img/7663a678d3844f.png","box":[[22,12,121,127],[21,11,122,127]]},"119":{"i":119,"name":"儿童手工","count":17,"type":"culture","example":"MÅLA 莫拉长袖围裙","a":"/assets/img/6c2924afe66ad4.svg","p":"/assets/img/8474bd16165863.png","box":[[15,17,128,128],[14,17,129,129]]},"120":{"i":120,"name":"照片打印机","count":17,"type":"tech","example":"汉印MT56i磁吸小巧照片打印机","a":"/assets/img/19f73dbd1b6b22.svg","p":"/assets/img/09545c6ebbbb2a.png","box":[[18,19,125,128],[17,18,126,129]]},"121":{"i":121,"name":"跑步","count":17,"type":"sport","example":"Keep腰包跑步专用手机包轻便款男","a":"/assets/img/09ebaa9bddc558.svg","p":"/assets/img/19d89afdf7bfdb.png","box":[[8,21,135,113],[7,21,135,114]]},"122":{"i":122,"name":"头戴耳机","count":17,"type":"tech","example":"惠威AW-65 头戴耳机","a":"/assets/img/df2bc208b4eada.svg","p":"/assets/img/4a37cebeffa7f8.png","box":[[12,7,131,120],[12,7,131,121]]},"123":{"i":123,"name":"花植","count":16,"type":"home","example":"手工针织毛线小花束生日礼物成品仿真永生花编织女生手捧花伴手礼","a":"/assets/img/25c243d72be8bb.svg","p":"/assets/img/62f152c80e3bc2.png","box":[[17,8,122,128],[17,8,122,128]]},"124":{"i":124,"name":"拼图","count":16,"type":"culture","example":"巴黎圣母院 DIY手工立体拼图艺术创意3D模型高难度挑战成年人玩具","a":"/assets/img/e1c00f63e5965b.svg","p":"/assets/img/01d813fad98861.png","box":[[12,19,135,129],[11,18,136,129]]},"125":{"i":125,"name":"瑜伽垫","count":16,"type":"sport","example":"加厚瑜伽垫静音减震","a":"/assets/img/2fc2512d002027.svg","p":"/assets/img/477efe6f202cad.png","box":[[15,16,130,127],[14,16,130,127]]},"126":{"i":126,"name":"键鼠套装","count":16,"type":"tech","example":"摩天手sweet口红色混彩无线键盘鼠标套装 键鼠套装","a":"/assets/img/0ae955f30b9d7d.svg","p":"/assets/img/44696b72c33fd3.png","box":[[8,9,135,125],[11,16,132,126]]},"127":{"i":127,"name":"个护","count":15,"type":"home","example":"新款可爱自嘲熊镜梳套装学生便携式宿舍高颜值蓬松耐用镜梳四件套","a":"/assets/img/eb0f87f362db40.svg","p":"/assets/img/c3cd866aa2f53d.png","box":[[18,9,126,135],[17,8,126,135]]},"128":{"i":128,"name":"手工套件","count":15,"type":"culture","example":"生日礼物盲盒戳戳乐自制洞洞大号5格礼盒儿童diy送女友七夕情人节","a":"/assets/img/3fc26c3dd767b6.svg","p":"/assets/img/19ba471988e063.png","box":[[12,19,131,121],[11,18,132,122]]},"129":{"i":129,"name":"玩具","count":15,"type":"culture","example":"PLUFSIG 普鲁希可折叠健身垫, 78x185 厘米","a":"/assets/img/0e80e3080adb8e.svg","p":"/assets/img/1fa19890809370.png","box":[[16,12,127,127],[16,11,127,127]]},"130":{"i":130,"name":"养猫","count":15,"type":"home","example":"猫咪耐咬逗猫棒","a":"/assets/img/c48b8a11878dfd.svg","p":"/assets/img/db05e80dbe76b0.png","box":[[34,17,121,128],[34,17,122,128]]},"131":{"i":131,"name":"护腕","count":15,"type":"sport","example":"手腕关节专用护腕自发热敷劳损腕带腱鞘tfcc男女羽毛球扭伤运动套","a":"/assets/img/cbe704b2724a23.svg","p":"/assets/img/7cafc4586f0a56.png","box":[[27,19,118,124],[26,19,115,124]]},"132":{"i":132,"name":"灯串","count":14,"type":"home","example":"GETKÅL 叶特考LED灯串, 4.5 米","a":"/assets/img/8c29ff71935d7f.svg","p":"/assets/img/5422ddf7fd12e8.png","box":[[9,17,136,126],[9,17,136,126]]},"133":{"i":133,"name":"拍摄灯","count":14,"type":"tech","example":"智云功率王X100RGB摄影补光灯","a":"/assets/img/012d52d37dd2c5.svg","p":"/assets/img/2778c9c6f0241b.png","box":[[8,32,115,126],[7,31,115,126]]},"134":{"i":134,"name":"美妆","count":13,"type":"home","example":"彩妆礼盒套装正品全套护肤品一整套化妆品套盒送女友女生七夕礼物","a":"/assets/img/1fed46a840c663.svg","p":"/assets/img/c5063e530986ea.png","box":[[16,22,126,127],[16,21,126,127]]},"135":{"i":135,"name":"手作材料","count":13,"type":"culture","example":"万圣节南瓜巫师帽diy手工钩织女巫帽毛线帽派对装扮拍照道具礼物","a":"/assets/img/4f233c0c1a8d0b.svg","p":"/assets/img/96e0003903cb4d.png","box":[[22,10,133,128],[21,10,133,128]]},"136":{"i":136,"name":"球服","count":13,"type":"sport","example":"亚朵深睡睡衣2.0女款睡裤短袖长袖带胸垫情侣套装男士家居服礼物","a":"/assets/img/506d74e436156d.svg","p":"/assets/img/688275f73f6643.png","box":[[9,16,134,130],[9,15,134,130]]},"137":{"i":137,"name":"动漫","count":13,"type":"culture","example":"亚克力钥匙扣定制卡通情侣照片diy双面动漫个性图片文字挂件定做","a":"/assets/img/f11bb7f024f64d.svg","p":"/assets/img/57074d388f9e36.png","box":[[30,7,133,134],[30,7,133,135]]},"138":{"i":138,"name":"手办/手办景品","count":13,"type":"culture","example":"GSC 命运-冠位指定 POP UP PARADE Avenger 贞德Alter 手办 现货","a":"/assets/img/421fc715142a26.svg","p":"/assets/img/641fa3ad7a57fd.png","box":[[22,10,121,134],[21,10,122,135]]},"139":{"i":139,"name":"电动打蛋器","count":13,"type":"food","example":"顺然1055打蛋器304不锈钢电动家用手持小型烘焙搅拌机奶油打发器","a":"/assets/img/3965d3b73ded3c.svg","p":"/assets/img/67617ebcfbb50e.png","box":[[19,10,128,131],[19,11,127,129]]},"140":{"i":140,"name":"乒乓球","count":13,"type":"sport","example":"正品乒乓球球拍中小学生专用儿童","a":"/assets/img/5317b586a58ffd.svg","p":"/assets/img/90970d665d4205.png","box":[[30,15,123,126],[19,14,114,127]]},"141":{"i":141,"name":"双肩背包","count":13,"type":"sport","example":"李宁双肩包大容量书包男高中大学生户外篮球运动登山旅行电脑背包","a":"/assets/img/6c14a3ab4508af.svg","p":"/assets/img/75106bd1342872.png","box":[[11,7,133,133],[11,7,132,132]]},"142":{"i":142,"name":"随身配饰","count":12,"type":"home","example":"日本TOYUKI婚纱西装娃衣款KT毛绒挂件玩偶结婚礼情侣520纪念表白","a":"/assets/img/2cd7bc525e4d9e.svg","p":"/assets/img/4641330af2c462.png","box":[[35,9,116,126],[35,9,116,126]]},"143":{"i":143,"name":"旅行枕","count":12,"type":"sport","example":"蕉下旅行礼盒护颈枕生日礼物送员工好友父母飞机高铁节日伴手礼盒","a":"/assets/img/b82603adc71623.svg","p":"/assets/img/84d93962ba7e33.png","box":[[13,16,128,132],[13,15,130,134]]},"144":{"i":144,"name":"箱包","count":12,"type":"home","example":"卡通可爱小狗送礼物包包女2026年新款流行时尚风麂皮绒迷你双肩包","a":"/assets/img/9b298587b7b95e.svg","p":"/assets/img/a8f113c37535b0.png","box":[[14,23,128,122],[14,23,129,122]]},"145":{"i":145,"name":"相机","count":12,"type":"tech","example":"富士立拍立得相机miniSE 一次成像男女学生款胶片相机7+/7s升级款","a":"/assets/img/337757acccfe6f.svg","p":"/assets/img/84accaa0af4488.png","box":[[10,23,133,112],[10,23,133,113]]},"146":{"i":146,"name":"户外野餐用品","count":12,"type":"sport","example":"11.11 SOLUPPGÅNG 索尔乌普攻冰桶","a":"/assets/img/5f258607d539f2.svg","p":"/assets/img/be4d98e3c85cbd.png","box":[[12,36,134,121],[11,37,131,117]]},"147":{"i":147,"name":"足球","count":12,"type":"sport","example":"极光系列|卡尔美FIFA认证足球","a":"/assets/img/27685f9b56e6a0.svg","p":"/assets/img/3ef9141d60c95f.png","box":[[16,16,127,127],[16,16,127,127]]},"148":{"i":148,"name":"建筑/DIY小屋/拼装模型","count":12,"type":"culture","example":"应县木塔彩色榫卯积木 中国木质古建筑 3D立体拼图手工拼装模型","a":"/assets/img/1fac2c8adf2355.svg","p":"/assets/img/d9d23bac80d445.png","box":[[13,8,130,130],[13,7,130,130]]},"149":{"i":149,"name":"投影仪","count":12,"type":"tech","example":"坚果投影户外露营便携投影仪","a":"/assets/img/f3308d504ea09f.svg","p":"/assets/img/282648b79831b0.png","box":[[10,28,133,110],[10,27,133,110]]},"150":{"i":150,"name":"乐器","count":12,"type":"culture","example":"jdr孔c调初学练习演奏半音阶口琴","a":"/assets/img/f205081508e728.svg","p":"/assets/img/7c1fa0fc62f6cd.png","box":[[20,15,123,128],[24,18,119,125]]},"151":{"i":151,"name":"动漫毛绒/抱枕/坐垫","count":12,"type":"culture","example":"minidoll迷你多魔道祖师周边官方正版衍生玩偶圆滚滚毛绒挂件公仔","a":"/assets/img/5eab082243bfed.svg","p":"/assets/img/d13017523acdc0.png","box":[[17,9,115,123],[24,14,119,122]]},"152":{"i":152,"name":"打蛋器","count":12,"type":"food","example":"顺然610无线充电打蛋器电动手持新款蛋糕奶油打发器家用烘焙专用","a":"/assets/img/02091bd0a58c5c.svg","p":"/assets/img/75d210cb429f32.png","box":[[26,14,127,123],[17,15,116,122]]},"153":{"i":153,"name":"自行车码表及配件","count":12,"type":"sport","example":"GEOID极遨 CC700智能码表大屏导航山地公路自行车骑行速度码表","a":"/assets/img/cbaafa681f0c81.svg","p":"/assets/img/c7a26a3a8ffaf2.png","box":[[22,11,126,132],[17,9,124,134]]},"154":{"i":154,"name":"积木","count":11,"type":"culture","example":"积木拼装玩具盲盒奖品幼儿园全班礼物学生奖励有趣奖品实用小礼品","a":"/assets/img/a6191b21f560f3.svg","p":"/assets/img/db0403962abd25.png","box":[[22,32,121,126],[21,32,122,126]]},"155":{"i":155,"name":"旅行配件","count":11,"type":"sport","example":"ROMELSÖN 罗梅松收纳包，两件套","a":"/assets/img/aaa870a608f365.svg","p":"/assets/img/9d2331d00d6a22.png","box":[[10,13,131,124],[10,12,132,124]]},"156":{"i":156,"name":"玻璃杯","count":11,"type":"food","example":"POKAL 博克尔杯子, 27 厘升","a":"/assets/img/1f3accada744da.svg","p":"/assets/img/95d0b246685a0f.png","box":[[26,15,117,128],[27,15,116,127]]},"157":{"i":157,"name":"镜头清洁","count":11,"type":"tech","example":"优篮子九合一相机清洁套装","a":"/assets/img/95de1eee8ab6a3.svg","p":"/assets/img/28df2cd298f1ad.png","box":[[13,14,129,127],[13,14,130,127]]},"158":{"i":158,"name":"瑜伽","count":11,"type":"sport","example":"高密度瑜伽砖瘦腿直腿足弓训练砖","a":"/assets/img/de28f4c1d0b83d.svg","p":"/assets/img/876ea4b5c53622.png","box":[[17,9,121,126],[17,8,121,127]]},"159":{"i":159,"name":"灯具","count":10,"type":"home","example":"3D月球灯创意小夜灯卧室床头灯送女朋友闺蜜生日礼物小夜灯睡眠","a":"/assets/img/6bf45fd5daa495.svg","p":"/assets/img/1a1cec269ff190.png","box":[[23,12,124,127],[23,11,124,127]]},"160":{"i":160,"name":"运动用品","count":10,"type":"sport","example":"名古屋亚运会运动奖牌金牌银牌铜牌纪念品纪念奖牌冠军同款","a":"/assets/img/c0214ca47fdbf6.svg","p":"/assets/img/423a2a0b0bc609.png","box":[[31,8,126,132],[16,7,113,133]]},"161":{"i":161,"name":"分享壶","count":10,"type":"food","example":"现货供应新款玻璃分享壶套装泡咖啡透明玻璃竖纹咖啡壶手冲壶","a":"/assets/img/1fa756f6b44a3a.svg","p":"/assets/img/b6b2f22b9426b7.png","box":[[13,19,132,130],[12,20,129,129]]},"162":{"i":162,"name":"滑板","count":10,"type":"sport","example":"陆地冲浪板男女青少年滑夏","a":"/assets/img/e1fd2ff08d0104.svg","p":"/assets/img/be046e5e3e1332.png","box":[[19,12,119,129],[19,13,117,130]]},"163":{"i":163,"name":"阅读","count":10,"type":"culture","example":"适用于文石leaf5文石poke5可爱猫咪6小狗7pro电纸书阅读器掌阅Ocean6pro掌阅Ocean4/","a":"/assets/img/deaae0c9563f5e.svg","p":"/assets/img/7244dfa1ba2621.png","box":[[8,14,135,124],[11,17,132,125]]},"164":{"i":164,"name":"养狗","count":10,"type":"home","example":"喵乎汪也狗狗嗅闻垫藏食消耗体力","a":"/assets/img/3584aec55e8816.svg","p":"/assets/img/352c0f3b7a0ea5.png","box":[[13,19,130,124],[13,18,130,125]]},"165":{"i":165,"name":"网球拍","count":10,"type":"sport","example":"wilson威尔胜初学网球拍成人进阶男女威尔逊全碳素费德勒小黑拍","a":"/assets/img/44f5c85eb44bba.svg","p":"/assets/img/92cc118a1d0893.png","box":[[17,12,119,127],[23,12,126,126]]},"166":{"i":166,"name":"相纸","count":10,"type":"tech","example":"自营拍立得相纸mini系列通用","a":"/assets/img/83af7958e9112a.svg","p":"/assets/img/0c2fddecf6a5cc.png","box":[[16,18,119,128],[16,18,119,128]]},"167":{"i":167,"name":"绘画本","count":10,"type":"culture","example":"康颂莫朗300g水彩本画画素描本","a":"/assets/img/7a3eb00eab560b.svg","p":"/assets/img/a416309816cddc.png","box":[[10,8,125,135],[15,12,119,132]]},"168":{"i":168,"name":"手账","count":9,"type":"culture","example":"可爱小狗文具套装礼盒大礼包十10岁女孩子的生日礼物实用儿童伴手礼卡通玩具手帐小学生小朋友一年级学习用品","a":"/assets/img/c8ff3dd7f29ec0.svg","p":"/assets/img/951370c0ff0bc3.png","box":[[10,8,125,135],[15,12,119,131]]},"169":{"i":169,"name":"骑行","count":9,"type":"sport","example":"APORIA斜挎包礼盒送男女朋友纪念日礼物实用便携通勤高级骑行生日","a":"/assets/img/c67e0ab7c9bc66.svg","p":"/assets/img/1c3e452e5eb2d6.png","box":[[8,33,135,118],[8,32,135,118]]},"170":{"i":170,"name":"户外用品","count":9,"type":"sport","example":"柴火灶新款柴火炉农村家用柴火灶老式烧木柴户外便携铁锅灶台柴火","a":"/assets/img/6ed75de8e4f0f5.svg","p":"/assets/img/97c1f00dbc81c3.png","box":[[15,18,128,127],[14,17,129,127]]},"171":{"i":171,"name":"手账本","count":9,"type":"culture","example":"手账本文具套装手账礼盒儿童女孩小学生生日礼物账本玩具女生学习手帐幼儿园女童用品粉色礼物","a":"/assets/img/8a9497ec888964.svg","p":"/assets/img/4f5a2d72a2fff4.png","box":[[17,8,125,135],[22,12,119,131]]},"172":{"i":172,"name":"狗用品","count":9,"type":"home","example":"UTSÅDD 乌萨德宠物碗, 15 厘米","a":"/assets/img/d87c653e585a60.svg","p":"/assets/img/4ef7c28586a939.png","box":[[10,34,133,118],[10,34,133,118]]},"173":{"i":173,"name":"厨房秤","count":9,"type":"food","example":"香山烘焙家用小型工具精准厨房秤","a":"/assets/img/ea03b4ee13746c.svg","p":"/assets/img/452cfec0b37ab3.png","box":[[10,19,133,118],[11,20,132,118]]},"174":{"i":174,"name":"画笔","count":9,"type":"culture","example":"竹羽堂22rqs升级版胖子水彩画笔","a":"/assets/img/465dc4fa6cd856.svg","p":"/assets/img/3851844bdbd244.png","box":[[27,14,116,128],[29,14,113,128]]},"175":{"i":175,"name":"口琴","count":9,"type":"culture","example":"EASTTOP半音阶口琴12调高端正品专业演奏初学者入门练习梦想者2.0","a":"/assets/img/430a802dbbe00a.svg","p":"/assets/img/71c116c3247bcf.png","box":[[8,22,136,117],[11,32,132,102]]},"176":{"i":176,"name":"咖啡豆","count":8,"type":"food","example":"香飘飘香咖豹手冲鲜咖拿铁挂耳咖啡阿拉比卡咖啡豆金奖豆6杯礼盒","a":"/assets/img/d083167c5b2837.svg","p":"/assets/img/b79f28a4838b9d.png","box":[[25,17,124,131],[25,18,124,132]]},"177":{"i":177,"name":"鲜花","count":8,"type":"home","example":"过节生日法式鲜花水果混装DIY礼盒网红礼盒新潮8-10斤大容量包装","a":"/assets/img/6a8689a5aea980.svg","p":"/assets/img/21d679886e8590.png","box":[[13,8,130,131],[13,8,130,132]]},"178":{"i":178,"name":"手冲咖啡","count":8,"type":"food","example":"LANDOU意式挂耳咖啡现磨手冲滤挂特浓防困提神纯黑咖啡粉礼盒15片","a":"/assets/img/22d4c91445e027.svg","p":"/assets/img/866e27b72fae21.png","box":[[19,13,130,117],[14,14,123,116]]},"179":{"i":179,"name":"厨餐具","count":8,"type":"food","example":"DearDali芙罗拉陶瓷碗盘餐具套装碗具家用釉下彩乔迁新居新婚礼物","a":"/assets/img/874249b2713d12.svg","p":"/assets/img/6b9901583d8221.png","box":[[12,18,128,120],[13,19,128,120]]},"180":{"i":180,"name":"钢笔","count":8,"type":"culture","example":"公司年会活动高档商务礼品定制刻字印logo芳华楠竹签字笔天然环保圆竹翻盖礼盒学生专用竹子钢笔宝珠笔套装","a":"/assets/img/381f38380345e8.svg","p":"/assets/img/45a71506c38948.png","box":[[21,11,122,132],[35,18,108,125]]},"181":{"i":181,"name":"咖啡壶和配件","count":8,"type":"food","example":"SKUGGSTUBB 斯库斯托咖啡壶/茶壶, 1 公升","a":"/assets/img/8583e5db2e6c6c.svg","p":"/assets/img/06a8e27d460b2c.png","box":[[29,9,127,130],[17,10,114,129]]},"182":{"i":182,"name":"茶壶及配件","count":8,"type":"food","example":"RIKLIG 利克里希茶壶, 0.6 公升","a":"/assets/img/4330c9cd939c7a.svg","p":"/assets/img/ed75854e09c712.png","box":[[6,9,122,126],[22,10,135,125]]},"183":{"i":183,"name":"吊架","count":8,"type":"tech","example":"吉他架落地放置架尤克里里小提琴专用木制立式支架莱雅琴木质架子","a":"/assets/img/55bff21ce106e3.svg","p":"/assets/img/debc8c1d989099.png","box":[[18,12,125,127],[17,12,126,127]]},"184":{"i":184,"name":"水彩颜料","count":8,"type":"culture","example":"holbein荷尔拜因水彩颜料管装单支沉淀分层艺术家绘画西瓜红5ml15","a":"/assets/img/3fc130a17ebb59.svg","p":"/assets/img/1148514044c7b9.png","box":[[6,15,134,128],[6,15,134,128]]},"185":{"i":185,"name":"台秤","count":8,"type":"food","example":"香山高精度电子秤精准电子称厨房秤家用小型烘焙食物克称台秤称重","a":"/assets/img/2d95f0e86ded0a.svg","p":"/assets/img/a3d16500399cc6.png","box":[[10,23,133,118],[11,24,132,118]]},"186":{"i":186,"name":"电影","count":8,"type":"culture","example":"复仇者联盟3电影海报全店满5送1","a":"/assets/img/1bcfba691fad71.svg","p":"/assets/img/4b0cd794fbf8f8.png","box":[[11,11,129,121],[10,10,129,122]]},"187":{"i":187,"name":"钢琴","count":8,"type":"culture","example":"国际象棋金属棋子套装钢琴漆棋盘儿童成人益智比赛送礼收藏装饰棋","a":"/assets/img/9e91b381a22790.svg","p":"/assets/img/1362a2e8f28be0.png","box":[[12,19,131,126],[11,18,132,126]]},"188":{"i":188,"name":"节拍器","count":8,"type":"culture","example":"romusic机械节拍器钢琴考级专用架子鼓吉他古筝小提琴音乐通用","a":"/assets/img/32a45f26d2dc86.svg","p":"/assets/img/c9f6698e2a1bb4.png","box":[[25,10,120,130],[24,10,120,131]]},"189":{"i":189,"name":"烘焙","count":8,"type":"food","example":"厨房烘焙家用小型电子称高精度","a":"/assets/img/cb4dd540937703.svg","p":"/assets/img/f63398623e5d40.png","box":[[13,19,130,132],[14,20,129,131]]},"190":{"i":190,"name":"咖啡杯","count":7,"type":"food","example":"马克杯陶瓷办公室家用儿童喝水高颜值超级好看咖啡杯子伴手礼物","a":"/assets/img/650fe51641dcc3.svg","p":"/assets/img/4d5507ff756f1f.png","box":[[12,37,125,128],[19,38,130,129]]},"191":{"i":191,"name":"狗牵引绳","count":7,"type":"home","example":"狗狗牵引绳防挣脱外出专用遛狗绳泰迪比熊背心式可调节爱心胸背带","a":"/assets/img/2a6bc746fe2643.svg","p":"/assets/img/29717781f3ed26.png","box":[[15,8,122,120],[15,8,122,120]]},"192":{"i":192,"name":"鼠标垫/贴/腕垫","count":7,"type":"tech","example":"SteelSeries赛睿Qck Heavy鼠标垫电竞游戏加厚FPS专用","a":"/assets/img/15f5a8924a8c25.svg","p":"/assets/img/4df5ee0174555a.png","box":[[10,33,133,111],[10,33,133,112]]},"193":{"i":193,"name":"单双杠/引体向上","count":7,"type":"sport","example":"CLBMEYS攀岩指力板免打孔家用训练门框健身单杠悬挂握力训练器","a":"/assets/img/5339a8bd9d43dd.svg","p":"/assets/img/3cc1f93d71b1d4.png","box":[[8,22,135,118],[8,22,135,119]]},"194":{"i":194,"name":"运动帽","count":7,"type":"sport","example":"Buff跑步帽子竞速户外运动春夏防晒超轻量速干马拉松折叠透气吸汗","a":"/assets/img/aaeac17f2f721d.svg","p":"/assets/img/4adba378e3eaef.png","box":[[21,26,127,115],[25,27,135,106]]},"195":{"i":195,"name":"台球","count":7,"type":"sport","example":"HOW豪台球手套三指手套","a":"/assets/img/94e3bef61480a1.svg","p":"/assets/img/c121ace573f300.png","box":[[11,11,130,123],[11,11,130,123]]},"196":{"i":196,"name":"拼图/拼板","count":7,"type":"culture","example":"mideer弥鹿艺术拼图1000片500成人版益智玩具高难度平图生日礼物","a":"/assets/img/5e9d0b094a97a4.svg","p":"/assets/img/83bb06a63dafdb.png","box":[[12,19,131,124],[11,18,132,125]]},"197":{"i":197,"name":"游泳","count":7,"type":"sport","example":"view250粉贝壳高清防雾泳镜竞技","a":"/assets/img/c618f4df04c960.svg","p":"/assets/img/951879fbdfe94e.png","box":[[10,25,134,106],[8,26,134,105]]},"198":{"i":198,"name":"回音壁","count":7,"type":"tech","example":"万音A9pro回音壁7.2家庭影院音响","a":"/assets/img/df2e5f92ea0db6.svg","p":"/assets/img/acd266b8896697.png","box":[[9,24,134,91],[8,24,135,92]]},"199":{"i":199,"name":"尤克里里/小吉他","count":7,"type":"culture","example":"威伯尤克里里初学者男女生初学入门乌克丽丽儿童小吉他旗舰店乐器","a":"/assets/img/c8f45faa19cf9b.svg","p":"/assets/img/fe139485adfa8e.png","box":[[14,14,121,133],[16,11,117,134]]},"200":{"i":200,"name":"营地灯/帐篷灯","count":7,"type":"sport","example":"奥克斯露营灯户外太阳能超长续航照明灯充电野营帐篷氛围马灯手提","a":"/assets/img/12012f946bfd6d.svg","p":"/assets/img/6a5396849689d6.png","box":[[26,10,117,133],[26,9,117,133]]},"201":{"i":201,"name":"镁粉袋","count":7,"type":"sport","example":"Black Diamond黑钻BD攀岩镁粉袋顶绳户外攀登防滑镁粉包袋630117","a":"/assets/img/14f23c38891f5a.svg","p":"/assets/img/47fe842479adec.png","box":[[21,9,128,130],[20,10,130,131]]},"202":{"i":202,"name":"野餐垫","count":7,"type":"sport","example":"骆驼野餐垫户外露营帐篷防潮垫郊游野炊防水坐垫地垫地布加厚","a":"/assets/img/67a0980ef43001.svg","p":"/assets/img/707148965f7ea1.png","box":[[10,18,133,131],[10,17,133,131]]},"203":{"i":203,"name":"旅行","count":6,"type":"sport","example":"前置开口行李箱女2026新款拉杆箱子登机箱静音轮子半开盖旅行箱男","a":"/assets/img/f0d85b6eef420a.svg","p":"/assets/img/25929a3ccc4cd5.png","box":[[23,6,120,137],[21,6,119,137]]},"204":{"i":204,"name":"随行杯","count":6,"type":"food","example":"UNDERSÖKA 翁德索卡随行杯, 0.4 公升","a":"/assets/img/ed95ab535604ce.svg","p":"/assets/img/ba219d05055a9c.png","box":[[35,12,108,131],[36,13,107,130]]},"205":{"i":205,"name":"桌面收纳","count":6,"type":"home","example":"ANFALLARE 安法拉瑞桌面, 140x65 厘米","a":"/assets/img/f0850f638f446c.svg","p":"/assets/img/d83c1d72f4834c.png","box":[[14,16,127,123],[14,15,127,123]]},"206":{"i":206,"name":"滑雪头盔/滑雪帽","count":6,"type":"sport","example":"滑雪头盔男女单板专业滑雪帽眼镜一体式雪盔全套装备儿童全盔雪镜","a":"/assets/img/59b2568a313e59.svg","p":"/assets/img/bc59401e8dde10.png","box":[[15,13,131,131],[15,13,134,131]]},"207":{"i":207,"name":"现代装饰画","count":6,"type":"culture","example":"哥斯拉2怪兽之王电影海报周边装饰画墙贴无框画挂画贴墙照片","a":"/assets/img/c0c35261b8e933.svg","p":"/assets/img/244395cfb0da42.png","box":[[8,15,135,126],[11,20,132,122]]},"208":{"i":208,"name":"跳绳","count":6,"type":"sport","example":"Loop Y1比赛竞速跳绳全国联赛学生中考训练跳绳成人提速防滑手柄","a":"/assets/img/2e9b079ae91fa4.svg","p":"/assets/img/1ca7d1e628e98d.png","box":[[14,15,132,131],[13,15,133,132]]},"209":{"i":209,"name":"音乐盒","count":6,"type":"culture","example":"音乐盒木质生日蛋糕音乐盒摆件女生日礼物木制旋转八音盒创意音乐","a":"/assets/img/0d0b3f81d800d3.svg","p":"/assets/img/add7e81dc62dea.png","box":[[20,16,123,133],[20,16,123,133]]},"210":{"i":210,"name":"漏食玩具/藏食玩具/嗅闻玩具","count":6,"type":"home","example":"GiGwi贵为狗狗嗅闻垫宠物闻嗅解压解闷消耗精力丰荣益智漏食玩具","a":"/assets/img/a6ecbd9343fe4a.svg","p":"/assets/img/b61090dc647e08.png","box":[[9,27,134,118],[8,26,135,119]]},"211":{"i":211,"name":"蓝牙耳机","count":6,"type":"tech","example":"漫步者X3 Pro无线蓝牙耳机主动降噪ANC运动游戏男女生送礼新款Air","a":"/assets/img/4476c8ca60a3cd.svg","p":"/assets/img/ba21c2c1e535b3.png","box":[[8,25,135,106],[7,24,136,107]]},"212":{"i":212,"name":"高尔夫","count":6,"type":"sport","example":"高尔夫打击垫高尔夫用品击球练习","a":"/assets/img/d0bc8cff82d8a5.svg","p":"/assets/img/e31bfad7320a96.png","box":[[19,7,128,129],[15,17,135,125]]},"213":{"i":213,"name":"拼图定制","count":6,"type":"culture","example":"拼图定制照片人像生日礼物相框diy手工情侣摆台真人自制送女朋友","a":"/assets/img/870ce848930a7b.svg","p":"/assets/img/48f7f6c76ee0b3.png","box":[[12,19,135,129],[11,18,136,129]]},"214":{"i":214,"name":"炒锅","count":6,"type":"food","example":"荣事达老式传统铁锅旗舰炒菜锅已开锅无涂层家用不粘锅燃气灶适用","a":"/assets/img/ad5fbf788dc259.svg","p":"/assets/img/9cdec457a81f47.png","box":[[14,35,131,117],[15,35,130,117]]},"215":{"i":215,"name":"攀岩","count":6,"type":"sport","example":"diamond黑钻专业户外攀登镁粉袋","a":"/assets/img/261e93e25531c0.svg","p":"/assets/img/732393553fafe7.png","box":[[21,9,128,130],[20,10,130,131]]},"216":{"i":216,"name":"投影幕布","count":6,"type":"tech","example":"高清移动支架幕布家用落地便携折叠式84寸投影布壁挂幕投影仪屏幕","a":"/assets/img/45c9a5cac3cc84.svg","p":"/assets/img/e16b2d5bc81f0d.png","box":[[10,12,133,133],[10,11,133,134]]},"217":{"i":217,"name":"咖啡机","count":5,"type":"food","example":"Melitta美乐家Aromaboy美式小型滴滤咖啡机可泡茶手冲工位咖啡机","a":"/assets/img/7ab440154ae976.svg","p":"/assets/img/174ebe9a6b8a5f.png","box":[[19,16,130,130],[20,17,129,129]]},"218":{"i":218,"name":"书灯","count":5,"type":"home","example":"国风系列蝴蝶纸雕扇形书灯创意折叠新中式手工diy古风小夜灯卧室摆件文艺新年祝福高级感氛围灯中秋节小礼物","a":"/assets/img/29d77ebb3775bd.svg","p":"/assets/img/7e50f9466467e9.png","box":[[9,14,134,130],[9,14,134,130]]},"219":{"i":219,"name":"登山徒步-背包","count":5,"type":"sport","example":"探路者TEBBBO80704徒步背包20L 落霞橙","a":"/assets/img/280abd20c8ef37.svg","p":"/assets/img/611d741dd1a86e.png","box":[[11,7,133,133],[11,7,132,132]]},"220":{"i":220,"name":"杂志架","count":5,"type":"home","example":"FJÄDERHARV 弗耶德哈文件盒","a":"/assets/img/9714f8d42ff227.svg","p":"/assets/img/bebc60e62f8ac3.png","box":[[17,22,126,126],[17,21,126,126]]},"221":{"i":221,"name":"保温瓶","count":5,"type":"food","example":"SLUKA 斯鲁卡保温瓶, 1.8 公升","a":"/assets/img/69f7bedef9a7d8.svg","p":"/assets/img/a8bb442c83c8ef.png","box":[[23,11,128,131],[16,12,119,130]]},"222":{"i":222,"name":"泳镜","count":5,"type":"sport","example":"arena阿瑞娜防雾先锋男女健身高清防水镀膜防雾可调节近视游泳镜","a":"/assets/img/043a0c44965ede.svg","p":"/assets/img/817dc82e3a8e6a.png","box":[[10,25,134,106],[8,26,134,105]]},"223":{"i":223,"name":"极限飞盘","count":5,"type":"sport","example":"XCOM艾克飞盘175g户外大人专业运动极限飞碟成人竞技比赛专用定制","a":"/assets/img/18f1df242d6eb3.svg","p":"/assets/img/8cb189c6b19a21.png","box":[[14,36,127,111],[14,38,130,109]]},"224":{"i":224,"name":"回音壁音响","count":5,"type":"tech","example":"电视音响回音壁家庭影院家用客厅重低音炮环绕大功率外接蓝牙音箱","a":"/assets/img/c856ea163d124f.svg","p":"/assets/img/e9790c66b87943.png","box":[[9,20,134,114],[8,20,135,115]]},"225":{"i":225,"name":"咖啡滤纸","count":5,"type":"food","example":"ORIGAMI蛋糕滤纸折纸滤杯155/185 手冲咖啡V60过滤纸hario/kalita","a":"/assets/img/0e9ffa3f30d845.svg","p":"/assets/img/10c33d3ce6d022.png","box":[[10,14,133,120],[11,15,131,119]]},"226":{"i":226,"name":"旅行茶具","count":5,"type":"food","example":"德化白瓷功夫旅行茶具套装便携式户外旅游泡茶壶盖碗快客杯收纳包","a":"/assets/img/5048f8555dccd0.svg","p":"/assets/img/3f8c7c4f854fbb.png","box":[[7,20,132,125],[8,21,131,124]]},"227":{"i":227,"name":"阅读台灯(护眼灯/写字灯)","count":5,"type":"home","example":"欧普可充电式小台灯护眼大学生卧室床头阅读宿舍夹子夹式学习专用","a":"/assets/img/8ddf1e27c90530.svg","p":"/assets/img/08928bb2e94557.png","box":[[23,17,130,131],[23,16,131,132]]},"228":{"i":228,"name":"球拍胶皮","count":5,"type":"sport","example":"XIOM骄猛乒乓球胶皮捷踏大Z中国反胶套胶乒乓球拍内能粘涩性胶皮","a":"/assets/img/dc2d6eba3a47fd.svg","p":"/assets/img/655bac3f0939d0.png","box":[[12,9,130,130],[11,9,131,130]]},"229":{"i":229,"name":"旅行收纳套装","count":5,"type":"sport","example":"旅行出差便携洗漱包女男大容量防水干湿分离化妆包收纳袋2026新款","a":"/assets/img/829fc6aeced41b.svg","p":"/assets/img/669aba6d2bbc38.png","box":[[10,13,131,129],[10,12,132,129]]},"230":{"i":230,"name":"吉他背带","count":5,"type":"culture","example":"Ibanez依班娜 GSF50加厚肩垫吉他背带 POWERPAD电木吉他贝司肩带","a":"/assets/img/2e355668e93b90.svg","p":"/assets/img/85d8b39a80b741.png","box":[[15,8,131,132],[15,8,131,132]]},"231":{"i":231,"name":"逗猫棒","count":5,"type":"home","example":"猫咪捕猎毯玩具电动转盘五角星玩具自嗨解闷逗猫棒宠物互动躲藏罩","a":"/assets/img/44698fda3cf209.svg","p":"/assets/img/341991a4b41e51.png","box":[[36,17,126,120],[35,17,127,120]]},"232":{"i":232,"name":"黑胶唱片机","count":5,"type":"culture","example":"时光岁月黑胶唱片机复古留声机lp蓝牙音响一体电唱机乔迁生日礼物","a":"/assets/img/4adc464338a823.svg","p":"/assets/img/36b9e71cd62f11.png","box":[[9,19,134,131],[8,18,135,132]]},"233":{"i":233,"name":"台球三指手套","count":5,"type":"sport","example":"蓉亚汉美台球手套专用职业三指左右手半指防滑斯诺克赛级桌球手套","a":"/assets/img/8b24d0db989144.svg","p":"/assets/img/8432b33b06bf2a.png","box":[[22,10,123,128],[18,15,112,130]]},"234":{"i":234,"name":"砂锅/石锅","count":5,"type":"food","example":"川岛屋可爱小砂锅煲家用一人食塔吉锅燃气灶专用干烧不裂煲汤炖锅","a":"/assets/img/1b8724a3ba0116.svg","p":"/assets/img/dc9d497c711a3f.png","box":[[9,25,134,120],[11,25,132,119]]},"235":{"i":235,"name":"围棋","count":5,"type":"culture","example":"磁吸五子棋围棋19路标准棋盘带磁性棋子儿童版初学套装小学生专用","a":"/assets/img/96dc33e3ed8d05.svg","p":"/assets/img/741e6b3e26b968.png","box":[[7,7,135,134],[12,12,131,130]]},"236":{"i":236,"name":"瑜伽拉力带","count":5,"type":"sport","example":"瑜伽弹力带女弹力绳健身翘臀神器拉力带开背阻力带拉伸训练拉力绳","a":"/assets/img/029c2b865b2dfd.svg","p":"/assets/img/a88497c30752bf.png","box":[[11,15,131,129],[11,14,132,130]]},"237":{"i":237,"name":"徒步背包","count":4,"type":"sport","example":"伴手礼实用小礼品企业送员工夏日礼物团建商务定制户外露营登山包","a":"/assets/img/133e264b707cf5.svg","p":"/assets/img/e76ad327e42d29.png","box":[[11,7,133,133],[11,7,132,132]]},"238":{"i":238,"name":"音频设备","count":4,"type":"tech","example":"天龙 DHT-S218 家庭影院回音壁","a":"/assets/img/ec7bf5e6a9e001.svg","p":"/assets/img/53189471ef38fd.png","box":[[15,16,128,127],[14,15,129,128]]},"239":{"i":239,"name":"创意数码","count":4,"type":"tech","example":"书客 SKR2 屏幕挂灯","a":"/assets/img/c6d7a8047481ec.svg","p":"/assets/img/149588a597aa12.png","box":[[10,15,133,128],[10,14,133,129]]},"240":{"i":240,"name":"登山徒步-登山杖","count":4,"type":"sport","example":"迪卡侬MT100伸缩登山杖 8807204","a":"/assets/img/3ed64725f74669.svg","p":"/assets/img/db9a6a0de5d507.png","box":[[16,15,126,123],[15,15,127,124]]},"241":{"i":241,"name":"猫用品","count":4,"type":"home","example":"UTSÅDD 乌萨德猫屋, 33x38x33 厘米","a":"/assets/img/fa74e67b40066c.svg","p":"/assets/img/cea5eef639234b.png","box":[[9,13,134,126],[9,13,134,126]]},"242":{"i":242,"name":"哑鼓垫","count":4,"type":"culture","example":"TAMA踏马官方旗舰店TTK5S架子鼓静音真实触感练习套装True Touch","a":"/assets/img/25ec623cd07354.svg","p":"/assets/img/98d8d7e7cc9532.png","box":[[10,17,130,131],[10,16,130,132]]},"243":{"i":243,"name":"手写输入/绘图板","count":4,"type":"tech","example":"高漫G16数位屏手绘屏电脑绘画屏绘图屏手写屏液晶屏数位板手绘板","a":"/assets/img/3cb5cba22815bd.svg","p":"/assets/img/c30d82f45c9b7e.png","box":[[10,28,133,116],[10,27,133,117]]},"244":{"i":244,"name":"铲子","count":4,"type":"food","example":"种花工具小铲子园艺种菜专用花铲挖土松土神器养花家用栽花盆栽铲","a":"/assets/img/2b0f34a4ca27c2.svg","p":"/assets/img/c55c42b98c21b4.png","box":[[33,16,112,126],[31,16,111,126]]},"245":{"i":245,"name":"乒乓底板","count":4,"type":"sport","example":"红双喜乒乓球拍底板数字q968狂飙王专业级狂飚王Q968王楚钦同款","a":"/assets/img/425f30f8a83ffd.svg","p":"/assets/img/fa05074c7fe6b4.png","box":[[30,15,123,126],[19,14,114,127]]},"246":{"i":246,"name":"触笔","count":4,"type":"tech","example":"任天堂Switch游戏卡带盒NS卡带收纳盒便携创意自动弹跳弹出式卡盒","a":"/assets/img/bab991a67d58da.svg","p":"/assets/img/cab6e5ab487bb6.png","box":[[18,8,125,135],[17,7,126,136]]},"247":{"i":247,"name":"相册/相簿","count":4,"type":"culture","example":"宝宝相册定制作照片书旅行照片打印成册儿童成长写真纪念册大容量","a":"/assets/img/349a0683744fd1.svg","p":"/assets/img/e0efbb8432eebb.png","box":[[17,8,125,135],[22,12,119,131]]},"248":{"i":248,"name":"烘焙器具套装","count":4,"type":"food","example":"利仁硅胶烘焙套装健康刮刀油刷擀面杖不锈钢切面刀烘焙工具套装","a":"/assets/img/6730e778b8a12b.svg","p":"/assets/img/8bbcf1d60b3117.png","box":[[27,17,123,128],[21,16,117,127]]},"249":{"i":249,"name":"工艺扇/团扇/喜扇/折扇","count":4,"type":"culture","example":"古风紫竹腰扇汉服团扇中国风可卷曲折扇古典长柄流苏扇便携挂腰扇","a":"/assets/img/8149cb98d85424.svg","p":"/assets/img/bff8e08aeb397a.png","box":[[29,13,124,130],[23,12,120,132]]},"250":{"i":250,"name":"旅行袋","count":4,"type":"sport","example":"根元MINI智能运动包健身包瑜伽包除味除臭男女斜挎包手提包旅行包","a":"/assets/img/e2050ac3b3d15b.svg","p":"/assets/img/3fb08d5a04ffb2.png","box":[[12,16,134,121],[11,17,131,117]]},"251":{"i":251,"name":"手办收纳盒","count":4,"type":"culture","example":"RMAX多层防尘透明亚克力盲盒手办展示盒桌面收纳柜模型透明陈列柜","a":"/assets/img/a782a061332e62.svg","p":"/assets/img/7389ef5c850a09.png","box":[[9,19,134,124],[8,18,135,125]]},"252":{"i":252,"name":"瑜伽铺巾","count":4,"type":"sport","example":"瑜伽垫布铺巾超薄便携防滑双面硅胶点折叠吸汗可机洗垫布垫专用毯","a":"/assets/img/cfe2451488906c.svg","p":"/assets/img/6b48791cd39af0.png","box":[[14,32,127,120],[13,32,131,122]]},"253":{"i":253,"name":"相册/照片书/立体照片","count":4,"type":"culture","example":"照片书定制 布面精装森友治同款 一年一本家庭日记 宝宝成长亲子","a":"/assets/img/d969004f484426.svg","p":"/assets/img/f17c134ad25db1.png","box":[[8,14,135,124],[11,17,132,125]]},"254":{"i":254,"name":"变调夹","count":4,"type":"culture","example":"Alice爱丽丝吉他变调夹电木民谣吉他专用变音夹尤克里里调音夹子","a":"/assets/img/1773b2bea82e31.svg","p":"/assets/img/32c80d921fbe59.png","box":[[20,26,126,118],[20,33,119,125]]},"255":{"i":255,"name":"枕头","count":4,"type":"home","example":"u型枕护颈枕便携飞机靠枕脖子支撑航空坐车长途睡觉旅行枕头u形枕","a":"/assets/img/3a9a799328badb.svg","p":"/assets/img/9d60ade444bf59.png","box":[[14,14,126,133],[14,14,126,133]]},"256":{"i":256,"name":"普通塑料积木","count":4,"type":"culture","example":"鲁班榫卯积木拼搭建筑师房子儿童益智力礼物亲子早教木制玩具礼物","a":"/assets/img/7246cc8e33eee3.svg","p":"/assets/img/6c685a2d2ca3f6.png","box":[[13,27,126,114],[13,27,127,114]]},"257":{"i":257,"name":"咖啡套装","count":3,"type":"food","example":"故宫文创咖啡对杯礼盒套装旅游纪念品送老外中国北京特色实用礼物","a":"/assets/img/46f938bbb827ac.svg","p":"/assets/img/6bd72e6b9c8c7f.png","box":[[14,18,136,128],[8,18,128,127]]},"258":{"i":258,"name":"游戏","count":3,"type":"culture","example":"永艺新沃克pro+人体工学椅子电竞椅电脑椅办公椅家用舒适久坐max","a":"/assets/img/b08d2b4f064847.svg","p":"/assets/img/a6855af87ec2e2.png","box":[[12,40,131,115],[11,40,132,115]]},"259":{"i":259,"name":"望远镜配件","count":3,"type":"tech","example":"天文望远镜配件增倍镜集合手机拍照夹月亮星云滤镜巴德膜旋转星图","a":"/assets/img/40f2d2ec754542.svg","p":"/assets/img/06e1a8f02eeb3a.png","box":[[22,14,120,123],[21,13,120,123]]},"260":{"i":260,"name":"拾球器","count":3,"type":"sport","example":"艾迪宝羽毛球收球神器","a":"/assets/img/cfc843171f6057.svg","p":"/assets/img/d5b5779343fc6d.png","box":[[12,9,131,128],[11,8,132,131]]},"261":{"i":261,"name":"猫隧道","count":3,"type":"home","example":"可折叠猫隧道玩具30cm大口径毛绒弹簧猫爬架趣味猫咪玩具","a":"/assets/img/4d675e04cfebdd.svg","p":"/assets/img/232f5273a3c901.png","box":[[9,38,131,120],[8,37,132,120]]},"262":{"i":262,"name":"猫抓板","count":3,"type":"home","example":"猫抓板猫窝一体实木猫屋实木猫抓柱多功能四季通用耐抓耐磨不掉屑","a":"/assets/img/9a8beb83089477.svg","p":"/assets/img/c514b762e0254b.png","box":[[20,12,121,130],[20,11,122,130]]},"263":{"i":263,"name":"手机支架/手机座","count":3,"type":"tech","example":"Ulanzi优篮子 MA38登山扣磁吸手机支架MagLock便携拍摄三脚架适用苹果iPhone18/17安卓","a":"/assets/img/ff48969f29d659.svg","p":"/assets/img/b49a4af11a273c.png","box":[[25,14,131,124],[24,13,132,125]]},"264":{"i":264,"name":"自行车水壶","count":3,"type":"sport","example":"西骑者骑行水壶保温杯山地公路自行车户外运动保冷杯不锈钢大容量","a":"/assets/img/1241a6588acaae.svg","p":"/assets/img/fadb7f742584a1.png","box":[[36,13,103,133],[40,12,107,133]]},"265":{"i":265,"name":"拍立得/一次成像/即刻成像","count":3,"type":"tech","example":"3寸拍立得相机通用mini白边相纸立拍立得照片复古胶片感即刻成像","a":"/assets/img/9972f3ae46d76a.svg","p":"/assets/img/35e1cab593b422.png","box":[[12,23,127,132],[12,23,127,132]]},"266":{"i":266,"name":"推杆练习器","count":3,"type":"sport","example":"B·C·GOLF高尔夫室内模拟球场家用推杆练习器迷你果岭地毯练习垫","a":"/assets/img/9faac9d13fc94e.svg","p":"/assets/img/215ae905daeec7.png","box":[[9,16,132,128],[8,16,133,129]]},"267":{"i":267,"name":"运动壶/旅行壶","count":3,"type":"sport","example":"优之运动水壶男大容量健身房水杯便携女学生夏天户外防摔旅行壶","a":"/assets/img/e4e7ee73f3862b.svg","p":"/assets/img/5e206261fd682f.png","box":[[37,14,117,134],[40,14,107,134]]},"268":{"i":268,"name":"高达模型专区","count":3,"type":"culture","example":"万代 RG 1/144 元祖 ver2.0 RX-78-2 高达 敢达 拼装模型 新版","a":"/assets/img/39aa34d615a1b9.svg","p":"/assets/img/7b6f80350c099c.png","box":[[22,10,121,134],[21,10,122,135]]},"269":{"i":269,"name":"鼓棒/鼓锤/鼓槌","count":3,"type":"culture","example":"TAMA日本产 TCP20 弱音鼓棒头 架子鼓爵士鼓静音练习专用","a":"/assets/img/e015175137226d.svg","p":"/assets/img/f6f2ac49aac333.png","box":[[29,15,116,127],[29,14,116,127]]},"270":{"i":270,"name":"自拍杆/架","count":3,"type":"tech","example":"旅行迷你自拍杆旅游便携手持手机落地三脚架拍照神器2025新款vlog一个人拍摄支架360度旋转防抖演唱会云台","a":"/assets/img/bf60ce4b7ec6cc.svg","p":"/assets/img/f9d424ea67ed16.png","box":[[29,12,114,135],[28,11,115,136]]},"271":{"i":271,"name":"骑行码表","count":3,"type":"sport","example":"迈金C506SE自行车码表","a":"/assets/img/b10157f3a0e360.svg","p":"/assets/img/d98848cb9af905.png","box":[[22,11,126,132],[17,9,124,134]]},"272":{"i":272,"name":"腰包","count":3,"type":"sport","example":"COMPRESSPORT跑步运动收纳大容量不晃动腰包双面Free Belt2.0","a":"/assets/img/17d00668b869cb.svg","p":"/assets/img/0d5838c5dbfb07.png","box":[[8,21,135,113],[7,21,135,114]]},"273":{"i":273,"name":"猫窝/屋/帐篷/沙发","count":3,"type":"home","example":"猫窝毛毡立式猫抓板四季通用半封闭式安全感窝三角猫屋耐磨不掉屑","a":"/assets/img/9dfc375a774e93.svg","p":"/assets/img/f47c605d9ba3d1.png","box":[[12,17,131,130],[11,17,132,130]]},"274":{"i":274,"name":"滑雪","count":3,"type":"sport","example":"SALOMON滑雪头盔头盔雪镜一体","a":"/assets/img/7b46883dbb79a0.svg","p":"/assets/img/ac706b09eb7f2a.png","box":[[15,13,131,131],[15,13,134,131]]},"275":{"i":275,"name":"自行车灯","count":3,"type":"tech","example":"洛克兄弟自行车尾灯智能刹车灯骑行装备山地车公路车夜骑感应尾灯","a":"/assets/img/bafafc636266be.svg","p":"/assets/img/49bb7bf1fafcf7.png","box":[[16,24,123,121],[15,23,124,122]]},"276":{"i":276,"name":"潮玩盲盒","count":3,"type":"culture","example":"现货正版米哈游原神茶会伙伴嘟嘟可毛绒挂件盲盒可莉周边手办玩偶","a":"/assets/img/9624ac487205ee.svg","p":"/assets/img/b2e6c89f72330a.png","box":[[10,8,131,134],[10,7,132,135]]},"277":{"i":277,"name":"宠物用品定制周边","count":3,"type":"home","example":"Good猫林宠物吧唧定制挂件 徽章纪念狗狗礼物照片钥匙扣猫咪周边","a":"/assets/img/56e6d635bd5a5a.svg","p":"/assets/img/b0d4047f522a2e.png","box":[[33,9,110,130],[33,9,110,130]]},"278":{"i":278,"name":"户外椅子凳子","count":3,"type":"sport","example":"日本直邮DOD 露营椅 高度4段可调节 黑色户外折叠椅","a":"/assets/img/593d3e4377f9b7.svg","p":"/assets/img/c15b3735415f12.png","box":[[14,21,129,132],[14,21,129,132]]},"279":{"i":279,"name":"装备袋","count":3,"type":"sport","example":"卡尔美球包大容量排球篮球训练球袋足球装备袋球类收纳袋9886019","a":"/assets/img/357b0aa8043354.svg","p":"/assets/img/dc677dd8ed67ce.png","box":[[11,7,133,133],[11,7,132,132]]},"280":{"i":280,"name":"影室灯","count":3,"type":"tech","example":"神牛led补光灯LC500/500R Air摄影冰灯便携手持棒灯充气RGB气柱LC1000外拍灯主播面光灯双","a":"/assets/img/d53848d0f6a263.svg","p":"/assets/img/eabb7a5c601976.png","box":[[33,10,109,134],[33,10,110,135]]},"281":{"i":281,"name":"CD架","count":3,"type":"culture","example":"黑胶唱片收纳展示柜黑胶柜唱片柜唱片机柜实木CD柜架子中古风柜子","a":"/assets/img/3423e2e8ae640c.svg","p":"/assets/img/a920329672aac2.png","box":[[15,12,128,128],[14,11,129,129]]},"282":{"i":282,"name":"飞盘/飞碟/竹蜻蜓类","count":3,"type":"sport","example":"飞盘儿童软可回旋镖户外运动室外飞碟趣味亲子玩具男孩安全软飞盘","a":"/assets/img/cd07d8952ab89d.svg","p":"/assets/img/1932170cacd81b.png","box":[[12,21,129,126],[13,22,131,125]]},"283":{"i":283,"name":"创意礼盒/礼品套组","count":3,"type":"home","example":"情侣恋爱周年纪念日礼物拼图定制照片diy手工意义摆件送男友女友","a":"/assets/img/d6b4c144a0d64e.svg","p":"/assets/img/8c07880d8cda5d.png","box":[[12,25,134,128],[11,25,134,128]]},"284":{"i":284,"name":"钟表","count":2,"type":"tech","example":"温湿度计智能天气电子钟表桌面时钟万年历台式透明学生用小闹钟","a":"/assets/img/c593499b2fa5c6.svg","p":"/assets/img/8881c10301a3ca.png","box":[[10,32,133,112],[10,31,133,113]]},"285":{"i":285,"name":"玩具游戏","count":2,"type":"culture","example":"小学生奖励积木盲盒奖品毕业礼物伴手礼儿童创意玩具毕业季小礼物","a":"/assets/img/11fedcd2e70cce.svg","p":"/assets/img/a980dfb882940a.png","box":[[13,20,134,131],[13,19,135,131]]},"286":{"i":286,"name":"酒类","count":2,"type":"food","example":"红酒包装礼盒 通用 现货 高档红酒盒 葡萄酒盒 单支装皮袋9色可选","a":"/assets/img/a306defb769a9a.svg","p":"/assets/img/a5f193fa94f1ad.png","box":[[26,13,118,130],[27,14,118,129]]},"287":{"i":287,"name":"运动周边","count":2,"type":"sport","example":"发光内雕3D羽毛球水晶球摆件周边创意小夜灯男生生日礼物纪念礼品","a":"/assets/img/3de7daa16b16e5.svg","p":"/assets/img/7ba3c9c3b446f9.png","box":[[22,12,121,125],[22,11,121,126]]},"288":{"i":288,"name":"登山徒步-帽子","count":2,"type":"sport","example":"伯希和165034035速干棒球帽 黑色","a":"/assets/img/6bb85458014465.svg","p":"/assets/img/5f61976068accc.png","box":[[21,26,127,115],[25,27,135,106]]},"289":{"i":289,"name":"登山徒步-运动毛巾","count":2,"type":"sport","example":"迪卡侬8542777速干浴巾 L码","a":"/assets/img/9d59e10652f02c.svg","p":"/assets/img/e2d516e9e52b69.png","box":[[11,18,130,124],[11,17,131,124]]},"290":{"i":290,"name":"画框","count":2,"type":"culture","example":"VÄXBO 韦斯伯8格拼贴相框, 13x18 厘米","a":"/assets/img/927b174c210376.svg","p":"/assets/img/78b5ef7f421d1e.png","box":[[8,15,135,126],[11,20,132,122]]},"291":{"i":291,"name":"室内园艺工具","count":2,"type":"home","example":"11.11 VATTENKRASSE 瓦特卡斯植培瓶套组","a":"/assets/img/532a72076e8df7.svg","p":"/assets/img/529cae655e797e.png","box":[[6,25,137,119],[6,25,137,119]]},"292":{"i":292,"name":"国际象棋","count":2,"type":"culture","example":"国际象棋小学生专用带磁性棋子可折叠便携式棋盘儿童比赛套装围棋","a":"/assets/img/23ddbdc4104001.svg","p":"/assets/img/4b6ba035316436.png","box":[[7,7,135,134],[12,12,131,130]]},"293":{"i":293,"name":"篮球包/篮球袋","count":2,"type":"sport","example":"KMV 篮球包训练学生男大容量书包双肩包干湿分离鞋仓运动健身背包","a":"/assets/img/2f51177b17e723.svg","p":"/assets/img/cd045cc32ccba3.png","box":[[11,7,133,133],[11,7,132,132]]},"294":{"i":294,"name":"立体拼图","count":2,"type":"culture","example":"上新故宫x艺模 大吉葫芦宫灯冰箱贴立体拼图金属拼装模型手工玩具","a":"/assets/img/185e89e5e4a436.svg","p":"/assets/img/db6636b5b09bfb.png","box":[[13,9,130,130],[13,9,130,130]]},"295":{"i":295,"name":"数码相机包","count":2,"type":"tech","example":"PGYTECH微单相机包收纳包相机内胆包OneGo蒲公英束口包单肩摄影包镜头包适用富士佳能索尼相机保护套po","a":"/assets/img/24b1e2f77e58ee.svg","p":"/assets/img/9d60cb76ed5812.png","box":[[10,18,134,122],[9,18,133,122]]},"296":{"i":296,"name":"手胶/吸汗带","count":2,"type":"sport","example":"尤尼克斯ac102c三条装","a":"/assets/img/a972d51361df73.svg","p":"/assets/img/ea543edde4e4be.png","box":[[22,22,117,126],[21,21,118,127]]},"297":{"i":297,"name":"发声玩具","count":2,"type":"home","example":"Raisingwell粤式早茶系列宠物丰容玩具藏食嗅闻垫狗发声漏食玩具","a":"/assets/img/0db0f9fb5e16c7.svg","p":"/assets/img/d4c7c90dc90dc1.png","box":[[18,19,127,135],[18,18,127,136]]},"298":{"i":298,"name":"挂饰/挂牌","count":2,"type":"home","example":"宠物皮雕定制纪念品送礼立体饰品猫狗挂牌钥匙扣纯手工真皮包挂件","a":"/assets/img/06861e12a8b8d8.svg","p":"/assets/img/dc3a2a54e37fcf.png","box":[[35,9,108,124],[34,9,109,125]]},"299":{"i":299,"name":"单肩背包","count":2,"type":"home","example":"李宁单肩包男士官方小型户外轻便胸包学生通勤旅游运动斜挎包女士","a":"/assets/img/5a0f20ebc72ea2.svg","p":"/assets/img/76466150d82d8d.png","box":[[14,13,128,122],[14,13,129,122]]},"300":{"i":300,"name":"磁吸/亚克力/钥匙扣定制","count":2,"type":"culture","example":"黄铜照片定制钥匙扣主人宠物合照刻字挂件猫狗纪念随身小礼物","a":"/assets/img/57f50dbd6b02a2.svg","p":"/assets/img/2bb243bb3cad4b.png","box":[[30,7,117,133],[30,7,117,133]]},"301":{"i":301,"name":"相片纸","count":2,"type":"tech","example":"日本直邮FUJIFILM富士拍立得相纸instax mini白边3寸40张一次成像","a":"/assets/img/e7cec20d9376b2.svg","p":"/assets/img/38c06de5bb333e.png","box":[[20,14,126,129],[20,14,126,129]]},"302":{"i":302,"name":"动漫挂件/文具","count":2,"type":"culture","example":"DARLING in the FRANXX国家队 02莓 亚克力立牌官方正版动漫周边","a":"/assets/img/b47fc14fb5eacf.svg","p":"/assets/img/15075feec68564.png","box":[[22,29,127,134],[21,29,127,135]]},"303":{"i":303,"name":"素描/速写本","count":2,"type":"culture","example":"获多福水彩纸康颂新莫朗美术生专用棉浆纸300g细纹190g中粗8k16k高白水彩颜料手绘画纸便携32k4k霍","a":"/assets/img/e38f109a9735de.svg","p":"/assets/img/0ca9505af59c6c.png","box":[[10,8,125,135],[15,12,119,133]]},"304":{"i":304,"name":"篮球包","count":2,"type":"sport","example":"篮球包训练背包定制LOGO大容量运动健身培训束口袋轻便抽绳双肩包","a":"/assets/img/31cb2742e7a819.svg","p":"/assets/img/da2eac5452dee4.png","box":[[11,7,133,133],[11,7,132,132]]},"305":{"i":305,"name":"背带钮","count":2,"type":"culture","example":"达达里奥 民谣电吉他贝斯防脱背带扣木吉他免打孔锁扣 双锁背带扣","a":"/assets/img/0de4c65b8f4ca8.svg","p":"/assets/img/f6d211ec354c75.png","box":[[18,32,127,130],[17,31,127,130]]},"306":{"i":306,"name":"创意/设计灯","count":2,"type":"home","example":"小台灯学习阅读宿舍灯卧室床头学生看书灯充电迷你便携手电筒夜灯","a":"/assets/img/ed4942ab3c4b03.svg","p":"/assets/img/67fce5929e2551.png","box":[[24,18,121,126],[24,18,122,126]]},"307":{"i":307,"name":"登山包","count":2,"type":"sport","example":"Black Diamond户外登山包大容量轻便防水双肩包男女徒步旅行背包","a":"/assets/img/38911ffc9622bf.svg","p":"/assets/img/156856d220399c.png","box":[[11,7,133,133],[11,7,132,132]]},"308":{"i":308,"name":"相机腕带","count":2,"type":"tech","example":"cam-in理光GR3/GR3X/GR4手腕带黑卡G7X3卡片机快拆编织相机手绳","a":"/assets/img/ce3da337d9cd36.svg","p":"/assets/img/84a042ad6b1c1d.png","box":[[29,9,101,127],[29,9,101,127]]},"309":{"i":309,"name":"瑜伽包","count":2,"type":"sport","example":"imbody健身包女干湿分离沙滩包防水户外收纳托特包篮球游泳运动包","a":"/assets/img/d9cdee0ed6c653.svg","p":"/assets/img/7b23c3d6cbd3fc.png","box":[[11,16,134,121],[11,17,131,117]]},"310":{"i":310,"name":"阴臀倒模","count":2,"type":"home","example":"OK二次元圆形情绪解压动漫手办模型周边正版TPE柔软猫娘原创玩具","a":"/assets/img/fb66deba3b0175.svg","p":"/assets/img/3fa6b4a671720c.png","box":[[17,25,126,120],[17,24,126,120]]},"311":{"i":311,"name":"阅读架","count":2,"type":"culture","example":"阅读支架书架木质旋转书架升降阅读看书儿童学习多功能绘本桌面读书阅读架翻书夹书固定书本神器书夹书档伸缩","a":"/assets/img/b02ec5c4807cc0.svg","p":"/assets/img/6e76d47309bce1.png","box":[[15,9,128,137],[15,9,128,137]]},"312":{"i":312,"name":"运动护腰","count":2,"type":"sport","example":"特步运动跑步腰男女士隐形放手机神器登山骑行水壶腰带马拉松徒步","a":"/assets/img/a7833d56635eed.svg","p":"/assets/img/a3231346ed1256.png","box":[[8,21,135,113],[7,21,135,114]]},"313":{"i":313,"name":"鸟玩具","count":2,"type":"home","example":"鹦鹉玩具解闷自嗨咬攀爬架爬梯虎皮牡丹玄风小鸟专用笼内装饰站杆","a":"/assets/img/f1a2d15b826ae5.svg","p":"/assets/img/b021093c61ec2f.png","box":[[16,17,127,127],[16,17,127,127]]},"314":{"i":314,"name":"幕布","count":2,"type":"tech","example":"地拉式投影幕布家用地拉幕布100寸投影仪布幕便携免打孔户外可移动地面支架8手拉升降便携式落地露营地升幕布","a":"/assets/img/4743d127d5b361.svg","p":"/assets/img/9067aa4c304928.png","box":[[10,23,133,120],[10,23,133,120]]},"315":{"i":315,"name":"打击垫","count":2,"type":"tech","example":"高尔夫打击垫 防滑加厚耐磨挥杆练习垫 家用仿真草EVA10mm草丝","a":"/assets/img/f1b617dfa265d7.svg","p":"/assets/img/d94dd80d6ffc7b.png","box":[[10,33,133,111],[10,33,133,112]]},"316":{"i":316,"name":"更多中小型健身器材","count":2,"type":"sport","example":"joinfit瑜伽砖成人舞蹈砖高密度瑜伽砖块练功泡沫方砖儿童压腿砖","a":"/assets/img/0480c8c692782b.svg","p":"/assets/img/6618cfc01b3153.png","box":[[19,14,124,128],[18,14,124,128]]},"317":{"i":317,"name":"打印机","count":2,"type":"tech","example":"佳能TS208 打印机","a":"/assets/img/e6ad54a77798da.svg","p":"/assets/img/b46b38d2238b70.png","box":[[10,15,133,128],[10,14,133,129]]},"318":{"i":318,"name":"户外帽","count":1,"type":"sport","example":"深顶大头围棒球帽女显脸小加大宽帽檐鸭舌帽子夏季防晒帽","a":"/assets/img/7a12e91a91317c.svg","p":"/assets/img/33883cf59838ee.png","box":[[21,26,127,115],[25,27,135,106]]},"319":{"i":319,"name":"登山徒步-补水","count":1,"type":"sport","example":"伯希和16504456软水壶250ml 白色","a":"/assets/img/02f2f053d705cd.svg","p":"/assets/img/24ad89531bf88a.png","box":[[33,10,110,130],[33,10,110,131]]},"320":{"i":320,"name":"其它烘焙器具","count":1,"type":"food","example":"ROCKSHEAT面团转移板榉木商用法棍欧式面包铲板移动木板烘焙工具","a":"/assets/img/77afb4175f05b8.svg","p":"/assets/img/12507b91ee5565.png","box":[[18,9,125,135],[17,7,125,136]]},"321":{"i":321,"name":"瑜伽砖","count":1,"type":"sport","example":"德国blackroll进口瑜伽泡沫砖收纳训练辅助工具健身舞蹈练功压腿","a":"/assets/img/44cfa5e738947a.svg","p":"/assets/img/8f800c4c18f508.png","box":[[11,28,133,122],[11,28,133,122]]},"322":{"i":322,"name":"帽子","count":1,"type":"home","example":"STAW世拓反光印花运动跑步帽透气速干户外百搭马拉松训练遮阳帽子","a":"/assets/img/4fa002b9ba4932.svg","p":"/assets/img/714de8791d2afa.png","box":[[16,22,133,118],[16,21,134,118]]},"323":{"i":323,"name":"国画颜料","count":1,"type":"culture","example":"国画颜料初学者中国画毛笔水墨画马蒂斯中国画颜料12色套装18色24色利矿物质国画颜料颜料瓶装工笔写意水墨画","a":"/assets/img/6c53410f6cf5ca.svg","p":"/assets/img/8564f276730760.png","box":[[6,14,137,129],[11,21,132,122]]},"324":{"i":324,"name":"男士包袋","count":1,"type":"home","example":"锐步多功能双肩包男健身包足球篮球运动训练背包大容量短途旅行包","a":"/assets/img/6a356b7dadd7af.svg","p":"/assets/img/0d76e37be9e2ad.png","box":[[17,7,126,131],[16,7,127,132]]},"325":{"i":325,"name":"蒸球器","count":1,"type":"sport","example":"Vzsei/战神羽羽毛球蒸球器","a":"/assets/img/a52a8a3b7f809c.svg","p":"/assets/img/f0ca1270519022.png","box":[[25,12,118,125],[25,12,118,126]]},"326":{"i":326,"name":"网球包","count":1,"type":"sport","example":"ODEA欧帝尔网球包尼龙双肩包轻量化板球户外运动背包休闲通勤包","a":"/assets/img/69dfbcc20e54c9.svg","p":"/assets/img/9fcf811f859fab.png","box":[[14,7,130,133],[13,10,130,131]]},"327":{"i":327,"name":"电烤箱","count":1,"type":"food","example":"奥克斯电动家用小型打蛋器打蛋机手持打奶油烘焙搅拌蛋糕大功率","a":"/assets/img/3597f9d539ea52.svg","p":"/assets/img/bc10417fed1da8.png","box":[[13,33,130,121],[14,34,129,121]]},"328":{"i":328,"name":"厨具","count":1,"type":"food","example":"日本不粘锅不锈钢辅食汤锅雪平锅","a":"/assets/img/431783146a2a05.svg","p":"/assets/img/e44e5fc3184c81.png","box":[[16,35,131,119],[17,35,130,118]]},"329":{"i":329,"name":"手办模型微缩场景道具娃屋","count":1,"type":"culture","example":"冰鹏亚克力展示盒手办模型收纳展示柜合金框架展示盒透明防尘罩子","a":"/assets/img/f98e1018c547cf.svg","p":"/assets/img/51abae2edae734.png","box":[[13,22,130,130],[13,21,130,130]]},"330":{"i":330,"name":"智能健康","count":1,"type":"tech","example":"鸿蒙智选 沃莱智能跳绳S2无绳款健身减肥运动负重绳子计数专业有氧燃脂女成人学生竞技有绳运动健康APP互联","a":"/assets/img/246c7510a5d17e.svg","p":"/assets/img/dc18fbb376fab1.png","box":[[9,19,134,134],[9,18,134,134]]},"331":{"i":331,"name":"平面拼图","count":1,"type":"culture","example":"TOI图益拼图成人版500片解闷手工玩具流光圣诞夜礼物","a":"/assets/img/ec2cc082424c68.svg","p":"/assets/img/d7dd48abb2e13c.png","box":[[8,13,135,130],[14,21,129,122]]},"332":{"i":332,"name":"烹饪","count":1,"type":"food","example":"onlycook磁吸计时器厨房做饭定时","a":"/assets/img/ea82280c5abcb1.svg","p":"/assets/img/ddcdb2ea022105.png","box":[[18,22,125,131],[18,22,125,130]]},"333":{"i":333,"name":"咖啡礼盒","count":1,"type":"food","example":"加比蓝JABLUM牙买加进口蓝山咖啡新鲜烘焙蓝山一号咖啡豆礼盒套装","a":"/assets/img/dc2a592b7f2d6e.svg","p":"/assets/img/f5d4e35686cd9a.png","box":[[16,19,127,131],[17,20,126,132]]},"334":{"i":334,"name":"手动切片器","count":1,"type":"food","example":"面包切割架三明治法棍土司面包分片器吐司切片器家用烘焙辅助工具","a":"/assets/img/862067018a36cd.svg","p":"/assets/img/ae2f49b5719a10.png","box":[[13,25,125,119],[14,26,125,118]]},"335":{"i":335,"name":"滑板包","count":1,"type":"sport","example":"XXXsnow新款滑板包陆地冲浪板包双翘路冲大鱼小鱼板包陆路冲包","a":"/assets/img/ce9eef7879c80b.svg","p":"/assets/img/0325b230264ddf.png","box":[[22,13,121,130],[24,11,119,132]]},"336":{"i":336,"name":"健身手套/助力带","count":1,"type":"sport","example":"ROTATEGEAR运动健身手套骑行瑜伽训防起茧执女炼壶铃器械防滑撸铁","a":"/assets/img/ccbb832cff77be.svg","p":"/assets/img/869795c9019258.png","box":[[21,25,121,128],[20,28,112,130]]},"337":{"i":337,"name":"地布/地席","count":1,"type":"sport","example":"按压充气u型枕连帽旅行枕头便携护颈枕带帽脖枕长途飞机睡觉神器","a":"/assets/img/f3f05cbd998246.svg","p":"/assets/img/56dbf527bf4808.png","box":[[11,11,133,123],[11,11,136,123]]},"338":{"i":338,"name":"球拍包","count":1,"type":"sport","example":"斯帝卡葫芦型乒乓球拍套","a":"/assets/img/a4ec22230a83f6.svg","p":"/assets/img/250baca0bab4b8.png","box":[[28,13,127,125],[15,12,114,126]]},"339":{"i":339,"name":"随手杯","count":1,"type":"food","example":"优之学生运动水杯男便携夏天随手杯女健身水壶大容量防摔户外杯子","a":"/assets/img/795dbd9618a571.svg","p":"/assets/img/a61ef225f25ae4.png","box":[[32,8,117,131],[27,9,110,130]]},"340":{"i":340,"name":"音乐CD/DVD","count":1,"type":"culture","example":"现货正版 霉霉专辑Taylor Swift泰勒斯威夫特Fearless LP黑胶唱片","a":"/assets/img/c796c65d22dc7c.svg","p":"/assets/img/0cae8626c022aa.png","box":[[7,14,134,129],[7,14,134,129]]},"341":{"i":341,"name":"徒步","count":1,"type":"sport","example":"优篮子MA38磁吸登山扣手机支架","a":"/assets/img/e97503bb5f1e72.svg","p":"/assets/img/b4cfabcda1d4c9.png","box":[[19,9,130,128],[17,13,136,126]]},"342":{"i":342,"name":"咖啡","count":1,"type":"food","example":"HARIO耐热玻璃冷萃壶咖啡壶","a":"/assets/img/8acc5e768862ba.svg","p":"/assets/img/002bec15f78c65.png","box":[[29,16,127,130],[17,17,114,129]]},"343":{"i":343,"name":"春节礼盒","count":1,"type":"food","example":"故宫 万福和鸣福禄贺岁套装 2027年对联春联福字红包羊年新品文创","a":"/assets/img/37a9ec3bafc536.svg","p":"/assets/img/291732499f0921.png","box":[[8,23,135,127],[9,23,134,126]]},"344":{"i":344,"name":"相框/画框","count":1,"type":"culture","example":"1000片简约拼图相框收纳70*50大尺寸防尘装饰画框挂墙500块300框","a":"/assets/img/121d9d912f6022.svg","p":"/assets/img/45b39f03ad9234.png","box":[[8,15,135,133],[11,20,132,132]]},"345":{"i":345,"name":"面镜","count":1,"type":"sport","example":"AquaPlay潜水面镜高清防雾大框游泳泳镜护鼻一体专业浮潜面罩","a":"/assets/img/d7b67260ef6a96.svg","p":"/assets/img/ed7fc669b96940.png","box":[[12,29,131,111],[12,28,131,111]]},"346":{"i":346,"name":"韩国厨美餐具","count":1,"type":"food","example":"纯钛擀面杖饺子皮擀面棍无毛刺不生锈无涂层擀面神器家用烘焙工具","a":"/assets/img/3af04c03691bbc.svg","p":"/assets/img/7634b1264b2043.png","box":[[19,16,124,127],[17,14,125,129]]},"347":{"i":347,"name":"导轨","count":1,"type":"tech","example":"电脑桌键盘托架配件托底木质托盘静音吊装二节加厚滑道键盘拖支架","a":"/assets/img/1a5972e3fe6a0c.svg","p":"/assets/img/64a4503946309d.png","box":[[9,25,134,117],[8,24,135,117]]},"348":{"i":348,"name":"自行车小帽","count":1,"type":"sport","example":"MAAP 惊喜折扣 配件专区 骑行水壶/小帽/手套/补给包","a":"/assets/img/9d01ea0ac9460e.svg","p":"/assets/img/07cdf137795153.png","box":[[21,26,127,115],[25,27,135,106]]},"349":{"i":349,"name":"画板/画架/速写板","count":1,"type":"culture","example":"榉木制画架美术生专用支架式可折叠油画架画板一体展示架可移动多功能带轮落地两用平立可伸缩调节专业级国画","a":"/assets/img/985e79f18ced9c.svg","p":"/assets/img/3d0caae873af45.png","box":[[16,9,127,137],[16,9,127,137]]},"350":{"i":350,"name":"电子书保护套","count":1,"type":"tech","example":"Kindle收纳包内胆包保护套保护壳电纸书阅读器防摔文石汉王掌阅","a":"/assets/img/4aa1d479cb9c71.svg","p":"/assets/img/6b7944e0394087.png","box":[[19,8,123,133],[18,7,124,134]]},"351":{"i":351,"name":"乒乓球拍套/包","count":1,"type":"sport","example":"银河官方正品YINHE 星空版 硬壳拍套No.8008#亮皮 长方形拍套","a":"/assets/img/46770cae258435.svg","p":"/assets/img/76e3e7575c299a.png","box":[[11,17,131,127],[11,18,130,126]]},"352":{"i":352,"name":"乒乓球拍","count":1,"type":"sport","example":"特步乒乓球拍套装初学者直拍横拍","a":"/assets/img/6a3f9d1282f351.svg","p":"/assets/img/fa9522bfc05b46.png","box":[[30,15,123,126],[19,14,114,127]]},"353":{"i":353,"name":"同学录/纪念册","count":1,"type":"culture","example":"十二星座初中同学录2026新款高颜值小学生六年级星空高中毕业纪念册活页可转动星盘不撞款蓝色烫银创意同学录","a":"/assets/img/58baefa0cee56a.svg","p":"/assets/img/e02a1f99922b23.png","box":[[10,8,125,135],[15,12,119,131]]},"354":{"i":354,"name":"套装玩具","count":1,"type":"culture","example":"猫玩具自嗨解闷猫转盘球逗猫神器逗猫棒耐咬宠物幼猫用品猫咪玩具","a":"/assets/img/9441e1171009f8.svg","p":"/assets/img/7a3292f48f9ff1.png","box":[[13,7,130,134],[13,7,130,135]]},"355":{"i":355,"name":"笔记本多功能支架/桌","count":1,"type":"tech","example":"日本SANWA人体工学肘托架手托腕托手臂托架键盘托架桌面延长板扩展板皮制海绵填充柔软舒适免打孔安装快捷","a":"/assets/img/49a8fc8e741c2b.svg","p":"/assets/img/ec1fc921af4b91.png","box":[[16,14,127,130],[16,13,127,130]]},"356":{"i":356,"name":"鸟类站杆","count":1,"type":"home","example":"高级鹦鹉玩具干果啃咬攀爬架虎皮小鸟专用笼内造景装饰站杆磨牙用","a":"/assets/img/4e271532c589b2.svg","p":"/assets/img/163141d1ba74d4.png","box":[[16,17,127,127],[16,17,127,127]]},"357":{"i":357,"name":"运动护腕","count":1,"type":"sport","example":"lp运动护腕男女吸擦汗手腕巾毛巾羽毛网篮球跑步健身关节保护套夏","a":"/assets/img/151bef4132dea1.svg","p":"/assets/img/8ceaf766ebb1ce.png","box":[[27,19,118,124],[26,19,115,124]]},"358":{"i":358,"name":"手套","count":1,"type":"home","example":"台球职业手套左手三指防滑轻薄透气耐磨男女士打桌球专用露指手套","a":"/assets/img/4a1d7449bf7709.svg","p":"/assets/img/357adee6723748.png","box":[[18,8,114,131],[17,8,115,132]]},"359":{"i":359,"name":"胶卷","count":1,"type":"tech","example":"120 135胶卷底片袋4×5 5×7全尺寸无酸底片收纳袋收藏级胶片袋","a":"/assets/img/bfb99aa1ea64be.svg","p":"/assets/img/ff3f0ec70bd9f5.png","box":[[18,16,123,133],[17,16,123,134]]},"360":{"i":360,"name":"扇子","count":1,"type":"culture","example":"故宫淘宝｜书画扇子中国风折扇男款夏季折叠便携博物院文创送老外","a":"/assets/img/ab3b3d2683ff28.svg","p":"/assets/img/95e9e051f32bf0.png","box":[[6,23,137,128],[6,22,137,129]]},"361":{"i":361,"name":"拍立得胶片","count":1,"type":"tech","example":"Polaroid宝丽来i-Type胶片双包装拍立得胶片相机相纸金属边框礼物礼品","a":"/assets/img/c46d97c0e20c6c.svg","p":"/assets/img/21a5128f037afb.png","box":[[13,24,131,122],[12,23,131,122]]},"362":{"i":362,"name":"油画棒","count":1,"type":"culture","example":"鲁本斯超软重彩油画棒软性蜡笔美术专用48色36色24色马卡龙莫兰迪色系专业画笔刮刀油性画纸绘画工具手绘套装","a":"/assets/img/cfe9d9961a5320.svg","p":"/assets/img/15a79c7832025a.png","box":[[8,21,136,126],[13,29,130,118]]},"363":{"i":363,"name":"香薰蜡烛","count":1,"type":"home","example":"香薰蜡烛芯线蜡芯diy手工蜡烛材料过蜡自制作纯棉无烟蜡烛灯捻蕊","a":"/assets/img/b3d0cfacf16cc7.svg","p":"/assets/img/f0f91ef47ff4ec.png","box":[[23,9,120,121],[23,8,120,122]]},"364":{"i":364,"name":"毛绒/玩偶/公仔/布艺类玩具","count":1,"type":"home","example":"龙猫玩偶公仔毛绒玩具宫崎骏娃娃正版可爱周边摆件日本","a":"/assets/img/cbd976574dba6e.svg","p":"/assets/img/5e47b9de27520b.png","box":[[18,10,125,131],[17,10,126,132]]},"365":{"i":365,"name":"其它","count":1,"type":"home","example":"香山厨房秤电子秤家用小型0.1g精准克重电子称烘焙工具食物秤克称","a":"/assets/img/9380a74f5b5667.svg","p":"/assets/img/fba270adb079ed.png","box":[[13,19,130,118],[13,18,130,119]]},"366":{"i":366,"name":"钥匙扣","count":1,"type":"home","example":"宠物定制纪念品送礼立体饰品猫狗挂牌钥匙扣包挂件手工真皮非皮雕","a":"/assets/img/9fe7236d7160d7.svg","p":"/assets/img/86387d7099c785.png","box":[[32,9,118,128],[32,9,118,129]]},"367":{"i":367,"name":"漫画书籍","count":1,"type":"culture","example":"现货正版 寻迹 怪物猎人 世界 设定集 MonsterHunter World 设定资料集设计稿世界观CG游","a":"/assets/img/f858be9de81cb9.svg","p":"/assets/img/3aa38a604d91de.png","box":[[17,8,125,135],[22,12,119,131]]},"368":{"i":368,"name":"功夫茶具","count":1,"type":"food","example":"哲品纯钛户外旅行功夫茶具套装便携式喝茶泡茶专用玻璃陶瓷钛茶杯","a":"/assets/img/bf380e414bca0d.svg","p":"/assets/img/fc7d695abc9f70.png","box":[[7,9,133,131],[8,10,132,130]]},"369":{"i":369,"name":"双肩包","count":1,"type":"home","example":"超轻越野跑步背包多功能男女户外徒步登山骑行背心马拉松水袋包","a":"/assets/img/c902af09dd0153.svg","p":"/assets/img/ee53643d1a0a34.png","box":[[17,7,126,131],[16,7,127,132]]},"370":{"i":370,"name":"更多篮球用品","count":1,"type":"sport","example":"斯伯丁篮球礼盒蛋糕盒礼盒","a":"/assets/img/3f53b8db25ea9f.svg","p":"/assets/img/dc6d1a79ff5086.png","box":[[15,19,128,127],[14,19,129,127]]},"371":{"i":371,"name":"搪胶潮玩","count":1,"type":"culture","example":"正版现货初音未来手办周边古典束身衣MIKU复古压泡面手办模型15cm","a":"/assets/img/78209f965cecfb.svg","p":"/assets/img/6f88ad470c05cd.png","box":[[22,13,121,134],[21,13,122,135]]},"372":{"i":372,"name":"洗漱包/化妆包","count":1,"type":"home","example":"骆驼旅行洗漱收纳包户外出差旅游套装男女便携化妆小包干湿分离","a":"/assets/img/da822b27047249.svg","p":"/assets/img/94f3ed6f9fb072.png","box":[[12,29,131,117],[12,29,131,117]]},"373":{"i":373,"name":"蜡笔","count":1,"type":"culture","example":"Marco马可雷诺阿重彩油画棒儿童学生用涂鸦美术绘画小学生套装幼儿园蜡笔画画专用可水洗学生涂鸦手绘炫彩棒","a":"/assets/img/d4d0021a93c75a.svg","p":"/assets/img/ad24e12c835002.png","box":[[8,21,136,127],[13,29,130,119]]},"374":{"i":374,"name":"普通望远镜","count":1,"type":"tech","example":"VIXEN日本进口旗舰ED防抖双筒望远镜手持日夜两用高倍高清ATERAII","a":"/assets/img/22c472ea3aaa7b.svg","p":"/assets/img/525f155097b459.png","box":[[12,12,131,127],[11,11,132,128]]},"375":{"i":375,"name":"园艺用品套装","count":1,"type":"home","example":"家用园艺工具套装种花小铲子养花松土耙子花园盆栽叉子花铲修枝剪","a":"/assets/img/977f14e518a3a2.svg","p":"/assets/img/1b637e93509bc2.png","box":[[8,11,136,129],[7,11,136,130]]},"376":{"i":376,"name":"笔记本/记事本","count":1,"type":"culture","example":"nakabayashi仲林 日本2027年手账本日程本效率手册时间轴式周计划表学习效率笔记本子 A5/B5自","a":"/assets/img/7232fe0c74bb85.svg","p":"/assets/img/18bbb3b8ab76da.png","box":[[17,8,125,135],[22,12,119,133]]},"377":{"i":377,"name":"肌理画材料套装","count":1,"type":"culture","example":"陶艺工具木质肌理棒泥滚压花纹擀泥杖星星印陶泥手工DIY多种花纹","a":"/assets/img/cb31ac1327cb55.svg","p":"/assets/img/137df2ca45f945.png","box":[[10,12,133,127],[14,17,129,122]]},"378":{"i":378,"name":"定时器/计时器/提醒器","count":1,"type":"tech","example":"得力计时器厨房可视化定时提醒器烹饪做饭专用磁吸倒计时定时器","a":"/assets/img/0b1e38d720b0cf.svg","p":"/assets/img/bb0f5c7e85a04f.png","box":[[19,10,124,130],[18,10,125,130]]},"379":{"i":379,"name":"民谣吉他弦","count":1,"type":"culture","example":"民谣吉他变调夹电/木/古典吉他配件贝斯变调变调夹专业级","a":"/assets/img/5b383480a6dc8c.svg","p":"/assets/img/b2fd918a9201c4.png","box":[[17,10,126,133],[24,15,119,128]]},"380":{"i":380,"name":"彩泥/橡皮泥","count":1,"type":"culture","example":"宅小仙陶泥粘土彩陶泥学生专用陶艺手工diy制作工具套装免烧陶泥","a":"/assets/img/03722532bde9b2.svg","p":"/assets/img/169da2660ff4c4.png","box":[[10,28,133,115],[10,27,133,116]]},"381":{"i":381,"name":"花盆","count":1,"type":"home","example":"塑料花盆专用盆阳台种菜神器种植盆栽箱蔬菜长条盆草莓多肉大小号","a":"/assets/img/9df125755cb073.svg","p":"/assets/img/19c357bfea9c04.png","box":[[22,61,121,128],[21,60,122,129]]},"382":{"i":382,"name":"水具套装","count":1,"type":"food","example":"膳魔师旅行茶具套装陶瓷涂层商务便携户外保温泡茶壶TCMU-200LC","a":"/assets/img/6c19c83e13604d.svg","p":"/assets/img/f1ef6916712767.png","box":[[13,17,133,127],[10,18,129,125]]},"383":{"i":383,"name":"伸展带/瑜伽绳","count":1,"type":"sport","example":"艾扬格纯棉瑜伽伸展带开肩拉筋拉力带下腰拉伸带瑜伽绳瑜伽辅具","a":"/assets/img/86fea25655e9ed.svg","p":"/assets/img/6d4953aa0251ae.png","box":[[15,23,125,124],[13,30,136,115]]},"384":{"i":384,"name":"无线运动耳机","count":1,"type":"tech","example":"柏林2024新款耳夹式蓝牙耳机无线气骨传导超长续航运动四基降噪","a":"/assets/img/91bef344609791.svg","p":"/assets/img/ba7a16ee673d98.png","box":[[7,18,136,80],[7,18,136,80]]},"385":{"i":385,"name":"太空杯","count":1,"type":"food","example":"hoomey大容量水杯吨桶吨男超大号运动水壶2026新款杯子健身tritan","a":"/assets/img/73b26b1285ec99.svg","p":"/assets/img/c1dbb6075ef6bd.png","box":[[18,8,134,131],[11,9,124,130]]},"386":{"i":386,"name":"丙烯颜料","count":1,"type":"culture","example":"进口丽唯特Liquitex丙烯马克笔2mm15mm单支套装肤色浅肖像粉红","a":"/assets/img/0104b903102b2d.svg","p":"/assets/img/bdb213ea74d706.png","box":[[17,15,127,122],[21,15,122,122]]},"387":{"i":387,"name":"八音盒/音乐盒","count":1,"type":"culture","example":"乐放手工木制音乐盒八音盒积木天空之城立体拼装模型情侣生日礼物","a":"/assets/img/43b1fe604e594a.svg","p":"/assets/img/ce82b295f8d433.png","box":[[16,7,127,133],[16,7,127,133]]},"388":{"i":388,"name":"智能健身镜","count":1,"type":"tech","example":"新疆包邮智能无绳跳绳健身减肥专用运动电子计数时女生专业燃脂负","a":"/assets/img/cef75d93292f25.svg","p":"/assets/img/28ede3b5ff936c.png","box":[[31,18,112,132],[31,17,112,133]]},"389":{"i":389,"name":"画架","count":1,"type":"culture","example":"欧式展示架铁艺油画架子相框架落地支架海报架照片托架婚庆迎宾架","a":"/assets/img/c03b488abb494d.svg","p":"/assets/img/1ffc19498d274b.png","box":[[16,9,127,137],[16,9,127,137]]},"390":{"i":390,"name":"多功能棋","count":1,"type":"culture","example":"儿童多功能二合一实木围棋五子棋中国象棋小学生专用成人棋盘套装","a":"/assets/img/1e64955db5c989.svg","p":"/assets/img/ed5c3b86dfce7b.png","box":[[7,7,135,134],[12,12,131,130]]},"391":{"i":391,"name":"一次成像相册","count":1,"type":"culture","example":"胶卷底片册底片收纳盒无酸底片袋胶片收纳 120和135和大画幅通用","a":"/assets/img/a5de53f5954485.svg","p":"/assets/img/a1baebdad64d6c.png","box":[[8,14,135,124],[11,17,132,125]]},"392":{"i":392,"name":"汤锅/汤桶/卤肉桶","count":1,"type":"food","example":"雪平锅奶锅泡面锅不粘锅辅食锅麦饭石平底锅汤锅小锅家用煮一人食","a":"/assets/img/7c421c354b5848.svg","p":"/assets/img/a87562abb3435f.png","box":[[16,35,131,119],[17,35,130,118]]},"393":{"i":393,"name":"光驱/刻录/DVD","count":1,"type":"tech","example":"先锋外置蓝光刻录机USB3.0电脑通用DVD.BD4k高清电影高速播放刻录","a":"/assets/img/6670ff467e8244.svg","p":"/assets/img/fb130579a0fc8b.png","box":[[16,18,127,127],[15,17,128,128]]},"394":{"i":394,"name":"跑步腰包","count":1,"type":"sport","example":"UTO悠途跑步腰包男运动高弹隐形腰带女户外越野多功能健身手机包","a":"/assets/img/5cd0d87c1ee22a.svg","p":"/assets/img/c9832325d63114.png","box":[[8,21,135,113],[7,21,135,114]]},"395":{"i":395,"name":"家用陈列柜","count":1,"type":"home","example":"手办展示柜家用防尘亚克力透明模型玩具货品陈列柜收纳柜子摆件架","a":"/assets/img/f7ceb182b02cbd.svg","p":"/assets/img/7f4bf0dc8e7e49.png","box":[[21,10,128,127],[21,10,129,127]]},"396":{"i":396,"name":"谱架/谱台","count":1,"type":"culture","example":"Hercules海克力斯钢琴吉他大小提琴乐谱架子二胡琵琶长笛曲谱支架","a":"/assets/img/78b7ae37d0ebc7.svg","p":"/assets/img/bdebf0da03c9fb.png","box":[[15,9,128,137],[14,9,129,137]]},"397":{"i":397,"name":"USB灯","count":1,"type":"tech","example":"倍思照明usb护眼台灯充电书桌灯宿舍大学生学习夹子灯迷你床头阅读灯","a":"/assets/img/5030473d3d3e7a.svg","p":"/assets/img/82dfb5da32fb36.png","box":[[25,16,118,130],[24,15,119,130]]},"398":{"i":398,"name":"垂钓望远镜","count":1,"type":"tech","example":"望远镜支架1.7米观鸟镜大三角架单筒双筒观靶天文镜观赏镜三脚架","a":"/assets/img/00656477795b83.svg","p":"/assets/img/da2fa9c9aea6b1.png","box":[[24,8,123,133],[23,7,124,134]]},"399":{"i":399,"name":"影视/明星周边","count":1,"type":"culture","example":"儒意电影万达影城ZOA饰品盲盒","a":"/assets/img/bc5f79defff4ad.svg","p":"/assets/img/838459d3dd3eaa.png","box":[[30,7,123,133],[30,7,123,133]]},"400":{"i":400,"name":"时尚腰包","count":1,"type":"home","example":"新款运动腰包跑步健身手机包男女多功能户外装备休闲小腰带包收银","a":"/assets/img/99a083fc4f92b1.svg","p":"/assets/img/b92b12f9302216.png","box":[[7,26,132,111],[7,25,133,112]]},"401":{"i":401,"name":"腰包/臂包/拎包","count":1,"type":"sport","example":"UTO悠途专业马拉松跑步腰包男款运动腰包女跑步手机袋隐形放水壶","a":"/assets/img/4bef6d8cd1ad3e.svg","p":"/assets/img/4a62dbf131d6d8.png","box":[[8,21,135,113],[7,21,135,114]]},"402":{"i":402,"name":"商用发酵设备","count":1,"type":"food","example":"商用烤箱铝烤盘长方形60*40烘焙烤盘模具披萨铝烤盘面包蛋糕托盘","a":"/assets/img/40f7b916e7eef1.svg","p":"/assets/img/0a514d8a83cce8.png","box":[[12,27,136,126],[13,28,135,125]]},"403":{"i":403,"name":"运动鼓包/旅行包","count":1,"type":"sport","example":"李宁桶包健身系列男子黑色大容量多仓储存训练运动单肩包手提包","a":"/assets/img/737fdb8d247626.svg","p":"/assets/img/d7f30a420a6a6d.png","box":[[12,16,134,121],[11,17,131,117]]},"404":{"i":404,"name":"单块效果器","count":1,"type":"culture","example":"TC ELECTRONIC UNITUNE CLIP NOIR吉他贝斯夹式调音器校音调谐器","a":"/assets/img/925a2f02be1fed.svg","p":"/assets/img/e961c39eb76127.png","box":[[15,13,121,135],[22,19,121,128]]},"405":{"i":405,"name":"电子书灯","count":1,"type":"culture","example":"创意便携led小夜灯床头灯有开关折叠读书看书阅读灯学生宿室灯","a":"/assets/img/67fa761a7cc8ab.svg","p":"/assets/img/70271e4acd4569.png","box":[[16,16,126,130],[16,16,127,130]]},"406":{"i":406,"name":"通用款女包","count":1,"type":"home","example":"bagsmart相机外出包摄影包便捷微单保护套佳能富士单反相机斜挎包","a":"/assets/img/3c6240bf4168ac.svg","p":"/assets/img/8bade58f1e78ee.png","box":[[14,13,128,122],[14,13,129,122]]},"407":{"i":407,"name":"感统训练器材/教学设备/攀爬架","count":1,"type":"sport","example":"九宫格飞盘团建道具儿童趣味投掷幼儿园亲子活动游戏运动户外飞盘","a":"/assets/img/902a70d7345b2b.svg","p":"/assets/img/f2c83c963f3b24.png","box":[[25,18,130,128],[24,17,130,129]]},"408":{"i":408,"name":"桌面收纳盒","count":1,"type":"home","example":"亚克力透明收纳盒手办模型展示柜动漫周边立牌积木防尘展柜可叠加","a":"/assets/img/043f70f4726efa.svg","p":"/assets/img/a995fadd81dcf7.png","box":[[21,10,128,127],[21,10,129,127]]},"409":{"i":409,"name":"水彩纸/本/水彩水粉颜料本","count":1,"type":"culture","example":"荷兰泰伦斯速写本TAC Sketch Book彩色硬壳创意素描本手账本140g","a":"/assets/img/7979419a936012.svg","p":"/assets/img/0977ab39479662.png","box":[[17,8,125,135],[22,12,119,132]]},"410":{"i":410,"name":"软陶泥","count":1,"type":"culture","example":"陶泥学生手工制作儿童陶艺diy泥塑黏土免烧烤陶土软陶泥工具套装","a":"/assets/img/823525e5980346.svg","p":"/assets/img/b60c5125ee1728.png","box":[[10,28,133,115],[10,27,133,116]]},"411":{"i":411,"name":"配套器具","count":1,"type":"food","example":"MHW-3BOMBER轰炸机ESP电子秤意式咖啡称豆迷你高精度专用精准称重","a":"/assets/img/b83cf9b9b53f2f.svg","p":"/assets/img/01284b9557e346.png","box":[[11,21,132,132],[12,22,131,131]]},"412":{"i":412,"name":"switch保护壳套","count":1,"type":"tech","example":"switch卡带收纳盒宝箱游戏道具","a":"/assets/img/949e1bae41edbb.svg","p":"/assets/img/3f473b9b02a0ca.png","box":[[8,21,134,118],[8,20,135,118]]},"413":{"i":413,"name":"拉杆包","count":1,"type":"home","example":"葫芦型拍乒乓球拍套球包加厚款乒乓拍包球套球袋包乒乓球拍套/包","a":"/assets/img/6c456f7987ef58.svg","p":"/assets/img/e95cf9dbc15dd1.png","box":[[33,15,120,123],[33,14,120,124]]},"414":{"i":414,"name":"外拍灯","count":1,"type":"tech","example":"LATZZ手持补光灯便携式迷你LED口袋灯手机自拍直播摄影相机拍照打光灯小型户外手持拍摄美颜豆腐灯RGB多色","a":"/assets/img/0f7a98ac407ecc.svg","p":"/assets/img/323ea78fab6c0b.png","box":[[21,15,130,125],[20,14,130,126]]},"415":{"i":415,"name":"冷汗巾","count":1,"type":"sport","example":"美国NBA官方运动汗巾毛巾浴巾勇士湖人火箭游泳篮球训练健身吸汗","a":"/assets/img/2a47bb20cc9c59.svg","p":"/assets/img/c7cb43e127b6ed.png","box":[[11,27,128,117],[13,26,127,115]]},"416":{"i":416,"name":"剧本杀剧本/道具","count":1,"type":"culture","example":"正版K的游戏全套实体k系列剧本杀4-7人盒装悬疑推理多人聚会桌游","a":"/assets/img/a51c216f31792d.svg","p":"/assets/img/f2e1813ddbbd2f.png","box":[[18,10,130,133],[23,14,130,130]]},"417":{"i":417,"name":"计数器","count":1,"type":"tech","example":"保联计数器手动机械点数器金属记数器跳绳数显计数机数客器","a":"/assets/img/a351263a47f874.svg","p":"/assets/img/2aa5003d78bebe.png","box":[[18,9,130,130],[17,9,130,130]]},"418":{"i":418,"name":"运动中长裤／短裤","count":1,"type":"sport","example":"UTO悠途二合一腰包跑步短裤男马拉松越野跑运动速干裤女可放手机","a":"/assets/img/cf68b010038a8b.svg","p":"/assets/img/922e8ec77cb152.png","box":[[13,19,130,123],[13,19,130,123]]},"419":{"i":419,"name":"骑行马甲","count":1,"type":"sport","example":"新款超轻背包马甲越野跑骑行运动健身徒步水袋包透气轻便跑步背包","a":"/assets/img/bbd86b1e9511b6.svg","p":"/assets/img/b3055b441cc7f3.png","box":[[26,16,117,129],[26,15,117,129]]},"420":{"i":420,"name":"自拍杆","count":1,"type":"tech","example":"Fotopro（富图宝）TL601 自拍杆","a":"/assets/img/91e7f5396082da.svg","p":"/assets/img/e44698968ffceb.png","box":[[36,8,126,125],[36,7,127,126]]},"421":{"i":421,"name":"自制食品","count":1,"type":"food","example":"手工黄油曲奇礼袋","a":"/assets/img/d901d87181185b.svg","p":"/assets/img/c212794968824e.png","box":[[24,9,120,131],[23,10,118,130]]},"422":{"i":422,"name":"自制食品","count":1,"type":"food","example":"水果果酱小罐","a":"/assets/img/0a0e35f4d0b8cb.svg","p":"/assets/img/d987135fa26bce.png","box":[[19,15,124,127],[20,15,123,126]]},"423":{"i":423,"name":"冲泡饮品","count":1,"type":"food","example":"手作茶包礼盒","a":"/assets/img/1ab769e9a51460.svg","p":"/assets/img/07d9d8d7d3b9a3.png","box":[[9,22,134,132],[10,22,133,131]]},"424":{"i":424,"name":"传统手作","count":1,"type":"food","example":"端午艾草香囊","a":"/assets/img/716e5725443a88.svg","p":"/assets/img/ef83fe8edcbc81.png","box":[[33,9,110,133],[33,11,109,132]]},"425":{"i":425,"name":"传统手作","count":1,"type":"food","example":"香囊布艺挂饰","a":"/assets/img/6d86359bff4728.svg","p":"/assets/img/14a54d1145b28f.png","box":[[28,9,115,133],[28,11,115,132]]},"426":{"i":426,"name":"纸品纪念","count":1,"type":"food","example":"手写信与回忆卡片盒","a":"/assets/img/2ec517c83a4c28.svg","p":"/assets/img/5455f497c37629.png","box":[[7,8,128,130],[15,9,135,129]]},"427":{"i":427,"name":"家居手作","count":1,"type":"food","example":"干花相框","a":"/assets/img/4dccdd32c55342.svg","p":"/assets/img/3f48c7a0e7df0e.png","box":[[25,12,118,131],[25,13,118,130]]},"428":{"i":428,"name":"植物手作","count":1,"type":"food","example":"桌面植物微景观","a":"/assets/img/0a3754e711c932.svg","p":"/assets/img/5e826c075084cb.png","box":[[18,15,125,131],[19,15,124,130]]},"429":{"i":429,"name":"生活手作","count":1,"type":"food","example":"免碱基底手工皂","a":"/assets/img/d856c3cd4f7129.svg","p":"/assets/img/dd049993f68cc3.png","box":[[16,10,126,120],[15,8,125,122]]},"430":{"i":430,"name":"香氛手作","count":1,"type":"food","example":"无明火香薰蜡片","a":"/assets/img/752a6011532ad0.svg","p":"/assets/img/f06e94f7cf9267.png","box":[[32,11,111,128],[32,12,111,128]]},"431":{"i":431,"name":"绘画手作","count":1,"type":"food","example":"手绘帆布袋","a":"/assets/img/682e36d8776284.svg","p":"/assets/img/07040844da6578.png","box":[[19,9,124,127],[20,10,123,126]]},"432":{"i":432,"name":"编织手作","count":1,"type":"food","example":"编织杯垫与小收纳篮","a":"/assets/img/7e818154a16b46.svg","p":"/assets/img/515bdd834ecabb.png","box":[[9,30,129,130],[10,31,127,129]]},"433":{"i":433,"name":"纪念手作","count":1,"type":"food","example":"个性化照片书","a":"/assets/img/6d211da454b194.svg","p":"/assets/img/30c583767bfebd.png","box":[[18,12,134,137],[10,13,124,136]]},"434":{"i":434,"name":"混合手作","count":1,"type":"food","example":"主题祝福礼盒","a":"/assets/img/aa363f82c23b55.svg","p":"/assets/img/d7ff9785d6caca.png","box":[[19,17,124,123],[20,18,123,122]]},"435":{"i":435,"name":"其他体验","count":0,"type":"event","example":"","a":"/assets/img/3a0e50dea12d2d.svg","p":"/assets/img/179fad9c236a42.png","box":[[10,13,130,132],[11,15,130,131]]},"436":{"i":436,"name":"livehouse","count":0,"type":"event","example":"","a":"/assets/img/dd417d72f120b6.svg","p":"/assets/img/ac13c0cd95d2d6.png","box":[[10,13,130,132],[11,15,130,131]]},"437":{"i":437,"name":"音乐会","count":0,"type":"event","example":"","a":"/assets/img/5746c343f42e78.svg","p":"/assets/img/2423e72af5b303.png","box":[[10,13,130,132],[11,15,130,131]]},"438":{"i":438,"name":"电影","count":0,"type":"event","example":"","a":"/assets/img/6c7714dee7f470.svg","p":"/assets/img/427bc6357d5ae1.png","box":[[10,13,130,132],[11,15,130,131]]},"439":{"i":439,"name":"演唱会","count":0,"type":"event","example":"","a":"/assets/img/ba4ea11dc634cf.svg","p":"/assets/img/2a6578703b94f6.png","box":[[10,13,130,132],[11,15,130,131]]},"440":{"i":440,"name":"话剧音乐剧","count":0,"type":"event","example":"","a":"/assets/img/3f6ff2168a2aee.svg","p":"/assets/img/99027e2b80bb11.png","box":[[10,13,130,132],[11,15,130,131]]},"441":{"i":441,"name":"喜剧脱口秀","count":0,"type":"event","example":"","a":"/assets/img/db0d7940d02e6c.svg","p":"/assets/img/bae0065093351e.png","box":[[10,13,130,132],[11,15,130,131]]},"442":{"i":442,"name":"舞蹈芭蕾","count":0,"type":"event","example":"","a":"/assets/img/af995655651b00.svg","p":"/assets/img/315c690e2ac8b0.png","box":[[10,13,130,132],[11,15,130,131]]},"443":{"i":443,"name":"儿童亲子","count":0,"type":"event","example":"","a":"/assets/img/43017fcac6e8e3.svg","p":"/assets/img/8572e3d7185ab5.png","box":[[10,13,130,132],[11,15,130,131]]},"444":{"i":444,"name":"沉浸式演出","count":0,"type":"event","example":"","a":"/assets/img/6af1f2288ade09.svg","p":"/assets/img/f4b826083b33ad.png","box":[[10,13,130,132],[11,15,130,131]]},"445":{"i":445,"name":"曲苑杂坛","count":0,"type":"event","example":"","a":"/assets/img/9177e081ed0edd.svg","p":"/assets/img/ed87ed65741101.png","box":[[10,13,130,132],[11,15,130,131]]},"446":{"i":446,"name":"展览","count":0,"type":"event","example":"","a":"/assets/img/e915a99cee9f0c.svg","p":"/assets/img/7978bdccd5a8ed.png","box":[[10,13,130,132],[11,15,130,131]]},"447":{"i":447,"name":"音乐节","count":0,"type":"event","example":"","a":"/assets/img/2864cfc8345bce.svg","p":"/assets/img/70e284ea01892d.png","box":[[10,13,130,132],[11,15,130,131]]},"448":{"i":448,"name":"体育电竞","count":0,"type":"event","example":"","a":"/assets/img/769cd8dba3a8ef.svg","p":"/assets/img/a7caa2d11e3c6e.png","box":[[10,13,130,132],[11,15,130,131]]},"449":{"i":449,"name":"景点乐园","count":0,"type":"event","example":"","a":"/assets/img/2e7a9b55d823f8.svg","p":"/assets/img/0ee37b4419071d.png","box":[[10,13,130,132],[11,15,130,131]]}};
// Exact catalogue category, with title corrections for ambiguous vendor tags.
// Artwork is only a visual index. Prices, product IDs and ranking never go through it.
const grIndex = (() => {
 const db=window.grInventory||{};
 const labels=new Map(Object.values(db).filter(r=>r.i<421).map(r=>[r.name,r.i]));
 const eventCodes=new Map(Object.values(db).filter(r=>r.i>=435).map(r=>[r.name,r.i]));
 const broad=new Set([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,21,23,26,27,28,29,31,55,60,67,74,75,76,89,90,98,99,112,113,118,119,123,127,128,129,130,134,135,137,142,144,150,155,159,160,163,164,170,172,179,189,203,239,258,283,285,287,330,332,365]);
 const specific=[
   [/数码相机|CCD相机|胶片相机/i,145],[/拍立得相纸|一次成像相纸/,166],[/拍立得|即拍即得/,38],
   [/颈枕|护颈枕|U型枕/i,143],[/手账|手帐/,168],[/相框|照片框/,91],[/照片书|影集|纪念册|相册/,115],
   [/书签/,80],[/钢笔/,180],[/耳罩式|头戴式.*耳机/,122],[/入耳|耳机/,31],[/蓝牙音箱|蓝牙音响|小音箱/,30],
   [/键盘/,102],[/鼠标垫/,49],[/鼠标/,22],[/掌机|游戏机/,258],[/充电宝|移动电源/,42],[/手机支架/,263],
   [/项链|锁骨链|吊坠/,2],[/香薰蜡烛|香氛蜡烛/,363],[/香水|扩香|香氛|香薰/,9],[/护肤|乳霜|水乳/,3],
   [/保温杯|保温壶/,221],[/手冲壶|细口壶/,51],[/咖啡豆/,176],[/咖啡机/,217],[/速溶咖啡|咖啡粉/,342],
   [/花茶|茶叶|绿茶|茶包/,12],[/玻璃杯/,156],[/马克杯|陶瓷杯|茶杯|主人杯/,110],[/茶具/,71],
   [/鲜花|康乃馨|玫瑰花束/,177],[/盆栽|绿植/,123],[/巧克力曲奇|曲奇|饼干|蛋糕|糕点/,5],
   [/混合坚果|每日坚果|开心果/,19],[/夜灯|台灯/,93],[/床头灯|氛围灯/,306],[/玩偶|公仔|毛绒/,62],
   [/钥匙扣/,366],[/闹钟/,117],[/毛毯|盖毯/,92],[/旅行箱|拉杆箱/,203],[/背包|双肩包/,141],
   [/电动牙刷/,44],[/风扇/,65],[/筋膜枪/,43],[/养生壶/,98],[/积木/,154],[/拼图/,124],[/八音盒|音乐盒/,209]
 ];

 // Read compound product nouns before words referring to the scent, occasion or use.
 // Specific accessory labels win over the camera, instrument or appliance they fit.
 const lensRules=[
  [/读卡器/,34],[/(?:SD|TF|存储|内存|闪存)卡(?!槽)/i,69],
  [/相片纸|照片纸|相纸|拍立得胶片/,166],[/胶卷|菲林/,359],
  [/镜头笔|清洁套装|气吹|擦镜|镜头清洁/,157],
  [/相机腕带|手腕绳/,308],[/相机(?:肩带|背带|挂绳)|摄影背带/,81],
  [/摄影包|相机包|相机内胆|镜头包|单反包|微单包/,20],
  [/补光灯|摄影灯|口袋灯|常亮灯/,133],[/闪光灯/,86],
  [/自拍杆|自拍棒/,270],[/三[脚角]架|独脚架/,25],
  [/拍立得|即拍即得|一次成像|instax/i,38],[/运动相机/,57],[/数码相机|CCD相机|胶片相机|微单相机/i,145]
 ];
 const brewRules=[
  [/电子[称秤]|咖啡[称秤]|称重器|计时[称秤]|意式秤/,64],
  [/研磨一体咖啡机|意式咖啡机|胶囊咖啡机/,217],
  [/磨豆机|研磨机|手摇磨|磨豆器/,78],
  [/手冲.{0,5}套装|手冲咖啡.{0,5}礼盒套装/,66],
  [/手冲壶|鹅颈壶|细[嘴口]壶|细嘴.{0,8}手冲/,51],
  [/分享壶|分享杯|下壶/,161],[/冷萃壶/,342],
  [/免滤纸|过滤杯|聪明杯|过滤漏斗|手冲滤网/,61],
  [/(?:滤纸|过滤纸)(?!杯)/,106],[/滤杯|滴滤杯/,61],
  [/咖啡机/,217],[/挂耳咖啡|滤挂|咖啡挂耳|手冲咖啡粉/,178],
  [/咖啡豆礼盒/,333],[/咖啡豆/,176],[/咖啡粉|速溶咖啡|即溶咖啡/,178]
 ];
 const scentRules=[
  [/毛绒|玩偶|公仔|娃娃/,62],[/睡衣|睡袍|家居服|卫衣|毛衣|睡裙/,16],
  [/眼影|彩妆|腮红/,134],[/口红|唇膏|唇釉|唇彩/,60],
  [/护肤|精华液|水乳|面霜|乳霜|面膜|防晒|洗面奶|洁面|沐浴|洗发|洗护|护手|身体[乳霜]|身体护理|护发/,3],
  [/香囊|香包|香袋|香荷包/,424],[/香薰片|香氛片|香薰蜡片|香砖|香挂/,430],
  [/小夜灯|氛围灯|香薰灯/,306],[/扩香石|香薰石|水晶石|香薰晶石|晶石香薰|晶石扩香/,118],
  [/蜡烛|烛杯|蜡杯/,363],[/精油|香薰|香氛|扩香|香水/,9]
 ];
 const titleRules=[
  [/香囊|香包|睡衣|洗护|沐浴|扩香石|香薰|香氛|香水|护肤|香砖|香挂|蜡烛|彩妆|口红|唇釉|唇膏|眼影|面霜|洗面奶|护手霜|面膜/, -1],
  [/颈枕|U型枕/i,143],[/保温饭盒|餐具套装|筷子|餐盘/,179],
  [/保温杯|保温壶|焖烧杯|保温瓶/,221],[/马克杯|陶瓷杯|玻璃马克杯/,110],
  [/玻璃杯|玻璃水杯|高脚杯/,156],[/随行杯|随手杯|吸管杯|运动水杯|水壶/,339],
  [/旅行茶具/,226],[/功夫茶具/,368],[/一壶.{0,3}杯|茶具套装|茶具礼盒/,71],
  [/茶壶|泡茶壶/,182],[/茶杯|主人杯|茶盏/,110],[/茶包|袋泡茶/,423],
  [/花茶|茶叶|绿茶|红茶|普洱|乌龙茶|龙井|白茶|铁观音/,12],
  [/坚果|核桃仁|开心果|腰果|夏威夷果|巴旦木/,19],
  [/蛋卷/,15],[/曲奇|饼干|蛋糕|糕点|月饼|凤梨酥|蛋黄酥|桃酥|奶黄酥/,5],
  [/巧克力|喜糖|糖果/,10],[/动物玩具|漏食/,210],[/零食|小吃|辣条|薯片/,23],
  [/仿真花|假花|人造花|绒线花|永生花|干花束/,105],[/花盆/,381],[/花瓶/,109],[/盆栽|绿植|多肉/,123],
  [/手办展示|手办收纳|陈列柜|展示柜/,251],[/立体拼图/,294],[/手工编织|毛线|钩针|针织材料/,89],
  [/盲盒/,276],[/积木/,154],[/拼装模型|拼装小屋|微缩景观/,148],[/拼图/,124],
  [/帆布[袋包]|环保袋|购物袋/,431],[/洗漱包|化妆包/,372],[/电脑包/,52],[/旅行箱|行李箱|拉杆箱/,203],
  [/亚克力立牌|立牌|亚克力摆件|吧唧|徽章|动漫挂件/,302],
  [/贴纸|笔记本子|日记本|记事本|笔记本套装|手账|手帐/,168],
  [/书签|书夹/,80],[/照片书|影集|纪念册|相册|相簿/,115],[/数码相框|电子相框/,40],
  [/相框|照片框|画框/,91],[/贺卡|明信片|信封/,426],[/绘本|小说|百科|书籍/,18],
  [/冰箱贴|磁吸贴|亚克力钥匙/,300],[/钥匙扣|钥匙链/,366],[/挂件|挂饰/,142],
  [/毛毯|毯子|盖毯|喜毯|绒毯/,92],[/毛巾|浴巾|方巾/,79],[/抱枕|枕头|坐垫/,255],
  [/鞋子|运动鞋|布鞋|跑鞋/,68],[/梳子|发梳|梳妆镜|镜梳/,127],[/杯垫|编织篮/,432],
  [/收纳箱|收纳盒|抽屉盒/,88],[/收纳篮|果篮|储物篮/,100],
  [/空气炸锅|烤箱/,327],[/按摩仪|按摩器|颈椎按摩/,28],[/足浴包|泡脚包/,17],
  [/手机支架|手机座/,263],[/机械键盘/,24],[/无线耳机|蓝牙耳机/,211],[/蓝牙音响|音箱|蓝牙音乐/,30],
  [/光盘|唱片|专辑/,340],[/娃娃|毛绒|玩偶/,62],[/手办|公仔/,138],
  [/戒指|手镯|手链|手串|耳环|耳钉|项链|锁骨链|吊坠/,2],
  [/夜灯|氛围灯|床头灯/,306],[/首饰盒|珠宝盒/,88],[/金银纪念|银币|金币|纪念章/,27],
  [/喜扇|折扇|团扇/,249],[/招财猫/,6],[/水晶球|水晶摆件|雪景球/,118]
 ];
 function classify(t,i){
   const general=i===undefined||broad.has(i);
   if(i===18&&!/书签|笔记本套装|挂件|手办|相册|动漫周边/.test(t))return /漫画书|漫画全集/.test(t)?367:18;
   if(general||[145,38,265].includes(i)){
     for(const [pattern,k] of lensRules)if(pattern.test(t))return k;
   }
   if(i===61&&/滤纸/.test(t)&&!/免滤纸|滤杯/.test(t))return 106;
   if([106,225].includes(i)&&/免滤纸|过滤漏斗|过滤杯/.test(t))return 61;
   if(i===78&&/研磨一体咖啡机/.test(t))return 217;
   if(i===71&&/旅行茶具|功夫茶具/.test(t))return /旅行/.test(t)?226:368;
   if(i===189&&/电子[称秤]|厨房秤|克重秤/.test(t))return 173;
   if(i===35&&/单肩|手提|长包|拍套|拍袋/.test(t))return 338;
   if(i===31&&/头戴/.test(t))return 122;
   if(!general)return;
   if(/咖啡|手冲|滴滤|磨豆|细[嘴口]壶|鹅颈/.test(t)){
     for(const [pattern,k] of brewRules)if(pattern.test(t))return k;
   }
   if(i===9||i===3||i===60||i===134||/香囊|香包|香薰|香氛|香水|扩香|蜡烛/.test(t)){
     for(const [pattern,k] of scentRules)if(pattern.test(t)){
       if(k===424&&/挂|流苏/.test(t))return 425;
       return k;
     }
   }
   for(const [pattern,k] of titleRules)if(pattern.test(t)){
     if(k!==-1)return k;
     for(const [test,n] of scentRules)if(test.test(t))return n;
   }
 }
 function pick(g){
   const t=String(g?.title||g?.name||g?.display_title||'').replace(/\s/g,''),s=String(g?.category||'').trim();
   if(g?.experience) return eventCodes.get(g.experience.event_type)||eventCodes.get(s)||435;
   if(g?.gift_type==='diy'||/^diy-\d+$/.test(g?.product_id||'')){
     const n=Number((g.product_id||g.id||'').replace('diy-',''));
     if(n>=1&&n<=14)return 420+n;
     const art=Object.values(db).find(m=>m.i>=421&&m.i<=434&&(m.example===t||m.name===s));
     return art?.i??434;
   }
   if(/^手机支架/.test(s)||/磁吸手机支架|便携手机支架/.test(t))return 263;
   if(/白酒|清香型酒|酱香型酒/.test(t)&&!/酒杯|酒具|摆件|空瓶/.test(t))return 286;
   if(/机械键盘/.test(t)&&/茶轴/.test(t))return 24;
   let i=labels.get(s);
   if(i===310)return 310;
   const corrected=classify(t,i); if(corrected!==undefined)return corrected;
   if(i===337&&/颈枕|U型枕/i.test(t))return 143;
   if(/打蛋器/.test(t)&&i===327)return 139;
   if(/国际象棋/.test(t))return 292;
   if(/变调夹/.test(t))return 254;
   if(/节拍器/.test(t))return 188;
   if(/尤克里里/.test(t)&&!/琴弦|琴包|背带/.test(t))return 199;
   if(/三脚架|三角架/.test(t)&&[145,25,73,74].includes(i))return 25;
   if(i===145&&/自拍杆/.test(t))return 270;
   if(i===35&&/单肩|手提|长包/.test(t))return 338;
   if(i===31&&/头戴/.test(t))return 122;
   if(i===71&&/主人杯|单杯/.test(t)&&!/杯组|茶壶|茶盘/.test(t))return 110;
   if(i===undefined||broad.has(i)){
     for(const [pattern,k] of specific)if(pattern.test(t))return k;
   }
   return i;
 }

 function atelier(g,i){
   const t=String(g?.title||g?.name||g?.display_title||'').replace(/\s/g,'');
   if(g?.experience)return 'wrap';
   if([14,177].includes(i)&&!/包装|混装|仿真|花瓶|积木/.test(t))return 'bouquet';
   if(i===122)return 'headset';
   if(i===2&&/珍珠.*链|链.*珍珠/.test(t))return 'pendant';
   if([21,168,171,376].includes(i))return 'journal';
   if(i===145)return 'camera';
   if(i===421||(i===5&&/曲奇|饼干/.test(t)))return 'cookies';
   if([20,295].includes(i)&&!/双肩|背包/.test(t))return 'camerabag';
   if(i===133&&/补光灯|口袋灯/.test(t))return 'light';
   if(i===51)return 'kettle';
   if(i===64)return 'scale';
   if(i===182)return 'tea';
   if(i===66||i===178&&/滤杯.*壶|套装/.test(t))return 'coffee';
   if(i===32)return 'bird';
   if(i===35)return 'bag';
   if(i===48)return 'racket';
   return i===undefined?detailArtKey(g):'wrap';
 }
 const variations={"crystal":{"name":"\u6269\u9999\u77f3","a":"/assets/img/3c1fd2071272ad.svg","p":"/assets/img/c5e1bb6be0f1f2.png","box":[[9,12,129,133],[8,13,131,133]]},"pajama":{"name":"\u7761\u8863","a":"/assets/img/7afbd1b49d88c7.svg","p":"/assets/img/755d4240663154.png","box":[[11,17,135,126],[9,18,137,125]]},"perfume":{"name":"\u9999\u6c34","a":"/assets/img/a34dc9b259d481.svg","p":"/assets/img/9adc3cfd6cc994.png","box":[[25,10,118,131],[25,8,123,135]]}};
 function variant(g,i){
   if(g?.experience||g?.gift_type==='diy')return;
   const t=String(g?.title||g?.name||g?.display_title||'').replace(/\s/g,'');
   if(i===338&&/球包|拍包/.test(t))return db[/网球/.test(t)?326:35];
   if(i===16&&/睡衣|睡袍|睡裙|家居服/.test(t))return variations.pajama;
   if(![118,9,363,430,3].includes(i))return;
   const perfume=t.search(/香水(?!型|味|玫瑰)/);
   const stone=t.search(/扩香石|香薰石|水晶石|香薰晶石|晶石香薰|晶石扩香/);
   const candle=t.search(/蜡烛|烛杯|蜡杯/);
   if(stone>=0&&(perfume<0||stone<perfume)&&(candle<0||stone<candle))return variations.crystal;
   if(perfume>=0&&(candle<0||perfume<candle)&&!/车载|汽车|香囊|护手霜|面霜|洗发|沐浴|护肤|香包|口红/.test(t))return variations.perfume;
   if(candle>=0&&stone>=0&&candle<stone)return db[363];
 }
 // The rail uses pick() for variety. Resolve ambiguous artwork separately so
 // that a change in illustration cannot reorder the user's results.
 function drawnPair(box,draw){
   const url=pixel=>"data:image/svg+xml;base64,"+btoa(
     '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="432" height="432"'+
     (pixel?' shape-rendering="crispEdges"':'')+'><g stroke="'+(pixel?'#33243e':'#493337')+
     '" stroke-width="'+(pixel?3.5:2.5)+'" stroke-linejoin="round" stroke-linecap="round">'+draw(pixel)+'</g></svg>');
   return {a:url(false),p:url(true),box:[box,box]};
 }
 const electricBlower=drawnPair([25,9,118,136],pixel=>{
   const edge=pixel?3:9;
   return '<defs><linearGradient id="metal"><stop stop-color="#34556a"/><stop offset=".28" stop-color="#7493a0"/><stop offset=".75" stop-color="#3e596d"/><stop offset="1" stop-color="#233649"/></linearGradient></defs>'+
     '<path d="M94 24l6-13m2 18 13-9m-8 16 9-2" fill="none" stroke="#328b93" stroke-width="4"/>'+
     '<g transform="rotate(23 72 71)">'+
     '<path d="M61 48l5-29h12l5 29" fill="#435c71"/>'+
     '<path d="M70 23l-3 18" stroke="#c9e4e6" stroke-width="3"/>'+
     '<rect x="52" y="45" width="40" height="19" rx="4" fill="#eca446"/>'+
     '<path d="M58 49h17" stroke="#fff3b2" stroke-width="3"/>'+
     '<rect x="45" y="55" width="54" height="76" rx="'+edge+'" fill="'+(pixel?'#455674':'url(#metal)')+'"/>'+
     '<path d="M52 61v40" stroke="#a6d9de" stroke-width="4"/>'+
     '<circle cx="73" cy="75" r="9" fill="#1e344b"/><path d="M73 69v6m-5-2a5.4 5.4 0 1 0 10 0" stroke="#7df2da" fill="none"/>'+
     '<path d="M68 93h10" stroke="#9affde" stroke-width="3"/>'+
     '<path d="M45 107h54v5H45z" fill="#f1af47"/>'+
     '<path d="M54 118v6m7-6v6m7-6v6m7-6v6m7-6v6m7-6v6" stroke-width="3"/>'+
     '</g>';
 });
 const macarons=drawnPair([23,14,121,131],pixel=>{
   const shell=(y,angle,top,base)=>'<g transform="translate(72 '+y+') rotate('+angle+')">'+
     '<rect x="-40" y="-6" width="80" height="15" rx="6" fill="#fff1c8"/>'+
     '<path d="M-42-3Q-42-19-24-19H24Q42-19 42-3Z" fill="'+top+'"/>'+
     '<path d="M-42 5H42Q42 19 24 19H-24Q-42 19-42 5Z" fill="'+base+'"/>'+
     '<path d="M-31-11l6-3h16" stroke="#fff9cf" stroke-width="3"/>'+
     '<path d="M-31-7h2m7 0h2m7 0h2m9 0h2m9 0h2m9 0h2m7 0h2" stroke="'+base+'" stroke-width="3"/></g>';
   return shell(109,0,pixel?'#fcb142':'#f3bf74','#d58144')+
     shell(72,2,pixel?'#57dfb4':'#88ddbd','#368e83')+
     shell(35,-8,pixel?'#ff7278':'#ff9e9e','#db5d66');
 });
 const shoulderBag=drawnPair([8,10,136,126],pixel=>{
   const fabric=pixel?'#087f87':'url(#cloth)', trim=pixel?'#2a3455':'#293e52';
   return '<defs><linearGradient id="cloth" x2="0.3" y2="1"><stop stop-color="#78d6c3"/><stop offset=".6" stop-color="#248e95"/><stop offset="1" stop-color="#1f6079"/></linearGradient></defs>'+
     '<path d="M17 79Q65-44 127 79L119 81Q66-25 25 82Z" fill="'+trim+'"/>'+
     '<path d="M46 32Q65 13 89 30L94 21Q66 1 40 24Z" fill="'+trim+'"/>'+
     '<path d="M50 24Q67 15 85 23" fill="none" stroke="#a3c8d0"/>'+
     '<g transform="rotate(26 103 55)"><rect x="95" y="18" width="16" height="56" rx="2" fill="#fff0be"/>'+
     '<path d="M96 28l14 5m-14 2 14 5m-14 2 14 5m-14 2 14 5" stroke="#cf7955"/>'+
     '<rect x="93" y="15" width="20" height="8" rx="2" fill="#f8b552"/></g>'+
     '<path d="M9 101Q11 56 42 54L106 58Q130 59 134 99L132 111Q130 124 118 124H23Q7 123 9 101Z" fill="'+trim+'"/>'+
     '<path d="M12 98Q16 58 42 56L104 60Q124 61 131 97L128 111Q126 118 116 118H25Q11 118 12 98Z" fill="'+fabric+'"/>'+
     '<path d="M34 62Q62 57 109 66" fill="none" stroke="#ffeeba"/>'+
     '<path d="M108 63l5 14-6 2-3-14Z" fill="#ffc34e"/>'+
     '<path d="M25 73Q20 92 23 118H34Q32 89 38 68Z M118 75Q125 92 123 116L113 119Q115 95 109 81Z" fill="'+trim+'"/>'+
     '<path d="M43 78Q76 72 104 79L108 110H39Z" fill="'+fabric+'"/>'+
     '<path d="M42 85Q74 79 105 86" fill="none"/>'+
     '<path d="M44 109l19-18h15l-20 18Zm20 0 20-18h6l-19 18Z" fill="#fff0ca" stroke="none"/>'+
     '<path d="M94 85l6 11-5 3-6-12Z" fill="#ffbe53"/>';
 });
 function nounArt(g){
   if(!g||g.experience||g.gift_type==="diy"||/^diy-/.test(g.product_id||""))return;
   const title=String(g.title||g.name||g.display_title||"").replace(/\s/g,"");
   if(/单肩|斜挎/.test(title)&&/羽毛球包|网球包|羽球包|球拍包/.test(title)&&!/双肩/.test(title))
     return {i:"shoulder-bag",tile:shoulderBag};
   if(/电动(?:除尘)?气吹/.test(title))return {i:"electric-blower",tile:electricBlower};
   if(/书架|书立|书柜|书挡/.test(title)&&!/积木|拼装|小屋|手办|模型|书架音[响箱]/.test(title)){
     if(/文件架|文件框|文件栏/.test(title))return db[220];
     if(/阅读架|阅读支架|读书架|看书架|临帖架/.test(title))return db[311];
     return db[87];
   }
   if(/模具|烤盘|饼干盒|蛋卷棒|卷发|香薰|玩偶|手机壳/.test(title))return;
   if(/马卡龙/.test(title)&&/甜点|蛋糕|夹心|饼干|烘焙|零食|糕点|甜品/.test(title+g.category))
     return {i:"macarons",tile:macarons};
   if(/蛋卷/.test(title))return db[15];
   if(/曲奇/.test(title))return db[5];
   if(/松露.{0,12}巧克力/.test(title))return db[10];
 }
 function plate(g,mode){
   const noun=nounArt(g);
   if(noun)return {i:noun.i,tile:noun.tile||noun,key:noun.i===5&&mode!=="pixel"?"cookies":"wrap"};
   const i=pick(g),tile=variant(g,i)||db[i];
   const key=mode==='pixel'?'wrap':atelier(g,i);
   return {i,tile,key};
 }
 function small(g,mode,alone){
   const {tile,key}=plate(g,mode);
   if(key!=='wrap')return detailMiniature(g,alone,key);
   if(!tile)return '';
   const url=mode==='pixel'?tile.p:tile.a;
   return `<svg xmlns="http://www.w3.org/2000/svg" class="gr-mini gr-drawn" viewBox="0 0 100 100" aria-hidden="true"><image href="${url}" width="100" height="100"/></svg>`;
 }
 function art(g){
   const mode=skin(),{tile,key,i}=plate(g,mode);
   if(key==='wrap'&&tile){
     const k=mode==='pixel'?1:0,[left,top,right,bottom]=tile.box[k];
     const foot=(144-bottom)/1.44, width=(right-left)/1.44, height=(bottom-top)/1.44;
     const factor=Math.min(1.22,88/Math.max(width,height,55));
     const style=`--size:${Math.round(68*factor)};--max:${Math.round(64*factor)};--shadow:${Math.min(85,width*.81).toFixed(2)}%;--foot:${foot.toFixed(2)}%;--dx:${(50-(left+right)/2.88).toFixed(2)}%`;
     return `<span class="gr-object" data-gr-id="${escapeHtml(g.product_id||'')}" data-prop="drawn" data-illustration="${i}" aria-hidden="true" style="${style}"><span class="gr-ink"><img alt="" draggable="false" src="${k?tile.p:tile.a}"></span></span>`;
   }
   const fallback=key==='wrap'?giftIcon(g,'atelier'):'';
   return `<span class="gr-object" data-gr-id="${escapeHtml(g.product_id||'')}" data-prop="${key}" aria-hidden="true"><span class="gr-ink">${fallback}</span></span>`;
 }
 function refresh(){
   const cards=new Map((state.result?.candidates||[]).map(c=>[c.product_id,c]));
   document.querySelectorAll('[data-gr-id]').forEach(node=>{
     const card=cards.get(node.dataset.grId);
     if(card)node.outerHTML=art(card);
   });
 }
 return {pick,small,art,refresh};
})();


function skin() { return document.documentElement.dataset.skin; }
function applySkin(value) {
  clearCounterEffects();
  document.documentElement.dataset.skin = value === "atelier" ? "atelier" : "pixel";
  for (const b of $$("[data-skin-choice]")) b.setAttribute("aria-pressed", b.dataset.skinChoice === skin());
  paintCounter();
  paintPaper();
  if (assistantDialog.open) syncChatContext();
  const mode = state.activeView === "diyView" ? "diy" : "purchased";
  const selected = lookupGift(mode,state.selected[mode]);
  if (selected) $("#pickedArt").innerHTML = giftIcon(selected,skin());
  for (const article of $$("[data-card-id]")) {
    const item = lookupGift(article.dataset.cardType, article.dataset.cardId);
    if (item) article.querySelector(".gift-art").innerHTML = giftIcon(item, skin());
  }
}
prepareCounter();
applySkin(skin());
for (const b of $$("[data-skin-choice]")) b.onclick = () => {
  applySkin(b.dataset.skinChoice);
  grIndex.refresh();
  try { localStorage.setItem("giftRight.skin", skin()); } catch { /* 隐私浏览允许仅本次切换 */ }
  const url = new URL(location.href);
  if (url.hash.startsWith("#skin=") && /^https?:$/.test(url.protocol)) {
    url.hash = "skin=" + skin();
    history.replaceState(history.state, "", url);
  } else if (url.searchParams.has("skin") && /^https?:$/.test(url.protocol)) {
    url.searchParams.set("skin",skin());
    history.replaceState(history.state, "", url);
  }
};
window.addEventListener("hashchange", () => {
  const m = /^#skin=(atelier|pixel)$/.exec(location.hash);
  if (m && m[1] !== skin()) { applySkin(m[1]); grIndex.refresh(); }
});

let inquiry = null, priorGift=null;
function lookupGift(type, id) {
  return state.result?.candidates.find(item => item.gift_type === type && item.product_id === id);
}
function discuss(item) {
  if(item&&inquiry&&inquiry.stamp===state.resultStamp&&inquiry.product_id!==item.product_id)priorGift=inquiry;
  inquiry = item ? {product_id:item.product_id, gift_type:item.gift_type, stamp:state.resultStamp} : null;
}
function currentInquiry() {
  if (!inquiry || inquiry.stamp !== state.resultStamp || inquiry.gift_type + "View" !== state.lastGiftView) return null;
  return lookupGift(inquiry.gift_type, inquiry.product_id) || inquiry;
}
function askAbout(item, draft = "") {
  if (!item) return;
  discuss(item);
  openAssistant(draft);
}

function syncChatContext() {
  const context = buildChatContext();
  const gift = context.inquiry_gift;
  const selected = context.selected_gift || context.selected_diy;
  // 点浮窗外的选项、切换清单或异步移除商品时也会经过这里。
  // 只撤回未编辑的预填，用户主动写下的话留在原处。
  activeAssistantTopic = chatTopic(gift);
  if (assistantPrefill && assistantPrefillTopic !== activeAssistantTopic) {
    const input = $("#chatInput");
    if (input.value === assistantPrefill) input.value = "";
    releaseAssistantPrefill();
  }
  const missing = !gift && currentInquiry();
  const parts = [context.occasion_custom || context.occasion, context.recipient_relation,
    context.budget && "预算 " + context.budget].filter(Boolean);
  if (selected && !gift?.is_selected) parts.push("已选 · " + (giftCatalogName(selected)||selected.title));
  const summary = $("#chatContextSummary");
  summary.textContent = parts.join("　");
  summary.title = parts.join(" · ");
  $("#chatContextPill").hidden = !parts.length;
  $("#chatPreferences").textContent = assistantPreferencesText(context);
  $("#chatGift").hidden = !gift;
  if (gift) {
    $("#chatGiftName").textContent = giftCatalogName(gift) || gift.title || gift.display_title;
    const productName=$("#chatGiftName"), topicPanel=$("#chatGift");
    productName.title=gift.title || productName.textContent;
    productName.setAttribute("aria-live","polite");
    if(topicPanel.dataset.topic!==gift.product_id){
      topicPanel.dataset.topic=gift.product_id;
      topicPanel.removeAttribute("data-changed");
      if(assistantDialog.open && !reduceMotion.matches){
        requestAnimationFrame(()=>topicPanel.setAttribute("data-changed",""));
      }
    }
    $("#chatGiftIcon").innerHTML = giftIcon(gift,skin());
    $("#chatGiftCost").textContent = (gift.gift_type === "diy" ? "材料费 " : "") + visibleGiftPrice(gift);
    $("#chatGiftButton").textContent = gift.is_selected ? "确认打包" : selected ? "改选这份" : "选这份";
  }
  if (missing) assistantNotice("刚才那件不在清单里了。点另一件就能接着聊。");
  const topics = gift ? [
    ["写张贺卡", "letter"], context.compared_gifts?.length>=2 ? ["比一比", "这两件礼物怎么选？"] : ["合适吗？", "送这份合适吗？"], ["在预算内吗", "在我的预算内吗？"],
    gift.gift_type === "diy" ? ["材料与步骤","需要什么材料？"] : ["了解细节", "有什么特点？"],
  ] : !Object.keys(context).length ? [
    ["开始挑礼物 →", "start"], ["生日送手表有讲究吗？", "生日送手表有讲究吗？"],
    ["送给咖啡爱好者", "适合手冲咖啡爱好者的礼物有哪些？"], ["曲奇礼袋怎么包装？", "手工黄油曲奇礼袋怎么包装？"],
  ] : [
    ["继续挑选 →", "resume"], ["我的条件", "我填写的条件是什么？"],
    ["包装与搭配", "这次送礼的包装和搭配有什么建议？"], ["礼物预算怎么定？", "这次送礼预算怎么定比较合适？"],
  ];
  $$("#chatPromptChips .prompt-chip").forEach((chip,i) => {
    if (!topics[i]) return;
    const [label,value] = topics[i];
    chip.textContent = label;
    if (i === 0) chip.dataset.action = value;
    else chip.dataset.prompt = value;
  });
  const welcome = $("#chatWelcome");
  if (welcome && $("#chatMessages").childElementCount === 1) {
    welcome.textContent = gift ? (gift.is_selected ? "选好这份了。写张卡片，还是直接打包？"
      : "拿不准这份合不合适？说说对方平时的习惯，我帮你把关。")
      : missing ? "点一下清单里的礼物，我帮你看看。"
      : parts.length ? "你可以边选边问。哪一点最拿不准？" : "嗨，今天想给谁挑礼物？\n要是拿不准，直接说说对方平时喜欢什么就好。";
  }
}

$("#chatGiftButton").onclick = () => {
  const gift = buildChatContext().inquiry_gift;
  if (!gift) return syncChatContext();
  if (gift.is_selected) {
    assistantDialog.close();
    openLetterDialogForGift(lookupGift(gift.gift_type, gift.product_id), true);
  } else {
    selectGift(gift.gift_type, gift.product_id);
  }
};
document.addEventListener("click", event => {
  const row = event.target.closest("[data-card-id]");
  if (!row || event.target.closest("a,details,summary,[data-select-card],[data-letter-card]")) return;
  if (event.target.closest(".folio-image, [data-inquire]") && window.terraceFocus) return window.terraceFocus(row.dataset.cardType,row.dataset.cardId,true);
  if (!event.target.closest("button") && !window.getSelection().isCollapsed) return;
  askAbout(lookupGift(row.dataset.cardType,row.dataset.cardId));
});

function scrollToWizard() {
  window.scrollTo({top: 0, behavior: "instant"});
  $(".wizard-step.active .wizard-question")?.focus({preventScroll: true});
}

function selectedAllergens() {
  if (!$("#allergyPreference")?.checked) return [];
  return [...new Set([
    ...$$("#allergenOptions input:checked").map((input) => input.value),
    $("#allergenCustom")?.value || "",
  ].flatMap((value) => value.split(/[、，,；;\n]+/)).map((value) => value.trim()).filter(Boolean))];
}

function ownedItems() {
  const names = $("#ownedItems").value.split(/[、，,；;\n]+/).map(s =>
    s.trim().replace(/^(?:已经有了?|已有|买过)\s*/, "").trim());
  return [...new Set(names.filter(Boolean))];
}

function collectPayload() {
  const allergens = selectedAllergens();
  return {
    occasion: state.occasion.value,
    occasion_label: state.occasion.label,
    occasion_custom: $("#occasionCustom").value.trim(),
    recipient_relation: state.relation.value,
    relation_label: state.relation.label,
    relation_custom: $("#relationCustom").value.trim(),
    // 收礼人偏向（male / female / 空=不指定）。空字符串表示用户没选，
    // 后端与 Dify 提示词都按「不指定」处理，不做任何性别推断。
    recipient_gender: state.recipientGender.value || "",
    budget_min: $("#budgetMin").disabled || !$("#budgetMin").value ? null : Number($("#budgetMin").value),
    budget_max: $("#budgetMax").value === "" ? null : Number($("#budgetMax").value),
    hard_preferences: $$("#preferenceChoices input[value]:checked").map((input) => input.value),
    soft_preferences: [$("#giftMood").value].filter(Boolean),
    avoid_custom: [$("#avoidCustom").value.trim(), ...ownedItems().map(name => "已有" + name), ...allergens].filter(Boolean).join("、"),
    allergens_to_avoid: allergens,
    local_customs: Boolean($("#localCustomsToggle")?.checked),
    free_text: $("#freeText").value.trim(),
    recipient_region: $("#recipientRegion").value.trim(),
    user_region: $("#userRegion").value.trim(),
    gift_mode: state.giftModes.length === 2 ? "all" : state.giftModes[0],
    accepts_food_diy: $("#acceptFoodDiy").checked,
    accepts_fragrance_diy: $("#acceptFragranceDiy").checked,
  };
}

// 结果区状态条（loading / error 共用一处），替代原来的 window.alert。
// 同时写表单页的 #formStatus —— 提交时用户正停在表单页，结果区还是隐藏的，
// 只在结果区显示 loading 等于没显示。
// mode: null 隐藏 | "loading" | "error"
function setResultStatus(mode, html) {
  ["formStatus", "purchasedStatus", "diyStatus"].forEach((id) => {
    const node = $(`#${id}`);
    if (!node) return;
    const detail=node.closest(".terrace");
    if(detail)detail.before(node);
    node.className = "result-status" + (mode ? ` is-${mode}` : " hidden");
    node.innerHTML = mode ? html : "";
  });
}

// 「AI 精选」的唯一判定：后端明确标了 is_llm_copy，且确有模型文案。
// 以前用 `is_llm_copy !== false` 当默认真，后端一旦漏标或模板补空，
// 规则卡就会混进精选区并顶着「由模型根据你的场景挑出」的说明。
function isAiCard(card) {
  return (card.is_llm_copy === true || (state.result?.flow_sample===true && card.copy_source==="sample")) && hasCardReason(card);
}

function hasCardReason(card) {
  return [card.why_this, card.meaning].some(value => typeof value === "string" && value.trim());
}

// 时间窗口由本地接口计算。前端额外拒绝被明确标记为不可用的场次。
function isCurrentOption(card) {
  const event = card.experience;
  if (!event) return true;
  return !event.historical && !event.directory_only
    && !["expired", "ended", "finished", "cancelled"].includes(event.event_status)
    && !["sold_out", "unavailable", "ended"].includes(event.ticket_status);
}

function priceFor(card) {
  return card.experience?.price_note || (card.gift_type === "diy" && card.cost)
    || card.price_band || card.price || "价格待确认";
}


// 引用价优先沿用接口展示区间，不用报价时间、库存或来源文案拼价格。
function visibleGiftPrice(card) {
  const event = card.experience;
  const raw = [card.gift_type === "diy" ? card.cost : null, card.price_band, card.price, card.price_snapshot]
    .find(v => (typeof v === "number" || typeof v === "string") && String(v).trim() !== "");
  const band = String(raw ?? "").trim();
  // 当前场次的数值常嵌在说明句里。只取明确金额，尤其保留「起」的含义。
  const ticket = String(event?.price_note || "").match(/(起价|展示价|票价|售价)\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元(起)?/);
  if (ticket && Number(ticket[2]) > 0) return "约 ¥" + Number(ticket[2]) + (ticket[1] === "起价" || ticket[3] ? " 起" : "");
  if (/^(?:免费|免票)$/.test(band)) return band;
  const match = band.replace(/[,，](?=\d{3}(?:\D|$))/g,"").match(/^(?:约|估计|大约|参考价|材料费|票价)?\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d+)?)\s*元?(?:\s*[-–—~～至到]\s*[¥￥]?\s*(\d+(?:\.\d+)?)\s*元?)?\s*(起)?$/);
  if(!match) return "暂无价格";
  const lo = Number(match[1]), hi = Number(match[2] ?? match[1]);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return "暂无价格";
  if (hi === 0) return card.gift_type === "diy" ? "¥0" : "暂无价格";
  return "约 ¥" + lo + (hi > lo ? "–" + hi : "") + (match[3] ? " 起" : "");
}

// 过滤模型文案或备忘中附带的目录说明，不改写商品对象；保留尺码、过敏等实际提醒。
function giftDisplayCopy(value) {
  const text = String(value ?? "").trim()
    .replace(/\[[^\]\n]*\]\(https?:\/\/[^\s)]*\)|(?:https?:\/\/|www\.)[^\s，。；、）]+/gi,"")
    .replace(/少量可核验商品/g,"几件小礼物")
    .replace(/(?:购买|下单)前(?:请)?(?=核对|确认|检查)/g,"")
    .replace(/页面有\s*(?=\d)/g,"有 ")
    .replace(/购买类礼物应核对规格、价格、库存和配送，/g,"");
  const metadata = /(?:报价日期|价格日期|更新时间|更新日期|采集时间|采集日期|采集于|检索于|最后更新|最近更新|价格更新|待更新|待复核|自行复核|待核价|价格快照|历史报价|报价过期|价格过期|待核实价格|价格待核实|核对现价|现价与库存|商品页|商品详情页|商品链接|购买链接|报价目录|价格索引|到手价|价格仅供参考|库存|余票|价格以.*为准|优惠条件|以购买时为准|^\s*(?:[-*•]\s*)?(?:出处|来源|链接|商品来源|报价来源|价格来源|原链接|更新于|报价时间|上次更新)[:：\s]|20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*(?:记录|检索|采集|更新|报价))/;
  return text.split(/(?<=[。；;！\n])/).filter(line=>!metadata.test(line))
    .join("").replace(/^[。；;，、\s]+|[；;，、\s]+$/g,"");
}

function priceEvidence(card) {
  if (!card || card.gift_type==="diy" || card.experience) return "";
  const kind=({item:"详情页",detail:"详情页",index:"索引页",directory:"目录页",historical:"历史页",history:"历史页"})[card.source_kind];
  // catalog_core.evidence() distinguishes a recorded quote from an index lookup.
  const note=String(card.price_note||"");
  const raw=String(card.price_date||card.observed_date||card.observed_at||"").match(/^\d{4}-\d{2}-\d{2}/)?.[0]
    || note.match(/^(\d{4}-\d{2}-\d{2})\s*记录/)?.[1];
  const lookup=String(card.retrieved_at||"").match(/^\d{4}-\d{2}-\d{2}/)?.[0]
    || note.match(/^(\d{4}-\d{2}-\d{2})\s*检索/)?.[1];
  const source=giftDisplayCopy(card.source_label||card.source_title||"").slice(0,30);
  const terms=[source,kind,raw?"记录于 "+raw:lookup?"检索于 "+lookup+"，报价日期未知":"报价日期未知",
    ...["可能有优惠条件","本次未确认页面报价","待复核"].filter(s=>note.includes(s))].filter(Boolean);
  return "历史参考 · "+terms.join(" · ")+"。请核实当前价格和库存。";
}
function _grBigrams(s) {
  const clean = String(s || "").replace(/[^\u4e00-\u9fa5]/g, "");
  const out = new Set();
  for (let i = 0; i < clean.length - 1; i++) out.add(clean.slice(i, i + 2));
  return out;
}
const _GR_STOP_BG = new Set(["对方","确认","买前","记得","看看","如果","的是","的人","还是","是否","已经","容易","影响","避免","问题","提前","一下","东西","适合","朋友","送礼","礼盒","比较","没有","可以","不要"]);
function _grOverlaps(a, b, minHits = 3, minRatio = 0.35) {
  const ba = _grBigrams(a), bb = _grBigrams(b);
  let totalB = 0, hits = 0;
  for (const g of bb) {
    if (_GR_STOP_BG.has(g)) continue;
    totalB++;
    if (ba.has(g)) hits++;
  }
  return totalB > 0 && hits >= minHits && hits / totalB >= minRatio;
}
function _dedupCheckClauses(reason, text) {
  if (!reason || !text || text.includes(" · ")) return text;
  const parts = String(text).split(/[，,]+/).map(s => s.trim()).filter(Boolean);
  const kept = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (_grOverlaps(reason, part, 2, 0.34) || _grOverlaps(reason, part, 3, 0.22)) continue;
    // 若前面有分句被去重，去掉句首悬空的连接词（如「并确认…」「且…」）
    const cleaned = kept.length === 0 ? part.replace(/^(?:并|且|以及|同时|另外|再(?=[确问核看留]))\s*/, "") : part;
    if (cleaned) kept.push(cleaned);
  }
  return kept.join("，");
}
function cardFacts(card) {
  const curatorReason = (typeof card.catalog_reason === "string" && card.catalog_reason.trim()) ? card.catalog_reason : "";
  const aiReason = (isAiCard(card) && [card.why_this, card.meaning].find(text => typeof text === "string" && text.trim())) || "";
  const reason = curatorReason || aiReason || card.description || (card.gift_type === "diy" && card.why_this) || "";
  const itemText = [card.title, card.display_title, card.category].filter(Boolean).join(" ");
  const hasHandkerchief = /手帕|手绢/.test(itemText);
  const reminders = [
    grIndex.pick(card)===263 ? "确认手机型号、手机壳兼容性和支架承重" :
    card.check_note==="核对相机型号、接口或承重要求" && grIndex.pick(card)===145
      ? "看一下相机型号、充电接口和存储卡规格" : card.check_note,
    card.watch_out,
    ...(card.taboo_notes || []).map(note => {
      if(card.product_id==="diy-008" && note.keyword==="尺寸/尺码" && /可穿戴/.test(note.note||""))
        return "先量好桌面能放多大的容器";
      if(/化妆品|口红|彩妆/.test(note.keyword||"")&&/睡衣|家居服|睡裙/.test(card.title||"")&&!/化妆品|口红|彩妆/.test(card.title||""))return "";
      if(note.keyword==="鞋" && /不应直接(?:硬)?拦截/.test(note.note||"")){
        if(!/鞋款|鞋子|球鞋|跑鞋|运动鞋|皮鞋/.test([card.category,card.title].join(" ")))return "";
        return "送鞋前，先确认尺码和对方家里的习惯";
      }
      let txt = String(note.note || "");
      let kw = String(note.keyword || "");
      // 非手帕类商品（如香水/口红/饰品）不提示“手帕与分别拭泪联想”
      if (/手帕/.test(kw) && !hasHandkerchief && /分别拭泪/.test(txt)) {
        txt = txt.replace(/^[^；;]*分别拭泪[^；;]*[；;]\s*/, "");
        kw = kw.replace(/手帕\//g, "").replace(/\/手帕/g, "");
      }
      return [kw, txt].filter(Boolean).join(" · ");
    }),
    ...(card.soft_warnings || []),
  ].filter(Boolean);
  const rawItems = [...new Set(reminders.map(text => giftDisplayCopy(text).replace(/[。；]+$/, "")).filter(Boolean))];
  // 去掉与推荐理由高度重复的提醒，以及互相重复的冗余提醒，每张卡最多保留 2 条高信息量提醒
  const checkItems = [];
  for (const rawIt of rawItems) {
    const it = _dedupCheckClauses(reason, rawIt);
    if (!it) continue;
    if (reason && _grOverlaps(reason, it, 3, 0.35)) continue;
    if (checkItems.some(prev => _grOverlaps(prev, it, 3, 0.4))) continue;
    checkItems.push(it);
    if (checkItems.length >= 2) break;
  }
  const check = checkItems.join("；");
  const displayReason=grIndex.pick(card)===263 && /收纳|机身|内胆|背包/.test(reason) ? "可以固定手机拍摄，也方便和朋友一起自拍。" : reason;
  return { reason: giftDisplayCopy(displayReason) || (!isAiCard(card) && detailArtKey(card)==="racket" ? "对方正想换拍，又知道惯用的重量和握把尺寸时，可以考虑这支。" : ""), check, checkItems, price: visibleGiftPrice(card) };
}

// 离线礼物小图鉴。仅用标题和分类选择插图，未改动原始资料或价格。
const giftIllustrations = (() => {
  const art = Object.create(null), label=Object.create(null);
  const K='#503C33', D='#796151', U='#B7906D', A='#F2D4A0', W='#FFF9EB', F='#FFFDF9', R='#C96852', T='#F4AE8D', J='#F0C55F', H='#C78742', M='#8CB099', G='#467966', B='#A6CAD1', I='#537993', N='#3E5156', L='#DDD3C5', E='#87969A', Y='#C8D4B4', V='#B499AC', Z='#995147';
  const p=(d,c='none',s=K,w=1.5)=>'<path d="'+d+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+w+'"/>',
    r=(x,y,w,h,c=W,a=2,s=K,b=1.5)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+a+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+b+'"/>',
    e=(x,y,w,h,c=W,s=K,b=1.5)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+w+'" ry="'+h+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+b+'"/>',
    o=(x,y,d,c,s=K,b=1.5)=>e(x,y,d,d,c,s,b),
    l=(d,c=K,w=1.5)=>p(d,'none',c,w),f=(d,c)=>p(d,c,'none'),
    g=(a,b)=>'<g transform="'+a+'">'+b+'</g>',t=(a,x,y,b)=>g('rotate('+a+' '+x+' '+y+')',b),
    h=(x,y,a,c=R)=>g('translate('+x+' '+y+') scale('+a+')',f('M0 4C-15 -4 -3 -9 0 -4C3 -9 15 -4 0 4',c)),
    many=(a,fn)=>a.map(fn).join(''),
    add=(id,name,body)=>{art[id]=body;label[id]=name};


add('jewel','首饰',t(-12,24,24,
    o(24,28,14,J)+o(24,28,10,'#fff8e7')+l('M13 31q2 7 11 9',W)+l('M33 22q6 9-5 15',H)+
    p('M11 12l6-7h14l6 7-13 10Z',B)+f('M12 12h11l1 9Z',F)+f('M24 21l5-9h7Z',I)+
    l('M12 12h24M17 5l2 7 5 9 5-9 2-7M19 12l5-7 5 7',N,1.1))+l('M40 7v6M37 10h6',H));
  add('perfume','香水',
    r(16,5,16,7,B,2)+f('M27 6h4v5h-7Z',E)+l('M19 7v3',F,2)+r(19,12,10,7,J,1)+
    p('M9 26Q9 16 24 16T39 26V37Q39 42 34 42H14Q9 42 9 37Z',T)+
    f('M10 25Q19 9 37 22Q19 18 12 34L10 36Z',W)+f('M37 23Q38 24 38 32V37Q38 41 33 41H13Q35 38 37 23',R)+
    r(15,24,18,12,W,1)+h(24,31,.65,R)+l('M20 13h4',F,1));
  add('candle','香氛蜡烛',
    p('M25 4C25 10 15 11 19 18C23 24 33 18 29 12Q27 8 25 4Z',J)+f('M24 20Q19 18 25 11Q30 17 24 20',W)+
    p('M10 22V38C10 44 38 44 38 38V22Z',M)+f('M32 24V40L37 38V23Z',G)+e(24,22,14,4,W)+
    l('M24 22v-5M10 38Q24 42 38 38',K,1.2)+l('M13 27v9',Y,2)+r(17,28,14,8,W,1)+
    l('M20 32h8',H,1.7)+l('M13 9l2 3M36 9l-2 3M9 16h3M36 16h3',H));
  add('beauty','护肤',
    r(12,6,10,7,J,1)+l('M15 8v3',W,2)+r(8,13,18,28,B,4)+
    f('M22 14Q25 14 25 18V37Q25 40 22 40H11Q21 39 22 35Z',I)+l('M11 18v17',F,2)+
    r(10,21,13,10,W,1,D,1)+l('M13 25h6M13 28h4',U,1.2)+
    r(21,28,21,14,T,4)+f('M22 38Q37 43 39 31H41V38Q41 41 38 41H24Z',R)+
    r(21,25,21,6,A)+l('M24 27h11M25 34h5',W,1.8));
  add('makeup','彩妆',
    o(27,18,14,T)+o(27,18,11,B)+f('M18 14Q20 8 29 8L18 22Z',F)+l('M26 23l7-9',F,2)+
    e(27,34,15,9,R)+e(27,31,15,8,A)+e(27,31,11,5,T)+l('M21 29h6',W,1.3)+
    p('M7 23V11Q8 8 14 14V23Z',R)+l('M9 14v5',T)+r(6,21,10,8,J,1)+r(5,27,12,14,N,1)+l('M8 30v8',E,2));
  add('massager','按摩',
    t(-10,25,24,p('M21 20H32L29 39Q29 42 24 42Q20 42 20 39Z',G)+
    l('M23 27l-1 11',M,2)+r(10,12,11,8,E,1)+e(10,16,6,8,N)+l('M7 14l1-2',E,2)+
    r(16,7,25,17,M,6)+l('M19 13Q19 10 24 10H34',Y,2)+o(33,16,5,G)+o(33,16,2,W,'none')+l('M23 15v3M26 15v3',G,1.5)+l('M21 36h8',N)));
  add('tooth','电动牙刷',
    p('M22 20H42L39 37Q39 40 32 40Q25 40 25 37Z',B)+e(32,20,10,3,W)+f('M35 24L34 39L38 37L41 22Z',I)+l('M26 25l1 8',F,2)+
    t(9,15,24,r(13,4,5,22,W,2)+r(17,5,6,9,M,1)+l('M19 8h3M19 11h3',G,1)+
    r(10,19,11,24,W,4)+f('M18 20Q20 20 20 23V39L18 42H14L18 39Z',L)+r(13,24,5,7,M,2)+l('M11 38h9',G)));
  add('baby','母婴',t(19,24,24,
    p('M16 15Q16 11 21 9V6C21 2 27 2 27 6V9Q32 11 32 15Z',T)+
    r(13,16,22,27,W,6)+f('M14 27Q18 24 26 27T34 27V36Q34 42 28 42H20Q14 42 14 36Z',A)+
    f('M31 19Q34 21 34 27V36Q34 42 28 42H21Q30 41 30 36Z',U)+l('M17 24v12',F,2)+l('M27 23h5M29 27h3M27 31h5M29 35h3',D,1.3)+
    h(22,33,.5,R)+r(12,13,24,6,M)+l('M15 15h9',Y)));
  add('flower','花束',
    p('M9 16L23 32L38 13L28 40L21 43Z',W)+
    p('M22 30Q3 26 5 13Q16 15 22 30M26 25Q26 8 42 9Q40 21 26 25',M)+
    l('M23 32L9 17M23 32L38 13M23 32L22 10',G,1.5)+
    many([[18,12,R,T],[29,13,T,R],[13,21,J,H],[24,21,T,R],[35,20,R,T]],([x,y,c,d])=>
      g('translate('+x+' '+y+')',p('M0-5Q6-8 6-1Q8 5 2 6Q-5 9-6 2Q-9-4 0-5Z',c,K,1.2)+o(0,0,3,d,K,1)+l('M-4-2l2-1',W)))+
    p('M10 24L24 31L38 24L26 35L22 35Z',W)+p('M24 33L15 31L16 37L23 35L32 38L33 32Z',R)+o(24,34,2,J));
  add('plant','绿植',
    p('M23 26Q9 26 6 14Q19 13 23 26M21 19Q13 11 18 5Q26 9 23 20M24 21Q23 6 37 6Q39 18 24 21',M)+
    p('M25 27Q27 15 42 17Q37 28 25 27',Y)+l('M23 31L23 18L19 10M23 21L33 11M23 25L12 17M23 27L36 20',G)+
    p('M11 28H37L33 41Q24 44 15 41Z',T)+f('M12 30H36L32 41L26 42L30 33H14Z',R)+
    r(9,26,30,5,T)+l('M12 28h12M17 35l1 4',W,1.7));
  add('vase','花瓶',
    p('M16 7Q24 22 11 26Q6 36 17 42H31Q42 36 37 26Q24 22 32 7Z',W)+
    f('M28 8L31 8Q24 22 36 26Q41 34 31 41L24 41Q35 34 30 27Q23 21 28 8',B)+
    e(24,7,9,3,M)+l('M19 16h10M12 26Q23 30 36 26M12 37Q23 40 36 37',I,2)+
    p('M24 29L30 33L24 37L18 33Z',B,I,1.2)+o(24,33,1.5,I,'none'));
  add('pillow','枕头',t(-14,24,24,
    p('M7 18Q0 8 12 11Q24 8 36 11Q48 8 41 18Q44 24 41 30Q48 40 36 37Q24 40 12 37Q0 40 7 30Q4 24 7 18Z',W)+
    f('M38 15Q45 23 40 31L42 37L36 36Q23 40 11 35Q35 36 38 15',B)+l('M7 12l4 4M41 12l-4 4M7 36l4-4M41 36l-4-4',U,1.2)+
    h(24,26,1.3,T)+l('M18 21l2-1',W,1.7)));
  add('textile','纺织品',
    r(5,29,38,12,M,5)+r(8,19,34,11,W,5)+r(5,8,37,12,T,5)+
    f('M6 15H41Q41 19 36 19H10Q6 19 6 15',R)+f('M6 37H42Q42 40 38 40H10Q6 40 6 37',G)+
    l('M11 14H41M14 25H41M11 35H42',D,1.2)+l('M11 11h11M13 32h10',W,1.6)+
    r(26,9,7,31,A,1,D,1.2)+l('M28 10v27',W,1.5));
  add('lamp','台灯',
    p('M15 38L11 23L28 10L31 14L17 25L20 38Z',M)+o(14,24,4,G)+o(14,24,1.5,A,'none')+
    p('M8 41Q9 35 18 35T29 41Z',G)+l('M15 38h7',M,2)+
    t(28,32,18,o(32,24,5,J)+r(28,4,8,9,G)+p('M20 24L24 13Q32 6 40 13L44 24Z',M)+
    f('M36 12Q39 14 39 15L42 23H36Q39 18 36 12',G)+l('M26 14l-3 7',W,1.8)+l('M20 24H44',K,2)));
  add('chair','家居',
    r(11,33,5,10,U,1)+r(32,33,5,10,U,1)+r(9,6,30,27,M,9)+
    l('M13 16Q13 9 20 9H27',Y,2)+o(20,16,1,G,G)+o(28,16,1,G,G)+
    r(7,28,34,10,G,4)+r(10,24,28,9,Y,4)+r(4,19,9,17,M,4)+r(35,19,9,17,M,4)+
    l('M7 24v6M38 24v6',Y,1.8));
  add('decor','摆件',
    o(24,20,16,B)+f('M24 5A15 15 0 0 1 24 35Q34 23 24 5',I)+l('M12 18Q13 10 20 9',W,2.5)+
    p('M9 26Q14 22 21 27Q31 22 39 26Q24 45 9 26Z',W)+
    p('M24 11L21 17H15L20 22L19 28L24 25L30 28L28 22L33 17H27Z',J)+
    p('M13 33H35L39 41H9Z',U)+r(17,35,14,4,A,1,D,1));

  add('fan','风扇',r(21,30,6,10,M)+r(12,38,24,5,G)+o(24,20,16,Y)+o(24,20,13,W)+
    many([0,120,240],a=>t(a,24,20,p('M24 20Q14 12 24 9Q34 8 24 20',B,I,1.4)))+o(24,20,4,M)+l('M16 40h6',Y));
  add('basket','收纳篮',p('M10 27Q9-12 38 17L38 27H34Q35-3 14 16V27Z',U)+
    p('M5 20H43L38 40H10Z',A)+f('M35 21H42L37 39H10V36H32Z',U)+l('M9 28H40M10 34H39M14 21L17 40M21 21L22 40M28 21L27 40M35 21L32 40',H)+r(4,18,40,6,U)+l('M7 20h24',W));
  add('box','收纳盒',p('M6 19L29 13L42 19V35L17 42L6 35Z',M)+p('M6 19L17 25V42L6 35Z',G)+
    p('M5 14L29 7L43 14V20L17 27L5 20Z',U)+p('M5 14L29 7L43 14L17 21Z',A)+l('M17 21V27')+
    p('M24 29L36 26V32L24 35Z',W)+l('M27 31L33 29',U));
  add('kitchen','厨具',r(3,21,42,5,U)+p('M8 19H40V32Q40 39 33 39H15Q8 39 8 32Z',R)+
    f('M9 23H33V33Q33 36 15 38L11 36L9 32Z',T)+l('M13 26v6',W,2)+r(19,7,10,8,U)+p('M6 19Q24 4 42 19V21H6Z',W)+l('M15 17l7-2',A,2));
  add('pen','文具',t(-13,18,21,r(14,8,6,24,R,0)+p('M14 8L17 3L20 8Z',A))+
    t(16,27,20,r(23,5,7,26,B,1)+l('M24 9h6M24 12h3M24 15h6',I))+
    t(26,33,24,r(30,8,5,24,J,1))+p('M9 20H39L36 41H12Z',M)+f('M30 21H38L35 40H14L29 37Z',G)+
    r(16,25,13,9,W,1)+l('M20 29H25',H)+l('M13 23l1 7',Y));
  add('books','书籍',
    many([[5,30,G],[9,19,R],[5,8,B]],([x,y,c])=>g('translate('+x+' '+y+')',r(0,0,34,11,c,3)+r(6,2,28,7,W,1,D,1.2)+l('M9 5h20',A,1.2)+l('M3 3v4',W)))+
    p('M21 13H27V26L24 23L21 26Z',J));
  add('bookmark','书签',t(16,23,24,r(11,9,21,32,A,2)+r(14,12,15,26,W,1,U,1)+
    p('M22 17Q18 9 22 4Q31 4 33 13L37 17',R)+o(22,16,2,K)+l('M18 35L24 22',G)+
    p('M22 28Q28 21 27 28L21 31M21 30Q13 25 18 23Z',M,G,1.1)+p('M33 15L37 13L42 22L35 24Z',T)));
  add('brush','绘画',p('M22 6C5 5 0 27 10 36Q15 42 21 40Q26 39 24 35C19 26 37 37 40 24Q44 9 22 6Z',A)+
    many([[13,17,R],[22,13,J],[31,17,M],[12,27,I]],([x,y,c])=>o(x,y,3.5,c,D,1))+
    t(38,32,25,r(30,5,4,28,G)+r(29,26,6,7,L)+p('M29 33Q26 39 32 44Q39 38 35 33Z',R)));
  add('notebook','手账',t(-10,24,24,r(9,6,30,36,G,3)+r(10,9,29,30,W,2)+r(9,5,29,32,M,2)+
    l('M16 6v30',G,1.4)+r(20,11,13,9,W,1)+l('M23 15h7',U)+many([10,17,24,31],y=>r(6,y,7,3,A,1,K,1.1))+p('M25 37H31V44L28 42L25 44Z',T)));
  add('letter','信笺',p('M4 18L24 5L44 18V40H4Z',A)+r(10,11,28,23,W)+l('M15 16H30M15 20H33M15 24H27',U)+p('M4 18L24 30L44 18V40H4Z',W)+p('M4 40L24 26L44 40Z',A)+o(24,29,6,R)+h(24,30,.5,W));
  add('yarn','编织',p('M10 7L13 5L32 30L29 33ZM28 26L39 4L42 6L31 29Z',A)+o(11,6,3,G)+o(40,5,3,G)+
    o(22,26,16,T)+l('M9 17Q28 20 35 34M7 21Q22 23 31 38M6 26Q22 28 27 41M10 36Q11 32 14 28M14 39L19 30M19 42L23 34M18 19L25 11M23 21L31 13M28 25L35 17M31 28L37 22',Z,1.3)+l('M30 40Q37 43 44 39',R,2.5));
  add('toy','毛绒公仔',o(13,12,6,U)+o(35,12,6,U)+e(24,32,13,10,U)+e(24,33,7,8,A)+
    e(24,18,14,12,A)+o(18,17,1.6,K)+o(30,17,1.6,K)+e(24,23,6,4,W,'none')+e(24,21,2,1,K)+l('M24 22v2l2 1M24 24l-2 1',K,1.2)+
    p('M24 31L17 28V35L24 33L31 35V28Z',R)+o(12,36,6,U)+o(36,36,6,U)+o(12,36,3,A,'none')+o(36,36,3,A,'none'));
  add('model','拼装模型',r(30,7,6,14,A,1)+p('M9 21L24 8L39 21V41H9Z',W)+f('M10 26L24 13L38 26V21L24 10L10 21Z',A)+
    p('M4 22L24 5L44 22L40 25L24 12L8 25Z',R)+o(24,20,3,B)+r(14,27,9,14,U,1)+r(27,27,8,8,B,1)+l('M31 28V34M28 31H34',W));
  add('puzzle','拼图',t(-10,24,24,p('M8 11H19C14 1 33 1 28 11H39V21C29 16 29 35 39 30V41H28C33 31 14 31 19 41H8V30C-2 35-2 16 8 21Z',M)+
    l('M11 13H21M10 32V38H15',Y,2)+p('M8 11H19C14 1 33 1 28 11H39V21C29 16 29 35 39 30V41H28C33 31 14 31 19 41H8V30C-2 35-2 16 8 21Z')));
  add('pet','宠物用品',p('M9 35Q9 31 15 26Q24 13 33 26C49 41 31 43 26 39Q24 38 20 40Q9 43 9 35Z',T)+
    many([[9,19,-23],[18,12,-11],[30,12,11],[39,19,23]],([x,y,a])=>t(a,x,y,e(x,y,4,6,U)+l('M'+(x-1)+' '+(y-3)+'v2',W)))+h(24,32,.95,W));
  add('medal','纪念章',p('M7 5H18L26 20L21 28ZM41 5H30L22 20L27 28Z',R)+l('M12 7L19 19M36 7L29 19',T,2)+o(24,29,14,J)+o(24,29,11,A,H)+p('M24 20L27 26L33 27L28 31L29 37L24 34L19 37L20 31L15 27L21 26Z',J)+l('M14 25l3-4',W,1.7));



  // 球类与户外
  add('bird','羽毛球',t(36,24,24,p('M17 34L10 9Q10 5 14 6L18 8Q20 3 24 7Q28 3 30 8Q37 3 38 9L31 34Z',W)+f('M30 8L36 8L30 32L26 32Z',L)+l('M18 8L21 31M24 7V31M30 8L27 31M13 19Q24 21 35 19',D,1.2)+l('M15 25Q24 27 33 25',G,2)+p('M17 31Q24 33 31 31L31 36A7 7 0 0 1 17 36Z',A)+f('M18 34H27Q26 42 21 41Q18 40 18 34',W)+p('M16 30Q24 32 32 30L31 34Q24 36 17 34Z',G)));
  add('racket','球拍',t(38,24,24,l('M24 23V41',K,4)+l('M24 23V41',W,1.5)+r(22,32,4,11,G,1)+e(24,15,10,13,R)+e(24,15,7.5,10,W)+l('M21 6V24M24 5V25M27 6V24M17 10H31M17 15H31M17 20H31',U,1)+l('M23 37H25M23 40H25',J,1))+o(34,34,5,Y)+l('M30 32Q36 34 36 38',W));
  add('steam','蒸球器',p('M7 20H30L28 38Q28 43 18 43Q9 43 9 38Z',M)+f('M23 22L29 21L27 39L23 41',G)+e(18.5,20,11.5,4,W)+e(18.5,20,7,2,D)+l('M12 13C8 9 17 8 13 4M19 12C14 7 23 7 20 3M25 14C22 10 29 9 26 5',I,1.6)+r(12,30,11,5,W,2)+o(15,32.5,1,R,'none')+g('translate(21 16) scale(.56)',art.bird));
  add('kitbag','球包',p('M5 32Q3 17 12 15L32 13Q40 13 43 27L44 36Q32 42 6 38Z',G)+r(5,17,36,20,M,6)+p('M28 17Q34 17 38 24L39 36L29 37Z',G)+l('M13 32V15Q16 4 27 10L32 17M11 32V15Q12 9 16 8',D,2.5)+r(13,23,16,11,W,2)+l('M14 26H28M25 26V28M32 22Q37 27 35 33')+l('M8 31L9 24',Y,2)+r(18,29,6,3,R,.5,'none'));
  add('spool','球线与握带',t(-26,24,24,e(22,31,15,9,D)+p('M7 30V16H37V31C36 42 8 42 7 30Z',M)+f('M10 22L15 25V37L10 35Z',Y)+f('M28 24L36 18V32L28 37Z',G)+e(22,16,15,9,W)+e(22,16,9,5,D)+p('M8 25Q16 34 34 27Q37 25 42 25L43 34Q38 34 34 36Q17 43 8 34Z',T)+l('M11 29L12 34M17 31L18 36M23 32L24 37M29 31L30 36M35 29L36 34',Z,1.2)));
  add('shirt','服饰',p('M17 6Q24 11 31 6L38 9L44 19L37 24L34 20L35 41H13L14 20L11 24L4 19L10 9Z',B)+f('M34 11L38 10L43 19L37 23L34 18L34 40H27Q32 35 31 25Z',I)+p('M17 6Q24 10 31 6Q30 13 24 14Q18 13 17 6Z',W)+l('M8 16L13 20M35 20L41 16M15 37H33',W,2)+l('M16 10L12 12',F,2)+h(28,20,.46,R));
  add('shoe','运动鞋',p('M6 21L8 14L13 18L19 16L21 11Q24 11 27 18L34 26Q43 27 43 33L42 37H6Q3 33 6 21Z',W)+p('M6 21L17 24L24 31H5Z',G)+p('M11 24L16 29L29 23L26 20L17 25Z',M)+p('M5 31Q28 34 43 31L43 36Q37 39 6 37Z',A)+l('M18 17L24 14M21 20L27 17M24 23L30 20M27 26L32 23M14 34H24')+f('M32 30L36 27L41 29Z',T));
  add('socks','运动袜',t(12,24,24,p('M19 6H34V28Q34 33 29 36L16 43Q7 43 7 36Q7 33 11 31L19 26Z',M)+p('M25 26Q27 32 32 33Q35 29 34 26ZM12 31Q16 34 16 43Q2 43 10 32Z',A)+r(18,6,17,8,W,1)+l('M19 10H34',R,2)+l('M22 16V24',Y,2)));
  add('basketball','篮球',o(24,24,18,'#DB8858')+f('M13 37Q35 38 38 14Q46 28 32 39Q21 45 13 37',R)+l('M13 10L35 38M10 35L38 13M6 21Q23 23 26 7M22 41Q24 24 42 26')+l('M10 19L12 15',A,2));
  add('ball','网球',o(24,24,17,Y)+f('M10 33Q32 39 38 16Q43 27 35 36Q21 46 10 33',M)+l('M8 20Q14 33 20 23Q27 11 39 20M11 34Q28 24 33 38',W,2.6)+l('M14 15L19 12',F,2));
  add('soccer','足球',o(24,24,18,W)+f('M14 37Q33 39 39 16Q44 27 35 37Q27 44 14 37',L)+p('M17 22L23 17L30 21L28 29H20ZM14 10L23 7L29 8L24 12L18 12ZM6 24L9 18L12 24L10 30L7 29ZM17 40L20 35L26 35L29 41L23 42ZM38 13L41 20L40 27L35 22Z',N)+l('M23 11V17M30 22H36M19 29L15 36L10 29M12 24L17 22M27 29L34 35L39 25M35 35L28 38M17 10L10 19'));
  add('yoga','运动垫',t(-25,24,24,p('M11 10H36V29Q36 36 42 40H18Q11 38 11 31Z',M)+l('M15 24Q15 35 21 37M33 26Q33 33 37 37',Y)+r(7,9,30,13,V,6)+e(36,15.5,5,6.5,T)+l('M36 19C32 18 33 12 36 12Q39 12 38 16Q36 18 36 15M12 12H27',W,1.5)+r(16,8,5,15,G,1)));
  add('fitness','健身器材',t(-28,24,24,r(6,21,36,6,L,2)+r(10,10,6,28,I,2)+r(31,10,6,28,I,2)+r(5,15,5,18,B,2)+r(37,15,5,18,B,2)+l('M12 13V24M33 13V24M18 23H29',W,1.5)));
  add('cap','运动帽',p('M6 28Q6 9 22 9Q36 9 38 25L37 31Q20 36 6 28Z',M)+p('M18 31Q15 15 22 9Q28 8 33 15Q37 19 38 25Q32 25 18 31Z',G)+p('M16 32Q26 26 38 25L44 30Q41 35 32 36Z',A)+o(20,9,2,J)+h(28,20,.56,W)+l('M9 24Q9 17 15 14',Y,2));
  add('tent','露营',p('M3 38L20 9L32 13L45 38Z',M)+p('M3 38L20 9L36 38Z',A)+p('M11 38L20 21L28 38Z',N)+f('M20 22V37H15Z',I)+l('M16 4L37 41M24 4L2 41M31 13L45 39',D)+f('M24 5L35 8L24 12Z',R)+l('M24 5V13'));
  add('cycle','骑行',o(12,31,9,W)+o(36,31,9,W)+l('M12 31L17 17L23 31H12M23 31L32 17H17M36 31L31 12H36M14 12H20M17 13V17',G,2.5)+o(23,31,3,A)+l('M23 31L25 36H28')+l('M5 31Q5 28 9 26M29 31Q29 29 32 26',B,2));
  add('swim','游泳',l('M5 20C5 4 43 4 43 20',I,4)+p('M4 19Q10 15 19 19Q24 21 29 19Q40 16 44 19L42 30Q31 40 27 27L21 27Q16 40 6 30Z',A)+p('M8 21Q13 18 19 23Q18 31 11 30Q7 29 8 21ZM29 23Q35 18 40 21Q41 31 34 30Q29 30 29 23Z',B)+l('M11 26L15 23M33 26L37 23',W,2)+l('M8 39Q12 35 16 39Q20 43 24 39Q28 35 32 39Q36 43 40 39',G,2));
  add('hike','徒步',p('M3 37L16 15L21 22L29 8L45 37Z',I)+p('M21 22L29 8L36 21L31 17L29 21L26 17Z',W)+p('M5 37L16 17L27 37Z',M)+l('M16 18L14 23L18 24L16 27M27 37H44')+p('M5 36L11 24L17 36Z',G)+l('M11 34V42',D,3)+o(16,9,4,J));


  // 相机与影像、数码
  const lens=(x,y)=>o(x,y,8,N)+o(x,y,5,I)+o(x,y,3,N,'none')+o(x-2,y-2,1.5,W,'none');
  add('camera','相机',r(6,10,7,4,R,1)+p('M5 14H16L19 8H30L33 14H42V38H5Z',L)+r(5,19,37,15,G,1)+l('M8 16H15M20 11H28',W,2)+r(35,15,4,2,J,0,'none')+o(24,26,11,W)+lens(24,26));
  add('bag','摄影包',r(16,6,16,13,N,4)+r(19,9,10,5,W,1,'none')+r(6,14,36,26,G,5)+r(8,22,32,15,M,3)+p('M5 17Q6 12 10 12H38Q44 12 43 21L41 26Q24 30 7 26Z',A)+r(12,21,5,12,U,1)+r(31,21,5,12,U,1)+r(11,26,7,4,J,1)+r(30,26,7,4,J,1)+r(20,17,8,5,W,1)+l('M10 15H29',W,1.5));
  add('tripod','三脚架',l('M24 18V42M24 18L8 41M24 18L40 41',K,5)+l('M24 18V41M24 18L9 40M24 18L39 40',E,2.5)+l('M11 31L16 34M21 31H27M32 34L37 31M25 14L41 16',K,2)+r(18,7,12,13,N,2)+r(14,5,20,6,M,1)+r(36,14,8,5,U,1)+o(24,15,2,J));
  add('blower','镜头清洁',t(36,24,24,p('M21 23L23 3L26 3L27 23Z',N)+r(19,16,10,6,R,2)+p('M18 22Q24 18 30 22C42 42 25 47 16 40Q10 33 18 22Z',I)+f('M16 34Q28 42 31 27Q35 41 24 42Q18 42 16 34',N)+l('M17 32Q17 25 21 24',B,2.5)));
  add('strap','背带',p('M6 31C0 5 38 2 41 15Q46 30 22 35L19 30Q39 24 35 17C31 11 9 16 12 30Z',U)+l('M9 26Q8 17 19 14M31 12Q40 14 38 21',A,1.5)+t(-17,11,32,r(6,27,10,9,G,1)+o(11,40,3,W))+t(59,24,33,r(19,28,10,9,G,1)+o(24,41,3,W)));
  add('card','存储配件',t(12,23,24,p('M10 5H31L38 13V42H10Z',N)+r(13,17,22,21,W,1)+r(13,17,22,7,R,1)+many([14,18,22,26],x=>r(x,8,2,6,J,0,'none'))+l('M16 29H30M16 33H23',E,2)));
  add('scope','望远镜',l('M23 24L12 42M23 24L25 43M23 24L37 40',D,3)+t(-23,24,18,r(5,15,16,7,N,1)+r(12,11,26,14,I,2)+r(31,9,9,18,M,2)+r(10,12,4,12,J,1)+l('M16 14H28',B,2))+o(23,25,4,A));
  add('print','照片打印',r(12,4,24,23,W,1)+l('M15 8H31',B)+r(5,13,38,21,M,4)+r(7,22,34,10,G,1)+l('M10 16H34',Y,2)+o(35,18,1.5,J,'none')+p('M12 26H36L39 42H9Z',W)+p('M15 28H33L34 37H14Z',B)+f('M15 36L20 30L24 34L28 31L33 36Z',G));
  add('flash','摄影灯',t(-15,22,22,r(17,23,14,16,N,2)+r(20,39,8,4,E,1)+r(10,5,28,21,I,3)+r(13,8,22,12,W,2)+l('M16 10H32M16 14H32M16 18H32',A,1.4)+o(23,31,2,R)+l('M30 35V29',B)));
  add('frame','相框',r(5,9,38,30,U,1)+r(8,12,32,24,W,1)+r(11,15,26,18,B,0,'none')+o(31,20,3,J,'none')+f('M11 29L18 21L27 32L32 27L37 31V33H11Z',M)+f('M11 33L24 25L36 33Z',G)+l('M8 11H39',A,1.4));
  add('album','相册',t(-9,24,24,r(9,5,30,38,U,2)+r(9,5,30,34,M,2)+r(16,10,18,18,W,1)+r(18,12,14,12,B,0,'none')+o(28,15,2,J,'none')+f('M18 22L22 17L27 22L30 19L32 22V24H18Z',G)+l('M14 33H30M12 41H37',W,1.5)+l('M7 10H12M7 17H12M7 24H12M7 31H12',D,3)));
  add('tablet','阅读与绘图',t(8,24,24,r(9,4,30,40,N,3)+r(12,7,24,30,W,1)+o(24,40,1.5,E,'none')+r(15,10,18,6,M,1,'none')+l('M16 20H32M16 24H31M16 28H32M16 32H24',D)));
  add('power','电源与充电',t(-18,24,24,r(11,6,25,37,G,4)+r(11,5,25,35,M,4)+r(16,7,8,3,N,1)+p('M25 13L16 26H22L20 34L31 21H25Z',J)+l('M28 9H31M14 14V27',W,1.5)));
  add('mouse','鼠标',t(28,24,24,r(11,5,26,38,N,13)+r(11,4,25,36,W,12)+f('M21 39Q34 32 32 11Q37 15 35 28Q34 39 21 39',L)+l('M12 21H35M24 5V20')+r(22,10,4,8,G,2)+l('M16 18Q16 12 19 10',B,2)));
  add('keyboard','键盘',t(-9,24,24,r(3,12,42,25,D,3)+r(3,11,42,23,M,3)+many([14,19,24],y=>many([6,12,18,24,30,36],x=>r(x,y,5,4,(x===6&&y===14)?T:W,.7,D,.9)))+r(13,29,20,3,W,1,D,1)));
  add('watch','腕表',r(16,3,16,42,G,4)+r(18,4,8,40,M,1,'none')+r(10,11,28,26,U,7)+r(12,12,24,24,N,6)+r(38,18,3,7,E,1)+o(24,24,9,G)+l('M24 17V24L29 27',W,2)+o(24,24,1.3,J,'none'));
  add('glasses','眼镜',l('M4 20L14 11H19M44 20L34 11H29',D,2.7)+o(13,25,9,B)+o(35,25,9,B)+l('M21 23Q24 19 27 23M4 21H2M44 21H46',K,2.3)+l('M9 25L13 20M14 27L17 23M31 25L35 20M36 27L39 23',W,2));
  add('sound','音响',r(8,6,32,36,D,4)+r(10,7,28,32,U,3)+r(13,10,22,6,W,1)+o(17,13,1,G)+l('M21 13H32',D)+o(24,27,9,N)+o(24,27,6,E)+o(24,27,3,N)+l('M21 23Q25 20 28 24',L,1.4));
  add('ear','耳机',l('M7 28V21A17 16 0 0 1 41 21V28',K,5)+l('M7 28V21A17 16 0 0 1 41 21V28',U,2.5)+p('M9 14C11 1 37 1 39 14L35 16Q24 2 13 16Z',G)+e(9,30,5,8,M)+e(39,30,5,8,M)+r(11,20,7,20,N,3)+r(30,20,7,20,N,3)+l('M13 23V34M32 23V34',E));
  add('mic','麦克风',l('M24 35V42M16 42H32M10 20Q10 34 24 34Q38 34 38 20',K,3)+r(15,4,18,25,G,9)+p('M15 18V13A9 9 0 0 1 33 13V18Z',L)+l('M18 13H30M19 9H29M18 21H30',D,1.4)+o(24,25,1.6,J,'none'));
  add('tech','数码',r(6,8,36,25,N,3)+r(9,11,30,18,B,1)+p('M6 32H42L46 39H2Z',E)+l('M19 35H29M14 20L21 13M19 23L27 15',W,2)+l('M3 40H45'));
  add('game','游戏手柄',p('M14 11Q5 10 3 30Q1 44 10 38L18 30H30L38 38Q48 44 44 25Q43 7 31 11L27 13H20Z',M)+p('M5 32Q7 35 11 30L18 26H30L37 33Q42 38 44 30Q45 44 37 36L30 30H18L10 38Q3 41 5 32Z',G,'none')+l('M9 21H18M13.5 16V25',N,3)+o(32,22,2.5,J)+o(38,18,2.5,R)+l('M21 17H27',W,2));
  add('guitar','吉他',t(35,24,24,p('M25 17Q36 17 32 27C45 46 3 46 16 27Q13 17 25 17Z',U)+p('M25 15Q34 16 30 25C43 44 5 44 17 25Q14 17 25 15Z',A)+r(22,6,4,17,D,1)+r(21,2,6,7,U,1)+o(24,26,4,N)+l('M19 32H29',D,3)+l('M24 9V31',W,1)));
  add('music','音乐',o(22,26,17,N)+o(22,26,12,'none',E)+o(22,26,7,R)+o(22,26,2,W)+p('M30 32V8L43 4V11L34 14V33Z',A)+e(28,33,6,4,J));
  add('ticket','演出与体验',t(-13,24,24,r(7,9,36,23,M,2)+p('M4 15H41V22Q35 26 41 30V37H4V30Q10 26 4 22Z',A)+p('M18 18L20 23L26 24L22 28L23 33L18 30L13 33L14 28L10 24L16 23Z',R)+l('M31 16V19M31 22V25M31 28V31M31 34V36M35 18V21M35 31V34',D)));


  // 手冲、茶饮与食品
  const wisp=l('M17 12C12 8 21 7 16 4M24 13C19 8 29 8 24 3',U,1.6);
  add('cup','咖啡杯',e(23,37,20,5,L)+e(23,35,19,4,W)+wisp+p('M32 20C45 13 48 31 34 33H31V29Q45 26 34 23Z',W)+p('M8 18H35Q34 37 22 37Q9 37 8 18Z',W)+f('M12 27Q22 33 33 24Q30 36 20 36Q15 35 12 27',M)+e(21.5,18,13.5,4.5,W)+e(21.5,19,11,3,D,'none')+h(22,20,.65,A)+l('M12 23L13 26',T,1.5));
  add('filter','手冲滤杯',p('M32 13C48 6 47 25 32 25V21Q44 16 34 16Z',A)+e(22,36,14,4,A)+r(17,28,10,8,U,2)+p('M5 12L17 32H27L39 12Z',W)+f('M25 31L36 15L30 16L22 31Z',L)+l('M12 15L19 29M18 15L21 29M25 15L24 29M31 15L26 29',H,1.3)+e(22,12,17,5,A)+e(22,12,13,3,W,U,1));
  add('scale','电子秤',p('M5 33L10 12H38L43 33V39H5Z',N)+p('M10 12H38L42 32H6Z',E)+e(24,21,15,7,N)+e(24,18,15,7,W)+e(24,18,11,4,B,'none')+l('M16 18H28M18 20H24',W)+r(16,30,16,6,Y,1)+l('M20 32H24M27 32V34M23 34H26',G,1)+o(11,34,1.5,T,'none')+o(37,34,1.5,A,'none'));
  add('server','咖啡分享壶',p('M32 16C46 15 48 31 34 32L33 28C41 27 41 21 31 20Z',U)+p('M6 11L17 10H32L30 19L38 35Q39 40 24 41Q6 40 8 35L16 19Z',B)+p('M15 25Q24 28 31 25L36 35Q30 40 11 36Z',D)+e(23,25,8,2,H)+l('M14 33L18 24M27 15H31M28 30H33M29 33H34',W,1.6)+l('M10 12H30',W,1.5)+wisp);
  add('kettle','手冲壶',p('M30 17Q44 8 44 23Q44 32 34 32L33 28Q40 27 40 21Q40 18 32 21Z',U)+p('M15 35C6 34 6 15 2 16L4 13C11 13 10 32 17 31Z',M)+p('M19 14H31L38 38Q28 43 13 38Z',G)+f('M20 17H27L29 39H16Z',M)+l('M22 19L19 32',Y,2)+e(25,14,8,3,M)+r(22,7,6,5,U,1));
  add('grinder','磨豆机',r(20,8,8,10,E,1)+l('M24 9H38V6',D,3)+r(35,3,7,6,U,2)+r(13,16,22,25,U,3)+r(13,28,22,13,A,2)+e(24,15,11,3,N)+r(14,23,20,6,G,1)+l('M17 18V22M17 31V38',W,2)+t(40,24,35,e(24,35,3,4,D)+l('M24 32V38',A,1)));
  add('beans','咖啡豆',r(9,6,25,35,A,2)+r(8,6,27,5,U,1)+r(12,15,19,17,W,1)+t(38,22,24,e(22,24,4,6,D)+l('M22 18Q20 23 22 24Q24 25 22 29',A))+t(43,35,35,e(35,35,5,7,D)+l('M35 29Q33 32 35 34Q38 36 35 41',A)));
  add('tea','茶饮',r(14,11,23,27,M,3)+e(25,37,12,3,G)+r(13,9,25,27,M,3)+r(12,8,27,6,G,2)+e(25,8,13,3,Y)+r(18,17,15,15,W,2)+p('M21 26Q21 20 31 19Q32 30 21 28Z',M)+l('M20 30L28 23',G)+p('M18 39Q7 40 5 30Q18 27 18 39Z',Y)+l('M10 34L20 41',G));
  add('teapot','茶具',p('M31 16C47 9 48 32 32 31L30 27Q43 25 39 19L30 22Z',M)+e(24,27,14,12,M)+p('M14 32Q7 32 3 17L9 16L15 24',M)+f('M13 31Q26 37 36 26Q35 37 23 38Q16 38 13 31',G)+e(24,16,10,3,Y)+o(24,11,3,U)+l('M14 26Q15 22 19 21',W,2)+h(25,28,.68,W));
  add('bottle','杯壶',r(15,6,18,16,E,4)+r(12,13,24,30,M,5)+r(12,5,24,11,A,3)+f('M29 17H35V38Q35 42 26 42Z',G)+r(15,22,18,12,W,2)+h(24,29,.8,R)+l('M17 9V12M16 36V38',W,2));
  add('cookie','糕点饼干',o(19,20,14,H)+o(19,18,14,A)+many([[12,22],[14,10],[21,14],[25,9],[10,15],[19,24],[28,19]],([x,y])=>o(x,y,2,D,'none'))+o(30,30,13,H)+o(30,28,13,'#F4C17A')+l('M21 24Q22 20 27 19',W,2)+many([[24,30],[29,23],[33,30],[26,36],[39,27],[35,19],[31,36]],([x,y])=>o(x,y,2,D,'none')));
  add('jam','果酱',r(11,12,26,30,R,6)+r(11,23,26,13,W,1)+p('M11 10H37L40 18Q37 22 33 18Q29 22 24 18Q19 22 14 18Q10 22 8 18Z',A)+r(10,6,28,6,T,2)+l('M15 8H29M15 21V22M15 38H18',W,1.7)+o(23,30,3.7,R)+f('M23 26Q26 22 31 25Q28 28 23 26Z',G));
  add('nuts','坚果',t(-30,17,22,p('M8 24Q7 12 17 9Q28 14 26 26Q19 37 8 24Z',U)+p('M7 25H27Q18 40 7 25Z',A)+l('M16 11L13 21M18 12L21 22',A,2))+t(30,30,30,p('M21 32Q21 21 30 17Q42 21 40 34Q29 42 21 32Z',H)+p('M20 33H40Q30 48 20 33Z',A)+l('M30 19L27 30M32 20L35 30',A,2)));
  add('fruit','鲜果',p('M24 15C3 4 1 31 16 41L24 40L31 41C48 31 44 5 24 15Z',R)+f('M8 23Q11 33 23 36Q33 37 39 22Q38 34 31 40L24 39L17 40Q10 35 8 23',Z)+l('M21 18L25 17L27 5',D,2.5)+p('M24 12Q20 1 9 5Q14 16 24 12Z',M)+l('M12 24Q12 19 17 18',W,2));
  add('chocolate','糖果巧克力',t(17,23,24,r(10,5,27,37,D,1)+many([7,16,25],y=>many([12,20,28],x=>r(x,y,7,8,U,1)))+p('M9 26L18 23L24 27L38 20V43H9Z',R)+p('M10 30L24 27L37 22L33 33Z',W)+h(24,38,.65,A)));
  add('food','食品礼盒',p('M6 17H42L39 40H9Z',A)+r(4,13,40,9,R,2)+p('M20 13Q5 11 13 5Q18 3 24 13Q30 2 36 6Q41 12 26 13Z',T)+r(21,13,6,27,W,0)+o(24,26,8,W)+p('M19 29Q18 21 29 21Q31 30 19 29Z',M)+l('M20 30L27 24',G)+l('M8 16H18',A,1.5));
  add('bake','烘焙',t(25,23,15,e(23,11,6,9,W)+r(21,19,4,15,U,1)+e(23,11,2.5,9,'none',D,1))+p('M5 24H43Q40 39 30 40H18Q9 38 5 24Z',B)+f('M11 32Q25 38 41 27Q38 39 29 39H19Q14 38 11 32',I)+r(4,22,40,5,W,2)+l('M10 29L14 34',W,2));
  add('wine','酒类',t(10,24,24,p('M20 5H28V15Q34 17 34 24V41H14V24Q14 18 20 15Z',G)+r(19,4,10,7,R,1)+r(14,24,20,12,W,1)+h(24,31,.8,R)+l('M18 22L21 18',Y,1.8)));
  add('bagpack','双肩包',r(18,5,12,10,D,4)+r(6,25,36,14,G,3)+r(10,10,28,32,M,8)+r(13,26,22,13,G,3)+l('M15 30H33M18 30V33',W,1.4)+r(19,16,10,6,A,1)+l('M13 21Q13 14 19 13',Y,2));
  add('tote','手提包',l('M15 24V16C15 3 33 3 33 16V24',K,4)+l('M15 24V16C15 3 33 3 33 16V24',A,2)+p('M7 17H41L39 40Q24 43 9 40Z',W)+f('M8 34L38 31V39Q23 42 10 39',M)+l('M12 19L13 31M36 19V29',A,2)+h(24,27,.9,R));
  add('travel','旅行',r(17,4,14,16,E,2)+r(20,7,8,7,W,1,'none')+r(10,12,28,29,B,4)+r(12,40,6,4,D,2)+r(30,40,6,4,D,2)+l('M15 17V34M22 17V34M30 17V34',I,2.5)+t(-18,26,22,r(22,20,12,8,T,1)+h(28,24,.53,W)));
  add('tag','纪念挂饰',o(19,12,8,'none',D,3)+o(19,12,6,'none',A,1)+l('M22 18L25 25',D,3)+t(-28,28,31,p('M17 24L23 18H33L39 24V42H17Z',A)+o(28,22,2,W)+h(28,34,1,R)));
  add('gift','礼盒',r(8,18,32,24,A,1)+f('M30 21H39V41H32Z',U)+p('M22 16C3 16 7 -2 20 8L24 15Q31 1 37 8Q41 16 26 16Z',R)+l('M13 10L21 15M34 10L27 15',T,2)+r(5,15,38,9,W,1)+r(20,15,8,27,R,0)+l('M23 17V40',T,2)+r(19,12,10,6,R,2));


  // 小件和手工礼物
  add('soap','手工皂',p('M5 31L13 22H43L37 39Q35 42 31 42H14Q9 42 5 31Z',M)+p('M5 31Q5 34 11 36H34Q38 36 43 31Z',B)+r(9,14,30,20,T,7)+f('M10 25Q17 32 31 29Q37 28 38 23V27Q38 33 32 33H16Q11 33 10 28',R)+l('M13 21Q13 17 21 17',W,2)+h(24,24,.75,W)+o(36,11,5,B)+o(34,9,1.6,F,'none')+o(25,7,2.5,B));
  add('sachet','香囊',p('M15 14Q12 5 18 7Q24 3 29 7Q36 5 33 14L38 28Q40 38 24 40Q8 38 10 28Z',R)+f('M14 24L17 16H22Q14 37 23 39Q9 36 12 28Z',T)+l('M19 8L20 13M28 8L27 13',Z)+p('M20 15Q2 20 5 11Q8 6 20 15M28 15Q47 19 41 10Q38 7 28 15M19 14L6 26M29 14L42 25','none',G,2)+r(14,13,20,4,A)+e(24,28,8,8,W,D,1)+h(24,29,.69,R)+l('M22 40V44M26 40V44',J,2));
  add('comb','梳子',t(-32,24,24,p('M5 20Q5 12 14 12H38Q42 12 42 18V22H7Z',A)+f('M7 18H41V21H7Z',H)+many([7,11,15,19,23,27,31,35,39],x=>p('M'+x+' 21v12q1 4 2 0l.5 -12',A,K,1.1))+l('M12 15H28',W,1.8)));
  add('umbrella','雨伞',t(18,24,24,l('M24 4V37Q24 47 16 42Q14 41 14 38',D,2.5)+p('M4 23C5 2 42 2 44 23Q39 19 34 23Q24 18 14 23Q8 19 4 23Z',M)+p('M14 23Q16 10 24 7Q32 11 34 23Q24 18 14 23Z',W)+l('M9 16Q12 11 17 11',W,2)));
  add('phone','手机',t(12,24,24,r(12,4,24,40,D,5)+r(13,5,22,36,B,4)+f('M14 31Q20 21 33 22V37Q33 40 29 40H18Q14 40 14 36',I)+r(19,5,10,3,K,2)+l('M19 18L24 13M18 24L27 15M21 37H27',W,1.7)));
  add('dart','飞镖',o(21,26,17,R)+o(21,26,13,W)+o(21,26,9,R)+o(21,26,5,W)+o(21,26,2,G)+p('M21 26L35 9L38 12Z',B)+p('M32 11L39 4V10H45L38 16H32Z',M)+l('M33 15L40 9',G));



  // 展示图形只帮助辨识，物品事实仍以原始商品卡为准。优先采用明确配件名。

  // 球具与常见物件按实物轮廓区分。每个新图形都配一份离线生成的像素点阵。
  const feather=t(24,35,34,p('M32 35L28 24Q30 22 32 24Q35 21 38 24Q40 22 42 24L38 35Z',F)+l('M32 24L34 33M38 24L36 33M30 29H40',E,1)+p('M32 34H38V37A3 3 0 0 1 32 37Z',W)+l('M32 34H38',G,2.5));
  const thinRacket=t(40,23,23,l('M23 20V46',N,2.8)+r(21,34,4,14,R,1)+l('M21 39L25 37M21 43L25 41',T,1.3)+e(23,10,8.7,11,W,N,2.6)+l('M19 2V18M23 0V20M27 2V18M16 6H30M15 10H31M16 14H30',E,.9)+l('M16 4Q23 -6 30 4',R,2.4)+l('M20 21H26',J,2.2));
  add('shuttleRacket','羽毛球拍',thinRacket+g('translate(1 2)',feather));
  add('shuttleSweep','羽毛球拾球器',p('M22 31L34 4L37 5L25 32Z',L)+l('M28 22L25 21M30 17L27 16',I,2)+t(24,35,6,r(32.6,2,5,11,N,2)+l('M33 12H37',J,2))+p('M5 33L21 27L40 31L38 36L22 32L7 38Z',I)+p('M7 38V40L22 34L37 37L38 36L22 32Z',N)+g('translate(1 15) scale(.7)',feather));
  const bagBase=p('M12 17Q22 -1 34 19', 'none',N,3)+p('M11 16Q14 12 21 15L38 20Q43 21 44 29V34Q44 39 39 39H10Q4 39 4 31Q4 22 11 16Z',B)+f('M5 30L43 27V34Q43 38 39 38H10Q5 38 5 32Z',I)+l('M6 25Q9 15 17 17L40 24',F,2)+p('M6 30L23 25L41 26L24 30L9 35Z',J,N,1.1)+l('M31 22Q35 31 32 38',N)+r(12,18,3,5,R,1);
  add('racketCase','球拍长包',bagBase);
  add('courtPack','双肩球拍包',g('translate(8 0) scale(.81)',thinRacket)+p('M10 34Q1 14 15 16M38 35Q47 14 33 16','none',N,3)+p('M9 36L11 20Q12 11 23 11Q34 11 36 21L39 36Q39 41 33 41H14Q8 41 9 36Z',B)+p('M11 24L36 18L38 28L9 35Z',J)+r(13,26,21,13,I,4)+l('M15 30H31',F)+r(28,29,2,4,R,1)+p('M16 19Q22 15 30 16','none',F,2));
  add('paddle','乒乓球拍',t(36,22,23,r(18,24,8,23,A,2)+l('M22 32V44',R,2)+e(22,16,13,14,N)+e(21,15,12.5,14,R)+p('M17 30L18 25H26L27 30Z',U)+l('M11 15Q12 7 18 5',T,2))+o(35,34,6,W)+l('M34 38Q39 38 39 33',L,2));
  add('overgrip','球拍手胶',many([0,1,2],n=>g('translate('+(6+n*10)+' '+(18-n*4)+')',r(0,0,14,21,[I,T,M][n],3)+e(7,2,7,3.5,[B,R,Y][n])+e(7,2,3,1.5,N)+l('M1 11L13 7M1 17L13 13',W,1.7)+l('M10 18L13 17',N)))+p('M30 30Q40 28 42 37L35 41Q35 35 30 35Z',M));
  add('shuttleTin','筒装羽毛球',t(17,19,23,r(11,5,16,37,I,3)+e(19,39,8,3,N)+r(11,11,16,17,W,0)+p('M11 19L27 12V18L11 25Z',R)+l('M15 32H23',J,2)+r(10,5,18,5,N,2)+e(19,5,9,2.5,L))+feather);
  add('voiceMemo','录音笔',t(12,24,24,r(15,4,18,39,E,3)+r(15,4,15,39,N,3)+l('M18 8H27M18 11H27',L,1.5)+r(17,14,11,9,B,1)+l('M19 19H20L21 16L23 21L24 18H26',I,1.3)+o(22.5,30,5,L)+o(22.5,30,2.6,R)+l('M19 38H26',B)));
  add('juicer','榨汁杯',p('M11 10H37L33 31H15Z',F)+p('M13 18L21 19L30 16L35 17L33 30H15Z',J)+o(21,21,4,T)+l('M16 14L18 26',W,2)+l('M34 14H30M33 18H31M32 23H29',N)+r(9,7,30,5,G)+r(18,4,12,3,M)+p('M15 30H33L36 39Q36 42 33 42H15Q12 42 12 39Z',M)+o(24,36,3,W));
  add('bedside','床头柜',l('M11 33V42M37 33V42',D,4)+r(6,13,36,24,U)+r(9,16,30,9,W)+r(9,26,30,8,A)+l('M21 20H27M21 30H27',D,2.5)+r(4,10,40,4,A)+g('translate(9 -1)',r(2,7,14,4,I)+l('M5 9H11',B))+l('M30 7Q33 4 36 7M28 4Q33 -1 38 4',G));
  add('tumbler','水晶酒杯',p('M8 10H40L37 40H11Z',B)+p('M11 20H37L35 36H13Z',H)+t(18,21,21,r(15,16,10,10,A))+t(-17,30,20,r(25,14,9,10,A))+l('M10 24L20 35L28 24L36 35M12 35L20 24L28 35L37 24M14 14V18M17 38H32',W,1.5)+e(24,10,16,3,W));
  add('silverBangle','手镯',t(-27,24,24,e(24,25,20,13,E)+e(24,23,20,13,L)+e(24,23,15,8,F)+l('M8 19Q12 13 21 13M28 34Q36 33 40 27',W,2.4)+many([0,72,144,216,288],a=>t(a,18,34,e(18,30.5,2.2,3,W,K,1)))+o(18,34,2.5,J)));
  add('engravedSeal','姓名印章',r(7,33,34,9,W,1)+p('M11 33V25Q18 21 17 18Q10 6 21 4Q32 6 25 18Q24 21 31 25V33Z',U)+l('M18 9Q19 6 22 7',A,2.5)+r(10,25,22,8,R,1)+l('M12 28H29',T)+l('M29 35H37V40H29ZM32 35V40M35 37V40',R,1.4));
  add('scentSticks','无火香薰',l('M23 23L12 6M24 23L23 3M25 23L35 5M26 24L40 12',D,2)+p('M18 21Q10 24 11 31L12 39Q12 42 24 42Q36 42 36 39L37 31Q38 24 30 21Z',W)+p('M12 28Q17 30 26 28Q32 26 36 28L35 39Q25 43 13 39Z',A,H,1)+r(17,17,14,5,G)+r(17,29,14,9,W)+l('M21 34H27',D)+p('M30 13Q28 2 38 3Q38 12 30 13Z',M));
  add('softPjs','睡衣',p('M17 7L7 12L2 31L9 34L13 23V41H35V23L39 34L46 31L41 12L31 7Z',B)+p('M17 7L15 14L19 15L17 18L24 24L31 18L29 15L33 14L31 7Z',W)+p('M17 7L24 21L31 7Z',I)+l('M24 22V41M4 28L10 31M38 31L44 28M13 37H35',W,1.8)+p('M27 22H33V28L30 30L27 28Z',T)+o(21,27,1,K)+o(21,33,1,K));
  add('handheld','掌机',r(3,13,42,24,N,6)+r(10,12,28,23,N,2)+r(13,15,22,17,B,1)+p('M14 30L20 22L25 27L28 24L34 30Z',M)+o(29,19,2,J)+r(2,12,9,24,I,4)+r(37,12,9,24,R,4)+l('M6.5 17V23M4 20H9',W,2)+o(6.5,29,2,N)+o(41.5,19,2,N)+o(40,27,1,J)+o(43,30,1,J));
  add('lipColour','口红',t(12,20,23,p('M15 20V7L24 4V20Z',R)+p('M15 7Q13 3 24 4Q25 8 15 7Z',T)+l('M17 10V15',T,1.8)+r(13,17,13,10,J,1)+r(12,24,15,18,N,2)+l('M16 26V39',I,2)+l('M13 28H26',J,2))+r(30,18,11,25,Z,2)+l('M31 37H40',J,2)+l('M33 22V32',T,2));
  add('brainBox','八音盒',p('M8 24V10Q24 1 39 10V24Z',U)+p('M12 22V12Q24 6 35 12V22Z',B)+p('M12 22L19 15L24 20L28 17L35 22Z',M)+r(6,24,35,15,A,2)+r(5,23,37,5,U)+r(20,26,7,6,J,1)+l('M11 40H16M31 40H36',D,3)+l('M33 15V6L42 4V12',K,2)+e(31,15,3,2,R)+e(40,12,3,2,R));
  add('foldingSeat','户外折叠椅',l('M6 11L15 42M31 7L39 42M12 40L37 25M22 41L9 21M21 41L35 24M5 42L31 26',N,2.5)+p('M5 9L31 6L33 18L8 21Z',M)+p('M8 21L33 18L40 25L17 29Z',Y)+l('M8 13L30 10',W,1.5)+l('M15 29L16 33M40 25L41 29',G,3)+o(16,35,1.6,J)+o(36,32,1.6,J));
  add('paddleSheet','乒乓球胶皮',t(-15,24,24,r(6,8,28,32,N,2)+l('M10 31H20M10 35H17',E,1.4))+t(13,27,23,r(14,7,25,32,A,2)+r(14,6,25,30,R,2)+many([11,16,21,26],x=>many([18,23,28,33],y=>o(y,x,1,T,'none')))+l('M18 32H25M31 32H35',W,1.6)));
  const jersey=(cloth,sash,edge)=>p('M17 6L8 10L2 20L10 25L13 21L12 41H36L35 21L38 25L46 20L40 10L31 6Q24 9 17 6Z',cloth)+f('M9 11L16 8L12 20L10 24L4 20ZM39 11L32 8L36 20L38 24L44 20Z',edge)+f('M14 32L35 20V27L13 39Z',sash)+p('M17 6Q24 10 31 6L24 15Z',W)+l('M19 10L24 15L29 10M15 38H33',N,1.6)+l('M28 17H31',edge,2.4);
  add('courtTop','训练球衣',jersey(B,W,I));
  add('courtRetro','撞色球衣',jersey(J,R,G));
  add('courtMatch','比赛球衣',jersey(F,I,R));
  add('earBuds','入耳式耳机',r(7,6,34,21,M,8)+r(10,9,28,13,G,5)+many([0,1],n=>g(n?'translate(48 0) scale(-1 1)':'translate(0 0)',r(16,13,6,18,F,3)+e(15,16,7,5,W)+e(10,16,2,3,N)+o(18,16,1,E)))+r(6,23,36,18,B,7)+l('M8 26H40',W,2)+r(20,30,8,3,J,1.5));
  add('foldCamera','翻转屏相机',r(17,4,22,14,N)+r(19,6,18,10,B,1)+p('M20 15L24 10L28 14L31 11L36 15Z',M)+o(33,9,1.5,J)+r(8,15,6,4,N,1)+r(5,18,38,22,T,4)+r(8,21,8,4,F,1)+l('M10 28V36',Z,2)+o(29,29,10,L)+o(29,29,7,N)+o(29,29,4,I)+o(26,26,2,F,'none'));
  add('scentRock','扩香石',r(30,11,13,27,A,3)+r(32,6,9,8,N,1)+r(30,19,13,12,W,1)+h(37,26,.44,R)+p('M4 27L11 14L20 16L22 29Z',L)+p('M11 14L15 27L4 27Z',W)+p('M13 29L18 12L26 8L32 19L28 29Z',B)+p('M18 12L23 17L26 8L32 19L23 17L21 28Z',F)+p('M3 26H35Q32 41 19 41Q6 41 3 26Z',M)+l('M7 30H30',Y,2)+p('M8 25L12 20L18 21L22 26Z',T));
  add('travelNeck','护颈枕',p('M13 41Q4 38 4 21Q4 5 24 5Q44 5 44 21Q44 38 35 41Q27 43 26 34Q26 31 29 27Q35 16 24 16Q13 16 19 27Q22 31 22 34Q21 43 13 41Z',B)+f('M5 26Q13 36 21 32Q23 42 12 40Q7 37 5 26M43 26Q35 36 27 32Q25 42 36 40Q41 37 43 26',I)+l('M9 21Q9 10 22 10M40 18Q39 12 32 11',F,2.4)+r(17,32,14,5,W,2)+o(25,34,1,N));
  add('warmPocket','暖手宝',p('M19 15Q11 5 22 9Q31 6 33 16','none',D,2.5)+r(7,13,34,29,R,13)+r(10,13,28,23,T,11)+r(19,30,10,3,W,1.5)+many([17,24,31],x=>g('translate('+x+' 0)',l('M0 25C-3 22 3 19 0 16',Z,2))));
  add('knitScarf','围巾',l('M9 38V43M13 38V43M17 38V43M21 38V43M28 33L30 38M32 32L34 37M36 31L38 36M40 30L42 35',Z,2)+p('M19 16L30 12L41 30L27 35Z',R)+r(8,16,15,23,T,1)+l('M9 27H22M9 33H22M13 23V38M18 23V38M26 27L36 23M28 32L39 28',W,1.8)+t(-10,22,15,r(7,7,28,15,R,6)+e(21,9,12,4,Z)+l('M10 17H32',T,2)+l('M15 14V20M22 14V20M29 14V20',J,1.5)));
  add('jewelDrop','项链',p('M8 10Q24 2 40 10L36 39Q24 44 12 39Z',I)+l('M11 9Q12 23 24 29Q36 23 37 9',A,2.5)+o(24,27,2.4,J)+p('M24 28Q15 35 24 38Q33 35 24 28Z',W)+l('M19 12L21 10M27 10L29 12',B)+o(22.5,33,1,J,'none'));
  add('infusion','茶包',t(-12,18,23,p('M6 39V14L12 7H24L30 14V39Z',F)+l('M9 14H28',L)+p('M8 25Q13 22 18 26Q22 28 28 24V37H8Z',M,G,1)+l('M11 32L15 34M20 31L24 29M22 35L25 34',G,2))+p('M15 8Q40 -4 38 24','none',D)+t(8,36,30,r(30,22,13,15,J,2)+p('M33 33Q32 27 40 26Q41 33 33 33Z',G)));
  add('espresso','咖啡机',r(8,5,30,37,I,4)+r(11,17,24,20,N,1)+r(6,5,34,12,M,3)+o(13,11,2.5,J)+o(21,11,2.5,W)+r(27,9,9,4,G,1)+r(15,17,14,5,L,1)+l('M29 19H43',K,3)+l('M21 22V28M25 22V28',H,1.6)+e(31,31,4,3,W)+p('M15 27H30Q31 37 23 37Q14 37 15 27Z',W)+e(22.5,27,7,1.6,D)+l('M11 39H35',B,1.7));
  add('filterSheet','咖啡滤纸',t(-26,22,24,p('M22 42L4 14Q22 2 40 14Z',A)+l('M10 14L20 34M15 12L21 27M21 10V34',U,1.3))+t(12,25,26,p('M25 42L7 16Q25 5 43 16Z',W)+l('M10 18Q25 9 40 18M14 19L24 35M21 17L25 35M28 17L26 34M35 19L28 35',U,1.4)));
  add('plinth','摄影展示台',p('M5 14L16 8L28 12V32L16 38L5 33Z',U)+p('M5 14L16 8L28 12L16 19Z',W)+p('M5 14L16 19V38L5 33Z',A)+p('M20 26L32 21L43 25V36L31 41L20 37Z',G)+p('M20 26L32 21L43 25L31 30Z',Y)+p('M20 26L31 30V41L20 37Z',M));
  add('neckPulse','颈椎按摩器',p('M6 29V20Q6 6 24 6Q42 6 42 20V29H35V22Q35 14 24 14Q13 14 13 22V29Z',L)+r(12,13,9,11,E,4)+r(27,13,9,11,E,4)+t(-11,12,31,r(5,20,13,22,B,6)+l('M9 27H14M11.5 24V30M9 34H14',I,2))+t(11,36,31,r(30,20,13,22,B,6)+r(34,26,5,9,I,2)+o(36.5,29,1,J,'none'))+l('M21 33L25 27L24 32H28L23 39',R,2));
  const detail=[
    ['soap',/手工皂|冷制皂|洁面皂/],['sachet',/香囊|香包/],['comb',/木梳|梳子|气垫梳/],
    ['umbrella',/雨伞|太阳伞|遮阳伞|防晒伞/],['dart',/飞镖/],['phone',/iPhone|智能手机/i],
    ['beauty',/护手霜|保湿|手霜|防晒霜|修护霜|防晒乳|防晒喷雾/],
    ['tag',/钥匙扣|钥匙链|挂饰|挂件/],['teapot',/养生壶/],['lamp',/护眼模式|台灯|阅读灯/],
    ['bird',/尼龙球|翎美.*用球/],['album',/收藏册/],['books',/设定集|天闻角川|总集篇|新高考|册套装/],
    ['tablet',/手绘板|数位屏/],['pen',/墨水笔|点点胶|双面胶|台历|背景纸/],['pet',/鹦鹉|鸟窝|狗用/],
    ['music',/拇指琴|调音器/],['cycle',/公路车/],['fitness',/握力圈/],['flash',/外拍闪/],
    ['bake',/淡奶油|奶油打发|打奶油|和面搅拌|汉字模具/],['brush',/书画|色卡/],
    ['letter',/报纸|席位卡|证书/],['textile',/喜毯|睡毯|盖毯|航空毯/],
    ['wine',/五粮液|五粮醇|黄酒|汾杏/],['food',/保健品|牛巴|鱼油|大米|钙片|枸杞/],
    ['jewel',/对戒|钻石|足金/],['decor',/矿石标本|陨石/],['scope',/目镜套/],['puzzle',/璀璨宝石/],
    ['camera',/翻拍底片/],
    ['ticket',/演唱会|音乐节|音乐会|舞台剧|戏剧门票|演出票|观影券|剧场票|脱口秀/],
    ['scale',/电子秤|咖啡.{0,7}[秤称]|电子称|称重计|称重器|厨房秤|台秤|克重秤/],
    ['steam',/蒸球|加湿球/],['spool',/球线|拍线|手胶|握把|吸汗带|球拍线|大盘线/],
    ['kitbag',/拍套(?!装)|球拍?包|球袋|球拍袋|球拍收纳|运动[背挎提]?包|装备袋/],
    ['bag',/相机包|摄影包|单反包|镜头包|相机内胆|相机收纳|微单包|摄影背包|电脑包|笔记本包|数码包/],
    ['blower',/气吹|清洁笔|镜头清洁|镜头布|清洁套装|镜头纸/],
    ['strap',/相机.{0,8}[背肩腕]带|相机.{0,6}手腕|背带|肩带|腕带|快拆扣/],
    ['tripod',/脚架|自拍杆|三角架|支架|手机架|云台/],
    ['card',/内存卡|存储卡|读卡器|SD卡|TF卡|硬盘|U盘/i],
    ['flash',/闪光灯|摄影灯|补光灯|影室灯|外拍灯|拍摄灯/],
    ['print',/打印机|冲印机/],['frame',/相框|画框|照片框|装饰画/],
    ['album',/相册|照片书|影集|纪念册|同学录|照片册/],
    ['kettle',/手冲壶|细[口嘴]壶|温控壶|滴滤壶/],['server',/分享壶|分享瓶|咖啡下壶/],
    ['grinder',/磨豆|磨粉机|咖啡研磨/],['filter',/滤杯|滤纸|滤网|滤架|滤器/],
    ['shoe',/运动鞋|跑鞋|篮球鞋|羽毛球鞋|网球鞋|球鞋|滑板鞋|登山鞋/],
    ['socks',/运动袜|球袜|袜子|棉袜/],['shirt',/羽毛球服|球服|运动衫|T恤|比赛服|球衣|短袖|运动裤|球裤|羽毛球.{0,6}速干/i],
    ['racket',/羽毛球拍|网球拍|乒乓球拍|球拍|乒乓底板/],
    ['bird',/羽毛球/],['basketball',/篮球/],['soccer',/足球/],['ball',/网球|乒乓球/]
  ];
  const general=[
    ['beans',/咖啡豆|咖啡粉/],['cup',/马克杯|咖啡杯|玻璃杯|咖啡|手冲|拿铁|挂耳/],
    ['teapot',/茶具|茶壶|茶杯|公道杯|盖碗|紫砂壶|茶器|功夫茶/],
    ['tea',/茶饮|茶叶|茶礼|茶包|花茶|茶罐|冲泡饮品|龙井|普洱|白茶|红茶|茗茶|果茶|乌龙|茶饼|茶袋|茉莉茶/],
    ['bottle',/运动[水饮]?壶|茶水分离|保温|随[身行手]杯|奶瓶|水杯|水壶|杯壶|摇摇杯|吨吨杯|太空杯|水具|户外补水/],
    ['camera',/微单|相机|拍立得|摄影|单反|镜头|一次成像|胶片|胶卷|相纸|相片纸|数码照相/],
    ['scope',/望远镜|观星/],['mic',/麦克风|录音笔|话筒|录音机/],
    ['ear',/耳机|耳麦|耳塞/],['sound',/音箱|音响|回音壁|扬声器|音频设备/],
    ['watch',/手表|手环|腕表|钟表|计时器|闹钟|时钟|桌面钟|定时器|计数器|码表/],
    ['glasses',/眼镜|泳镜|镜架|面镜|太阳镜/],['keyboard',/键盘|键鼠|键帽/],
    ['mouse',/鼠标/],['tablet',/阅读器|电纸书|电子书|数位板|输入板|绘图板|手写输入|平板/],
    ['power',/电源|充电宝|充电器|电池/],['game',/游戏手柄|手柄|掌机|游戏机|switch/i],
    ['tech',/数码|光驱|刻录|耳放|投影|幕布|USB|电子笔|电脑|手机|触笔|智能设备/i],
    ['guitar',/吉他|尤克里里|琴弦|变调夹|贝斯/],['music',/黑胶|唱片|音乐|乐器|口琴|谱架|鼓|钢琴|八音盒|节拍器|效果器|电琴/],
    ['strap',/护[腕腰]|腕带|手套|护具/],['cycle',/自行车|骑行|单车/],['swim',/游泳|泳衣/],
    ['hike',/登山杖|徒步杖|攀岩|滑雪|徒步|登山/],['tent',/露营|野餐|帐篷|户外|营地|地布|地席/],
    ['yoga',/瑜伽|伸展带|拉力带/],['fitness',/健身|训练器|运动|跑步|跳绳|滑板|助力带|引体向上|单双杠|俯卧撑|镁粉袋/],
    ['ball',/高尔夫|台球|飞盘|拾球器|训练球/],['cap',/帽子|运动帽|小帽|棒球帽|鸭舌帽|头盔|户外帽/],
    ['bagpack',/背包|双肩包|登山包|书包/],['travel',/行李箱|登机箱|拉杆箱|旅行|旅游|洗漱包/],
    ['tote',/帆布袋|手提[包袋]|手袋|帆布包|托特包|旅行袋|收纳包|女包|男包|箱包|肩包|腰包|包袋|手拎包|购物袋|拉杆包|臂包/],
    ['yarn',/编织|毛线|钩针|手工材料|手作材料|刺绣|手工套件|传统手作|手工皂|手工艺|传统布艺|布艺挂饰/],
    ['tooth',/牙刷|牙膏|冲牙/],['massager',/按摩|筋膜枪|肩颈|足浴/],
    ['candle',/蜡烛|香薰蜡|香氛蜡|香膏/],['perfume',/香薰|香氛|香水|香熏|香囊|熏香|香包|精油|扩香|留香/],
    ['jewel',/首饰|珠宝|项链|手链|耳环|耳钉|耳饰|戒指|吊坠|锁骨链|手镯|手串|耳坠|手饰|玉坠/],
    ['makeup',/唇|口红|眼影|化妆|彩妆|美妆|腮红|粉底/],['beauty',/护肤|个护|护手|洗护|洗发|美容|面霜|面膜|身体乳|护发|皂|水乳|护唇|护甲/],
    ['tag',/钥匙扣|钥匙链|挂饰|挂件|挂牌|背包扣|吊牌|徽章|随身配饰/],
    ['medal',/纪念币|银币|金币|奖杯|奖牌|奖章|纪念章|纪念品|定制品/],
    ['pillow',/枕头|抱枕|头枕|颈枕|坐垫|靠枕|旅行枕/],['textile',/毛毯|休闲毯|纺织|毛巾|床单|被套|四件套|毯子|围巾|丝巾|铺巾|冷汗巾|毛绒毯/],
    ['shirt',/睡衣|服饰|配饰|衣服|裙|T恤|汉服|拜年服|礼服|马甲|睡袍|服装|运动服|上衣|衣裤|短裤|卫衣|衬衫|长袖/],
    ['books',/书籍|书立|漫画书|绘本|文学|诗集|小说|图书|书架|书灯|阅读|杂志架|新华书店|正版.*书|书本|绘本|书册/],
    ['bookmark',/书签|书夹/],['letter',/信封|信纸|贺卡|卡片盒|手写信|纸品纪念|明信片/],
    ['notebook',/手账|记事本|笔记本|日记本|手帐|速写本|绘画本|活页本|纪念本/],
    ['brush',/绘画|画笔|画板|颜料|素描|书法|水彩|蜡笔|油画棒|画架|画本|水粉|国画|美术|毛笔|油画/],
    ['pen',/文具|文创|钢笔|圆珠笔|中性笔|铅笔|签字笔|笔袋|笔筒|纸笔/],
    ['model',/拼装|积木|模型|盲盒|手办|娃屋|高达|软陶|彩泥|粘土|橡皮泥|桌面立牌/],
    ['puzzle',/桌游|棋牌|棋|拼图|卡牌|剧本杀|智力|七巧板/],
    ['pet',/宠物|猫粮|猫抓|猫用品|养猫|养狗|狗用品|猫窝|逗猫|牵引绳|漏食|藏食|鸟类|猫隧道|鸟玩具/],
    ['toy',/玩偶|毛绒|公仔|玩具|动漫|娃娃|潮玩/],['baby',/母婴|婴儿|奶粉|宝宝/],
    ['jam',/果酱|果泥|蜂蜜/],['nuts',/坚果|果仁|核桃|杏仁|瓜子|腰果|开心果|山核桃|巴旦木|干果|夏威夷果/],
    ['chocolate',/巧克力|糖果|喜糖|太妃糖|牛轧糖/],['cookie',/糕点|曲奇|饼干|蛋糕|酥饼|糕饼|月饼|凤梨酥|面包|蛋卷|糕礼盒|年糕|甜点|糕团|蛋黄酥/],
    ['fruit',/水果|鲜果|草莓|柑橘|苹果礼盒|车厘子|葡萄礼盒/],['wine',/酒类|白酒|葡萄酒|啤酒|红酒/],
    ['food',/食品|特产|零食|营养|燕窝|保健相关|牛奶|西洋参|补品|滋补|饮品|休闲食|海味|果干/],
    ['bake',/烘焙|打蛋|烤箱|发酵|烤盘|蛋糕模|烤模/],['kitchen',/餐具|厨房|厨具|锅|碗|烹饪|切片器|盘子|陶瓷杯|炒菜|厨餐具/],
    ['vase',/花瓶/],['plant',/盆栽|绿植|植物|园艺|种植|花盆|微景观|铲子/],['flower',/花礼|花植|花束|鲜花|人造花|仿真花|永生花|郁金香|向日葵|干花|玫瑰花/],
    ['basket',/收纳篮|储物篮/],['box',/收纳|储物|陈列柜|置物|CD架|杂志架/],
    ['lamp',/灯|夜光/],['fan',/扇/],['decor',/摆件|装饰|风铃|工艺品|冰箱贴|八音盒/],
    ['chair',/家居|桌椅|椅|沙发|凳|家用/],['yarn',/手工|手作|DIY/i],
    ['ticket',/电影|演出|观演|门票|体验券/]
  ];
  const select=(text,rules)=>rules.find(pair=>pair[1].test(text))?.[0];
  function resolve(card) {
    if(!card)return 'gift';
    const title=String(card.title||card.display_title||card.name||'');
    const cls=String(card.category||card.subtype||'');
    if (card.experience) return 'ticket';
    const item = title+' '+cls;
    if (/拾球器|捡球器|收球器|扫球器|推球杆|捡球神器/.test(item)) return 'shuttleSweep';
    if (/蒸球器|蒸球机|加湿球/.test(item)) return 'steam';
    if (/球线|拍线|大盘线/.test(cls)) return 'spool';
    if (cls==='网球拍') return 'racket';
    if (/手胶|吸汗带|握把带|防滑握把/.test(item)) return 'overgrip';
    if (/运动护腕|护腕带/.test(item)) return 'strap';
    if (/乒乓球拍套(?!装)|乒乓球拍包/.test(item)) return 'kitbag';
    if (/乒乓.*(?:套胶|胶皮)|球拍胶皮/.test(item)) return 'paddleSheet';
    if (/羽毛球包|网球包|球拍包|球拍袋|拍套(?!装)|球拍收纳|羽毛球袋/.test(item))
      return /双肩|背包|双背/.test(title) && !/手提|单肩/.test(title) ? 'courtPack':'racketCase';
    if (/乒乓.*(底板|球拍)/.test(item)) return 'paddle';
    if (/羽毛球拍/.test(item)&&!/球线|拍线|球服|球鞋|球衣|握把|球袜/.test(title)) return 'shuttleRacket';
    if (/羽毛球/.test(item)&&/筒装|[0-9]{1,2}只装|[0-9]{1,2}个装|[0-9]{1,2}只\/筒/.test(title)) return 'shuttleTin';
    if (/口红|唇膏/.test(title)&&!/彩妆|化妆品/.test(title)) return 'lipColour';
    if (/睡衣|睡袍|家居服/.test(title)) return 'softPjs';
    if (/羽毛球服|训练球服|网球服|羽毛球.{0,6}训练短袖/.test(title)) return /复古|撞色/.test(title)?'courtRetro':/比赛服|赛服|省队|大赛/.test(title)?'courtMatch':'courtTop';
    if (/CCD相机|翻转屏.*相机/i.test(title)) return 'foldCamera';
    if (/暖手宝/.test(title)) return 'warmPocket';
    if (/护颈枕|旅行枕|U型枕/i.test(item)) return 'travelNeck';
    if (/围巾|围脖/.test(title)&&!/保温杯/.test(title)) return 'knitScarf';
    if (/首饰盒|戒指盒|项链盒|手镯盒|玉镯盒|珠宝盒/.test(title)) return 'box';
    if (/项链|锁骨链/.test(title)&&!/收纳|展示架/.test(title)) return 'jewelDrop';
    if (/手工本/.test(title)) return 'notebook';
    if (/摄影木墩|摄影展示台/.test(title)) return 'plinth';
    if (/茶包/.test(title)) return 'infusion';
    if (/滤纸/.test(item)) return 'filterSheet';
    if (/咖啡机/.test(title)&&/除垢剂|除垢液|清洗液|气瓶/.test(title)) return 'bottle';
    if (/手冲套装/.test(cls)) return /分享壶/.test(title)?'server':/磨豆机/.test(title)?'grinder':'kettle';
    if (/咖啡机/.test(title)&&!/咖啡机.*(配件|滤杯|清洁)/.test(title)) return 'espresso';
    if (/颈椎按摩|颈部按摩/.test(title)) return 'neckPulse';
    if (/入耳式|无线蓝牙耳机|真无线耳机|耳塞式/.test(title)&&!/头戴式/.test(title)) return 'earBuds';
    if (/扩香石|香薰石/.test(title)&&!/蜡烛/.test(title)) return 'scentRock';
    if (/紫砂内胆保温杯/.test(title)) return 'bottle';
    if (/银镯|手镯|手环.*足银/.test(title)) return 'silverBangle';
    if (/榨汁|果汁杯|破壁机/.test(title)) return 'juicer';
    if (/酒杯|威士忌杯/.test(title)) return 'tumbler';
    if (/青稞酒|威士忌|米酒|五粮醇/.test(title)) return 'wine';
    if (/录音笔/.test(item)) return 'voiceMemo';
    if (/床头柜/.test(title)) return 'bedside';
    if (/掌机/.test(title)) return 'handheld';
    if (/姓名印章|定制印章|篆刻印章/.test(title)) return 'engravedSeal';
    if (/八音盒|音乐盒/.test(title)) return 'brainBox';
    if (/无火香薰|藤条香薰|扩香瓶/.test(title)) return 'scentSticks';
    if (/露营椅|折叠椅|野餐椅|月亮椅/.test(title)) return 'foldingSeat';
    if (/旅行枕|颈枕|护颈枕/.test(item)) return 'pillow';
    if (/运动双肩包/.test(title)) return 'bagpack';

    if (/手冲壶|数码相框|电子阅读器|相机背带|运动手表|智能眼镜|天文望远镜|脚架|运动水壶|手环|游戏手柄|书签|蓝牙音响|电动牙刷|风扇|机械键盘|运动耳机|运动鞋|充电宝|摄影包|运动相机/.test(cls)) return select(cls,detail)||select(cls,general)||'gift';
    if (/^护肤$/.test(cls)&&!/口红|唇膏|彩妆|气垫|唇釉/.test(title)) return 'beauty';
    if (/羽毛球包/.test(cls)&&/包|袋|拍套(?!装)/.test(title)) return 'kitbag';
    if (/主题祝福礼盒/.test(title))return 'gift';
    if (/球拍|球袋/.test(cls)&&/球包|球袋/.test(title))return 'kitbag';
    if (/拍线|球线|握把带|手胶/.test(cls)) return 'spool';
    if (/^书籍$/.test(cls))return 'books';
    if (/运动毛巾|冷汗巾|运动护腕|运动帽|登山徒步|瑜伽包|运动袜|纸品纪念|演唱会/.test(cls)) {
      if (/包/.test(cls)) return 'bagpack';
      if (/帽/.test(cls)) return 'cap';
      if (/毛巾|汗巾/.test(cls)) return 'textile';
      if (/补水/.test(cls)) return 'bottle';
      if (/袜/.test(cls)) return 'socks';
    }
    return select(title,detail)||select(cls,detail)||select(title,general)||select(cls,general)||'gift';
  }


  // 32×32 独立色板，逐行记录每个像素，空格表示透明。
  const grid={"jewel":[["#4a3329","#354b50","#4d7895","#abd3db","#d0883a","#fffff4","#ffffff","#fece5a","#fffff9"],
"||                aaa|           aabaaacaa|        aaaacccddcdaa     e|        acddcddcdcdddaa   e|       adcddcdddccdccca eeeee|       addccdddccbbccaa   e|      adddcbcccddbccaa    e|     aaccddcfgddcccca|      aaggggcgddcccaaa|        aaggfcgdbcahhha|         aaagdcccaaahhha|        aahhaadbafffaehha|        ahhaffaaaffffaeha|       aahafffffffffffeeha|       ahhafffffffffffaeha|       ahaaffffffffffffeha|       ahaaffffffffffffeha|       ahaaffffffffffffeha|       ahhafffffffffffaeha|       ahhafffffffffffehha|        aiiafffffffffeaha|        ahiiafffffffeehha|         ahiiaafffaaahha|          ahiiiaaahhhha|           aahhiiiihaa|            aaaaaaaa|                a|||"],
"perfume":[["#4a3329","#abd3db","#ffffff","#88999d","#fece5a","#fffff9","#ffb48e","#d2654c"],
"|||          aaaaaaaaaaaa|          abcbbbbbddda|          abcbbbbdddda|          abcbbbddddda|          aaaaaaaaaaaa|            adddaaaa|            aeeeeeea|            aaaaaaaa|         aaafffffffaaaa|        aafffffffffffgaa|       agffffffffffffffga|      agfffffffffgggggggga|      afffaaaaaaaaaaaaggga|      affaaaaaaaaaaaaaagha|     aaffaaffffffffffaaghaa|     aaffaaffhhhhhhffaaghaa|     aaffaaffhhhhhhffaahhaa|     aaffaaffhhhhhhffaahhaa|     aaffaaffffhhffffaahhaa|     aafgaaffffffffffaahhaa|     aaggaaaaaaaaaaaaaahhaa|     aagggaaaaaaaaaaaahhhaa|      aggggggggghhhhhhhhha|      agggggghhhhhhhhhhhha|      aaaaaaaaaaaaaaaaaaaa|         aaaaaaaaaaaaaa|||"],
"candle":[["#4a3329","#d0883a","#fece5a","#fffff9","#d1dfbb","#8db69c","#3e7862"],
"||                a|                aa|               aaa|        b     aacaa|        bb    accca    b|         b   accccaa  bb|            acccdcca  b|            accdddca|     bbbb   accdddca   bbbb|            acaaaaca|        aaaaaaaaaaaaaaaa|       aaddddddefddddddaa|      addddddddefdddddddda|      aaddddddddddddddddaa|      afaaaaddddddddaaaaaa|      afeffaaaaaaaaaagggga|      afeffaaaaaaaaaagggga|      afeffaddddddddagggga|      afeffaddddddddagggga|      afeffadbbbbbbdagggga|      afeffaddddddddagggga|      afeffaaaaaaaaaagggga|      afefffaaaaaaaafgggga|      agagggffffffffgaaaga|       afffggggaagggggffa|        aaaaffffffffaaaa|           aaaaaaaaaa|||"],
"beauty":[["#4a3329","#fffff9","#fece5a","#abd3db","#4d7895","#ffffff","#ffdfa4","#be926a","#785d4b","#ffb48e","#d2654c"],
"|||        aaaaaa|       aaaaaaaa|       aabbccca|       aabbccca|       aabbccca|      aaaaaaaaaa|     aaddddddddaa|     adddddddddeaa|     adfdddddddeea|     adfdddddddeea|     adgdddddddeea|     ahggggggggeea|     ahbbbbbbbbiea|     ahbgjjjjbaaaaaaaaaaaaaa|     ahbbbbbbbagbbbbbbbbggga|     ahbgjjgbaagbbbbbbbbgggaa|     ahbbbbbbaaggggggggggggaa|     adhhhhhhhaaaaaaaaaaaaaa|     adbdddddaajjjjjjjjjjjkaa|     adfdddddaajbbbbbjjjjkkaa|     adfdddddaajjjjjjjjjjkkaa|     adddddddaajjjjjjjjjkkkaa|     addddddeaajjjjjjjjkkkkaa|     aadeeeeeeakkkkkkkkkkkka|      aaaaaaaaaaaaaaaaaaaaaa|                aaaaaaaaaa|||"],
"makeup":[["#4a3329","#ffb48e","#ffffff","#abd3db","#d2654c","#fece5a","#ffdfa4","#354b50","#88999d","#fffff9"],
"||                aaaa|             aaaabbaaaa|            aabbaaaabbaa|           abbaaaccaaabba|    aaa   abaaccccddddaaba|    aeaa aabacccccdddddabaa|    aeeeaabacccccdddddddaba|    abbeeabaccccdddddccdaba|    abbeeaaacccdddddccddaaaa|    abbeeaadccdddddccddddaba|    abbeeaadccdddddcdddddaba|    aaaaaaaacdddddccddddaaaa|   aaaaaaaaadddddccdddddaba|   aafffffaadaaaaaaaaaadaba|   aafffffaaaaggggggggaaaaa|   aaaaaaaaggaaaaaaaaaaggaa|   aaaaaaaaaaabbbbbbbbaaggaa|   ahihhhhhabgjjjjgbbbbbagga|   ahihhhhhabbbbbbbbbbbbbagaa|   ahihhhhhabbbbbbbbbbbbaaga|   ahihhhhhaabbbbbbbbbbaaggaa|   ahihhhhhagaaaaaaaaaaggaaa|   ahihhhhhaaggggaaggggaaaea|   ahihhhhhaaaaaaaaaaaaaeea|   ahhhhhhhaeeeeeaaeeeeeea|   aaaaaaaaaaaeeeeeeeeaaa|             aaaaaaaaaa|||"],
"massager":[["#4a3329","#8db69c","#d1dfbb","#3e7862","#354b50","#fffff9","#88999d"],
"|||                   aaaaa|             aaaaaaabbbba|           aaabbbbbcccbbba|          abbccccccaaaabba|   aaaaa abccccbbbaddddabaa|  aeeeeeaabcbbbbbadddddaaba|  aeeeeeaabcbbbbdaddffddaba| aeggeeeeabbbbdbdaddffddaba| aegeeeeeabbbbdbdaaddddaaba| aeeeeeeeaabbbdbbbaaddaabba| aaeeeeeeaabbbbbbbbaaabbba|  aeeeeeeaabbbbbbbbbbbaaa|  aeeeeeea abbbbaaaaaaa|   aeeeea   aaaaaddda|    aaaaa    aaddddda|              abdddda|              abdddda|              abbdddaa|              abbdddaa|              abbdddaa|              abbeeeea|              aeeeddaa|              aabdddaa|               adddda|               aaaaaa|                 a|||"],
"tooth":[["#4a3329","#fffff9","#8db69c","#4d7895","#e9dece","#abd3db","#ffffff","#3e7862"],
"||           aa|          abbaaa|          abbacaaa|          abaadcaa|          abaccca|         aabaccca|         abbaccca|         abbaaaca|         abba aaa|         abba   aaaaaaaaaaa|       aaaaaa aabbbbbbbbbbba|       abbbbaaabbbbbbbbbbbbaa|      aabbbbeaaaaabbbbbbbaaa|      abbaabeaaafaaaaaaaadda|      abaaaaeaaafgfffffdddda|      abaccaea afgfffffdddda|      abaccaea afgfffffdddda|     aabaccaea afgfffffddda|     abbaaaaea afgfffffddda|     abbbbbeba  aggffffddda|     abbbbbeaa  affffffddda|     abbbbbea   affffffddda|     hhhbbbea   affffffddaa|     abhhhhha   aafffffdfa|     abbbbeea    aaaaaaaa|     aabeeeaa|      aaaaaa|||"],
"baby":[["#4a3329","#ffb48e","#8db69c","#d1dfbb","#fffff9","#ffffff","#ffdfa4","#be926a","#785d4b","#d2654c"],
"||                  aaa|                  abba|                 abbbaa|                aabbba|          aaa aaabbbba|          acaaaabbbbba|          acddcaaaabbaa|         accccdddcaaabaa|          aacccccdcccaaa|         aaaaaacccccccccaa|         aeeeeaaaaccccccca|        aaeeeeeeeaaaacccca|        aeefeeeeeeeeaaaaaa|        aegfeeeeeddeeheaa|       aagffggeeeehihhea|       aggfggggeeeeehhea|       agffggggggeddhha|      aagffjjgggggdiiha|      aggfgjjjjghgghhea|      agffggjjjghihhha|      aggggggggggghiha|     aeggggggggghbhhea|      agggggggggbiiha|      aeggggggggghhha|       aaegggggghhhaa|         aaaehhhhhha|            aaaehea|               aaa||"],
"flower":[["#4a3329","#d2654c","#fffff9","#d0883a","#ffb48e","#3e7862","#8db69c","#fece5a"],
"||||           aaba      a|        abcbbbbbaaabbda   aa|        bccbbbbabccbdedaaaaa|       abbbeebbbccbbadefggga|   aa  abbbeebadebbbbbeagfga|   aaaa bbabbabbeabbbbdaaaa|   agggaaadbbbbaabbaaaabbbb|   agadcdhhhabcbeeeacccbbbba|   afcccdaddbccbbabbcaeebbba|   adhddddbbeebbbbbbbbeeebba|    ahddddbdeebbbbbabbbebbba|    ahaadaddbeabbbeabbbbbaba|     daaahhhbeeeeeeabbbaaaa|     bhaaaabadeeebaggaaaa|      aaaaaaaaabafcaaaa|         aacaaaffaaaca|         aaaccaaaaccaa|          aaaaaaaaaaaaa|          abbbahhabbba|          abbaaaaabbba|          aaaccccaaaaa|            acccccaaaa|            aacccca|             acaaa|             aaa|||"],
"plant":[["#4a3329","#8db69c","#3e7862","#d1dfbb","#fffff9","#ffb48e","#d2654c"],
"|||           aa           a|           abaa     aaaaa|          abbba   aabbbba|          abcbaa aabbbbba|          abccbaaabbbccba|           abcbaabbbccbaa|   aaaaaa  abccaabbccbba|    abbbbaaaabcaabccbbaa|    aabccbbaaaccaccbbaaaaaaaa|     abbbccbaaacccbaadddddda|     aabbbccba ccaaaddcccda|      aabbbccaac aaddccddaa|       aaabbbccc adccdddaa|         aaaabcc ccdddaaa|      aaaaaaaaaaaaaaaaaaaa|     aaeeeeeeeeeeffffffffaa|     aaffffffffffffffffffaa|      aaaaaaaaaaaaaaaaaaaa|        agggggggggggggga|        afffffffffffggga|        affefffffffgggga|         afefffffffggga|         afeffffffgggga|         affffffffgggga|         aaaafffffggaaa|            aaaaaaaa|||"],
"vase":[["#4a3329","#8db69c","#fffff9","#abd3db","#4d7895"],
"||            aaaaaaaa|          aabbbbbbbbaa|         aabbbbbbbbbbaa|          aabbbbbbbbba|           aaaaaaaaaa|           aacccccdda|            acccccda|            accccdda|            eeeeeeee|            accccdda|            accccdda|            acccccda|           accccccdda|          aaccccccddda|        aacccccccccdddaa|       eeeeccccccccceeeee|      aacceeeeeeeeeeeeddaa|      accccccccbbccccdddda|      accccccdbddbdccdddda|      acccccbbdeedbbcdddda|      acccccbbdeedbbcdddda|      accccccdeddedcddddca|       eeeeccccbbccddeeee|       aaeeeeeeeeeeeeeeaa|        aacccccccdddddaa|          aaaaaaaaaaaa|           aaaaaaaaaa|||"],
"pillow":[["#4a3329","#fffff9","#ffb48e","#be926a","#abd3db"],
"||||                       aaaa|                 aaaaaabbca|            aaaaabbbbbbbdba|         aaaabbbbbbbbbbcbba|       aaabbbbbbbbbbbbbcbba|  aaaaaabbbbbbbbbbbbbbbbeaa| aabbbbbbbbbbbbbbbbbbbbbeea| abccbbbbbbbbbbbbbbcbbbbeeea| aabbdbbbbbbbbbbbccccbbeeeea|  abbbbbbbbccccbccccccbeeeeea|   abbbbbbcbbcccccccccbeeeeea|   aabbbbccbcccccccccbbeeeeea|   abbbbbbcccccccccccbeeeeeea|   abbbbbbccccccccccbbeeeeeea|   aabbbbbbbcccccccbbeeeeeeeba|    abbbbbbbbbccccbbbeeeeedebaa|    abbbbbbbbbbbbbbeeeeeeeeddba|     abbbbbbbbbbbbeeeeeeeeeeeea|     aabbbbbbbbbbeeeeeeeaaaaaa|     abbcbbbbbbeeeeeeeaaa|     abbcbbbeeeeeeeeaaa|     abdbbbbbbaaaaaa|     acbbaaaaaa|     aaaa||||"],
"textile":[["#4a3329","#ffb48e","#d2654c","#fffff9","#8db69c","#ffdfa4","#785d4b","#3e7862"],
"|||||    aaaaaaaaaaaaaaaaaaaaaaa|   aabbbbbbbbbbbbcdbbebbbbba|   abbbddddddddbbcdffbcbbbba|   abbbbbbbbbbbbbcdffbcbbbbaa|   abbbcccccccccgcdffbgccccaa|   accccccccccccccdffbccccca|   accccccccccccccdffbccccca|    abccccccccccccdffbcccbaa|     aaaaaaaaaaaacdffbaaaaaa|     adddddddddddcdffbfdddda|     adddddddddddcdffbfdddda|     adddeeeeeeeecdffbgeeeeaa|     addddddddddfcdffbedddda|     adddddddddddcdffbfdddda|    aaaaaaaaaaaaacdffbaaaaaa|   aaeeeaaaaaaaaacdffbaaaeeaa|   aeeeeddddddddecdffbeeeeeea|   aeeeeeeeeeeeeecdffbeeeeeea|   aeeeggggggggggcdffbgggggga|   aeeeeeeeeeeeeecdffbeeeeeea|   ahhhhhhhhhhhhhcfffbhhhhhha|    aehhhhhhhhhhhgcccchhhheaa|     aaaaaaaaaaaaaaaaaaaaaa||||"],
"lamp":[["#4a3329","#3e7862","#fffff9","#8db69c","#ffdfa4","#fece5a"],
"||                       a|                      aaaa|                      abbbaa|                     abbbbba|                 aaaaaaabbba|                aaccdddaaaa|               aaccddddddaa|              aaccdddddddda|             aaccddddddddbaa|           aaadddddddddddbda|          aaaaaddddddddddbda|       aaaaaddaaaddddddddbda|      aabbbadaa aaadddddbbda|      abeebaaa aafaaaddbbbaa|      abeeba   aafffaaabbba|      aabbba    aafffaaaaba|       aaaaa     aaaaa  aaa|        addaa      a     aa|        addda|        aadda|         adda|        aaaaaaaa|      aabbbbbbbbaa|     aabbddddddbbaa|     abbbbbbbbbbbbaa|     aaaaaaaaaaaaaaa||||"],
"chair":[["#4a3329","#8db69c","#d1dfbb","#3e7862","#be926a"],
"|||            aaaaaaaa|         aaaaaaaaaaaaaa|       aabbbccccccbbbbbaa|       abbccccccccbbbbbba|      abbccbbbbbbbbbbbbbba|      abccbbbbbbbbbbbbbbba|      abcbbbbdbbbbdbbbbbba|     aabcbbbdddbbdddbbbbbaa|     aabbbbbddbbbbddbbbbbaa|    aaaabbbbbbbbbbbbbbbbaaaa|   aabbaabbbbbbbbbbbbbbaabbaa|  aabbbbabbbbbbbbbbbbbbabbbbaa|  abcbbbaaaaaaaaaaaaaaaabcbbba|  abcbbbaaaaaaaaaaaaaaaabcbbba|  abcbbbaccccccccccccccabcbbba|  abcbbbaccccccccccccccabcbbba|  abcbbbaccccccccccccccabcbbba|  abcbbbaccccccccccccccabcbbba|  abbbbbaaaaaaaaaaaaaaaabbbbba|  aabbbbaaaaaaaaaaaaaaaabbbbaa|   aaaaaaddddddddddddddaaaaaa|     aaddddddddddddddddddaa|      aaaaaaaaaaaaaaaaaaaa|       aeea          aeea|       aeea          aeea|       aaaa          aaaa|||"],
"decor":[["#4a3329","#abd3db","#4d7895","#fffff9","#fece5a","#be926a","#785d4b","#ffdfa4"],
"||             aaaaaa|           aaaabcaaaa|         aabbbbbccccbaa|        aabbddbbbcccccaa|       aabddddbbbccccccaa|      aabddbbbbaabccccccaa|      abddbbbbbaabccccccca|     aabddbbbbaaaabccccccaa|     abddbbbbbaeeabccccccba|     abddaaaaaaeeaaaaaaccca|     abddbaaeeeeeeeeaacccca|     abbbbbaaeeeeeeaaccccca|     abbbbbbaaeeeeaacccccca|     abbbbbbbaeeeeaacccccca|     aaaaaaaaaeaaeeaaaaaaaa|     aadddddaaaaaaaadddddaa|      aaddddaaddddaaadddaa|       aaddddddddddddddaa|       aaaddddddddddddaaa|        aaaaaaaaaaaaaaaa|        aaaaaaaaaaaaaaaa|       aafffffffffffgffaa|       affffhhhhhhhhffffa|      aaffffffffffffffffaa|      affffffffffffffffffa|     aaaaaaaaaaaaaaaaaaaaaa||||"],
"fan":[["#4a3329","#d1dfbb","#abd3db","#fffff9","#8db69c","#4d7895","#3e7862"],
"||             aaaaaa|           aaaabbaaaa|         aabbbaaaabbbaa|        aabaaaabcaaaabaa|       aabaaddefeefdaabaa|      aabadddfccccceddabaa|      abaaddceccccecddaaba|     aabadddceccccfddddabaa|     abadddddfaaaacdddddaba|     abadddddaaeeaadddddaba|     abaddbccaeeeeaffeddaba|     abacfeeeaeeeeacceedaba|     abafccccaeeeeacccfdaba|     abaeccccaaaaaacccfdaba|     aaaafcccceedfccccfaaaa|      abacfcccfbdeecceeaba|      aababfffcdddeeefabaa|       abaaddddddddeeaaba|       aabaaddddddddaabaa|        aabbaaaaaaaabbaa|          aabbbbbbbbaa|           aaaaaaaaaa|             aaaaaa|        aaaaaaaaaaaaaaaa|       aagbbbbbggggggggaa|       aaggggggggggggggaa|        aaaaaaaaaaaaaaaa|||"],
"basket":[["#4a3329","#be926a","#fffff9","#ffdfa4","#d0883a"],
"|||          aaaaaa|         abbbbbbaa|        abbbbbbbaaaa|        abbbbbaaa  aa|       abbbbaa      aa|       abbbaa        aa|       abbaa         aba|       aba            aba|    aaaaaaaaaaaaaaaaaaaaaaaa|  aaaaaaaaaaaaaaaaaaaaaaaaaaaa|  abcccccccccccccccccbbbbbbbba|  abbbbbbbbbbbbbbbbbbbbbbbbbba|  aaaaaaaaaaaaaaaaaaaaaaaaaaaa|    aaaaaaaaaaaaaaaaaaaaaaaa|    addddeddddedddedddebbbba|    aeeeeeeeeeeeeeeeeeeeeeea|    adddddedddedddedddebbbda|     addddedddedddedddebbba|     addddedddedddedddebbba|     aeeeeeeeeeeeeeeeeeeeee|     addddedddedddeddebbbda|      abbbeebbebbbebbebbba|      abbbbebbebbeebbebbba|      aaaaaeaaeaaeeaaeaaaa|||||"],
"box":[["#4a3329","#ffdfa4","#be926a","#8db69c","#3e7862","#fffff9"],
"||||                  aa|              aaaabbaa|           aaaabbbbbbbaa|        aaaabbbbbbbbbbbbaa|    aaaabbbbbbbbbbbbbbbbbbaa|   aabbbbbbbbbbbbbbbbbbbbbaaa|   aaabbbbbbbbbbbbbbbbaaaacca|   accaabbbbbbbbbbaaaaaccccca|   accccaabbbbbaaaaccccccccca|   aaccccaaaaaacccccccccccaaa|   aaacccccaccccccccccaaaadaa|   aaeaacccaccccccaaaaaddddaa|   aaeeeaacacccaaaaddddddddaa|   aaeeeeaaaaaaddddddaaaaddaa|   aaeeeeeeadddddaaaaafaaddaa|   aaeeeeeeadddaaaffcccaaddaa|   aaeeeeeeadddaacccfffaaddaa|   aaeeeeeeadddaaffffaaaaddaa|   aaeeeeeeadddaaaaaaadddddaa|   aaeeeeeeadddaaadddddddaaaa|     aaeeeeaddddddddddaaaa|      aaeeeaddddddaaaa|        aaeadddaaaa|         aaaaaa|           a|||"],
"kitchen":[["#4a3329","#be926a","#fffff9","#ffdfa4","#ffb48e","#d2654c"],
"||||             aaaaaa|            abbbbbba|            abbbbbba|            aaaaaaaa|          aaaaccccaaaa|        aaccccdcccccccaa|      aaccdddddcccccccccaa|     aaccdddcccccccccccccaa|   aaccccccccccccccccccccccaa|   aaaaaaaaaaaaaaaaaaaaaaaaaa|  aaaaaaaaaaaaaaaaaaaaaaaaaaaa| aabbaeeeeeeeeeeeeeeeeffffabbaa|  abbaeeeeeeeeeeeeeeeeffffabba|  aaaaeeceeeeeeeeeeeeeffffaaaa|     aeeceeeeeeeeeeeeeffffa|     aeeceeeeeeeeeeeeeffffa|     aeeceeeeeeeeeeeeeffffa|     aeeceeeeeeeeeeeeeffffa|     afeeeeeeeeeeeeeeeffffa|     afeeeeeeeeeeeeeffffffa|      afeeeeeeeefffffffffa|      aaaaaaaaaaaaaaaaaaaa|          aaaaaaaaaaaa|||||"],
"pen":[["#4a3329","#ffdfa4","#abd3db","#4d7895","#d2654c","#fece5a","#8db69c","#3e7862","#d1dfbb","#fffff9","#d0883a"],
"||        a|        aa       aaaaa|       aaba      acccaa|       aaaaa     adccca aa|       aeeea     acddda afaa|       aeeea    addcca aaffa|       aaeeaa   acddca affaa|        aeeea   dddccaaaffa|        aeeea  aacddd afffa|        aeeea  accccaaaffa|        aeeeaa accccaafffa|     aaaaaaaaaaaaaaaaaaaaaa|      aggggggggggggghhhhha|      agiggggggggggghhhhha|      agigaaaaaaaaaahhhhha|      agiiajjjjjjjjahhhhha|      aggiajjjjjjjjahhhhha|      aggiajjkkkkjjahhhhga|      aagiajjjjjjjjahhhhaa|       aggajjjjjjjjahhhha|       aggaaaaaaaaaahhhha|       aggggggggggghhhhha|       aggggggggggghhhhha|       aggggggghhhhhhhhga|       agghhhhhhhhhhhhhga|       aaaaaaaaaaaaaaaaaa||||"],
"books":[["#4a3329","#abd3db","#785d4b","#fffff9","#d2654c","#ffdfa4","#fece5a","#3e7862"],
"|||||    aaaaaaaaaaaaaaaaaaaaaa|   abbbbccccccccccccccccca|   abdbedddddddddddddddddba|   abdbedffffaaaaaaffffddfa|   abdbedddddaaggaaddddddfa|   abdbedddddaaggaaddddddba|   abbbbcccccaaggaacccccca|    aaaaaaaaaaaggaaaaaaaaaaa|      aeeeeeeaaggaaeeeeeeeeaa|     aaddebffaaggaafffffffffe|     aaddefddaaaaaaddddddddde|     aaddefddaaaaaaddddddddde|     aaddefddaaddaaddddddddde|      aeeeeeeeeeeeeeeeeeeeeec|     aaaaaaaaaaaaaaaaaaaaaaaa|   aaaaaaaaaaaaaaaaaaaaaaaa|   ahdheeeeeeeeeeeeeeeeeee|   ahdhedddddddddddddddddfa|   ahdhedffffffffffffffddfa|   ahdhedddddddddddddddddfa|   ahhhefffffffffffffffffba|   aahhhhhhhhhhhhhhhhhhhha|    aaaaaaaaaaaaaaaaaaaaaa||||"],
"bookmark":[["#4a3329","#d2654c","#ffdfa4","#ffb48e","#be926a","#fffff9","#8db69c","#3e7862"],
"||                  a|                 aaaa|          aaaa  aabbaa|         aaccaaaabbbbaa|         accddcaabbbbbaa|         acefcdabbbbbbba|         accfffabbbbbbba|        acdcfffaaabbbbba|        acdfffaaaabbbbba|        acdfffaaaabbbbbaaaa|       aadcfffffafffbbbadda|       acdffffffffffdcaadda|       acefggfffhffcdaaaddaa|       accgggffhhffdca addda|      acdcgghfhhcffdca addda|      aceffhhhhhhhcdcaaaddda|      acdffchhggggcca  aaaaa|     aadcfffhhhhgceca|     acdfffhcgcfffdca|     aceffhffffffcdaa|     accffhffffffdca|    accdccfffffffeca|    aacccdddcfffcdca|      aaacccddeccca|         aaaaccccca|            aaaacca|                aa|||"],
"brush":[["#4a3329","#ffdfa4","#8db69c","#d2654c","#3e7862","#fece5a","#785d4b","#4d7895","#e9dece"],
"|||             aa|         aaaaaaaaaaa|       aaabbbbbbbbbaaa      aa|      aabbbbbcddbbbbbbaa   aea|     aabbbbbcfffdbbbbbbaa aaeaa|     abbbbbbdffffbbbbbbbbaaeea|    abbgdgcbdfffdbbgcgcbaaeea|    abddddgbbdfdcbdcccgbaeeaa|   aabgddddbbbbbbbgccccaeeaa|   abbcdddgbbbbbbbccccaaeeaa|   abbbcgdbbbbbbbbbcgaaeeaaa|   abbbbbbbbbbbbbbbbbaeeaba|   abbbccbbbbbbbbbbbaeeaaba|   abbghhgbbbbbbbbaaaeaabba|   abchhhhcbbbbbbaaiaaabbaa|   abchhhhcbbbbbbaiiiaabaa|   abbghhgbbbbbbaaiiiaaaa|    abbccbbbbbaadaaiaaa|    abbbbbbbbbadddaaa|     abbbbbbbaddddda|      abbbbbbaddddda|      aabbbbbaddddaa|        abbbbaddaaa|         aaaaaaaa|            a||||"],
"notebook":[["#4a3329","#8db69c","#3e7862","#fffff9","#be926a","#ffdfa4","#ffb48e"],
"||                aaaaaaa|           aaaaaabbbbbba|     aaaaaaabbbbbbbbbbbaa|    aabbcbbbbbbbbbbbbbbaa|    abbbcbbbbbbbbaaaabbaa|    abbbbcbbaaaaaaddabbaa|   aacecbcbaadddddddabbba|  aeffecbcbbaddeeeedaabbaa|   ecccbbcbbadeedddddabbaa|    aabbbcbbaddddddddabbaa|     accbcbbaddddaaaaabbaa|   aeeeecbcbaaaaaabbbbbbaa|   ageeebbcbbbbbbbbbbbbbba|    aacbbbcbbbbbbbbbbbbbbaa|     aabbbcbbbbbbbbbbbbbbaa|     aaaebcbbbbbbbbbbbbbbaa|    eegfecbbbbbbbbbbbbbbbaa|    eeeacbbcbbbbbbbbbbbbbba|      abbbbcbbbbbbbbbbbbbbaa|      abcbbcbbbbbbbbbbbbbbaa|     aceeebcbbbbbbbbbbbbbaaa|     efgeebcbbbbbbbbaaaaaada|     aaacbbbcbaaaaaaagaaaaaa|       aaaaaaaadaaagggacccca|       aaadaaaaaacagggaaaaa|       aaaaacccccaagaaa|        accaaaaaa aa  a|         aaa||"],
"letter":[["#4a3329","#ffdfa4","#fffff9","#be926a","#d2654c"],
"|||               aa|             aabbaa|            aabbbbaa|          aabbbbbbbbaa|      aaaaaaaaaaaaaaaaaaaa|      acccccccccccccccccca|     aaccccccccccccccccccaa|    aaaccddddddddddddccccaaa|  aabbaccccccccccccccccccabbaa|  aaabaccccccccccccccccccabaaa|  acaaaccddddddddddddddccaaaca|  acccaaccccccccccccccccaaccca|  accccaaaddddaaaaccccaaacccca|  accccccaadaaeeeeaccaacccccca|  accccccccaaeeeeeeaacccccccca|  acccccccccaecccceaccccccccca|  accccccccaaecccceaacccccccca|  acccccccaaaeecceeaaaccccccca|  accccccaabaeeeeeeabaacccccca|  acccccaabbbaeeeeabbbaaccccca|  acccaabbbbbbaaaabbbbbbaaccca|  accaabbbbbbbbbbbbbbbbbbaacca|  aaabbbbbbbbbbbbbbbbbbbbbbaaa|  aaaaaaaaaaaaaaaaaaaaaaaaaaaa|||||"],
"yarn":[["#4a3329","#3e7862","#ffdfa4","#ffb48e","#9c4b3f","#d2654c"],
"|       a                 aaaa|     aaaaa              abbba|     abbba              abbba|     abbba              aabaa|     aaaaaa             aaaa|       aacaaaaaaaa     aaca|        aaaaadddeaaa   acca|        aadddddfdddaaaaaca|       aadddddfddddfdaacca|      addddddfddddfdddaaaa|     aeffdddffdddfdddddea|    aaddffeffdddfdddddfaa|    adddddddffdfdddddedda|    afeffdddddffddddedddaa|    adddfffdddddffdfdddfaa|   aaddddddefddddfedddfdda|   aeffdddddffdddddfdfddda|    adffffddddfdddddedddda|    adddffffdddfdddddfddaa|    adddfddfedddfddddfdda|    aadfdddfdfdddfddddeda|     adfdddfddffddeddddea|     aedddfdddffdddfddaa|      aaddfdddfdfddffda|       aafdddffdffddaa      ff|        aaaddfdddedfff   fffff|          aaeaaaaaa ffffffff|              a|||"],
"toy":[["#4a3329","#be926a","#ffdfa4","#fffff9","#d2654c"],
"|||        a      a       a|      aaaaaaaaaaaaaaaaaaaa|     abbbbaaccccccccaabbbba|    abbbbaccccccccccccabbbba|    abbbaccccccccccccccabbba|    abbaccccccccccccccccabba|    abbaccccccccccccccccabba|     aaacccaaccccccaacccaaa|      acccaaaaccccaaaaccca|      accccaaccccccaacccca|      aacccccdaaaadcccccaa|       accccddaaaaddcccca|       accccdddbbdddcccca|        acccddbbbbddccca|        aacccddddddcccaa|       aabaaccccccccaabaa|       abbbaaaaaaaaaabbba|     aaaaaaaeeaaaaeeaaaaaaa|    abbbbbbaeeeeeeeeabbbbbba|    abbcccbaaaaaaaaaabbcccba|    abccccbaaccccccaabccccba|    abccccbaaccccccaabccccba|    abcccbbaaccccccaabcccbba|    abbbbbbabaaccaababbbbbba|     aaaaaaaaaaaaaaaaaaaaaa||||"],
"model":[["#4a3329","#d2654c","#ffdfa4","#fffff9","#abd3db","#be926a"],
"|||               aa|              abaa  aaaa|             abbbbaaaccaa|           aabbbbbbaaccaa|          aabbbbbbbbaacaa|         aabbbaaaabbbaaaa|        aabbbaaddaabbbaaa|       abbbbaaddddaabbbba|     aabbbbaadaaaadaabbbba|    aabbbbacddaeeaddcabbbbaa|   aabbbaacddaaeeaaddcaabbbaa|  aabbbaacddddaeeaddddcaabbbaa|   aabaacdddddaaaadddddcaabaa|    aaacddddddddddddddddcaaa|     aadddaaaaadddaaaaaddaa|     aaddaaaaaaadaaadaaadaa|     aaddafffffadaaedeeadaa|     aaddafffffadadddddadaa|     aaddafffffadaaedeeadaa|     aaddafffffadaaedeeadaa|     aaddafffffaddaaaaaadaa|     aaddafffffadddddddddaa|     aaddafffffadddddddddaa|     aaddafffffadddddddddaa|     aaaaaaaaaaaaaaaaaaaaaa||||"],
"puzzle":[["#4a3329","#8db69c","#d1dfbb"],
"||            aaaa|           abbbba|          abbbbbaa|          abbbbbba    aaa|          abbbbbbaaaaaaba|          aabbbbbabbbbbba|     aaaaaabcbbbbbbbbbbba|   aaabccccccbbbbbbbbbbbaa|    abcccbbbbbbbbbbbbbbbba|    abbbbbbbbbbbbbbbbbbbaa|    abbbbbbbbbbbbbbbbaaaaa|    abbbbbbbbbbbbbbbba|    abbbbbbbbbbbbbbbba|  aaaabbbbbbbbbbbbbbba| abbbbbbbbbbbbbbbbbbba|aabbbbbbbbbbbbbbbbbbba|abbbbbbbbbbbbbbbbbbbbbaa aa|abbbbbbbbbbbbbbbbbbbbbbaaba|aabbbbbbbbbbbbbbbbbbbbbbbbaa| abbbbabbbbbbbbbbbbbbbbbbbba|  aaaaacbbbbbbbaaaaabbbbbbba|      accbbbbba     abbbbbba|      accbbbbaa     abbbbbba|      accbbbba      abbbaaaa|      aaccccbaa     aaaaa|       abbbbbaa|       aaaaaaa|       a||"],
"pet":[["#4a3329","#be926a","#fffff9","#ffb48e"],
"|||           a        a|         aaaaa    aaaaa|         abbbaa  aacbba|         accbba  abcbba|         abcbba  abcbba|    aa   abbbba  abbbba   aa|   aabaa abbbba  abbbba aabaa|   abbba  abbba  abbbaa abcbaa|   acbbba aaaaa  aaaaa abcbbaa|   abcbba   a      a   abbbba|   abbbbaa   aaaaaa   aabbbba|   aabbbaa  adddddda  aabbbaa|    aabba  adddddddda  abbaa|     aaa  adddddddddda  aaa|         aaddddddddddaa|        aaddccccccccddaa|       aaddccccccccccddaa|      aaddddccccccccddddaa|      addddddccccccdddddda|      adddddddccccddddddda|     aaddddddddccddddddddda|      addddddddddddddddddda|      addddddddaaaddddddda|       aaddaaaa  aaadddaaa|        aaaa        aaaa||||"],
"medal":[["#4a3329","#d2654c","#ffb48e","#fece5a","#d0883a","#fffff9","#ffdfa4"],
"|||    aaaaaaaaa      aaaaaaaaa|     abccbbba      abbbccba|     aabcbbbaa    abbbbcbaa|      abccbbba    abbbccba|       abcbbbba  abbbbcba|       abccbbba  abbbccaa|        abccbbbaabbbccba|        aabcaaaaaaaacbaa|         aaaddddddddaaa|         aadeeeeeeeedaa|        aadfeggaaggeedaa|       aadffgggaaggggeda|       adffgggaaaagggeeda|       adfggggaddaggggeda|      aaeeaaaaaddaaaaaeeaa|      adegaaddddddddaageda|      adeggaaddddddaaggeda|      adegggaaddddaagggeda|      aaeegggaddddagggeda|       adeggaadaadaaggeda|       adeegaaaaaaaageeda|        adeeaaggggaaeeda|        aadeeggggggeedaa|         aaddeeeeeeddaa|           aaddddddaa|            aaaaaaaa|||"],
"bird":[["#4a3329","#fffff9","#785d4b","#e9dece","#ffdfa4","#3e7862"],
"|              aaaa|              abba|             aabbba|             abbbbaaaa|             abbbbcdbba|            abbbbdcbbbaaa|            abbbbcdbbdebba|           aabbbddbbbcbbba|           acdbbcbbbcdbbbaaa|           abcdddbbddbbbcddbaa|          aabbdcbbdcbbbeddddba|          fbbbdcdbcbbbedddddba|          ffbbcbdcdbbddddddbaa|         abffddbdecdddddddbaa|         abbffbdcbbccddddbaa|        aaabcdffbbdcdccdba|        afaacbdffdcddddca|        affaadebfffddbaa|       aaaffaabdcdfffaa|       abaaffaaadddaf|      aebbaafffaaaaa|      abbbbbaafffaa|      aebbbbbaaaaa|       abbbeeeea|       aaeeeeeaa|        aaeeaaa|          aa||||"],
"racket":[["#4a3329","#d2654c","#be926a","#d1dfbb","#fffff9","#3e7862"],
"|||                  aaaaaa|                aaabbbbbaa|               aabaaacaabaa|              aabaadddecaba|              abaeedcedeaaa|             abadeedecdedaaa|            aaaaedcedddceaba|            abaeeddddedddaaa|            abceddecdddeafa|            aaaddededceeaba|            abaddcdecedaaaa|            abceedddeeeaba|            abaadedcdeabaa|            aabbaddeaabaa|             aabaaaabbaa|            aeaaabbaaa|           aaea aaaaaaaaa|          aaaa     aadddda|         aaffa     eeeddda|        aacfa      adeeddaa|        affba      adddeda|       afcaa       adddeda|       aafa         aaaeea|        aa            a|||||"],
"steam":[["#4d7895","#4a3329","#fffff9","#e9dece","#8db69c","#785d4b","#3e7862","#d2654c","#ffdfa4"],
"||         a   a|          a   a    a|          a   a     a|         a   a      a|        a   a      a|        a   a     a|         a   a    a|                   a|        bbbbbbbb|      bbccccccccbb      bb|     bccbbbbbbbbccb    bccb|    bccbffffffffbccb   bccbbb|     bccbbbbbbbbccb   bccbccb|     bbbccccccccbbb  bccbccbebb|     beebbbbbbbbeeb  bccbcbdcdb|     beeeeeeeeeeggb bccdcbdcdb|     beceeeeeeeeggb bdccbdddb|     beceeeeeeeeggb  bbddcdb|     becebbbbbbeggb bggbbdb|     beebchhccbeggb bbbggb|     beebcccccbeggb  biiib|     beebbbbbbbeggb  biib|     beeeeeeeeeeggb   bb|      beeeeeeeeggb|      beeeeeeeeggb|       bbbbbbbbbb||||"],
"kitbag":[["#785d4b","#4a3329","#3e7862","#8db69c","#d1dfbb","#fffff9","#d2654c"],
"||||             a|         aaaaaaaa|        aaaa    aaa|       aaaa       aa|       aaa       baabbb|       aaabbbbbbbbbaacbbb|      baaaccccccccccaaccbb|     bbaaabbbbbbbbbbaabbbbb|    bddaaaddddddddbccbbddbb|   bdddaaaddddddddbccccbddbb|   bdddaaaddddddddbccbccbddb|   bdddabbbbbbbbbbbbcbbcbbdbb|   bdeeabffffffffffbccbccbdbb|   bdedabbbbbbbbbbbbcccbcbdbb|   bdedabfffffffbffbcccbcbdbb|   bdedabfffggggfffbcccbcbdbb|   bdedabfffggggfffbcccbcbdbbb|   bdddabffffffffffbcccbcbdbbb|   bddddbbbbbbbbbbbbcccbcbbccb|   bbddddddddddddddbcccccbbccb|   bcbbbbbbbbbbbbbbbbbbbbbcbbb|   bbbbbbbcccccccccccbbbbbb|         bbbbbbbbbbbbbb|||||"],
"spool":[["#4a3329","#fffff9","#785d4b","#3e7862","#ffb48e","#8db69c","#9c4b3f","#d1dfbb"],
"||||              aaaa|           aaaabbaaa|         aabbbbbbbbba|       aabbbbaaabbbbba|      aabbaaaccccabbbaa|     abbbaaccccccabbbaa|    abbbacccccccccabbaaa|   aabbacccccccccabbaada  aa|   abbbaccccccccaabbaddaaaea|   abbaccccccccaabbaaddaaeeea|   abbbacccccaabbbaaddaaeeeeaa|   abbbaaaaaaabbbaaddaaeeeeeea|   aabbbbbbbbbbaaffdaaeegeeeeaa|   aaabbbbbbbaaafffaaeeeegeeaa|    aaaaaaaaafffffaaeeeeeeaa|    aafhhhhfffffaaeeegeeeaa|     affhhhhffaaaeeeeegeaa|     aaaaaaaaaaeeegeeeeaaa|      aaeaaeeeeeeegeeeaaa|      aaeegeeegeeeegeaaa|       aaeeeeeegeeeeaaa|       aaeegeeeeeeaaaa|        aaaeeeeaaaaa|          aaaaaaa||||"],
"shirt":[["#4a3329","#abd3db","#fffff9","#ffffff","#4d7895","#d2654c"],
"|||           a        a|         aaaaa    aaaaa|      aaabbacaaaaaacabbaaa|      abbddaaccccccaabbbba|     abbddbbaaccccaabbbeeea|    aabbbbbbbaaccaabbbeeeea|    abbbbbbbbbbaabbbbbeeeeea|   aacbbbbbbbbbbbbbbbbeeeecca|   abccbbbbbbbbbbfbbbbeeeccea|  abbbbccbbbbbbbfffffbeccceeea|   aabbbcabbbbbbbfffbeeceeeaa|    aabbaabbbbbbbbbbbeeaeeaa|      aa abbbbbbbbbbbee aa|       a abbbbbbbbbbbee a|         abbbbbbbbbbbee|         abbbbbbbbbbbee|        aabbbbbbbbbbbeea|        aabbbbbbbbbbbeea|        aabbbbbbbbbbeeea|        abbbbbbbbbbbeeea|        abbbbbbbbbbbeeea|        acccccccccccccca|        abbbbbbbbbbeeeea|        abbbbbbbbbeeeeea|        aaaaaaaaaaaaaaaa||||"],
"shoe":[["#4a3329","#fffff9","#3e7862","#8db69c","#ffb48e","#ffdfa4"],
"|||||||             aaa|             abaa|     a       aaaa|    aaaa   aaaabba|    abbaaaaaabbbaaa|    abbbabbbbbaaaba|    abbbbbbbbaabaaaaa|   aaaaabbbbbbaaaaaaa|   acccaaaaaaaaaadaaaa|   acccaaaaaaddaaaaabaa|   accccaadddaaabaabbbaaaa|   acccccaaaaaabbbbbbbbeeaaa|   accccccaaccaabbbbbbeeeeba|  aaaaaaaaaaaaaaabbbbbbbbbaaa|   affaaaaaaaaaaaaaaaaaaaaafa|   afffffaaaaaaaafffffffffffa|   affffffffffffffffffffffffa|   aaaaaaaaaffffffffffaaaaaaa|         aaaaaaaaaaaaaaa||||||"],
"socks":[["#4a3329","#fffff9","#d2654c","#8db69c","#d1dfbb","#ffdfa4"],
"|||              aaaa|              abbaaaaa|              abbbbbbbaaaa|             acccccbbbbbba|             abbbbccccccba|             aaabbbbbbccca|             aaaaaaabbbba|             adedddaaaaaa|             adeddddddda|             adeddddddda|             aeeddddddda|            adeeddddddda|            adeddddddda|           aaddddddddda|        aaaaddddaaaddda|      aaadddddddaffaaaa|    aaaaddddddddafffffa|   aaffaaddddddddafffa|   affffaddddddddaafaa|   affffadddddddddaaa|  aaffffadddddddddaa|  aaffffadddddddaaa|   aafffadddaaaa|    aaafaaaaa|       aa||||"],
"basketball":[["#4a3329","#e78953","#ffdfa4","#d2654c"],
"|||               aa|           aaaaaaaaaa|         aabbbbbaabbbaa|        aabbbbbbabbbbbaa|       ababbbbbbabbbbbbba|      abbaabbbbaabbbbbbbba|     aabbbaabbbabbbbbbbaaaa|     abcbbbabbabbbbbbbaabda|    abccbbbbaaabbbbbbaabbdba|    abcbbbbaaabbbbbaabbbbdda|    abbaaaaabaabbbaabbbbddda|    aaaabbbbbbaabaabbbbbddda|   aabbbbbbbbbbaaabbbbbbdddaa|   aabbbbbbbbbaaabbbbbbddddaa|    abbbbbbbbaabaabbbaaaaaaaa|    abbbbbbbaabbbaaaabddddda|    abbbbbbabbbbbaaabbddddba|    abbbbaabbbbbbababdddddba|     abbaabbbbbbabbbaddddba|     aaaabbbbbbaabddaadddaa|      abbbbbbbbadddddaadba|       abbbbdddaddddddaba|        aadddddaddddddaa|         aadddadddddbaa|           aaaaddaaaa|               aa|||"],
"ball":[["#4a3329","#d1dfbb","#ffffff","#fffff9","#8db69c"],
"||||             aaaaaa|          aaaabbbbaaaa|         aabbbbbbbbbbaa|        abbbcbbbbbbbbbba|       abbbccbbbbbbbbbbba|      abbccbbbbbbbbbbbbbba|     aabbcbbbbbbbddddddbbaa|     abbbbbbbbbddddddddddea|     dbbbbbbbbdddbbbbbbddda|    adbbbbbbbbddbbbbbbbbedda|    addbbbbbbddbbbbbbbbbeeba|    adddbbbbddbbbbbbbbbeeeba|    abddbbbddbbbbbbbbbbeeeba|    abbddddddbbbbbbbbbeeeeba|    aabbdddbbbbbbbbbbeeeeeaa|     abbbbbbbdddddbbbeeeeea|     abbbbddddddddddeeeeeea|     aabddddbbbbbbdddeeeeaa|      ddddbbbbeeeeedddeeba|       deeeeeeeeeeeeddeea|        aeeeeeeeeeeeedda|         aaeeeeeeeeeedd|          aaaeeeeeaaaa|             aaaaaa||||"],
"soccer":[["#4a3329","#354b50","#fffff9","#e9dece"],
"|||               aa|           aaaaaaaaaa|         aaaaaabbaaacaa|        aaaabbbbbaacccaa|       accaaaaaaaacccccca|      accaacaaaaccccccccca|     aacaacccccaccccccccaaa|     accaccccccaccccccccaaa|    accaccccccaaacccccccabaa|    aaaccccccaabaaaccccaabaa|    aaacccccaabbbbaacccabbba|    abbaccaabbbbbbbaaaaaabba|   aabbaaaaabbbbbbbacccaabaaa|   aabbacccaabbbbbbaccccaaaaa|    abbaccccabbbbbbacccddaaa|    abbaccccaabbbbaccccdaaaa|    aaacccccaaaaaaacccddadca|    acaacccaacccccaacddaadca|     acaaccaccccccccaddadda|     aacaaaccccccccddaaadaa|      accaaccaaaaadddaaaca|       accccabbbbaaaaadca|        aacaabbbbbaaddaa|         aaaabbbbbaacaa|           aaaaaaaaaa|               aa|||"],
"yoga":[["#4a3329","#ffb48e","#bb9cb1","#fffff9","#3e7862","#8db69c","#d1dfbb"],
"|||                  aaaa|                aaabbbaa|             aaacabdddba|           aaacccaddbddaa|        aaaaccdccabddddba|      aaeeacdddccabdbdbba|     aaaeeadccccccadddbba|   aaccaeeeaccccccaabbba|   acddaaeeacccccccaaaa|  accdccaeeeaccccccaaffa|  acccccaaeeaccccaaafffa|  aacccccaeeaacaaffffggaa|   acccccaeeeaafffffffgfa|   aacccccaeaaffffffffggfa|    aaccaaaaaffffffffffggaa|     aaaafgfffffffffffffggaa|       aafggfffffffffffffggaaa|        affgfffffffffffffffgfaaa|        aaffgfffffffffffffffaaa|         affggffffffffffffaaa|         aaffggfffffffffaa|          affffgggffffaa|          aafffffffaaa|           aaafffaaa|             aaaaa||||"],
"fitness":[["#4a3329","#4d7895","#fffff9","#abd3db","#e9dece"],
"||||                 aaa|                abbba aaa|                acbbaadda|                abcbbaddaa|                 acbbaddda|                 abcbbaddaa|     aa           accbaadda|    aaba          aacbbaddda|   abbbaa        aaaccbaadda|   aacbba      aaacaacbbaddda|    accbba   aaaccceabbbaadda|   aaacbba aaaccceeeaabbbadda|  addabcbbaaccceeeaa abbbaaaa|  adddacbbaeceeeaaa  aabbba|  aaddabcbbaeeaaa     abbbaa|   adddacbbaaaa       aabbba|   aaddabbbba          abbaa|    adddabbbaa          aaa|    aaddaabbba|     adddabbbaa|      addaabbba|      addaabbbaa|       aaaaabbba|           abaa|            aa|||"],
"cap":[["#4a3329","#fece5a","#3e7862","#8db69c","#d1dfbb","#fffff9","#ffdfa4"],
"||||            aaa|            abaaa|         aaaabacaaaa|        aaddaaaccccaa|       addddacccccccaaa|      addeedaccccccccaa|     adeeddaacccccccccaa|     adedddaccccffcffcaaa|    adeddddaccccfffffccaa|    adeddddacccccffffccca|    aeeddddaccccccfccccca|    aeeddddaccccccccccccaa|    addddddaccccccccccaaaa|   aaddddddaccccccaaaaaggaa|   aaddddddacccaaaagggggggga|     aaadddacaaaggggggggggggaa|       aaadaagggggggggggggggaa|         aaaaagggggggggggggaa|             aaaaagggggggaaa|                 aaaaaaaaa|                     a|||||||"],
"tent":[["#785d4b","#4a3329","#d2654c","#8db69c","#ffdfa4","#354b50","#4d7895"],
"||          a    aa|          aa   bb|           a  abbccc|            ababbcccccc|            aabbbccc|            aabbbbbb|           baaabbddbab|           aaeabddddaa|          baeeaadddddab|         baeeeeabddddda|         aaeeeeeabddddab|        baeeebeeabddddda|        aaeebbeeeabddddab|       baeeebbbeeaadddddab|      baeeebbfbeeeabddddaa|      aaeeebgfbbeeaadddddab|     baeeebbgffbeeeabddddaa|     aaeeebfgffbbeeeadddddab|    baeeebbggfffbeeeabddddaa|    aeeeebfggfffbeeeeabddddab|   baeeebffggffffbeeeaaddddaa|  baeeeebfgggffffbeeeeabddddab|  aaeeebffgggfffffbeeeaaddddda| babbbbbbbbbbbbbbbbbbbbabbbbbab| a                      a| a                      a||||"],
"cycle":[["#3e7862","#4a3329","#fffff9","#abd3db","#ffdfa4"],
"|||||||         aaaaa      aaaaa|         aaaaa      aaaaa|           a        aa|           a        aa|          aaaaaaaaaaaa|          aaa       aaa|          aaa      aaaa|      bbbaa aa    aa aabbb|    bbbccaabaa    aabbaccbbb|   bbccccacbba   aabbcaacccbb|  bbcddcaaccbaa aabbddaaccccbb|  bddcccaacccabbbabcdccacccccb|  bdccccaccccbeebbbdcccaaccccb| bbdcccaaaaaabebebbdcccaaccccbb|  bcccccaaaaabebbbbccccccccccb|  bccccccccccbbbb bccccccccccb|  bccccccccccb  bbbccccccccccb|   bccccccccb   bbbbccccccccb|    bbccccbb        bbccccbb|     bbbbbb          bbbbbb|||||"],
"swim":[["#4d7895","#4a3329","#ffdfa4","#abd3db","#fffff9","#3e7862"],
"||||           aaaaaaaaaa|        aaaaaaaaaaaaaaaa|      aaaaaaaaaaaaaaaaaaaa|     aaaaaa          aaaaaa|    aaaa                aaaa|   aaa                   aaaa|   aaa                    aaa|  aabbbbbbb           bbbbbbaa|  bbccccccbbbb    bbbbbcccccbb|  bccbbbbbbccbbbbbcccbbbbbbccb|  bbcbddddbbccccccccbbddddbcbb|   bcbdddeedbccccccbdddeedbcb|   bcbdeeeddbccccccbddeeddbcb|   bcbdedddbbcbbbbcbdeedddbcb|   bcbdddddbcbbbbbbbbdddddbcb|   bccbbbbbccb    bcbbbbbbcbb|    bbcbbcccb     bbccbbccbb|     bbccccbb      bbccccbb|      bbbbbb        bbbbbb||      ffff       fff|     ff  ff     ff fff    f|     f    fff ff     ffffff|            fff       ffff||||"],
"hike":[["#4a3329","#fece5a","#fffff9","#4d7895","#8db69c","#3e7862","#785d4b"],
"|||        aaaaa|        abbbaa|       aabbbba     a|        abbbba    aaa|        abbba    aaca|         aaaa    accaa|          a     aaccca|          aa    accccaa|         aaa   aaaccaaa|         aaaa  aaaaaaaaa|        aaaaaaaaddaaddaa|       aaaeeaaaddddadddda|       aaaaaaaddddddddddaa|      aaeeeaeaddddddddddda|      aaaeaaeaaddddddddddaa|     aafaeaeeeaddddddddddda|    aaffaaeeeeaaddddddddddaa|    aafffaeeeeeaddddddddddda|   aaffffaaeeeeeaddddddddddda|   aafggffaeeeeeaddddddddddda|  aaaaggaaaaeeeeeaddddddddddda| aaaaaggaaaaaaaaaaaaaaaaaaaaaaa|      gg|      gg|      gg|      gg|||"],
"camera":[["#4a3329","#e9dece","#d2654c","#fffff9","#fece5a","#3e7862","#354b50","#4d7895"],
"|||||             aaaaaaaa|     aaaaa  abbbbbbbba|    accccca abddddddba|    acccccaabbbbbbbbbba|   aaaaaaaaaaaaaaaaaaaaaaaaaa|   abdddddbbbbbbbbbbbbbeeebba|   abbbbbbbbbaaaaaabbbbbbbbba|   aaaaaaaabaddddddabaaaaaaaa|   afffffabadaggggadabafffffa|   afffffadaggahhaggadafffffa|   affffadagddggggghgadaffffa|   affffadagdggggggggadaffffa|   affffadagggggggghgadaffffa|   affffadagggggggghgadaffffa|   affffadaggggggghggadaffffa|   afffffadaggghhgggadafffffa|   afffffabadaggggadabafffffa|   aaaaaaaabaddddddabaaaaaaaa|   abbbbbbbbbaaaaaabbbbbbbbba|   abbbbbbbbbbbbbbbbbbbbbbbba|    aaaaaaaaaaaaaaaaaaaaaaaa||||||"],
"bag":[["#4a3329","#354b50","#fffff9","#ffdfa4","#be926a","#8db69c","#fece5a","#3e7862"],
"|||             aaaaaa|           aaaaaaaaaa|          aabbbbbbbbaa|          abbccccccbba|      aaaaaaaaaaaaaaaaaaaa|    aaaaaaaaaaaaaaaaaaaaaaaa|   aadccccccccccccccdddddddaa|   addccccccccccccccdddddddda|   adddddddddaaaaaaddddddddda|   adddddddddaccccaddddddddda|   addddaaaddaccccaddaaadddda|   aaddaaaaadaaaaaadaaaaaddda|   aaddaaeeaddddddddaeeaaddaa|   aaddaaeeaddddddddaeeaaddaa|   aaaaaaaaaddddddddaaaaaaaaa|   aaafagggaaaaaaaaaagggafaaa|   aaafaaaaaaffffffaaaaaafaaa|   aaafaaaaaffffffffaaaaafaaa|   aaafaaaaaffffffffaaaaafaaa|   aaaffaaaffffffffffaaaffaaa|   aaaffffffffffffffffffffaaa|    ahaaaaaaaaaaaaaaaaaaaaaa|    ahhhhhhhhhhhhhhhhhhhhhha|     aaaaaaaaaaaaaaaaaaaaaa|||||"],
"tripod":[["#4a3329","#8db69c","#354b50","#fece5a","#be926a","#88999d"],
"|||         aaaaaaaaaaaaaa|         abbbbbbbbbbbba|         abbbbbbbbbbbba|         abbbbbbbbbbbba|         aaaaaaaaaaaaaa|           aaccaaccaa|           aacaddacaaaa aaaaaa|           aacaddacaaaaaaeeeea|           aaccaaccaa  aaeeeea|            acccccca    aaaaaa|            aaaaaaaa|            affffffa|            affffffa|           affaffaffa|          affaaffaaffa|         aaff affaaffaa|         affa affa affa|       aaffa aaaaaa affaa|       aaaf   affa   faaa|       afaa   affa   aafa|      affa    affa    affa|     affa     affa     affa|     affa     affa     affa|    affa      affa      affa|    aaa       affa       aaa|    aa        aaa         aa|||"],
"blower":[["#4a3329","#354b50","#d2654c","#4d7895","#abd3db"],
"||||                       aa|                      abaa|                     abba|                    aabaa|                   aabba|                  aabba|               aaaabbaa|              aaccaaba|            aaaacccaa|          aaadddaaccca|        aadeeeeddaacaa|       aadeeededddaaa|      aadeedddddddda|      adeedddddddddaa|     addddddddddddda|     adbddddddddddda|     adbbdddddddddba|     adbbbdddddddbda|     adbbbbdddddbbaa|      abbbbbbbbbbda|      aabbbbbbbbdaa|       aabbbbbbdda|        aadbbbdda|          aaaaaa||||"],
"strap":[["#4a3329","#be926a","#ffdfa4","#3e7862","#fffff9"],
"||||                aaaa|            aaaaaaaaaaaa|          aaabbbbbbbbbbaaa|        aabbbbbbbbbbcbbbbaa|       aabbbbbbbbbbbccccbba|      aabbbccbbbaaaaabbccbba|     abbbccbbaaa     aabccba|    aabccbbaaa         abcba|    abbcbbaa           abcba|    abcbba             abcba|   abbcbaa            aabcba|   abbcba            aabbbba|   abccaa           aabbbbaa|   abcaaaa      aaaabbbbbba|   aaaaddaa   aadabbbbbbba|   adddddda aaadddabbbbaa|   adddddda adddddaabbaa|   adddddda addddddaaa|    adddddaaaadddddda|    addaaaaeaadddddaa|    aaaaaaeeeaaddaa|      aaeaeeeaaaaa|      aaeeaaa  a|       aeea|       aaa|||"],
"card":[["#4a3329","#354b50","#fece5a","#d2654c","#fffff9","#88999d"],
"|         aa|         aaaaaaa|         abbbbbaaaaa|        abbbcbbbbbbaaaaa|        abbccbccbbbbbbba|        abbccbcbbcbccbbba|        abbcbbcbccbccbbba|       aabbbbbcbccbcbbbbba|       abbbbbbbbbbbcbbbbba|       abaaaaaabbbbbbbbbbba|       abaddddaaaaabbbbbbba|       abadddddddddaaaaabba|      aaaadddddddddddddaaaa|      abaaaddddddddddddaba|      abaeaaaaaadddddddaba|      abaeeeeeeaaaaadddaba|      abaeeeeeeeeeeeaaaaba|     aaaafffffeeeeeeeeaaaa|     abaeeeeeffffffeeeaba|     abaeffeeeeeefffeeaba|     abaeffffffeeeeeeeaba|    aabaeeeeeeeeeeeeeeaba|    abaaaeeeeeeeeeeeeabaa|    abbbaaaaaeeeeeeeeaba|    abbbbbbbaaaaaaeeeaba|    aaaaaabbbbbbbaaaaaba|         aaaaabbbbbbbbba|              aaaaabbba|                  aaaaa||"],
"scope":[["#4a3329","#8db69c","#4d7895","#abd3db","#fece5a","#354b50","#ffdfa4","#785d4b"],
"||                      aa|                   aaabaa|                  aabbbba|                  abbbbba|                aaabbbbbba|             aaacccabbbbba|           aaaccddcabbbbbaa|        aaaccddddccaabbbbba|       aaccdddccccccabbbbbaa|      aaadddccccccccabbbbbba|      aeaacccccccccccabbbbba|      aeeacccccacccccabbbbaa|    aaaaeacccaaaaacccaabaaa|   afffaeeacaagggaaaa aaa|    affaeeacaggggaa|    afffaeaaaaggga|    aaaaaaaaaaagaah|     aa  a ahhaaahhh|           hhh hh hhh|           hh  hh  hh|          hhh  hh   hh|          hh   hh    hh|         hh    hh    hhh|        hhh    hh     hhh|        hh     hh      hhh|       hh       hh      h|       hh       hh|                h||"],
"print":[["#4a3329","#fffff9","#abd3db","#8db69c","#d1dfbb","#fece5a","#3e7862"],
"||        aaaaaaaaaaaaaaaa|       aabbbbbbbbbbbbbbaa|       aabbbbbbbbbbbbbbaa|       aaccccccccccccbbaa|       aabbbbbbbbbbbbbbaa|       aabbbbbbbbbbbbbbaa|    aaaaaaaaaaaaaaaaaaaaaaaa|   aaddddddddddddddddddddddaa|   addeeeeeeeeeeeeeeeeeddddda|   addddddddddddddddddffdddda|   addddddddddddddddddffdddda|   adddddddddddddddddddddddda|   aaaaaaaaaaaaaaaaaaaaaaaaaa|   aaggggggggggggggggggggggaa|   aaggggggggggggggggggggggaa|   aaggaaaaaaaaaaaaaaaaaaggaa|   aaggabaaaaaaaaaaaaaabaggaa|   aaggabaccccccccccccabaggaa|   aaggabacccgccccccccabaggaa|   aaaaabaccgggcccggccabaaaaa|    aaaabacggggggggggcabaaaa|      abbaggggggggggggabba|      abbaaaaaaaaaaaaaabba|      abbbbbbbbbbbbbbbbbba|      abbbbbbbbbbbbbbbbbba|     aaaaaaaaaaaaaaaaaaaaa|      aaaaaaaaaaaaaaaaaaaa|||"],
"flash":[["#4a3329","#4d7895","#fffff9","#ffdfa4","#354b50","#abd3db","#d2654c","#88999d"],
"|                  aaaa|              aaaabbbba|          aaaaabbbaaaba|       aaaabbbaaaaacabaa|     aabbbbaaaacdddccaba|    abbaaaacddddcccccaba|    abaacddddccccccdcaba|    abaccccccccddddccaaaa|    aaaacccddddcccccccaba|     abacddcccccccdddcaba|     abacccccccdddcaaabba|     abacccdddcaaaaabbbbba|     aabacccaaaabbbbbbbbba|      abaaaabbbbbbbbbbbaa|      abbbbbbbbbbbbbaaaa|      abbbbbbbbbaaaaea|       abbbbaaaaaeeefa|       aaaaaaeeeaaeeef|            aeeaaaaeefa|            aeeaggaeefa|            aaeaaaeeeff|             aeeeeeeeeaa|             aeeeeeeeeaa|             aeeeeeaaaa|              aeaaaaha|              aaahhhhaa|                ahhaaa|                 aa|||"],
"frame":[["#4a3329","#be926a","#ffdfa4","#fffff9","#abd3db","#fece5a","#8db69c","#3e7862"],
"|||||    aaaaaaaaaaaaaaaaaaaaaaaa|   aaaaaaaaaaaaaaaaaaaaaaaaaa|   abcbbbbbbbbbbbbbbbbbbbbbba|   abaaaaaaaaaaaaaaaaaaaaaaba|   abaddddddddddddddddddddaba|   abadeeeeeeeeeeeeeeeeeedaba|   abadeeeeeeeeeeeeefeeeedaba|   abadeeeeeeeeeeeefffeeedaba|   abadeeeeeeeeeeeeffffeedaba|   abadeeeeeeeeeeeefffeeedaba|   abadeeeeggeeeeeeeeeeeedaba|   abadeeeggggeeeeeeeeeeedaba|   abadeegggggghheeeeeeeedaba|   abadeggggghhhhhheegeeedaba|   abadgggghhhhhhhhhgggeedaba|   abadggghhhhhhhhhhhhggedaba|   abadghhhhhhhhhhhhhhhggdaba|   abaddddddddddddddddddddaba|   abaaaaaaaaaaaaaaaaaaaaaaba|   abbaaaaaaaaaaaaaaaaaaaabba|   aaaaaaaaaaaaaaaaaaaaaaaaaa|    aaaaaaaaaaaaaaaaaaaaaaaa|||||"],
"album":[["#4a3329","#8db69c","#fffff9","#785d4b","#abd3db","#fece5a","#3e7862","#be926a"],
"||                 aaaaaaa|          aaaaaaaabbbbbba|     aaaaaabbbbbbbbbbbbba|    abbbbbbbbbbbbbbaabbba|    abbbbbbbbaaaaaaacabba|    dddbbaaaaacccceecabba|  ddddddbacceeeeefeecabba|   dabbbbaceeeeefffecabbaa|    aabbbaceeeeeeffeeabbba|     abbbaceeeeeeeeeeaabba|   dddddbaaeeggeeeegecabba|   dddddbbaceggggegggcabba|     abbbbacgggggggggcabba|     abbbbacgggggggcccabbaa|     adddbacgcccccccccabbba|    dddddbacccccccccaaabbba|    dddbbbaaccaaaaaaabbbbba|      abbbbaaaabbbbbbbbbbba|      abbbbbbbbbbbbbbbbbbba|     dddddbbbbbbcccccbbbbbaa|     dddddcccccccbbbbbbbbbba|      aabbcbbbbbbbbbbbbbbbba|       abbbbbbbbbbbbbbbaaaaa|       abbbbbbbbaaaaaaaahcca|       abbaaaaaaahccccccccha|       aaaahccccccchhaaaaaa|       ahcccchaaaaaaaa|        aaaaaaa||"],
"tablet":[["#4a3329","#354b50","#fffff9","#8db69c","#785d4b","#88999d"],
"|        aaaaa|       aabbbaaaaaaaa|       abaaaabbbbbbaaaaaaa|       abaccaaaaaaaabbbbbbaa|       abacccccccccaaaaaabba|       abacdddddcccccccccaba|       abacddddddddddddccaba|      aaaacddddddddddddccaba|      abaccddddddddddddcaaaa|      abaccccccddddddddcaba|      abacccccccccccccccaba|      abacceeeccccccccccaba|      abacccceeeeeeeecccaba|      abaccccccccccceeccaba|     aaaaceeeeeeecccccccaba|     abacccccccceeeeeccaaaa|     abacceecccccccccccaba|     abaccceeeeeeeeccccaba|     abacccccccccceeeccaba|     abaceeeeecccccccccaba|     abaccccceeecccccccaba|    aaaacccccccccccccccaba|    abbaaaacccccccccccaaaa|    abbbbbaaaaaaaaccccaba|    abbbbbbbbbbbbaaaaaaba|    abbbbbbbbbfbbbbbbbbba|    aabbbbbbbbfbbbbbbbbba|      aaaaaaabbbbbbbbbbba|            aaaaaaaabbbaa|                   aaaaa|"],
"power":[["#4a3329","#8db69c","#fffff9","#354b50","#fece5a","#3e7862"],
"||               aaaaa|            aaabbbbba|        aaaabbbbbcbba|      aaabaaabbcccbbaa|    aabaaaddabbbbbbbba|    abbaddaaabbbbbbbba|    abbaaaabbbabbbbbbaa|    abbbbbbbbbabbbbbbba|    aabbbbbbbaabbbbbbba|     abcbbbbbaeabbbbbbaa|     abcbbbbbaeabbaabbba|     aabcbbbaaeaaaaabbba|      abcbbbaeeeeeaabbbaa|      abcbbbaeeeeeabbbbba|      aabcbaaeeeeeabbbbba|       abcbaeeaaeabbbbbba|       abcbaaabaeabbbbbbba|       aabcbbbbaaabbbbbbba|        abbbbbbaabbbbbbbba|        abbbbbbaabbbbbbbbba|        aabbbbbabbbbbbbbbba|         abbbbbabbbbbbbbbaa|         abbbbbbbbbbbbaaaaa|         aabbbbbbbbaaaaffaa|          abbbbbaaaafffaaa|          aabaaaafffaaa|          aaaafffaaa|           aaaaaa|             a|"],
"mouse":[["#4a3329","#fffff9","#abd3db","#3e7862","#e9dece","#354b50"],
"||                 aa|              aaaaaaaa|            aaabbbbbbaa|           aabbbbbbbbabaa|           abbbcccbbaabba|          abbbccbbaaabbbba|         aabbccbbbadaabbbaa|         abbbcbbbaadabbbbba|        aaabbcbbbaddabbbbba|        abbaabbbbadaabbbeba|       aabbbaaabbaaabbbbeba|       abbbbbbaaaabbbbbeeaa|      aabbbbbbbbaaabbbbeeaa|      abbbbbbbbbbbaaabeeea|      abbbbbbbbbbbbbaaeeaa|     aabbbbbbbbbbbbbbeaaaa|     aabbbbbbbbbbbbbeeeaa|     aabbbbbbbbbbbbeeeeaa|     aabbbbbbbbbbbeeeeaa|     aaabbbbbbbbbeeeeaaa|     aaabbbbbbbeeeeeeaa|      aaabbbeeeeeeeeaa|      aafaaeeeeeeeeaaa|       aafaaabbbbaafa|        aaffaaaaafaa|          aaaffaaa|            aaaa|||"],
"keyboard":[["#4a3329","#8db69c","#785d4b","#fffff9","#ffb48e"],
"|||||||    aaaaaaaaaaaaaaaaaaaaaaaa|   abbbbbbbbbbbbbbbbbbbbbbbba|  abbbbbbbbbbbbbbbbbbbbbbbbbba|  abbeeebdddbdddbdddbddbdddbba|  abbeeebdddbdddbdddbddbdddbba|  abbcccbcccbcccbcccbccbcccbba|  abbbbbbbbbbbbbbbbbbbbbbbbbba|  abbddbdddbdddbdddbddbddddbba|  abbddbdddbdddbdddbddbddddbba|  abbccbcccbcccbcccbccbccccbba|  abbbbbbbbbbbbbbbbbbbbbbbbbba|  abbdddbdddddddddddddbddddbba|  abbdddbdddddddddddddbddddbba|  abbcccbcccccccccccccbccccbba|  abbbbbbbbbbbbbbbbbbbbbbbbbba|  acaaaaaaaaaaaaaaaaaaaaaaaaca|   acccccccccccccccccccccccca|    aaaaaaaaaaaaaaaaaaaaaaaa|||||||"],
"watch":[["#4a3329","#8db69c","#3e7862","#354b50","#be926a","#fffff9","#88999d","#fece5a"],
"|             aaaaaa|           aaaaaaaaaa|          aabbbbbcccaa|          acbbbbbcccca|          acbbbbbcccca|          acbbbbbcccca|         aaaaaaaaaaaaaa|       aaaaaaaaaaaaaaaaaa|       aaddddddddddddddaa|      aeaddddaaaaaaddddaea|      aeaddaaccffccaaddaeaa|      aaaddacccffcccaddaaaaa|      aaadaccccffccccadaaaga|      aaadaccccffccccadaaaga|      aaadacccchhccccadaaaga|      aaadacccchhfcccadaaaaa|      aaadaccccccfffcadaaa|      aaadaccccccccfcadaaa|      aaaddaccccccccaddaaa|      aeaddaaccccccaaddaea|      aeaddddaaaaaaddddaea|       aaddddddddddddddaa|       aaaaaaaaaaaaaaaaa|         aaaaaaaaaaaaaa|          acbbbbbcccca|          acbbbbbcccca|          acbbbbbcccca|          aabbbbbcccaa|           aaaaaaaaaa|             aaaaaa|"],
"glasses":[["#785d4b","#4a3329","#abd3db","#fffff9"],
"||||||         aaaa      aaaa|        aaaaaa    aaaaaa|       aa              aa|      aa                aa|    aabbbbb          bbbbbaa|   aabbcccbbb      bbbcccbbaa|  aabcccccccbb    bbcccccccbaa| bbbccccdccccb bb bcccddccccbbb| bbbcccddcccccbbbbccccdcccccbbb|  bcccddccddcbb  bbccdcccddccb|  bccddcccdcccb  bccddccddcccb|  bccccccddcccb  bccccccdccccb|  bbcccccdccccb  bccccccccccbb|   bcccccccccbb  bbcccccccccb|   bbcccccccbb    bccccccccbb|    bbcccccbb      bbcccccbb|      bbbbbb        bbbbbb|||||||||"],
"sound":[["#4a3329","#be926a","#fffff9","#785d4b","#354b50","#88999d","#e9dece"],
"|||       aaaaaaaaaaaaaaaaaa|     aaaaaaaaaaaaaaaaaaaaaa|     aaabbbbbbbbbbbbbbbbaaa|     aabaaaaaaaaaaaaaaaabaa|     aabaccacccccccccccabaa|     aabacaaadddddddddcabaa|     aabacaacccccccccccabaa|     aabaaaaaaaaaaaaaaaabaa|     aabbbbbbbbbbbbbbbbbbaa|     aabbbbbbaaaaaabbbbbbaa|     aabbbbaaeeeeeeaabbbbaa|     aabbbbaeadffdaeabbbbaa|     aabbbaeafgdagfaeabbbaa|     aabbbaeafaaaafaeabbbaa|     aabbbaeaaaeeafaeabbbaa|     aabbbaeaaaeeafaeabbbaa|     aabbbaeafaaaafaeabbbaa|     aabbbaeaffffffaeabbbaa|     aabbbbaeaaaaaaeabbbbaa|     aabbbbaaeeeeeeaabbbbaa|     aabbbbbbaaaaaabbbbbbaa|     aabbbbbbbbbbbbbbbbbbaa|     aaaaaaaaaaaaaaaaaaaaaa|     addaaaaaaaaaaaaaaaadda|     aaaaaaaaaaaaaaaaaaaaaa|        aaaaaaaaaaaaaaaa|||"],
"ear":[["#4a3329","#3e7862","#be926a","#354b50","#8db69c","#88999d"],
"||           aaaaaaaaaa|         aaaaaabbaaaaaa|        aaabbbbbbbbbbaaa|       aabbbbbbaabbbbbbaa|      aabbbbaaaaaaaabbbbaa|     aabbbbaa      aabbbbaa|    acabbbaa        aabbbaca|    aaaaba            abaaaa|    ccaaaa            aaaacc|   acca                  acca|   acca                  acca|   acc aaaaa        aaaaa cca|   acaaaddda        adddaaaca|   aaeeafddaa      aafddaeeaa|   aeeeafddaa      aafddaeeea|  aaeeeafddaa      aafddaeeea|  aeeeeafddaa      aafddaeeeea|  aeeeeafddaa      aafddaeeeea|  aeeeeafddaa      aafddaeeeea|  aeeeeafddaa      aafddaeeeea|  aaeeeafddaa      aafddaeeea|   aeeeadddaa      aadddaeeea|    aeeadddaa      aadddaeea|     aaaddda        adddaaa|       aaaaa        aaaaa|||||"],
"mic":[["#4a3329","#e9dece","#785d4b","#3e7862","#fece5a"],
"||              aaaa|            aaabbaaa|           aabbbbbbaa|          aabbbbbbbbaa|          abbbbbbbbbba|          abbbbbbbbbba|         aabccccccccbaa|         aabbbbbbbbbbaa|         aabbbbbbbbbbaa|         aaaaaaaaaaaaaa|      a  aaaaaaaaaaaaaa  a|      aa aaddddddddddaa aa|      aa  adddddddddda  aa|      aa  adddddddddda  aa|      aa  aadddeedddaa  aa|      aa   aaddeeddaa  aaa|       aa   aaaddaaa   aa|       aaa    aaaa    aaa|        aaa          aaa|         aaaaaa  aaaaaa|           aaaaaaaaaa|               aa|               aa|               aa|               aa|          aaaaaaaaaaaa|          aaaaaaaaaaaa|||"],
"tech":[["#4a3329","#354b50","#abd3db","#fffff9","#88999d"],
"|||||    aaaaaaaaaaaaaaaaaaaaaaaa|    abbbbbbbbbbbbbbbbbbbbbba|   aabaaaaaaaaaaaaaaaaaaaabaa|   aaaaccccccddccccccccccaaaa|   aaaacccccddcccccccccccaaaa|   aaaaccccddccccdcccccccaaaa|   aaaacccddccccdccccccccaaaa|   aaaaccddccccdcccccccccaaaa|   aaaaccdccccdccccccccccaaaa|   aaaaccccccdcccccccccccaaaa|   aaaacccccdccccccccccccaaaa|   aaaaccccccccccccccccccaaaa|   aaaaccccccccccccccccccaaaa|   aaaaccccccccccccccccccaaaa|   aabaaaaaaaaaaaaaaaaaaaabaa|    abbbbbbbbbbbbbbbbbbbbbba|   aaaaaaaaaaaaaaaaaaaaaaaaaa|   aeeeeeeeeeeeeeeeeeeeeeeeea|  aeeeeeeeeeddddddddeeeeeeeeea|  aeeeeeeeeeeeeeeeeeeeeeeeeeea| aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa| aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|||||"],
"game":[["#4a3329","#8db69c","#354b50","#fffff9","#d2654c","#fece5a","#3e7862"],
"||||||                      aaa|      aaaaaa       aaabbaaa|     aabbbbaaaaaaaaabbbbbbaa|    aabbbbbbbbbbbbbbbbbbbbba|    abbbccbbbbbbbbbbbbbbaaaaa|   abbbbccbbbddddddbbbbaeeaba|   abbbbccbbbbbbbbbbbabaeeaba|   abccccccccbbbbbbaaaabaaabaa|  abbccccccccbbbbbbaffaabbbbba|  abbbbbccbbbbbbbbbaafabbbbbba|  abbbbbccbbbbbbbbbbaaabbbbbba|  abbbbbbbbbggggggggbbbbbbbbba|  abbbbbbbgggggggggggbbbbbbbba| aabbbbbggggggggggggggbbbbbbba| aabbbbggggaaaaaaaaaaggbbbbbbaa| abbbbgggga          aggbbbbbaa| abgggggga            aggbbbgaa| abggggga              agggggaa| abgggga                agggga|  abgga                  aagga|  aaaa                    aaa|||||"],
"guitar":[["#4a3329","#be926a","#785d4b","#ffdfa4","#354b50"],
"|||                      aaa|                     abbaa|                    aabbba|                    abbbaa|                    acbba|                   abdaa|                  aadaa|             aaaaaabba|           aaadddabba|           aadddaadaaa|          aaaddaadbada|         aaadaaacbadda|        aaddaaeedaadda|      aaadddaeedeaaddaa|      aaddcdaebbeaadaaa|     aaadcccacbeeaaaba|     abaddcccdaaadaba|     aaadddccccdddaa|     aaadddddcccddaa|      abadddddcccdaa|       aaadddddddaa|       aaaaaddddaaa|         aaaaaaaaaa|          aaaabaaa|             aaa||||"],
"music":[["#4a3329","#ffdfa4","#354b50","#88999d","#d2654c","#fffff9","#fece5a"],
"||                           aa|                        aaaaa|                     aaaabbba|              aa   aabbbbbbba|          aaaaaaaaaaabbbbbbba|        aacccccccccaabbbbbaaa|       acccccccccccaabbaaaa|      accccdddddddcaabaa|     accccddccccccdaabaa|    aaccddcccccccccaabaca|    acccdccccaaaaccaabacaa|   aaccdcccaaeeeaacaabacca|   acccdccaeeeeeeeaaabacca|   accddccaeeeaeeeaaabacca|   accdcccaeeaaaeeeaabacca|   accdccaaeeafaaeeaabaccaa|   accdcccaeeaaaeeeaabacca|   accddccaeeeeaaaaaaaacca|   acccdcccaeeaagggggaacca|   aaccddcccaaagggggggacca|    acccdcccccagggggggaca|    aacccddcccaagggggaaaa|     aacccdddccaaaaaaaca|      aacccccddddccccca|       aacccccccccccaa|        aaacccccccaaa|           aaaaaaaa|||"],
"ticket":[["#4a3329","#8db69c","#ffdfa4","#785d4b","#d2654c"],
"|||                       aaa|                   aaaaabba|              aaaaaabbbbbba|          aaaaabbbbbbbbbbba|      aaaaabbbbbbbbbbbbbaaaa|   aaaabbbbbbbbbbbbaaaaacaba|   abbbbbbbbbbbaaaadccccccaa|   abbbbbbbaaaaacccdccdcccaa|   abbaaaaaccccccccdccdcccaaa|  aaaaacccccccccccccccdcccaba| aaccccccccaccccccccdccccabba| aacccccccaaacccccccdccccabba|  acccccccaeaaaaaaccdccccabba|  accccccaaeeaeeacccccccccaaba|  aacccaaaeeeeeaaccccdcccccaaa|   aaccaaeeeeeeacccccdccdccca|    aaccaaeeeeeacccccdccdccca|     accccaeaaeaacccccccdccca|    aaccccaaaaaaaccccddccccca|   aacccccaaccccacccccdcaaaaa|   aacccccaccccccccaaaaaa|    accccccccccaaaaa|    accccccaaaaa|    acaaaaaa|    aaa||||"],
"cup":[["#be926a","#4a3329","#fffff9","#785d4b","#ffdfa4","#ffb48e","#8db69c","#e9dece"],
"||          a     a|           a    a|           a    a|          a    aa|          a    a|          aa   a|           a bbb|       bbbbbbbbbbbbbbb|     bbbcccccccccccccbb|     bcccdddeeeeeeddccbb|     bcdddddeeeeeeddddbbbbb|     bbbddddeeeeeddddbbbcccbb|     bcbbbbdddeddbbbbbbbccccb|     bcffccccbbcccccccbbbcccb|     bbcfccccccccccccgb bbccb|      bcfcccccccccccgcb  bccb|      bcgcccccccccgggbbbbccbb|      bbcggggcgggggggbcccccb|       bcgggggggggggcbcccbb|    bbbbbcgggggggggcbbbbbbb|   bbcccbbcgggggggcbbbbcccbb|  bccccccbbbggggcbbbcccccccbb| bbbbbcccccbbbbbbbcccccccbbbb|  bhhbbbbbbbbbbbbbbbbbbbbbhbb|   bbbhhhhhhhhbbbhhhhhhhbbbb|      bbbbbbbbbbbbbbbbbbb|              bbb|||"],
"filter":[["#4a3329","#ffdfa4","#be926a","#e9dece","#fffff9","#d0883a"],
"||||         aaaaaaaaaaa|     aaaaabbbbbbbbbaaaaa|    aabbcbbddddddddbcbbaaa|   abbbdeeeeeeeeeeeeeddbbaaa|   abbbdeeeeeeeeeeeeedbbbabaa|    aabbcbbddddddddbcbbaaabba|    aaaaaabbbbbbbbbaaaaaaabbaa|     aeecaaaaaaaaaaacddaaabbaa|     aaedceeceeefeecbdeaabbba|      aeecdecdeecedcddaabbbaa|       aedcebbeecebcdaabbbaa|       aeecddbedcdcdeabbbaa|        aedcecedbdcdaaaaa|        aaecdcebccbea|         aedcbdbccea|          aebbbbbbaa|          aeeeeddea|        aaaaaaaaaaaaaa|      aaabbacccccaabaaaa|     abbbbbaaaaaaabbbbba|     abbbbbbaaaaabbbbbba|      aaabbbbbbbbbbbaaaa|        aaaaaaaaaaaaaa|||||"],
"scale":[["#4a3329","#fffff9","#abd3db","#354b50","#88999d","#d1dfbb","#ffb48e","#ffdfa4"],
"|||||||      aaaaaaaaaaaaaaaaaaaa|      aaaaabbbbbbbbbbaaaaa|      aaabbbbccccccbbbbaaa|     aabbbccccccccccccbbbaa|     aabbcbbbbbbbbbccccbbaa|     aabbcbbbbbbbbbccccbbaa|     aabbbcbbbbbbcccccbbbaa|     aaaabbbbbccccbbbbbaaaa|    aaadaaabbbbbbbbbaaaadaaa|    aaeaaddaaaaaaaaaaddaaeaa|    aeeeaaadddddddddaaaaeeea|    aeeeeeeaaaaaaaaaaeeeeeea|   aaeeeeeeaaaaaaaaaaeeeeeeaa|   aaeeeeeaaaaaaaaaaaaeeeeeaa|   aaaaaaaaffeeefeeffaaaaaaaa|   addggddaffffeeeeffaddhhdda|   adddgddaaaaaaaaaaaaddhddda|   adddddddaaaaaaaaaaddddddda|   aaaaaaaaaaaaaaaaaaaaaaaaaa|   aaaaaaaaaaaaaaaaaaaaaaaaaa|||||"],
"server":[["#be926a","#4a3329","#fffff9","#abd3db","#d0883a","#785d4b"],
"||          a     a|           a    a|           a    a|          a    aa|       bbbabbbbabbbbbb|   bbbccccaacccaccccdb|     bcccccacccaccccb|      bbddddddddddccc|       bbdddddddddcccbbbb|        bbddddddddddbbaaabb|          bddddddddbbaaaaaab|          bdddddddddbbbbaaaab|         bddddddddddbb bbbaab|         bbbbbbbbbbbdb   baabb|        bbbceeeeeeeebbb  baab|        bbbcbbbbbbbbbbb bbaab|       bdbcfffbbbffffbbbbaaab|       bbbcffffffffcccbbaabb|      bdbccffffffffcccbbbbb|      bdbcfffffffffccccbb|     bdbfcfffffffffccccbbb|     bdbffffffffffffffbbbb|     bdbbbbbbbbfffbbbbbdbb|     bbbdddddbbbbbbddddbb|       bbbbbbdddddbbbbbb|            bbbbbbb||||"],
"kettle":[["#4a3329","#be926a","#8db69c","#3e7862","#d1dfbb"],
"||||              aaaaa|              abbba|              abbba|            aaaaaaaaa|  aa       aaccaaaccca| aaaa      acccccccccaaaaaaa| accaa     aaaccccccaaabbbbba|  acca      aaaaaaaadabbbbbba|  aacaa    adcecccdddabbbabbaa|   acca    adcecccdddaaaaaabba|   acca    adcecccdddda   abba|   aacca   adeecccdddda   abba|    acca  adceccccdddda  aabba|    accaa adcecccccdddaaaabbaa|     acca adcecccccddddabbbba|     accaaadeecccccddddabbbaa|      accaddeecccccddddaaaaa|      aacadceccccccdddddaa|       aaadccccccccddddda|         adccccccccddddda|        addccccccccdddddaa|        aaaccccccccddddaaa|           aaaaaaaaaaaaa|                 a||||"],
"grinder":[["#4a3329","#be926a","#785d4b","#88999d","#354b50","#fffff9","#3e7862","#ffdfa4"],
"|                        aaa|                       aaaaa|                       abbbaa|                       abbbaa|             aaccccccccaaaaa|             adcccccccccaaa|             aaaaaa|         aaaaaaaaaaaaaa|        aaeeeeeeeeeeeeaa|        aaeeeeeeeeeeeeaa|        aaafaaaaaaaaaaaa|        abbfbbbaabbbbbba|        abbfbbbbbbbbbbba|        abbfbbbbbbbbbbba|        aaaaaaaaaaaaaaaa|        aaggggggggggggaa|        aaggggggggggggaa|        aaggggggggggggaa|        aaaaaaaaaaaaaaaa|        ahhfhhhaaahhhhha|        ahhfhhaaccahhhha|        ahhfhaacbcahhhha|        ahhfhacbbaahhhha|        ahhfhabbcahhhhha|        ahhfhhaaahhhhhha|        ahhhhhhhhhhhhhha|         aaaaaaaaaaaaaa||||"],
"beans":[["#4a3329","#be926a","#ffdfa4","#fffff9","#785d4b"],
"|||      aaaaaaaaaaaaaaaaa|     aaaaaaaaaaaaaaaaaaa|     abbbbbbbbbbbbbbbbba|     abbbbbbbbbbbbbbbbba|     aaaaaaaaaaaaaaaaaaa|     aaccccccccccccccca|     aacaaaaaaaaaaaacca|     aaaaaaaaaaaaaaaaca|     aaaadddddddddddaca|     aaaadddddaaacddaca|     aaaaddddaeccaddaca|     aaaadddaecceaadaca|     aaaaddaeeceeaddaca|     aaaaddaeeceeaddaca|     aaaaddaecceaaddaca|     aaaaddacceaadddaca|     aaaadddaaaaddddacaaaaa|     aaaadddddddddddaaeeccca|     aacaaaaaaaaaaaaaeeeceea|     aaccccccccccccaeeeceeea|     aaccccccccccccaeeeceeea|     aaccccccccccccaeeeceea|     aaccccccccccccaecceeaa|      accccccccccccaceeeaa|      aaaaaaaaaaaaaaaaaa||||"],
"tea":[["#4a3329","#d1dfbb","#3e7862","#8db69c","#fffff9"],
"|||          aaaaaaaaaaaaaa|        aabbbbbbbbbbbbbba|        abbbbbbbbbbbbbbbba|       aaaaabbbbbbbbbbaaaaa|       aaccaaaaaaaaaaacccaa|        acccccccccccccccca|        aaaaaaaaaaaaaaaaaa|        adddddddddddddddda|        adddaaaaaaaaaaddda|        addaaeeeeeaaaaadda|        addaaeeeaaadaaadda|        addaaeeaddddaaadda|        addaaeadddcdaaadda|        addaaeadccdaaaadda|        addaaaaccddaeaadda|        addaaaccaaaeeaadda|   aaaaaaddaacceeeeeeaadda|   abbbbaaadaceeeeeeeaddda|   abbbbbbadaaaaaaaaaaddda|    abcbbbbaddddddddddddda|    aabccbbaaaaaaaaaaaaaaa|     aabccbaaaaaaaaaaaaaa|      aaaaccaccccccccccaa|          accaaaaaaaaaa|             c||||"],
"teapot":[["#4a3329","#be926a","#d1dfbb","#8db69c","#fffff9","#3e7862"],
"|||||              aaaa|              abba|             aabbaa|            aaabbaaa|         aaaccaaaaccaaaaaa|   aaaa  accccccccccccadddaa| aaadda  aaccccccccccaaddddaa|  adddda aaaaaaaaaaaaaaddaada|  addddaadddeddddddddddaa ada|  aaddddaaeeeddddddddddda adaa|   adddddaedddddddddddddaaada|   aaddddeddddeedeeeddddaadda|    addddedddeeeeeeedddddadaa|    aaddddddddeeeeeddddfdada|     aaddddddddeeeddddfdaaa|      aaadddddddddddfffda|       aaffdddddddfffffda|        adffffffffffffda|         adffffffffffda|          aafffffffdaa|           aaaaaaaaaa||||||"],
"bottle":[["#4a3329","#ffdfa4","#fffff9","#8db69c","#3e7862","#d2654c"],
"|||        aaaaaaaaaaaaaaaa|        abbbbbbbbbbbbbba|       aabbcbbbbbbbbbbbaa|       aabbcbbbbbbbbbbbaa|       aabbcbbbbbbbbbbbaa|       aabbcbbbbbbbbbbbaa|        abbbbbbbbbbbbbba|        aaaaaaaaaaaaaaaa|        addddddddddeeeea|       aaddddddddddeeeeaa|       aaddddddddddeeeeaa|       aadaaaaaaaaaaaaeaa|       aadaccccccccccaeaa|       aaaaccffccffccaaaa|       aaaacffffffffcaaaa|       aaaaccffffffccaaaa|       aaaaccffffffccaaaa|       aaaaccccffccccaaaa|       aaaaccccccccccaaaa|       aadaaaaaaaaaaaaeaa|       aadcdddddddeeeeeaa|       aadcdddddddeeeeeaa|       aadcdddddddeeeeeaa|        addddddddeeeeeea|        addddddddeeeedda|         aaaaaaaaaaaaaa|||"],
"cookie":[["#4a3329","#ffdfa4","#785d4b","#ffc979","#fffff9","#d0883a"],
"||          aaaaa|        aaabbbaaa|      aabbbbbbbbbaa|     aabbcbbbbbcccaa|     abbcccbbbbcccbaa|    abbbccbbbbbbbbbba|   aabbbbbbbbccbbbbbba|   abcccbbbbbccbbbbbba|   abcccbbbbbbbbaaaaaaaa|   abbbbbbbbbbaadddddddcaa|   abbbbbbbbbaadeeedddcccaa|   abbbccbbbbadeeeddddccdda|   abbbccbbbadeeddccddddddda|   aabbccbbaaeedddcccddddddaa|   aabbbbbbadddddddcdddddddda|    aabbbbbadddddddddddddccda|    aaabbbbadddddddddddddccda|     aaabbbadddccddddccddddda|      aaaaaadddccddddccddddda|       aaafadddddddddddddddda|         aaaaddddddddddddddaa|           aaaddccdcccddddaaa|            aaddccdcccddddaa|             aaaddddddddaaa|             aaaaaaddaaaaaa|               aafaaaafaa|                aaaaaaaa|||"],
"jam":[["#4a3329","#ffb48e","#fffff9","#ffdfa4","#d2654c","#3e7862"],
"|||        aaaaaaaaaaaaaaaa|      aaaaaaaaaaaaaaaaaaaa|      abbcccccccccccbbbbba|      abbbbbbbbbbbbbbbbbba|      aaaaaaaaaaaaaaaaaaaa|      adaaaaaaaaaaaaaaaada|      adddddddddddddddddda|     adddddddddddddddddddaa|     adddadddddddddddddddda|     addaaadddaaaaddaaaadaa|      aaeeeaaaaeeaaaaeeaaa|       aecceeeeeeeeeeeeea|       aaaaaaaaaaaaaaaaaa|       accccccccffffcccca|       acccccaaafffccccca|       acccccaeeeacccccca|       accccaaeeeacccccca|       accccaaeeeacccccca|       acccccaeeaacccccca|       acccccaaaaccccccca|       aaaaaaaaaaaaaaaaaa|       aaaaaaaaaaaaaaaaaa|       aecccceeeeeeeeeeea|        aeeeeeeeeeeeeeea|         aaaaaaaaaaaaaa|           aaaaaaaaaa|||"],
"nuts":[["#4a3329","#ffdfa4","#be926a","#d0883a"],
"|||||||      aaaaaaa|     abbbcccaaa|     acbcbbcccaa|    aacbccbbcccaa|    accbcccbbccca|    accbbcccbbccaa  aaaaa|    acccbccccbccaaaadddbaa|    acccbcccccaaaaddddbbba|    aaccbccccaaaaddddbbdbda|     acccccaabbaddddbbdbbda|     aaccaaabbaddddbbddbbda|      aaaabbbaadddbbdddbddaa|      aabbbbbaaaddbddddbddaa|       aaaabbabbaaddddbbdda|          aaaabbbaaaddbbdda|             aabbbbaaddddda|              abbbbbbaadda|              aabbbbbbbaaa|               aabbbbbaaa|                aaaaaaa|||||"],
"fruit":[["#4a3329","#8db69c","#785d4b","#d2654c","#fffff9","#9c4b3f"],
"||       aaaaa|     aabbbbaaa   cc|      abbbbbbaa  cc|       abbbbbba  c|       aabbbbbba c|        aabbbbbacc|       aaaaaaaaaccaaaaaa|      aadddddaaaccadddddaa|     addddddddddccdddddddaa|    aadddddedccccddddddddda|    addddeeedccdddddddddddaa|    adddeeddddddddddddddddda|    adddedddddddddddddddddda|    addeedddddddddddddddddda|    addddddddddddddddddddfda|    addddddddddddddddddddfda|    adfdddddddddddddddddfdda|    aaffdddddddddddddddffdaa|     adffddddddddddddddffda|     adfffddddddddddddffdaa|      adfffdddddddddffffda|      aaffffffdddddffffdaa|       adffffffffffffffaa|        adffffffffffffaa|         aafdaaaaaadfaa|          aaaa    aaa||||"],
"chocolate":[["#4a3329","#785d4b","#be926a","#d2654c","#fffff9","#ffdfa4"],
"|          aaa|          abbaaa|         aaaaaabaaaa|         abacccaaabaaaa|         aaccccaacaaabaaaa|         aaccccaacccaaaaabaa|        abaccccaccccaaccaaaa|        abaaacaaccccaacccaaa|        aaaaaaaaacccaccccaaa|       aaaccccaaaaaaaccccaa|       aaacccaaccaaaaaacaaa|       aaccccaaccccaaaaaaba|      aaaccccaacccaacccaaa|     aaaaaaaaaccccaaccccaa|     adddddddaaaccaacccaba|     adddddddaaaaaaccaaaaa|    aaaaaaaaaaaaaaaaaaaaaa|    addaaaeeeaaaaaeeeeeaaa|    addddaaaeeeeeeeeeeaaa|    adddddddaaeeeeeeeeada|   addddddddddaaaeeeeadda|   adddddddffdddaaaeaada|   adddddddfffffddaaadda|  aadddddddffffffdddddda|  aaadddddddffffdddddda|    aaaadddddddddddddda|        aaaadddddddddda|           aaaaddddddaa|              aaaaddda|                 aaaaa|                     a"],
"food":[["#4a3329","#ffb48e","#d2654c","#fffff9","#ffdfa4","#8db69c","#3e7862"],
"|||        aaaa        aaaa|       abbbbaa    aabbbba|      abbbbbba   aabbbbba|      aabbbbbba  abbbbbba|       aaabbbbbaabbbbbaa|   aaaaaaaaaaaaaaaaaaaaaaaaaa|  accccccccccaaddaacccccccccca|  acceeeeeeeeaaddaacccccccccca|  accccccccccaaddaacccccccccca|  accccccccccaaaaaacccccccccca|  acccccccccaddddddaccccccccca|  aaaaaaaaaaddaaaaaaaaaaaaaaaa|    aeeeeeaadaaffffaaaeeeeea|    aeeeeeadaafffgfadaeeeeea|    aeeeeeadaffggfaddaeeeeea|    aaeeeeadafggfaaddaeeeeaa|    aaeeeeaaaggaadddaeeeeeaa|     aeeeeeadgdddddaaeeeeea|     aeeeeeeaaddddaaeeeeeea|     aeeeeeeeaaaaaaeeeeeeea|     aeeeeeeeaaddaaeeeeeeea|     aeeeeeeeaaddaaeeeeeeea|     aeeeeeeeaaddaaeeeeeeea|     aaaaaaaaaaaaaaaaaaaaaa|||||"],
"bake":[["#4a3329","#abd3db","#785d4b","#fffff9","#be926a","#4d7895"],
"|                 aa|               aabca|              adbbdea|             addeddea|            aadeddbba|            adbbddeda|            adedddeda|            adeddbbda|            abbddedaa|            aeddedda|            acdbbda|            acabaa|            aeeaa|   aaaaaaaaaaaaaaaaaaaaaaaaaa|  adddddddddddddddddddddddddda|  adddddddddddddddddddddddddda|  aaaaaaaaaaaaaaaaaaaaaaaaaaaa|    aaaaaaaaaaaaaaaaaaaaaaaaa|    abddbbbbbbbbbbbbbbbbbffa|    aabdbbbbbbbbbbbbbbbfffba|     abfdbbbbbbbbbbbbfffffa|      abddffbbbbbffffffffaa|      aabffffffffffffffffa|       aabffffffffffffffa|        aaafffffffffffaa|          aaaaaaaaaaaa|||||"],
"wine":[["#4a3329","#d2654c","#3e7862","#d1dfbb","#fffff9"],
"||              aaaaaa|              abbbbaaa|              abbbbbba|              abbbbbba|              abbbbbaa|              aaaaaaa|              accccaa|             aacccca|           aaacccccaa|          aaccdcccccaa|          accddcccccca|         accddcccccccca|         aacdccccccccca|         aaaaaaacccccca|         aeeeeeeaaaaaaa|        aaeebbbeeeeeeaa|        aeeebbbbbbbeeea|        aeeebbbbbbbeeea|        aeeeebbbbbbeeaa|        aeeeeebbbeeeea|       aaaeeeeeeeeeeea|       acaaaaaaaeeeeea|       acccccccaaaaaaa|       accccccccccccaa|       aaaaaaacccccca|             aaaaaaca|                  aaa|||"],
"bagpack":[["#4a3329","#785d4b","#8db69c","#d1dfbb","#ffdfa4","#3e7862"],
"|||            aaaaaaaa|            abbbbbba|           aabbbbbba|          aaaaaaaaaaaa|        aaaccccccccccaaa|       aaccddccccccccccaa|       accddcccccccccccca|      aacdccaaaaaaaaccccaa|      acddccaeeeeeeaccccca|      acdcccaeeeeeeaccccca|      acdcccaeeeeeeaccccca|      acdcccaaaaaaaaccccca|      acccccccccccccccccca|    aaaccccccccccccccccccaaa|    afaccaaaaaaaaaaaaaaccafa|   aafacafffffffffffffaacafaa|   aafacafcddcccccccccfacafaa|   aafacafcddcccccccccfacafaa|   aafacaffccffffffffffacafaa|   aafacaffffffffffffffacafaa|   aafacaffffffffffffffacafaa|    afaaaffffffffffffffaaafa|    aaaaaaaaaaaaaaaaaaaaaaaa|      aaacaaaaaaaaaaaacaaa|         aaaaaaaaaaaaaa|            aaaaaaaa|||"],
"tote":[["#4a3329","#ffdfa4","#fffff9","#d2654c","#8db69c"],
"|||             aaaaaa|           aabbbbbbaa|          abbaaaaaabb|          aba      aba|         aba        aba|         aba        aba|         ab         aba|         bb          bb|    aaaaaaaaaaaaaaaaaaaaaaaa|    accbbccccccccccccccbbcca|    accbbccccccccccccccbbcca|    aacbbccccdccccdccccbbcaa|    aaccbcccddddddddcccbbcaa|     accbcccddddddddcccbbca|     accbcccddddddddcccbbca|     accbccccddddddccccbbca|     accbccccccddccccccbbca|     accbccccccccccccccccca|     accccccccccceeeeeeeeca|     aceeeeeeeeeeeeeeeeeeca|     aeeeeeeeeeeeeeeeeeeeca|     aeeeeeeeeeeeeeeeeeeeca|     aeeeeeeeeeeeeeeeeeeeca|     aaaaceeeeeeeeeeeecaaaa|        aaaaaaaaaaaaaaaa||||"],
"travel":[["#4a3329","#88999d","#fffff9","#abd3db","#4d7895","#ffb48e","#785d4b"],
"||           aaaaaaaaaa|           abbbbbbbba|           abbbbbbbba|           abccccccba|           abccccccba|         aaaaaaaaaaaaaa|       aaaaaaaaaaaaaaaaaa|      aaddddddddddddddddaa|      adddddddddddddddddda|      addeedddeedddeeaddda|      addeedddeeddaaaaadda|      addeedddeaaafccfadda|      addeedddafcccccfadda|      addeedddafccccfffada|      addeedddeaffccfffada|      addeedddeaffffaaadda|      addeedddeafaaaedddda|      addeedddeeaddeedddda|      addeedddeedddeedddda|      addeedddeedddeedddda|      addeedddeedddeedddda|      adddddddddddddddddda|      adddddddddddddddddda|      aaddddddddddddddddaa|       aaaaaddddddddaaaaa|        aggaaaaaaaaaagga|        agga        agga|        aaaa        aaaa||"],
"tag":[["#785d4b","#ffdfa4","#4a3329","#fffff9","#d2654c"],
"||          aaaaaa|        aaaaaaaaa|        aabb bbaaa|       aab     baa|       aa        aa|      aa        baa|      aa        baa|       aa        aa|       aab     baa|        aabb baacccc|        aaaaaacccbbcccc|          aaccccbbbbbbcc|           ccbccccbbbbbc|           cbbcddcbbbbbbc|          ccbbcccbbbbbbbc|          cbbbbbbbbbbebbbc|          cbbbbbbbbeeeebbc|          cbbbbbbbbeeeebbbc|          cbbbbeeeeeeeebbbcc|          cbbbeeeeeeeeebbbbc|           cbbeeeeeeeebbbbbcc|           ccbbeeeeeeebbbbbbc|            cbbbbbeeebbbbbcc|            ccbbbbbbbbbbcc|             cbbbbbbbbccc|             ccbbbbbccc|              cbbbccc|              ccccc|               cc|"],
"gift":[["#4a3329","#d2654c","#ffb48e","#fffff9","#ffdfa4","#be926a"],
"|||      aaaaa          aa|      abbbbaa      aabaaa|     aabbbbbba    aabbbba|      abccbbbaa  aabbbcbaa|      abbccbbbaaaabbcccbba|       abbccaaaaaaaacbbbaa|    aaaaaaaaabbbbbbaaaaaaaaa|   aaaaaaaaaabbbbbbaaaaaaaaaa|   addddddddaaaaaaaadddddddda|   adddddddddaaaaaaddddddddda|   adddddddddabcbbaddddddddda|   adddddddddabcbbaddddddddda|   aaaaaaaaaaabcbbaaaaaaaaaaa|    aaaaaaaaaabcbbaaaaaaaaaa|     aeeeeeeeabcbbaeffffffa|     aeeeeeeeabcbbaeffffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aeeeeeeeabcbbaeefffffa|     aaaaaaaaaaaaaaaaaaaaaa|      aaaaaaaaaaaaaaaaaaaa|||"],
"soap":[["#4a3329","#abd3db","#ffffff","#ffb48e","#fffff9","#8db69c","#d2654c"],
"||                a|               aaaa     a|              aabba  aaaaaa|               abaa  accbbaa|               aaa  abccbbba|                    abbbbbba|                    abbbbbba|        aaaaaaaaaaaaaabbbba|       adddddddddddddaaaaaa|      addeeeeeedddddddddda|      adeeddddddddddddddda|      adeddddeeddeedddddda|     aadedddeeeeeeeedddddaaaa|     aaddddddeeeeeeddddddaafa|     aadddddddeeeedddddddaaaa|     aagdddddddeedddddddgaaa|    aaaggddddddddddddddggafa|    afagggggddddddddgggggaaa|   aaaaggggggggggggggggggaaaa|   abbbadggggggggggggggdabbaa|   aabbbaaaaaaaaaaaaaaaabaa|    aaaaaaaaaaaaaaaaaaaaaa|    aafaaaaaaaaaaaaaaaaffa|     affffffffffffffffffa|      affffffffffffffffaa|       aaaaaaaaaaaaaaaaa|         aaaaaaaaaaaa|||"],
"sachet":[["#4a3329","#d2654c","#3e7862","#9c4b3f","#ffdfa4","#ffb48e","#fffff9","#fece5a"],
"|||             aaaaa|         aaaaabbbbaaaa|     c   abbdbbbbbdbbba|   ccccccabbdbbbbbdbbbaccccc|   c    cccbddbbbbdbbccc   cc|  cc     aaaaaaaaaaaaaa    cc|  cc     aeeeeeeeeeeeea    cc|   ccc ccaeeeeeeeeeeeeaccccc|    cccccaaaaaaaaaaaaaa|        ccbfffbbbbbbbbcc|       ccbffffdffdbbbbbcc|      ccabffbeggggedbbbacc|     ccabbfbeggggggedbbba cc|    cc abffeggggggggebbba  cc|   cc aabfbegbbbbbbgedbbaa|      abffbggbbbbbbggdbbba|      abffbeggbbbbggedbbba|      abfffegggbbgggebbbba|      abfffbggggggggdbbbba|       afffffggggggfbbbba|       aaffffdfeefdbbbbaa|        aabffbbbbbbbbbaa|          aaabbbbbbaaa|            aahaaha|              h  h|              h  h|              h  h||"],
"comb":[["#4a3329","#ffdfa4","#d0883a","#fffff9"],
"|||||||       aaaaaaaaaaaaaaaaaaaa|     aabbbbbbbbbbbbbbbbbbbbaa|    abbbddddddddddddddddbbbba|    abbbbbbbbbbbbbbbbbbbbbbba|   abbbbbbbbbbbbbbbbbbbbbbbba|   acccccccccccccccccccccccca|   acccccccccccccccccccccccca|   aaabaababaababaababaabaaaa|   abaabaabaabaabaabaabaababa|   abaabaabaabaabaabaabaababa|   abaabaabaabaabaabaabaababa|   abaabaabaabaabaabaabaababa|   abaabaabaabaabaabaabaababa|   abaabaabaabaabaabaabaababa|   abaabaabaabaabaabaabaababa|    ac ac ac ac ac ac ac aca|    a  a  a  a  a  a  a  a||||||||"],
"umbrella":[["#785d4b","#4a3329","#8db69c","#fffff9"],
"|||                   aa|          bbbbbbbb aa|        bbbcddccbbbbb|      bbcddddddbbdddbbb|     bbcddcccbbddddddbbbb|    bbccccccbbdddddddbccbb|    bccccccbbddddddddbbccbb|   bbbbccccbddddddddddbcccbb|   b  bbbcbbddddddddddbccccb|        bbbdddddddddddbccccbb|         bbbbbbbbbddddbcccccb|                abbbddbcccccb|               aa  bbdbcccccbb|               aa    bbcbccccb|               a      bbbbbbcb|              aa           bbb|              aa            b|              a|             aa|      aa     aa|      a      a|      a     aa|      aa    aa|       aa  aa|        aaaa|          a|||"],
"phone":[["#4a3329","#abd3db","#fffff9","#4d7895","#785d4b"],
"|            aaa|           aaaaaaaa|          aabbbaaaaaaaaa|          aabbbaaaaaaaaaaa|         aabbbbbaaaaaabbaa|         aabbbbbbbbbabbbbaa|         aabbbbbbbbbbbbbba|         aabbbbbbcbbbbbbaa|         abbbbbcccbbbbbbaa|        aabbbbccbbccbbbbaa|        aabbbcbbbccbbbbbaa|        aabbbbbccbbbbbbba|        aabbbbccbbbbbbbaa|        abbbccbbbbbbbbbaa|       aabbbcbbdddddbbbaa|       aabbbddddddddddbaa|       aabddddddddddddba|       aadddddddddddddaa|      aadddddddddddddbaa|      aadddddddddddddbaa|      aadddddddddddddbaa|      aadddddddddddddba|      aadddddddddddddaa|      aaddddcccccdddbaa|     aaaabddddddddddbaa|      aeeaaaaaddddddaaa|       aaeeeeaaaaabaaa|        aaaaaeeeeeaaea|             aaaaaeaa|                 aaa|"],
"dart":[["#4a3329","#8db69c","#3e7862","#d2654c","#fffff9","#abd3db"],
"||                         aa|                        aaa|                       aaaa|             aa       aabac|         aaaaaaaaaa  aabbccaaaa|       aaaddddddddaaaabbccbbaa|      aaddddaaaaddddaabccbbaa|     aaddaaaaeeaaaadaacbbbaa|    aaddaaeeeeeeeeaafaaaaa|    addaeeeaaaaaaeaaaada|   addaaeeaaddddaaaaaadda|   addaeeadddaadaaaaeadda|  aadaeeaddaaaaaaadaeeadaa|  addaeeadaaeeeaaadaeeadda|  addaeeadaeaaaaeadaeeadda|  addaeaadaeaaaaeadaaeadda|  addaeeadaeaaaaeadaeeadda|  addaeeaddaeeeeaddaeeadda|   adaaeaaddaaaaadaaeaada|   addaeeaaddddddaaeeadda|   aaddaeeaaaddaaaeeaddaa|    addaaeeeaaaaeeeaadda|     addaaeeeeeeeeaadda|     aadddaaaaaaaadddaa|      aadddddddddddda|        aaaddddddaaa|          aaaaaaaa|||"]};

  Object.assign(grid,{"shuttleRacket":[["#3E5156","#C96852","#503C33","#F4AE8D","#FFF9EB","#87969A","#F0C55F","#FFFDF9","#467966"],"|                    abbbc|                  abbbbbbb|                aaaeefeeebb|                aaeefeeefeba|               aafefefefeebb|              aaeefeeefeeebb|              afeeffefefefbb|              aeffeefeeefebb|             aaeffeeefefeeaa|             aafeedfeeffeia|              aeeefeffeefaa|              gaefeeefeeaa|              ggfeeedefaa|               ggbafaaaa|              aaggaaaacc|             aa       chccc|            aa        chfhhc|           aaa        chfhhhfcc|          aaa         fhfhhfhhc|        ccca         cfefeeehcc|        cbbc         ceehhffcc|       ddbc          iifhfhia|      cbbbb          iiiihfc|     ddbcc           ceiiia|    cbbbd            aeeea|   ccbbc             ceec|   ccbc              cccc|    cc|||"],"shuttleSweep":[["#DDD3C5","#503C33","#537993","#3E5156","#F0C55F","#FFFDF9","#87969A","#FFF9EB","#467966"],"|                      bbb|                      bddb|                     bdddb|                     bddb|                    bdddb|                    eddb|                    eeeb|                   bgbe|                   bab|                 cccab|                  dcd|                  bab|                cdabb|                cccb|                bagb|                bab|              bbgab|           bbddbbbb|        bbbccccccccdbbbb|      bbcccccccbabbcccccbbb|   bbdccccccbbbbfgfbccccccb|   bccccccbbbbbdfhfgfbcccb|   bcccbbbdbb  bfgffabbbbb|    bbbbbbb    bafagb bbb|    bdbb       iiihb|    bb         hhii|               ahb|               bb|||"],"racketCase":[["#3E5156","#A6CAD1","#503C33","#537993","#FFFDF9","#F0C55F","#C96852"],"|||||           aaaaaaa|          aaaaaaaaa|         aaa     aaa|        aaa       aaa|        cadccc     aaa|       ceeebbbcccc  aa|      eecaeeeebbbdcccaa|     eecgcbbbeeeeebbbcccc|    bebcgcbbbbbbeeeeebbbdcc|   cebbcgcbbbbbbbbbbaeeebbbc|   debbbccbbbbbbbbbbadbeeeebc|   eebbbbbbbbbaaaaaadabbbbebc|  cbbbbbbbdaaffffffffaffaaabc|  cbbbbaaaffffffffffaaaddddddc|  cbaagfffffffffaaaddadddddddc|  cdaffffffffaadddddddaddddddc|  cdafffffaaddddddddddaddddddc|  cddafaaddddddddddddadddddddc|  cddddddddddddddddddaddddddbc|   cdddddddddddddddddaddddddc|    cccccccccccccccccaccccccc||||||"],"courtPack":[["#3E5156","#C96852","#503C33","#F4AE8D","#FFF9EB","#87969A","#F0C55F","#A6CAD1","#537993","#FFFDF9"],"|                    abbbbb|                   aabeeebb|                  aaefheeeba|                 aafeffehebb|                 aeefeefeedb|                aaffeffeefdb|           ccccccccaefhefefa|         cchhhhhhhhiceefeea|       acfhhhhhhhhhhhciiffa|     aacchhhhejjjjjjehcaaaa|    aaachhhjjjhhhhhhhhfcaaaa|   aaa chhjjhhhhhhhcccccc aa|   aa  chhhhhhhccccbggggc aa|   aa  ahhfccccgggggggggc  aa|   aa cccccgggggggggggggc aaa|   aa ccggggggggggggggggc aa|    aacggcccccccccccccggbcaa|    aacgcaiiiiiiiiiiiaccccaa|    aacgcfjjjjjjjjccjicficaa|     acgciiiiiiiiicciichhca|     acgciiiiiiiiicciichhca|     cccciiiiiiiiiiiiichhca|     cahciiiiiiiiiiiiichhc|     chhcaiiiiiiiiiiiichhc|     chhhccccccccccccchhhc|      cahhhhhhhhhhhhhhhic|       ccccccccccccccccc||||"],"paddle":[["#F2D4A0","#503C33","#C96852","#3E5156","#B7906D","#F4AE8D","#FFF9EB","#DDD3C5"],"|               bbbbbb|             bbccccccbb|            bccfffffccbb|           bcfffcccfccccb|          bcffccccccccccb|         bcffccccccccccccb|         bcccccccccccccccb|        bccccccccccccccccb|        bccccccccccccccccbb|        bccccccccccccccccbb|        bccccccccccccccccbb|        bccccccccccccccccbb|        bcccccccccccccccbb|        bbcbccccccccccccbb|         bbebbcccccccccbb|         beeebbcccccccbbb|         bbeeeebcccccbbb|        bebbeeebcccbbbbbb|       bbaaebeebbbbdbegggb|       baacfabbbbbbbggggggb|      baaccaab     bggggghhb|     bbaccaab      bggggghgb|     baacaab       bggggghhb|    baaccaeb       bggghhhb|   bfaccaab         bhhhhbb|   baacaab           bbbb|    baaabb|     beeb|      bb||"],"overgrip":[["#537993","#503C33","#A6CAD1","#3E5156","#FFF9EB","#F4AE8D","#C96852","#8CB099","#C8D4B4"],"|||||                   bbbbbb|                 bbhibbidb|                 biabddbiib|            bbbbbbiibbbbiib|          bbgbbbbbbbiiihbbb|       bbbbggbdddbhhbbbbhhb|    bbbachbbgbbbbbhhhhheeeb|    bcbbbbbgbbbbbbhheeeehhb|   bhcbbddbffffffieeehhhhhb|   bbdcdbbbffffiebhhhhhhhhb|   badbbbbbfieeefbhhhhheeeb|   baaaaaabeeffffbhheeeehhb|   baaaaeebffffffieeehhhhdb|   baeeehabffffiebhhhhhddab|   becaaaabfieeefbhhbbbbdhb|   baaaaaabeefffffbbhhhhbb|   baaaaeebffffffdfbhhhhhhb|   baeeehadbffffffgbhhhhhhhb|   becaaaaddbbbbbbbbbbhhhhhb|   bdaaaaaaadb        bhhhhb|    bbbbbbbbb         bahbb|                       bb|                       b||||"],"shuttleTin":[["#537993","#503C33","#3E5156","#FFF9EB","#C96852","#F0C55F","#DDD3C5","#FFFDF9","#87969A","#467966"],"|          bbbbbb|          bgggggbbb|         bcbiggggggbb|         bccbbjgggggib|         bbbccbbbbiggb|         bbbbbbcccbbbb|         bdddbbbbbbccb|        biddddddjbbbb|        bddddddddibb|        bibbbbbbbbeb|       bbeeeeeeeeeeb|       beeeeeeeeeebb|       beeeeeeebbbb|       bbbbbbbjgddb  bbb|      bgdddddddddib  bhibbb|      bddddddddddb   bhdhhhb|      bbbbgddddddb   bhihhhibb|     bjaaabbbiddgb   jiihhihhbb|     baaiaaaacbbb    bhiigghbb|     baaffffaaaab    bhghiiib|     caaaaffffaab    jjhihib|    bjccaaaaaaab    bjjjjib|    bbcbbbbcaaab    bddajj|    bccccccbbaab    bdddb|    bbcccccccbbb    bgdjb|     bbbccccccb      bbb|        bbbbbbb|           bbb|||"],"voiceMemo":[["#87969A","#503C33","#3E5156","#DDD3C5","#A6CAD1","#537993","#C96852"],"|              b|            bbcbbbbb|            bccccccbbbb|            bcddcccccbcb|           bcccfddddccbab|           bcdddcccccbfcb|           bcccfddddcbab|           bbbbbcccccbab|           bbeeabbbbcbab|          bcbefaeeebcbab|          bcfaffeeebbab|          bbeeefffebbab|          bbeeefeeebbab|         bbbbbbaeebcbab|         bcccccbbbbccab|         bccbbbbcccbab|         bcbdbbdbccbab|         bbabbgbdbcbab|        bcbdbggbdbcbab|        bcbdbggbdbbffb|        bccbdbbdbcbab|        bcccbbbbbcbab|        bcccccccccbab|       bcceeeeccccbab|       bcccccceecbac|       bbccccccccbab|        bbbbcccccbab|            bbbbbabb|                 b||"],"juicer":[["#FFFDF9","#503C33","#F0C55F","#F4AE8D","#FFF9EB","#3E5156","#467966","#8CB099"],"||            bbbbbbbb|           bhhhhhhhb|      bbbbbbbbbbbbbbbbbbbb|     bfggggggggggggggggggb|     bgggggggggggggggggggb|      bbbbbbbbbbbbbbbbbbbb|       baaaaaaaaaaaaaaaab|       baaeaaaaaaaahfffh|       bhaeaaaaaaahbbbhb|        bheebbbbbbgcffbb|        bgeedddhbccccchb|        bcceddddbcccccbb|        bhceddddbcccccbb|        bbcedddbbccffgb|         bcegbbbccccccb|         bcedcccccccccb|         bccccccccccccb|         bbbbbbbbbbbbbb|         bhhhhhhhhhhhhb|         bhhhhhfghhhhhb|        bghhhhbdhbhhhhb|        bhhhhfdeebhhhhhb|        bhhhhggeebhhhhhb|       bghhhhhbbbbhhhhhb|       bghhhhhhhhhhhhhhb|        bbbbbbbbbbbbbbbb||||"],"bedside":[["#796151","#B7906D","#503C33","#FFF9EB","#F2D4A0","#537993","#A6CAD1","#467966"],"                     hh|                   hh  hh|                  h     hh|        cccccccc    hhh|       cffffffffc  hh  h|       cfgggggffc|   cccccccccccccccccccccccccc|  ceeeeeeeeeeeeeeeeeeeeeeeeeec|  ceeeeeeeeeeeeeeeeeeeeeeeeeac|   cccccccccccccccccccccccccc|   cbbccccccccccccccccccccbc|   cbagddddddddddddddddddcbc|   cbcdddddddbaaaaeddddddcbc|   cbcdddddddaaaaaaddddddcbc|   cbcdddddddddddddddddddcbc|   cbaeddddddddddddddddddcbc|   cbbccccccccccccccccccccbc|   cbbccccccccccccccccccccbc|   cbceeeeeeeeeeeeeeeeeeecbc|   cbceeeeeeeaaaaaaeeeeeecbc|   cbceeeeeeeaaaaabeeeeeecbc|   cbaeeeeeeeeeeeeeeeeeeecbc|   cbbccccccccccccccccccccbc|   cbbbbbbbbbbbbbbbbbbbbbbbc|    cccccccccccccccccccccccc|      aaa              aaa|      aaa              aaa|      aaa              aaa|      aa               aaa|||"],"tumbler":[["#A6CAD1","#503C33","#C78742","#F2D4A0","#FFF9EB"],"||||         bbbbbbbbbbbbbb|     bbbbaeeeeeeeeeeeeabbb|     beeeeeeeeeeeeeeeeeeeeb|     bbbceeeeeeeeeeeeedbbbb|     baaabbbbbbbbbbbbbbaaab|     baaaeabbaaaabbbcbaaaab|     baaaebdcbbbbddddbaaaab|     baaaebddddbddddddbaaab|     baaaabdddddbdddddbaab|     babbbddddddbdddddbbbb|     bcbcbddddddbdddddbcbb|      ebcbddddddbbedbbbceb|      aeccbbeedbcaeeccceeb|      beecceebebcececccecb|      bbeececcdeecccecebab|      bcceeccccedccccecbab|      babeecccceeccceedbab|      bacececceccecedcebab|      baeccceeccceeeccceb|      babbbbbdbbbbebbbbab|      bcaaaaaaaaaaaaaaaab|       baaaeeeeeeeeeeeaab|       bbbbbbbbbbbbbbbbbb|||||"],"silverBangle":[["#87969A","#503C33","#DDD3C5","#FFFDF9","#FFF9EB","#F0C55F"],"|||||                bbbbbbbb|             bbacccccccbbb|           bbccccccccccccbb|         bbccccccabbbbccccbb|        bcccccbbbaddddbbcccb|       bceeebbadddddddddbccbb|      beeeabadddddddddddbcccb|     beeebbdddddddddddddbcecb|    bceebbddddddddddddddbeebb|    beebbddddddddddddddcbeebb|   bcecbdddddddddddddddbcecbb|   beebdddddddddddddddbceebb|   beebddddddddddddddbcceabb|   accbddddddddddddcbcceebb|   bccbddddddbadddbbceeebbb|   bccabddddaeebbbbceeebbb|   bcccabbbbbeebeebccbbbb|    bcccccccbbbfbebbbabb|    bbaccccbebffbabbbb|     bbbbbaaebbfbeebb|      bbbbbbbbbbbeeb|         bbbbbeebbb|              ab||||"],"engravedSeal":[["#FFF9EB","#503C33","#B7906D","#F2D4A0","#C96852","#F4AE8D"],"||            bbbb|          bbcccbb|         bbcdddccb|         bcddcccccb|         bcdccccccb|         bccccccccb|         bccccccceb|          bccccccb|          bccccccb|          bbccccb|           bccccb|          bcccccb|         bbccccccb|        bbccccccccbb|      bbbbbbbbbbbbbbb|      beeeeeeeeeeeeeeb|      bfffffffffffffeb|      beeeeeeeeeeeeeeb|      beeeeeeeeeeeeeeb|     bbbbbbbbbbbbbbbbbbbbbb|    baaaaaaaaaaaaaaaaaaaaaab|    baaaaaaaaaaaaaaeeeeeeaab|    baaaaaaaaaaaaaaeaeaeeaab|    baaaaaaaaaaaaaaeaeaeeaab|    baaaaaaaaaaaaaaeeeeeeaab|    bbbbbbbbbbbbbbbbbbbbbbbb||||"],"scentSticks":[["#796151","#FFF9EB","#503C33","#F2D4A0","#C78742","#467966","#8CB099"],"|               a       ccc|               a     caggc|       a       a    cggggc|       aa      a   cggggc|        aa     a   cggggc|         a     a   cgggcc|         aa    a   cggcc  a|          aa   a   ccc   aa|           a   a   a    aa|           aa  a  aa  aaa|           ccccccccccaa|           cffffffffca|           cffffffffc|          cccccccccccc|        ccbbbbbbbbbbbbc|       ccbbbbbbbbbbbbbbc|       cbbbbbbbbbbbbbbbbc|       aebbbbbbdeeeddddec|       cdddccccccccccddec|       cdddcbbbbbbbbcddec|       cdddcbbbbbbbbcddec|       ceddcbaaaaabbcddec|       ceddcbbbbbbbbcddec|       ceddcbbbbbbbbcddec|       cedddccccccccddde|        cdeeddddddddeedc|         cccccaaaaccccc||||"],"softPjs":[["#A6CAD1","#503C33","#FFF9EB","#537993","#F4AE8D"],"||||          bbbbbbbbbbbb|        bbbbdddddddbbbbb|      bbdabcbddddddbababbb|    bbdaaabcbdddddbbcbaaabbb|    baaaaabccbddddbccbaaaaab|    baaaadbbbbdddbbbbbaaaaab|   baaaaaaadbcbddbcbaaaaaaab|   baaaaaaabccbdbbccbaaaaaaab|   baaaaaaabbccbbccbbaaaaaaab|   baaaaaaaabbcbbcbaaaaaaaaab|  baaaaaaaaaadbccbbbbbaaaaaab|  baaaaabaaaaaacdbeeebabaaaaab|  baaaadbaaaaaacabeeebabaaaaab| bdaaaabbaaaabbcabeeebabbaaaab| bccaaabbaaaabbcabbeebabbaaaccb| bacccdbbaaaaaacaabbbaabbacccab| bdaacc baaaaaacaaaaaaab ccaabb|  bbbab baaaabbcaaaaaaab babbb|    bb  baaaabbcaaaaaaab bb|        baaaaaacaaaaaaab|        cccccccccccccccc|        baaaaaacaaaaaaab|        baaaaaacaaaaaaab|        bbbbbbbcbbbbbbbb||||"],"handheld":[["#3E5156","#503C33","#A6CAD1","#8CB099","#F0C55F","#537993","#C96852","#FFF9EB"],"|||||||   bb  bbbbbbbbbbbbbbbbbb bbb| bbffbbaaaaaaaaaaaaaaaaabbbgbb| bffffbbabbbbbbbbbbbbbbabgggggb| bfffffbbccccccccccccccbbgggggb| bfdhffbbcccccccccbbbccbbgbbbgb| bdchdfbbccccccccbeebccbbgbabgb| bhhhhdbbcccccccccbbbccbbgbbbgb| bfdhffbbccccbcccccccccbbgggggb| bffhffbbcccbabcccbccccbbgggggb| bfffffbbccbddabcbbbcccbbgggggb| bfabffbbcbbdddabbdabccbbbbbggb| bababfbbcbdddddddddabcbbgbgggb| baaabfbbbbbbbbbbbbbbbbbbggbbbb| bfbbafbbccccccccccccccbbgggbgb| bfffffbabbbbbbbbbbbbbbabgggggb| bffffbaaaaaaaaaaaaaaaaabgggggb|  bbbbbbbbbbbbbbbbbbbbbbbbbbbb|    bbbbbbbbbbbbbbbbbbbbbbbb|||||||"],"lipColour":[["#C96852","#503C33","#F4AE8D","#F0C55F","#3E5156","#537993","#995147"],"||            bbbbb|            bccccbb|            bbbbgbb|           baaaaggb|           bccaaab|           bcaaaab|           bcaaaab|          bgcaaaab|         bbbgaaab|         bddabbbb    bbbbbb|        bgdddddddb  bgggggbb|        bddddddddb bgggggggb|        bddddddddb bgcaggggb|       bbbbbbgdddb bgccggggb|       beefeeebbbb bgccggggb|       ddddeeeeeeb bgccggggb|       befddddddeb bgccggggb|      beefeeeedddb bgccggggb|      beefeeeeeeb  bgccggggb|      beffeeeeeeb  bgcaggggb|      beffeeeeeeb  bgggggggb|     bbefeeeeeeeb  bgggggggb|     beefeeeeeebb  bdddddddb|     beefeeeeeeb   bgggggggb|     bbbeeeeeeeb   bgggggggb|        bbbbbeeb   bgggggggb|            bbb     bbbbbbb|||"],"brainBox":[["#B7906D","#503C33","#A6CAD1","#8CB099","#F2D4A0","#F0C55F","#796151","#C96852"],"||                         bbbb|            bbbbbbbb bbbbbbbb|        bbbbaaaaaaagbbb    bb|      bbgaaaaggbbgaaabgbb  bb|     bgaaabbbgdcddbbbbgaabbbb|     baabbcccccccccccbbgbhhhb|     babcccccccccccbbbgbbbhgb|     babccccbcccccbhhhbbabbb|     babcccbbbccccbbhgbbab|     babccbbdgbccbbbbbcbab|     babcbbdddgbbbdgbccbab|     babbbdddddgdddddbgbab|     babbbbbbbbbbbbbbbbbab|   bbbbbbbbbbbbbbbbbbbbbbbbb|   baaaaaaaaaaaaaaaaaaaaaaab|   baaaaaaaaabbbbbaaaaaaaaab|   bbbbbbbbbbbfffbbbbbbbbbbb|   beeeeeeeeebfffbeeeeeeeeeb|   beeeeeeeeebfffbeeeeeeeeeb|   beeeeeeeeebbbbbeeeeeeeeeb|   beeeeeeeeeeeeeeeeeeeeeeeb|   beeeeeeeeeeeeeeeeeeeeeeeb|   beeeeeeeeeeeeeeeeeeeeeeeb|    bbbbbbbbbbbbbbbbbbbbbbb|      gggggg        ggggg|       gggg         gggg||||"],"foldingSeat":[["#3E5156","#8CB099","#503C33","#C8D4B4","#FFF9EB","#467966","#F0C55F"],"|||                   cc|           ccccccccfc|   cccccccfbbbbbbbbbca|   cbbbbbbbbbbbbdeeefa|   cbbbbbdeeeeeedbbbbc|   cbeeeedbbbbbbbbbbbc|    cbbbbbbbbbbbbbbbbca|    cbbbbbbbbbbbbbbbbca|    cbbbbbbbbbbbbbbbfca|    cbbbbbbbacccccccfbc|     cccccccbddddddddddc|     ccdddddddddddddddddc|     accdddddddddddddddddc|      accddddddddddddddbcaff|      aaacddddddddaccccca ff|      aaaffdfcccccaaaaaaa ff|       a ffc   aaaaaa  aa ff|       aaff   aaaaaa   cc|       aaffaaaaaaaaa  cgc|       aacccaaaa aa    cca|        acgcaaa aa      aa|       aaacaaa aa       aa|     aaaaaa aaaa        aa|    aaaaaa   aaa         a|  aaa    aa  aa          aa|   a     a               a|||"],"paddleSheet":[["#3E5156","#503C33","#87969A","#F2D4A0","#C96852","#F4AE8D","#FFF9EB"],"||            bbbb|           beeebbbbb|           beeeeeeeebbbb|           befeeeeeeeeeebbbb|        bbbbefeeefeeeeeeeeeb|    bbbbaabeeeeeeeeefeeeeeeb|  bbaaaaaabeeeeeeeeeeeefeeeb| baaaaaaaabeffeefeeeeeeeeeeb| bbaaaaaabbeeeeefeefeeeeeeeb|  baaaaaabeeeeeeeeeeeefeeebb|  baaaaaabeefeeeeeeeeeeeeeb|  baaaaaabeeeeefeefeeeeeeeb|   baaaaabeeeeeeeefeeefeeeb|   baaaabeefeeeeeeeeeeeeeeb|   baaaabeeeeefeeeeeeeeeeb|   baaaabeeeeeeeeffeefeeeb|    baaabeeeeeeeeeeeefeeeb|    baabeeggeeeeeeeeeeeeeb|    baabeeefggggeeeeeeeeb|    baabbeeeeeeeeeegdeeeb|     babfbbbbeeeeeeefgeeb|     babaddddbbbbeeeeeeeb|     baabbbbbddddebbbbebb|      baccaaabbbbfdddfbb|      baaaaaaaabbbbbbefb|      baaaaabbbb     bb|      bbbbbb|||"],"courtTop":[["#A6CAD1","#503C33","#537993","#FFF9EB","#3E5156"],"|||           b        b|         bbbbbbbbbbbbbb|      bbbaaabdbbbcdbacabb|     bccccaaebddddbeaaccabb|    baccccaaaebddbeaaacccccb|   bbccccaaaaaeabeaaaacccccb|   baccccaaaaaaeeaaaaaaccccab|  bacccccaaaaaaaaacccaacccccbb|  bcccccaaaaaaaaaacccaacccccab| bacccccaaaaaaaaaaaaaaaaccccccb| becccccbaaaaaaaaaaaaaaccccccbb|  bbcccebaaaaaaaaaaaaddbacccb|    bbcbbaaaaaaaaaaddddbbcbb|      b baaaaaaaaddddddb b|        baaaaaaadddddddb|        baaaaaddddddddab|        baaaddddddddaaab|        baddddddddaaaaab|        bddddddddaaaaaab|        bddddddaaaaaaaab|        eddddaaaaaaaaaab|        cddaaaaaaaaaaaab|       baceeeeeeeeeeeeab|       baaaaaaaaaaaaaaab|       bbbbbbbbbbbbbbbbb||||"],"courtRetro":[["#F0C55F","#503C33","#467966","#C96852","#FFF9EB","#3E5156"],"|||           b        b|         bbbbbbbbbbbbbb|      bbbaaabebbbcebacabb|     bddccaafbeeeebfaaccabb|    baccccaaafbeebfaaaccccdb|   bbccccaaaaafebfaaaacccccb|   baccccaaaaaaffaaaaaaccccab|  bacccccaaaaaaaaacccaacccccbb|  bcccccaaaaaaaaaacccaacccccab| bacccccaaaaaaaaaaaaaaaacccccdb| bbcccccbaaaaaaaaaaaaaadcccccbb|  bbdccbbaaaaaaaaaaaaddbdccdb|    bbcbbaaaaaaaaaaddddbbcbb|      b baaaaaaaaddddddb b|        baaaaaaadddddddb|        baaaaaddddddddab|        baaaddddddddaaab|        baddddddddaaaaab|        bddddddddaaaaaab|        bddddddaaaaaaaab|        bddddaaaaaaaaaab|        dddaaaaaaaaaaaab|       bdcffffffffffffab|       baaaaaaaaaaaaaaab|       bbbbbbbbbbbbbbbbb||||"],"courtMatch":[["#FFFDF9","#503C33","#C96852","#537993","#FFF9EB","#3E5156"],"|||           b        b|         bbbbbbbbbbbbbb|      bbbaeabebbbdebacabb|     bdcccaafbeeeebfaaccebb|    baccccaaafbeebfaaacccccb|   bbcccceaaaafebfaaaacccccb|   beccccaaaaaaffaaaaaaccccab|  becccccaaaaaaaaacccaacccccbb|  bccccceaaaaaaaaacccaacccccab| bacccccaaaaaaaaaaaaaaaaccccceb| bdcccccbaaaaaaaaaaaaaedcccccbb|  bbeccdbaaaaaaaaaaaaddbecceb|    bbcbbaaaaaaaaaaddddbbcbb|      b baaaaaaaaddddddb b|        baaaaaaedddddddb|        baaaaaddddddddab|        baaaddddddddaaab|        baddddddddeaaaab|        bddddddddaaaaaab|        bddddddaaaaaaaab|        dddddaaaaaaaaaab|        dddaaaaaaaaaaaab|       bddffffffffffffab|       beaaaaaaaaaaaaaab|       bbbbbbbbbbbbbbbbb||||"],"earBuds":[["#8CB099","#503C33","#467966","#FFFDF9","#FFF9EB","#3E5156","#87969A","#A6CAD1","#F0C55F"],"|||         bbbbbbbbbbbbbb|      bbbaaaaaaaaaaaaagbb|     bbaabbbbbbbbbbbbbbaab|     babbcccccccccccccfbfab|    bafbbbbbbccccccbbbbbbab|    bbbfeeeeebcccfbeeeeebbab|    bbfbeeechebccbecheehbfbb|    bbfbeeebbebccbebbeebffbb|    bbfbeeebgebccbebgeeabfbb|    bbbbeeeeebbccbbeeeeebbab|    bagbbbbbbdbccbhbbbbbbaab|    bgaabbbdddbbbbdddbbbaab|     bbbbbbbbbbbbbbbbbbbbbb|     chhhhhhhhhhhhhhhhhhhhc|    feeeeeeeeeeeeeeeeeeeeeeb|    bhhhhhhhhhhhhhhhhhhhhhhb|   bhhhhhhhhhabbbbhhhhhhhhhb|   bhhhhhhhhhbiiiibhhhhhhhhb|   bhhhhhhhhhbbbbbbhhhhhhhhb|   bhhhhhhhhhhhhhhhhhhhhhhhb|   bghhhhhhhhhhhhhhhhhhhhhhb|    bhhhhhhhhhhhhhhhhhhhhhhb|    bfhhhhhhhhhhhhhhhhhhhhb|     bbahhhhhhhhhhhhhhhhgb|       bbbbbbbbbbbbbbbbbb||||"],"foldCamera":[["#3E5156","#503C33","#A6CAD1","#8CB099","#F0C55F","#F4AE8D","#FFFDF9","#995147","#DDD3C5","#537993"],"||           bbbbbbbbbbbbbbb|           babbbbbbbbbbbab|           bbccccccccadcbb|           bbcccccccahbcbb|           bbccbjcccdbbcbb|           bbcjbbjcdbbccbb|           bbcbddbabdbbcbb|     bbbb  bbbbbbbbbbbbbbb|     baaab bbbbbbbbbbbbbbb|     bbbbbbbbbbbbbbbbbbbbbb|   bbffffffffffffbbbbhffffhb|   bfhbbbbfffffbbiiiidbhffffb|   bfbggggbfffbiibbbbiibbfffb|   bfbggggbffbiibaaaabbibfffb|   bfbbbbbbffbibggbbbabbibffb|   bffffffffbibaggcjababibffb|   bffhfffffbibabcjjjbabibffb|   bffhfffffbibabjjjjbabibffb|   bffhfffffbibabajjjbabibffb|   bffhfffffhdibabbbbaabibffb|   bffhffffffbibbaaaaabibhffb|   bffhffffffhbibbbbbbiibfffb|   bffhfffffffhbiiiiiiabffffb|   bffffffffffffbbbbbbhffffbb|    bbbbbbbbbbbbbbbbbbbbbbbb|||||"],"scentRock":[["#F2D4A0","#503C33","#3E5156","#FFF9EB","#C96852","#DDD3C5","#A6CAD1","#FFFDF9","#8CB099","#C8D4B4","#F4AE8D"],"|||                     bbbbbb|                     bcccccb|               bbb   bcccccb|             bbbbbb  bcccccb|           bbbggbhb bbcccccb|           bbgggbhcbbbcccccbb|      bbbbbbbbgbhhhbabbbbbbab|      bbffibbhbbhhhjbaaaaaaab|     bibjfbgbhhbbbehbaaaaaaab|     bddbfbgbhiiggibbbbbbbbbb|    bjdbbbbbcfbgggggbdddddddb|    bdbekkkkbbbgggggbdddddddb|   bdcbkkkkkebbggggicddkdkddb|   bdbbbbbbeebbggggbddeeeeedb| bbbbbbbbbbbbbbbbbbbbbbbeeddb|  biiiiiiiiiiiiiiiiiiibdddddb|  bijjjjjjjjjjjjjjjjiibdddddb|  bijjjjjjjjjjjjjjjjiibbbbbbb|   biiiiiiiiiiiiiiiiibaaaaaab|   biiiiiiiiiiiiiiiiibaaaaaab|    biiiiiiiiiiiiiiibaaaaaaab|     biiiiiiiiiiiiibbaaaaaabb|      bciiiiiiiiiib  bbbbbbb|       bbbiiiiibbb|          bbbbb||||"],"travelNeck":[["#A6CAD1","#503C33","#537993","#FFFDF9","#FFF9EB","#3E5156"],"|||         bbbbbbbbbbbbb|       bbfaaaaaaaaaaaabbb|     bbaaaaaaaaaaaaaaaaafb|    bbaaaadddddaaaaaaeaaaab|    baaaddddaaaaaaaaedddeaab|   baaaddaaaaaaaaaaaaaadddafb|   baaddaaaaaaaaaaaaaaaaedeab|  bcaadaaaaaabbbbbbaaaaaaddab|  baaddaaaabb      baaaaaadacb|  baaddaaaab        baaaaadaab|  baaddaaaab        baaaaaaaab|  baadaaaaab        baaaaaaaab|  baaaaaaaab        baaaaaaaab|  baaaaaaaab       baaaaaaaaab|  baaaaaaaaab      baaaaaaaacb|  bcaaaaaaaabb    baaaaaaaacb|   ccaaaaaaaab    baaaaaaaccb|   bcccaaaaaacb  baaaaaaacccb|   bcccccaabbbbbbbbbbaaccccab|   baccccccbeeebfbeebccccccb|    bccccccbeeeebeeebccccccb|    bbcccccbbbbbbbbbfcccccb|     bfccccccb   bcccccccbb|      bbccccbb    bbccccbb|        bbbb       bbbbb||||"],"warmPocket":[["#796151","#C96852","#503C33","#F4AE8D","#FFF9EB","#995147"],"||||          aaa|          aaaaaaaaaa|          a   aa  aaa|          aa        aa|          ccccccccccca|        cccbddddddddacc|       cccbfdddffdddfdccc|      cccddfddddfdddffdccc|     cacdddfddddfdddffddcc|     ccbddbfdddffdddfdddcbc|    cfcdddfbdddfdddbfddddcc|    cbcdddfddddfdddffddddcfc|    cbcdddffdddfbdddfddddcbc|    cbcddddddddddddddddddcbc|    cbcdddddddddddddddddcfbc|    cbbcdddddcccccadddddcbbc|    cbbcddddceeeeedcdddacbbc|    cbbbcdddcccccccaddbcbbc|     cbbbcbddddddddddccbbbc|     cbbbbcccccccccccfbbbfc|      cbbbbbbbbbbbbbbbbbbc|       cbbbbbbbbbbbbbbbbc|        cfbbbbbbbbbbbbcc|         ccccccccccccc||||"],"knitScarf":[["#995147","#C96852","#503C33","#F4AE8D","#FFF9EB","#F0C55F"],"|||          ccccccccccc|        ccaaaaaaaaaacc|      ccaaaaaaaaaaaacac|     caaaaaaaaaaaaaccbc|    ccaaaaaaaaaacccbbbc|    caccccccccccabbfbbbc|    cbbbaaaabbfbbbbfbdbc|    cbbbbfbbbbfddddfddbc|    cbbbbdfdddfddbbfbbc|    cbddddfbbbffbbbfbcc|     cbbbbfbbbbbbbccccbc|     ccbbbbbacccccbbbbbcc|     cdcccccdddcbbbbbdeea|     cddeddedddcbbbeeebbac|     eeeeeeeeeecbeeebbbbbc|     ceeeeeeeedcabbbbbbbeeb|     cddeddedddccbbbbdeeebcc|     cddeddedddccbbeeebbccca|     eeeeeeeeeec cedbccca aa|     ceeeeeeeedc cacca  a  a|     cddeddedddc cca aa aa a|     cddeddedddc   a  a|     ccceccecccc   a|     aa a  a aa|     aa a  a aa|     aa a  a aa|||"],"jewelDrop":[["#537993","#503C33","#F2D4A0","#F0C55F","#FFF9EB","#A6CAD1"],"|||              bbbb|         bbbbbaaaabbbbb|      ccbaaaaaaaaaaaaaabc|     bccaaaaafaaaffaaaaacbb|     bacaaaaffaaaaffaaafcab|     bacaaaaaaaaaaaaaaaccab|     baccaaaaaaaaaaaaaaccab|     baccaaaaaaaaaaaaaacfbb|     baacaaaaaaaaaaaaaccab|      baccaaaaaaaaaaaaccab|      baacfaaaaaaaaaaccaab|      baaccaaaaaaaaafccaab|      baaaccaaaaaaaaccaaab|      baaaaccabbbafccaaaab|      baaaaaccbddbccaaaaab|      baaaaaacbbbbcaaaaab|      baaaaaaababbaaaaaab|       baaaaabfeebbaaaaab|       baaaaabdceebaaaaab|       baaaabeceeebaaaaab|       baaaaabeeeebaaaaab|       baaaaabbcabaaaaaab|       baaaaaaabbaaaaaab|        bbbaaaaaaaaabbbb|           bbbbbbbbb||||"],"infusion":[["#FFFDF9","#503C33","#DDD3C5","#8CB099","#467966","#796151","#F0C55F"],"||                ffff|             fff    ff|         bfffdb       ff|     bbbfddaaaab       f|     baaaaaaaaaabb      f|    baaaaaaaaaaaafb     f|    baaaaaaacccccab     f|   baaaaccccaaaaaab     ff|  bbccccaaaaaaaaaacb     f|  bcaaaaaaaaaaaaaaab     f|   baaaaaaaaaaaaaaab     f|   baaaaaaaaaaaaaaab     f|   baaaaaaaaaaaaaaebbbbbbbbb|   baaaaaaaaaaaaaeeabggggggfb|   bdaaeeeedaaaeeddabggggggggb|    bcedddddeeddddddbgggbbbgf|    bedddddddddeeddefgbbeebgb|    baddddddddeedddbgfbeeebgb|    baedddddddeddddbgbeeebbgb|     fededddddddeeebgbbbbbggb|     bedeeeedddeeddbggggggggb|     bddddddddddeeebggggggggb|     baddddeeedaafbbbbbbbbfb|     baeeeaadbbbb|      bdbbbbb|      bb||||"],"espresso":[["#537993","#503C33","#3E5156","#8CB099","#F0C55F","#FFF9EB","#467966","#DDD3C5","#C78742","#796151","#A6CAD1"],"|||    bbbbbbbbbbbbbbbbbbbbbb|    jdddddddddddddddddddddb|   bdddbbbdddbbdddbbbbbbddb|   bddjbejjdbffbdbgggggbddb|   bddjieebdbffbdbgggggbddb|   bdddbbbddbbbbddbbbbbbddb|   bddddddddddddddddddddddb|    bddddddddddddddddddddbb|     bbbbbbbbbbbbbbbbbbbbb|     babcbhhhhhhhhbbbbbbbbbbbb|     babcbhhhhhhhhhbbbbbcbbbb|     babccbbbibbibbccccbab|     babcccccicciccccccbab|     babccccbbbbbbcccccbab|     babccbbjjjjjbbbcccbab|     babcbbbbbbbbbbbbbcbab|     babcbfffhhhfffjhfbbab|     babcbhffffffffbfffbab|     babccbffffffffbffbbab|     babccbffffffffbbbcbab|     babcccbdffffdbccccbab|     babbbbbbbbbbbbbbbbcab|     bakkkkkkkkkkkkkkkkkab|     baaaaaaaaaaaaaaaaaab|      bbbbbbbbbbbbbbbbbbb||||"],"filterSheet":[["#F2D4A0","#503C33","#B7906D","#FFF9EB"],"||||             bbbbbbbbbb|          bbbcaaaaaaaab|        bbbbbbbbbbaaaab|       bbbbddddddabbbbb|      bddddaccccccdddcbb|     bbdcccaddddddcccaddbb|    bacbdddddddadddddccadcb|   baaabddcddddcdddcdddccddbb|  baaaaccdcddddcdddcdddddcddbb| bcacaaabddcdddcdddcddddddcaab| baaaccabddcdddcddcddddcdddcb| bcaaaccabdcaddcddcdddccddcb|  bbaaaacbddcddcddcdddcddbb|    bbaaacbdcddcdcdddcddbb|     bbaaabdaadcdcddcddbb|       bbabadcdcdcdacdbb|         bbbdcdccddcdbb|          bbddcccdcdbb|            bdccccabb|            bddadcbcb|            bcdddbacb|             bddbbbb|             bdb   b|              b||||"],"plinth":[["#B7906D","#503C33","#FFF9EB","#F2D4A0","#467966","#C8D4B4","#8CB099"],"|||||         bbbb|       bbccccbbb|     bbfccccccccbbb|   bbaccccccccccabb|   bbccccccccccbbab|   bdbbfcccccbbaaab|   bdddbbecbbaaaaab|   bdddddbbbaaaaaab|   bddddddbaaaaaaab  b|   bddddddbaaaaaaabbbebbb|   bddddddbaaaaabbefffffbbb|   bddddddbaaebbfffffffffffbb|   bddddddbaabbefffffffffbbbb|   bddddddbaabgbbbgfffgbbeeeb|   bddddddbaabggggbbbbbeeeeeb|   bddddddbaabggggggbeeeeeeeb|   bddddddbaabggggggbeeeeeeeb|   bbbddddbaabggggggbeeeeeeeb|     bbbddbaabggggggbeeeeeeeb|        bbbbbbegggggbeeeeebb|          b   bbbgggbeebbb|                 bbbbbbb|                    b||||"],"neckPulse":[["#DDD3C5","#503C33","#87969A","#A6CAD1","#537993","#F0C55F","#C96852"],"|||             bbbbbb|         bbbbccaaccbbbb|       bbaaaaaaaaaaaaacbb|      baaaaaaaaaaaaaaaaabb|     baaaaaaaaaaaaaaaaaaabb|    bbaaabbbbaaaaaabbbbaaab|    baaabcccbbbbbbbcccbbaaab|    baaeeccccb   beccccbaaab|   bcaabcccccb   bcccccbaaab|   bcaabcccccb   bcccccbaaab|   bbbbbbbcccb   bccccbbbbbb|   beddddbbccb    bccbcddddbb|   bddedddbbb     bbbcddddddb|  bdddeddddb        bdddddddcb|  bdddeeeddb    g   bddbbbdddb|  bddeeedddb   gg   bdbeeebdcb|  bcdddedddb   gg  bedbefebdb|   bdddedddb  ggg  bddbeebcdb|   bddddddddbggggggbddbeebddb|   bddeeeeddb    g bddbeebddb|   bddcdddddb   gg bdddbbddcb|   bddddddddb  gg  bdddddddb|    bddddddcb  g   bdddddddb|    bcdddddb   g    bdddddbb|     bbbbbb          bbbbbb||||"]});
  const cache=Object.create(null);
  function sprite(id) {
    const [colors,rows]=grid[id], paths=colors.map(()=>'');
    rows.split('|').forEach((row,y)=>{
      for(let x=0;x<row.length;){
        const start=x,ch=row[x++];
        while(x<row.length&&row[x]===ch)x++;
        if(ch===' ')continue;
        paths['abcdefghijklmnopqrstuvwxyz0123456789'.indexOf(ch)]+='M'+start+' '+y+'h'+(x-start)+'v1H'+start+'z';
      }
    });
    return '<path fill="#654537" opacity=".12" d="M6 27h20v2H6z"/>'+colors.map((c,i)=>f(paths[i],c)).join('');
  }
  function draw(id,skin) {
    const pixel=skin==='pixel', key=id+(pixel?'1':'0');
    if(cache[key])return cache[key];
    const inside=pixel?sprite(id):'<ellipse cx="24" cy="42" rx="15" ry="2.3" fill="#654537" opacity=".11"/>'+art[id];
    const attrs=pixel?'viewBox="0 0 32 32" shape-rendering="crispEdges"':'viewBox="0 0 48 48" stroke-linecap="round" stroke-linejoin="round"';
    return cache[key]='<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" aria-hidden="true" focusable="false" '+attrs+'>'+inside+'</svg>';
  }
  return {label,resolve,draw};
})();
function giftKind(card) {return giftIllustrations.label[giftIllustrations.resolve(card)]||'礼盒'}
function giftIcon(card,skin,standalone=false) {
  const thumb=grIndex.small(card,skin,standalone);
  if(thumb)return thumb;
  const key = detailIconKey(card);
  return inkGift(key,giftIllustrations.draw(key,"atelier"));
}

// Use only text in this record. The full catalog name remains in details, chat and export.
function giftPassport(card,label,check) {
  const raw=String(card.title||card.display_title||card.category||"礼物").trim();
  const diy=card.gift_type==="diy";
  const parts=(raw.match(/(?:[A-Za-z]{1,6}[-]?\d{3,}[A-Za-z]{0,2}(?![\u4e00-\u9fff]*年))|(?:\d+(?:\.\d+)?\s*(?:毫升|厘米|千克|公斤|升|英寸|[mM][lL]|[cCmM][mM]|[kK][gG]|[gG]|[只枚个片支袋包件盒套本瓶双对](?:装|入)|[uU](?![a-zA-Z])|[GgTt][Bb]))/g)||[]);
  let title=raw;
  const category=String(card.category||"");
  if(!diy&&!card.experience&&raw.length>16&&category.length>=2){
    const idx=raw.indexOf(category);
    if(idx>=1&&idx+category.length<=20){
      const end=idx+category.length;
      const model=parts.find(m=>raw.startsWith(m,end))||"";
      if(!/^(?:器|包|拍|架|鞋|网|托|座|垫|线|带|套|筒|罩|配件)/.test(raw.slice(end)))title=raw.slice(0,end)+model;
    }
  }
  if(!diy&&!card.experience)title=studioName(card,title);
  const line=[label,...new Set(parts.filter(x=>!title.includes(x)).slice(0,2))];
  if(diy&&card.fulfillment_estimate)line.push(giftDisplayCopy(card.fulfillment_estimate).replace("预计制作完成","约"));
  const materials=diy&&Array.isArray(card.materials)?card.materials.slice(0,3).map(giftDisplayCopy).filter(Boolean).join("、"):"";
  const reminder=check.split(/[。；\n]/)[0].replace(/^[，；、\s]+/,"").trim();
  let detail=materials||reminder;
  if(!materials&&detail.length>40)detail=detail.split(/[，,]/)[0];
  const fact=detail&&detail.length<=44?`<p class="quick-fact"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35"><path d="M3 1.8h10v12.4L8 11l-5 3.2zM5 5h6"/></svg><span>${materials?"材料　":""}${escapeHtml(detail)}</span></p>`:"";
  return {line:line.filter(Boolean).join(" · "),title,fact,complete:!!fact&&!materials&&detail===check};
}

function renderCard(card, number, feature) {
  const isDiy = card.gift_type === "diy";
  const type = isDiy ? "diy" : "purchased";
  const { reason, check, price } = cardFacts(card);
  const isLlmCard = card.is_llm_copy === true;
  const hasReason = hasCardReason(card);
  const cardState = isLlmCard && hasReason ? "ai" : "local";
  const ai = cardState === "ai";
  const selected = state.selected[type] === card.product_id;
  const id = escapeHtml(card.product_id);
  const title = card.display_title || card.title || card.category;
  const exp = card.experience;
  const priceLabel = isDiy ? "材料费" : exp ? "票价" : "";
  const label = ai && feature ? "店主推荐" : card.category || (isDiy ? "自己手作" : "现成礼物");
  const meta = [exp?.city, exp?.date_time, isDiy && card.difficulty].filter(Boolean).join(" · ");
  const details = isDiy ? diyDetailsHtml(card, true) : "";

  const passport = giftPassport(card,label,check);
  const safety = /过敏|警告|慎用|勿食|烫伤|禁用|窒息|含酒精/.test(check);
  const note = check ? `<p class="shelf-watch"><b>${isDiy?"动手前":"小提醒"}</b>${escapeHtml(check)}</p>` : "";
  const about=details.replace("</details>",`${!safety&&!passport.complete?note:""}<div class="page-tools"><button type="button" data-letter-card="${id}" class="letter-card-button"><svg aria-hidden="true"><use href="#note"/></svg>写贺卡</button></div></details>`);
  return `<article class="gift-card folio${ai?" is-ai-card":""}${feature?" featured":""}${selected?" is-selected":""}" data-card-id="${id}" data-card-type="${type}">
    <div class="folio-image">
      <span class="folio-index" aria-hidden="true">${String(number).padStart(2,"0")}</span>
      <span class="gift-art" aria-hidden="true">${giftIcon(card,skin())}</span>

    </div>
    <div class="folio-head">
      <span class="folio-type">${escapeHtml(passport.line)}${meta?" · "+escapeHtml(meta):""}</span>
      <div class="card-price-row">${priceLabel}<b>${escapeHtml(price)}</b></div>
    </div>
    <h3 class="folio-title"><button type="button" data-inquire title="${escapeHtml(title)}" aria-label="查看礼物 · ${escapeHtml(title)}">${escapeHtml(title)}</button></h3>
    <div class="folio-copy">${reason?`<p class="card-reason">${escapeHtml(reason)}</p>`:""}${safety?note:passport.fact}</div>
    <div class="folio-foot card-footer">${about}
      <button type="button" class="ask-card"><svg aria-hidden="true"><use href="#bubble"/></svg>问店主</button>
      <button class="button primary select-card-button" type="button" aria-pressed="${selected}" data-select-card="${id}" data-select-type="${type}">${selected ? "✓ 已选" : "选这份"}</button>
    </div>
  </article>`;
}

function diyDetailsHtml(card, isDiy) {
  if (!isDiy) return "";
  // P1 手作折叠：材料/步骤默认收起，卡片只留「适合理由 + 材料费 + 留意」，
  // 用户要比较时再展开。保存信息跟着步骤一起进折叠层。
  return `
    <details class="diy-details">
      <summary>材料与制作步骤</summary>
      <div class="detail-block"><strong>材料</strong><p>${escapeHtml((card.materials || []).join("、") || "暂未提供材料清单，开始制作前请先确认")}</p></div>
      <div class="detail-block"><strong>步骤</strong><ol>${(card.steps || []).map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol></div>
      <div class="detail-block"><strong>保存</strong><p>${escapeHtml(card.preservation || "暂无具体保存建议，请根据实际材料确认")}</p></div>
    </details>
  `;
}

function renderPageNotices(results) {
  const notices = (results?.page_notices || []).map(giftDisplayCopy).filter(t => t && !t.startsWith("送礼习惯因地区与家庭而异"));
  if (!notices.length) {
    for (const id of ["#pageNotices", "#diyPageNotices"]) {
      const target = $(id);
      if (target) {
        target.classList.add("hidden");
        target.innerHTML = "";
      }
    }
    return;
  }
  const purchasedHtml = `<strong>送礼提醒</strong><ul>${notices.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
  const diyHtml = `<strong>制作前确认</strong><ul>${notices.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;

  const pn = $("#pageNotices");
  if (pn) {
    pn.classList.remove("hidden");
    pn.innerHTML = purchasedHtml;
  }
  const dpn = $("#diyPageNotices");
  if (dpn) {
    dpn.classList.remove("hidden");
    dpn.innerHTML = diyHtml;
  }
}

// 没有候选时占满整行的空态面板：说清为什么空、下一步能做什么，
// 而不是留一片白让用户以为页面坏了。
// Only a simple positive interest can be paused. Keep the original form, never
// relax a negative/medical, event, ownership or explicit requirement in prose.
function canPauseInterest(intent) {
  const text = (intent.free_text || "").trim();
  if (!text || text.length > 60 || state.result?.candidates?.length || state.pausedInterest) return false;
  if (/不|(?<!特)别|忌|过敏|敏感|避|禁|拒|排除|只|必须|一定|需要|预算|已有|已经有|有了|重复|没有|无[糖酒香麸]|素食|清真|孕|健康|病|手术|乳糖|限|[¥￥]|元|仅|截止|前到|赶在|周[一二三四五六日末]|演唱会|音乐会|话剧|演出|门票|场次|购票|票价|[;；,，。\n]/.test(text)) return false;
  return /^(?:(?:对方|他|她)?(?:平时|最近|很|非常|特别|也|比较)*(?:喜欢|喜爱|爱好|爱|热爱|迷上|常|想学|经常)|看展|逛博物馆|博物馆|展览)/.test(text);
}
function emptyShelfMessage(intent, canPause) {
  const message = giftDisplayCopy(state.result.catalog_message);
  const event = /场次|演唱会|音乐会|演出|购票|话剧|门票|票价/.test(intent.free_text || "");
  if (canPause) return "同时卡着这些条件暂时没翻到，要不要先放宽一下喜好？预算和要避开的都会留着。";
  if (state.pausedInterest && !state.result.candidates.length) return "暂时不按兴趣筛选，仍然没有合适的礼物。可以检查预算或换种送礼方式。";
  if ((!event && /城市|时间和地点|场次|日期/.test(message)) || /完整版/.test(message))
    return "按这些条件还没选出合适的礼物。可以检查偏好，或换种送礼方式。";
  return message;
}
function showPausedInterest(type) {
  if (!state.pausedInterest) return;
  const restore = document.createElement("button");
  restore.type = "button";
  restore.className = "text-button";
  restore.setAttribute("data-restore-interest", "");
  restore.title = "恢复兴趣筛选：" + state.pausedInterest;
  restore.textContent = "恢复兴趣筛选";
  document.getElementById(type + "Conditions").append(restore);
}
document.addEventListener("click", async e => {
  const btn = e.target.closest("[data-relax-interest],[data-restore-interest]");
  if (!btn || btn.disabled || $("#nextButton").disabled) return;
  const pause = btn.hasAttribute("data-relax-interest");
  if (pause ? !canPauseInterest(state.result.intent) : !state.pausedInterest) return;
  const expected = {...state.requestPayload};
  if (!pause) expected.free_text = state.pausedInterest;
  if (wizardStep !== 4 || JSON.stringify(collectPayload()) !== JSON.stringify(expected)) {
    navigateToGiftView(true, 4);
    return;
  }
  const previous = btn.textContent;
  btn.disabled = true;
  btn.textContent = "正在筛选…";
  try { await submitRecommendation(e, pause); }
  finally { btn.disabled = false; btn.textContent = previous; }
});

// Resolve references by ID each time, including after asynchronous reordering.

const giftCompare = createGiftComparison();
const giftGuide = createGiftGuide();
const giftTurns = createGiftTurns();
function comparisonFacts(ids) {
  return ids.slice(0,4).map(id => state.result?.candidates?.find(g => g.product_id === id && isCurrentOption(g))).filter(Boolean).map(g => {
    const {reason, check, price} = cardFacts(g);
    return {product_id:g.product_id, title:g.title || g.display_title, category:g.category,
      gift_type:g.gift_type, display_price:price, reason, check};
  });
}
function localComparison(q, context) {
  if (!/对比|比一比|比较|怎么选|怎么挑|如何选|如何挑|选哪|挑哪|哪一?[件个款份种](更|好|便宜|贵|合适|适合)|差价|相差|差多少|更适合|更合适|有何区别|有什么区别|有什么不同|谁更|二选一|三选一/.test(q)) return null;
  let rows = context.compared_gifts;
  const two = /这(?:两|2)[个件份款种样]|两者|这俩|二选一/.test(q);
  const sample = state.result?.flow_sample || location.protocol === "file:";
  if (two) {
    // Preserve verbal follow-ups about an actual selection, not an inferred shortlist.
    if (!sample) return null;
    const selected = context.selected_gift || context.selected_diy;
    const other = [selected?.product_id,context.previous_gift_id].find(id=>id && id!==context.gift_id);
    rows = comparisonFacts([context.gift_id,other]);
    if (rows.length!==2) return "你想拿这件和哪一件礼物比较？";
  } else if (!sample && state.result?.dify_status !== "not_configured") return null;
  if (!rows?.length) return null;
  const aliases = {"羽毛球拍":"球拍","羽毛球包":"球包"};
  const key = g => aliases[g.category] || g.category;
  const named = rows.filter(g => g.category && (q.includes(key(g)) ||
    (g.category === "羽毛球" && /羽毛球(?!包|拍|服|鞋)/.test(q))));
  const active = rows.find(g => g.product_id === context.gift_id);
  if (context.gift_id && !active && named.length < 2) return null;
  const plural = two || /这三[个件份款种]|这些|它们|三选一/.test(q) ||
    /^(?:请)?(?:对比|比一比|比较)(?:一下)?(?:这几件|这几款)?$/.test(q);
  const direct = active && /^(?:选哪|哪一?[件个款份种]|怎么选|如何选|差价|相差|差多少|有什么区[别分])/.test(q);
  const picked = named.length >= 2 ? named : named.length === 1 && active && named[0] !== active
    ? [active,named[0]] : plural || direct ? rows : [];
  if (picked.length < 2) return null;
  const names = picked.map(g => g.category);
  const details = picked.map(g => {
    const title = g.title || g.category;
    const why = g.reason && g.reason.split(/[。！？\n]/)[0];
    const check = g.check && g.check.split(/[。；\n]/)[0];
    return "「" + title + "」" + (g.display_price || "") +
      "\n" + [why,check].filter(Boolean).map(s => s.replace(/[。，；]+$/,"")+"。").join("");
  });
  const lines = [];
  if (names.includes("羽毛球") && names.includes("羽毛球包"))
    lines.push("常约球、知道对方用哪种球，就选羽毛球。要是每次出门都得分几袋拎装备，我会选球包。");
  else if (names.includes("羽毛球拍") && names.includes("羽毛球包"))
    lines.push("除非知道对方想换哪种拍，否则我会先看球包。");
  else if (names.includes("羽毛球拍") && names.includes("羽毛球"))
    lines.push("不清楚对方惯用的拍重和握把时，补一筒常用的球更稳妥。");
  const cents = picked.map(g => {
    const match = String(g.display_price || "").match(/^(?:约\s*)?¥\s*(\d+(?:\.\d{1,2})?)$/);
    return match ? Math.round(Number(match[1])*100) : null;
  });
  if (cents.length === 2 && cents.every(Number.isFinite)) {
    const diff = Math.abs(cents[0]-cents[1]);
    lines.push(diff ? "两件相差约 " + diff/100 + " 元。" : "两件价格相同。");
  }
  return [...lines,...details].join("\n\n");
}

function renderEmptyState(type) {
  const intent = state.result.intent;
  const allergy = intent.allergens_to_avoid?.length || /过敏/.test(intent.free_text);
  const canPause = canPauseInterest(intent);
  const catalogHint = (type === "purchased" && state.result?.catalog_message && /试试改搜|库存较薄/.test(state.result.catalog_message))
    ? state.result.catalog_message : "";
  const message = catalogHint || emptyShelfMessage(intent, canPause) || (type === "diy"
    ? "可以看看其他材料或制作方式。" : "试试补两个喜好，或者把预算稍微放宽点。");
  return `<div class="empty-panel">
    <svg aria-hidden="true"><use href="#present"/></svg>
    <h3>这回没翻到合适的${type === "diy" ? "自己手作" : "礼物"}</h3>
    <p>${escapeHtml(message)}</p>
    ${allergy ? "<p>请保留过敏限制，配料不明确的食品无法确认是否合适。</p>" : ""}
    ${canPause ? `<button type="button" class="button primary" data-relax-interest>先看预算内的其他礼物</button>` : ""}
    <button type="button" class="button ${canPause ? "quiet" : "primary"}" data-go="basicView" data-edit>修改偏好</button>
  </div>`;
}

function renderConditions(type) {
  const intent = state.result.intent;
  const price = type === "diy" ? intent.budget_max != null && `材料费 ≤ ¥${intent.budget_max}`
    : intent.budget_max != null ? `¥${intent.budget_min ?? 0}–${intent.budget_max}`
    : intent.budget_min != null && `¥${intent.budget_min} 起`;
  const hard = (intent.hard_preferences || []).map(value =>
    $$("#preferenceChoices input[value]").find(b => b.value === value)?.parentElement.textContent.trim()
  );
  const labels = [intent.occasion_label, intent.occasion_custom, intent.relation_label, intent.relation_custom,
    price, intent.free_text, ...hard, intent.local_customs && "参考当地习俗"];
  const avoid = intent.avoid_custom;
  $(`#${type}Conditions`).innerHTML = labels.filter(Boolean).map(item => `<span>${escapeHtml(item)}</span>`).join("")
    + (avoid ? `<span class="condition-avoid">${escapeHtml(/^(不|避开|已有)/.test(avoid) ? avoid : "避开 " + avoid)}</span>` : "");
}

function renderCategoryPage(type) {
  const candidates = state.result.candidates.filter(card => card.gift_type === type);
  const cards = $(`#${type}Cards`);
  const who=state.result.intent.relation_custom || state.result.intent.relation_label || "";
  const name=({"情侣/配偶":"另一半","导师/老师":"老师","长辈/亲戚":"长辈","其他":""})[who] ?? who;
  const things=type==="diy"?"手作礼物":"礼物";
  $(`#${type}Title`).textContent = !name || name.length>7 ? (type==="diy"?"自己手作":"礼物清单") : "给"+name+"的"+things;
  renderConditions(type);
  showPausedInterest(type);
  $(`#${type}AiState`).textContent = "";
  $(`#${type}PageRange`).textContent = candidates.length ? candidates.length+" 件" : "";
  cards.innerHTML=candidates.length?"":renderEmptyState(type);
  cards.querySelector("[data-edit]")?.addEventListener("click",()=>navigateToGiftView(true,4));
  $(`#${type}Pagination`).classList.add("hidden");
  updateSelectionDock(candidates.find(card => card.product_id === state.selected[type]), type);
  window.shopStory?.list(type);
  window.terraceRender?.(type);
}

// 点击选中只更新选择状态，阅读位置和已展开的材料不会被重建。
function selectGift(type, id) {
  if (id != null && !state.result?.candidates.some(g=>g.gift_type===type && g.product_id===id && isCurrentOption(g))) return;
  const selected = state.selected[type] === id ? null : id;
  state.selected[type] = selected;

  discuss(lookupGift(type, selected));
  for (const b of $$(`#${type}Cards [data-select-card]`)) {
    const on = b.dataset.selectCard === selected;
    b.setAttribute("aria-pressed", on);
    b.textContent = on ? "✓ 已选" : "选这份";
    b.closest(".gift-card").classList.toggle("is-selected", on);
  }
  updateSelectionDock(state.result.candidates.find(c => c.product_id === selected && c.gift_type === type), type);
  if (assistantDialog.open) syncChatContext();
  deliverGift(type, selected);
  window.shopStory?.chosen(type,selected);
  window.terracePickChanged?.(type,selected);
}

// 底部悬浮操作条 (Action Dock) 交互联动与备忘复制
// The dock and the detail view share pending and confirmed reports for this round.
let reportStates = new Map();
function paintReport(button, status) {
  button.disabled = !!status;
  button.textContent = status || "链接或价格报错";
}
function bindReport(button, card) {
  const id = card.product_id, round = reportStates;
  button.dataset.reportId = id;
  paintReport(button, round.get(id));
  const update = status => {
    if (round !== reportStates) return;
    if (status) round.set(id, status);
    else round.delete(id);
    for (const node of $$("[data-report-id]")) {
      if (node.dataset.reportId === id) paintReport(node, status);
    }
  };
  button.onclick = async () => {
    if (round !== reportStates || round.has(id)) return;
    if (!window.confirm("确认「" + (card.title || card.display_title) + "」的链接失效或标价有误？报错会计入商品质量记录。如果只想换个价位，请点「太贵」。")) return;
    update("提交中…");
    try {
      const response = await fetch("/api/feedback", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({product_id:id, issue:"link_or_price"})
      });
      if (!response.ok || !(await response.json()).ok) throw new Error("Report failed");
      update("已报错");
    } catch {
      update("");
      if (round === reportStates) showAppToast("报错未确认，请稍后重试。");
    }
  };
}

function updateSelectionDock(card, type) {
  const dock = $("#selectionDock");
  if (!dock) return;
  if (!card) {
    dock.classList.add("hidden");
    dock.classList.remove("dock-active");
    return;
  }
  dock.classList.remove("hidden");
  dock.classList.add("dock-active");
  $("#pickedArt").innerHTML = giftIcon(card,skin());

  const title = card.title || card.display_title || "未命名礼物";
  const {price, reason, check} = cardFacts(card);
  const titleEl = $("#dockTitle");
  const priceEl = $("#dockPrice");
  if (titleEl) {
    titleEl.textContent = window.terraceName?.(card) || card.display_title || title;
    titleEl.title = titleEl.textContent;
  }
  if (priceEl) priceEl.textContent = price;

  const dockNoteEl = $("#dockCheckNote");
  const dockLinkEl = $("#dockSourceLink");
  if (dockNoteEl) {
    const isDiyDock = type !== "purchased";
    const isListing = !isDiyDock && card.url_type === "listing";
    const rawHref = card.source_url || card.url || "";
    const srcHref = !isDiyDock ? safeUrl(rawHref) : "";
    const noteText = isDiyDock
      ? "这边只帮你包好贺卡，动手前先核对一下材料和工具"
      : isListing
        ? "这是同类汇总页，买前记得搜一下具体型号 "
        : "这边只帮你包好随礼贺卡，买前记得看眼最新价和库存 ";
    dockNoteEl.textContent = noteText;
    if (dockLinkEl) {
      if (srcHref) {
        dockLinkEl.href = srcHref;
        dockLinkEl.textContent = isListing ? "去分类页看看 ↗" : "原商品页 ↗";
        dockLinkEl.title = isListing ? "点开是同类商品汇总页，记得核对具体型号" : "点开看看最新价格和库存";
        dockLinkEl.hidden = false;
        dockLinkEl.removeAttribute("hidden");
        dockNoteEl.appendChild(dockLinkEl);
      } else {
        dockLinkEl.removeAttribute("href");
        dockLinkEl.hidden = true;
      }
    }
    if (!isDiyDock && srcHref && !state.result.flow_sample) {
      const fbBtn = document.createElement("button");
      fbBtn.type = "button";
      fbBtn.id = "dockFeedbackBtn";
      fbBtn.className = "dock-feedback-btn";
      bindReport(fbBtn, card);
      dockNoteEl.appendChild(fbBtn);
    }
  }

  const copyBtn = $("#dockCopyMemoBtn");
  if (copyBtn) {
    copyBtn.onclick = async () => {
      const occasionText = state.result.intent.occasion_label || state.occasion.label;
      const relationText = state.result.intent.relation_label || state.relation.label;
      const reasonText = reason;
      const riskText = check;
      const isDiy = type !== "purchased";
      const lines = [
        "GiftRight 选礼备忘",
        "",
        `礼物：${title}`,
        `类型：${isDiy ? "自己手作" : "现成礼物"}`
      ];
      if (price) {
        lines.push(`${isDiy ? "材料费" : "价格"}：${price}`);
      }
      lines.push(`场合：${occasionText}`);
      lines.push(`送给：${relationText}`);
      if (reasonText) {
        lines.push(`适合的理由：${reasonText}`);
      }
      if (riskText) {
        lines.push(`需要留意：${riskText}`);
      }
      const srcLink = !isDiy ? safeUrl(card.source_url) : "";
      if (srcLink) {
        lines.push(`参考链接：${srcLink}`);
      }
      const memo = lines.join("\n");

      try {
        await navigator.clipboard.writeText(memo);
        showAppToast("备忘已复制");
      } catch {
        const dialog = $("#memoDialog");
        dialog.querySelector("textarea").value = memo;
        dialog.showModal();
        dialog.querySelector("textarea").select();
      }
    };
  }

  const letterBtn = $("#dockLetterBtn");
  if (letterBtn) {
    letterBtn.onclick = () => {
      openLetterDialogForGift(card || title);
    };
  }

  const advisorBtn = $("#dockAdvisorBtn");
  if (advisorBtn) {
    advisorBtn.onclick = () => askAbout(card, `我想送「${title}」，怎么包装和搭配比较合适？`);
  }

  const clearBtn = $("#dockClearBtn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      selectGift(type, null);
    };
  }
}

function mergeSceneNotes(local,incoming){
  const saved=local||{}, add=incoming||{};
  return {...saved,...add,ai_note:giftDisplayCopy(add.ai_note)||saved.ai_note||"",
    items:Array.isArray(add.items)&&add.items.length?add.items:saved.items||[]};
}
function localEtiquette(intent={}){
  const relation=intent.recipient_relation;
  if(intent.allergens_to_avoid?.length)return "如果选吃的，先跟对方确认要避开的食材，再看配料表和过敏原提示。";
  if(["manager","mentor","colleague"].includes(relation))return "先问问单位或学校能不能收礼。不方便收的话，写张卡片，说说哪件事帮到了你。";
  if(intent.occasion==="gratitude"||intent.occasion==="thank_you")return "在卡片里提一句对方帮过你的那件小事，亲手递给对方就好。";
  if(intent.occasion==="graduation")return "毕业那天要拍照、搬行李。大件可以晚点寄，先问好接下来的收件地址。";
  if(intent.occasion==="onboarding")return "还不知道新工位有多大？先选一件能随身带走的小物件。";
  if(relation==="family")return "带回家之前，问问家里有没有同款。常用的东西，还可以记下他们惯用的型号。";
  if(intent.occasion==="birthday")return "生日卡上可以写一件你们下次想一起做的小事。对方要是怕难为情，私下送就好。";
  if(intent.occasion==="holiday")return "要去家里做客的话，先问问有几个人一起过节、有没有忌口。";
  return "先想想对方会在哪里用它。要是带回家不方便，可以约好时间再送到家。";
}
// The current gift already has its own warning beside the action buttons.
// Keep source warnings intact. Give repeated AI paragraphs and local notes the same typography.
function sceneAdviceRows(scene, intent){
  const rows=[], seen=new Set();
  const normalize=text=>giftDisplayCopy(text).replace(/[ \t]+(?=[，。；：、！？])/g,"").trim();
  function append(label,text){
    if(!text)return;
    const content=text.replace(/[\s。！？；]/g,"");
    const key=label+"\n"+content;
    if(!content||seen.has(key))return;
    seen.add(key);
    rows.push({label,text});
  }
  const advice=normalize(cleanChatText(typeof scene.ai_note==="string"?scene.ai_note:""));
  const lines=advice.replace(/[ \t]+(?=(?:\d{1,2}[.、）)]|[-•])\s+)/g,"\n")
    .split(/\r?\n/).map(line=>line.trim().replace(/^(?:\d{1,2}(?:[、）)]|\.(?!\d))|[-•·])\s*/,"").trim()).filter(Boolean);
  let pending="";
  for(let line of lines){
    const head=line.match(/^([\u3400-\u9fffA-Za-z·、与 /]{2,13})[：:]\s*(.*)$/u);
    if(head&&!head[2]){
      if(pending)append("",pending);
      pending=head[1];
      continue;
    }
    const label=pending||head?.[1]||"";
    if(head&&!pending)line=head[2];
    pending="";
    // A single long unformatted response can contain several distinct topics.
    let pieces=line.length>95&&!label?line.split(/(?<=[。！？])(?=(?:寓意|注意事项|送礼时|送礼前|如果|另外|贺卡|挑选时|购买前|包装|也可以))/u):[line];
    if(pieces.length===1&&!label&&line.length>68&&lines.length===1&&!scene.items?.length){
      const cuts=[...line.matchAll(/[。！？](?![”」』])/gu)].map(m=>m.index+1).filter(x=>x>=18&&x<=line.length-18);
      cuts.sort((a,b)=>Math.abs(a-line.length/2)-Math.abs(b-line.length/2));
      if(cuts.length)pieces=[line.slice(0,cuts[0]),line.slice(cuts[0]).trimStart()];
    }
    for(const part of pieces){
      const tag=part.match(/^(注意事项|贺卡|送礼前|送礼时|包装)[：:]\s*(.+)$/u);
      append(label||tag?.[1]||"",tag?.[2]||part);
    }
  }
  if(pending)append("",pending);
  for(const item of Array.isArray(scene.items)?scene.items:[]){
    append(normalize(item?.keyword),normalize(item?.note));
  }
  if(!rows.length)append("",localEtiquette(intent));
  return rows;
}

function sceneAdviceTitle(text){
  if(/^(?:在)?寓意|象征意义|好寓意/.test(text))return "礼物寓意";
  if(/避开|避讳|忌讳|不宜|收礼规定|收礼压力|关系边界|容易被解读/.test(text))return "送礼分寸";
  if(/过敏/.test(text))return "过敏提醒";
  if(/忌口|配料|食材/.test(text))return "饮食偏好";
  if(/贺卡|卡片|祝福语|落款/.test(text))return "贺卡怎么写";
  if(/规格|型号|尺码|尺寸|是否已有/.test(text))return "选购前确认";
  if(/优先选|更适合|可以选|适合选/.test(text))return "选礼方向";
  return "";
}

function renderSceneTaboo(results) {
  const rows=sceneAdviceRows(results?.scene_taboo_summary||{},results?.intent);
  const lead=rows[0]?.text||"";
  const full=rows.length>1||lead.length>58;
  const sentence=lead.match(/^.{8,54}?[。！？][”」』]?/u)?.[0];
  const clause=lead.match(/^(.{18,48}?)[，；](?=也别|也不要|另外|再|还要|也可以|而且|同时)/u)?.[1];
  const preview=full?(sentence||(clause?clause+"。":lead)):lead;
  const title=`<span class="advice-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3.5v5.5c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6.5L12 3z"/><path d="M12 8.5v4.5M12 15.8h.01" stroke-linecap="round"/></svg>注意事项</span>`;
  const previewText=`<span class="advice-preview">${!full&&rows[0]?.label?'<strong>'+escapeHtml(rows[0].label)+'</strong>':""}${escapeHtml(preview)}</span>`;
  const titles=new Set();
  const body=rows.map(({label,text})=>{
    const subject=label||sceneAdviceTitle(text);
    const heading=label||(subject&&!titles.has(subject)?subject:"");
    titles.add(subject);
    return `<div class="advice-entry">${heading?'<h4>'+escapeHtml(heading)+'</h4>':""}<p>${escapeHtml(text)}</p></div>`;
  }).join("");
  for(const type of ["purchased","diy"]){
    const note=$(type==="purchased"?"#sceneTaboo":"#diySceneTaboo");
    const typeRows=type==="diy"?rows.filter(r=>!/本次可按三条路线对比/.test(r.text||"")):rows;
    if(!typeRows.length){note.hidden=true;note.innerHTML="";continue;}
    note.hidden=false;
    const tLead=typeRows[0]?.text||"";
    const tFull=typeRows.length>1||tLead.length>58;
    const tSentence=tLead.match(/^.{8,54}?[。！？][”」』]?/u)?.[0];
    const tClause=tLead.match(/^(.{18,48}?)[，；](?=也别|也不要|另外|再|还要|也可以|而且|同时)/u)?.[1];
    const tPreview=tFull?(tSentence||(tClause?tClause+"。":tLead)):tLead;
    const tPreviewText=`<span class="advice-preview">${!tFull&&typeRows[0]?.label?'<strong>'+escapeHtml(typeRows[0].label)+'</strong>':""}${escapeHtml(tPreview)}</span>`;
    const tTitles=new Set();
    const tBody=typeRows.map(({label,text})=>{
      const subject=label||sceneAdviceTitle(text);
      const heading=label||(subject&&!tTitles.has(subject)?subject:"");
      tTitles.add(subject);
      return `<div class="advice-entry">${heading?'<h4>'+escapeHtml(heading)+'</h4>':""}<p>${escapeHtml(text)}</p></div>`;
    }).join("");
    const keepOpen=note.querySelector("details[open]")&&note.dataset.round===String(state.resultStamp);
    note.dataset.round=String(state.resultStamp);
    note.className="scene-taboo gr-note";
    note.innerHTML=tFull?`<details class="rest-note"${keepOpen?" open":""}>
      <summary>${title}${tPreviewText}<span class="advice-toggle"><span>展开全文</span><span>收起</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></summary>
      <div class="advice-body">${tBody}</div></details>`:`<div class="advice-short">${title}${tPreviewText}</div>`;
  }


  if(letterDialog.open){choiceBook.sync();studioParcelTip();if(!state.result?.candidates.some(c=>c.product_id===letterCardState?.candidate?.product_id))$("#grWrapHere").hidden=true;}
}

// 以预览的商品事实为准。排序只补充顺序和文案；后端明确提升的候选
// 可能在首批展示上限之外，此时用合并接口返回的本地商品信息。
function rankedResults(payload) {
  const incoming = payload?.result;
  const demo=payload?.source==="example" && state.result?.flow_sample===true;
  const exclusions = incoming?.decision_trace?.filter_steps?.final_hard_removed;
  const localFilter = payload?.source === "local_rule_mode" && Array.isArray(exclusions) && exclusions.length>0;
  if ((!demo && payload?.source !== "dify" && !localFilter) || !Array.isArray(incoming?.candidates)) return null;
  const preview = state.result;
  const byId = new Map(preview.candidates.map(card => [card.product_id, card]));
  const steps = incoming.decision_trace?.filter_steps || {};
  const promoted = new Map((steps.promoted_from_overflow || []).map(item => [item.product_id, item.title]));
  const removed = new Set((steps.final_hard_removed || []).map(item => item.product_id));
  const candidates = [];
  const seen = new Set();
  for (const item of incoming.candidates) {
    const id = item?.product_id;
    if (typeof id !== "string" || !id || seen.has(id) || removed.has(id)) continue;
    const local = byId.get(id);
    if (!local && (!item.title || promoted.get(id) !== item.title)) continue;
    const card = { ...(local || item), rank: candidates.length + 1, is_llm_copy: false };
    if (!isCurrentOption(card)) continue;
    if (typeof item.card_message==="string" && item.card_message.trim()) card.card_message=item.card_message;
    if (isAiCard(item) || (demo && item.sample_copy && hasCardReason(item))) {
      card.is_llm_copy = !demo;
      card.copy_source = demo ? "sample" : "llm";
      card.why_this = item.why_this || "";
      card.meaning = item.meaning || "";
      card.caution_optimized = item.caution_optimized || "";
      card.strategy = item.strategy || card.strategy;
    }
    candidates.push(card);
    seen.add(id);
  }
  // 空排序不应清掉可用预览。后端明确排除的商品仍须移除。
  if (!candidates.length) {
    if (!preview.candidates.some(card => removed.has(card.product_id))) return null;
    candidates.push(...preview.candidates.filter(card => !removed.has(card.product_id)));
  }
  return { ...preview, ...incoming, candidates, intent: preview.intent,
    dify_status: localFilter ? payload.dify_status || "empty_result_fallback" : "succeeded",
    scene_taboo_summary:mergeSceneNotes(preview.scene_taboo_summary, incoming.scene_taboo_summary) };
}

function writingLine(title,detail) {
  return `<div class="note-progress">
    <svg viewBox="0 0 60 51" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7">
      <g transform="rotate(-7 27 26)"><rect x="6" y="8" height="36" width="39" fill="var(--book-s)" rx="1.5"/>
        <path d="M13 6v6m9-6v6m9-6v6m8-6v6M13 20h18m-18 5h11"/>
        <path class="pen-line" d="M13 33q7-7 4 0t5-1q5-5 4 0t6-1l5 1" pathLength="1" stroke="var(--oxide)"/>
        <g class="pen-run"><path fill="#eeb977" d="M12 34l2-7L31 8l5 5-18 19z"/><path d="M14 27l4 5M28 12l5 4M12 34l2-2"/></g>
      </g>
    </svg>
    <div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p></div></div>`;
}
function showRankingProgress(waiting, elapsed=0) {
  const slow=Number.isFinite(elapsed)&&elapsed>=30;
  const sample=state.result?.flow_sample===true;
  for(const type of ["purchased","diy"]){
    const bar=$(type==="purchased"?"#difyWaiting":"#diyDifyWaiting");
    bar.classList.toggle("hidden",!waiting);
    if(!waiting){
      bar.replaceChildren();delete bar.dataset.waitPhase;
      continue;
    }
    const hasItems=state.result?.candidates?.some(g=>g.gift_type===type);
    const phase=(sample?"demo":"live")+(slow?"-slow":"")+(hasItems?"":"-empty");
    if(bar.dataset.waitPhase!==phase){
      bar.dataset.waitPhase=phase;
      const title=sample?"正在整理示例":slow?"还在挑选合适的礼物":"正在从本地合格候选中精选 8 件";
      const detail=!hasItems?"挑好后会自动显示，不新增商品、不绕过硬约束。":slow?"比平时慢一些；本地 30 件可先浏览，AI 只从中精选并写理由。":"本地候选可先浏览；AI 仅从通过硬约束的清单中精选 8 件并补场景理由。";
      bar.innerHTML=`<svg class="finding-gift" viewBox="0 0 128 96" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <ellipse cx="62" cy="84" rx="41" ry="4" stroke="none" fill="currentColor" opacity=".10"/>
      <g class="finding-parcel"><path d="M30 41h58v37H30z" fill="var(--t-paper)"/><path d="M25 30h68v13H25z" fill="#efcba3"/>
      <path d="M54 30h10v48H54z" fill="#d67b5a"/><path d="M59 30C30 31 29 10 41 10Q51 10 59 30C85 32 89 10 77 10Q68 9 59 30Z" fill="#d67b5a"/></g>
      <g class="finding-glass"><path d="M96 64l15 15" stroke="var(--t-action)" stroke-width="8"/><circle cx="83" cy="50" r="20" fill="var(--t-paper)" stroke-width="3.5"/><path d="M83 40q2 9 10 10-8 1-10 10-2-9-10-10 8-1 10-10Z" fill="#efad58" stroke="#ba6e3d"/></g>
      <path class="finding-star" d="M15 46v12m-6-6h12M101 13v10m-5-5h10" stroke="#b76039"/></svg>
      <div class="gr-wait-copy"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p><span aria-hidden="true" class="wait-seconds"></span></div>`;
    }
    bar.querySelector(".wait-seconds").textContent=Number.isFinite(elapsed)&&elapsed>=1?"已等待 "+Math.floor(elapsed)+" 秒":"";
  }
  if(!waiting&&["notes_only","request_failed","empty_result_fallback","cancelled"].includes(state.result?.dify_status))window.refreshGiftLists?.();
}
// 轮询失败只改提示，保留当前卡片、页码、焦点、贺卡和助手输入。
function finishWithPreview(empty = false) {
  const y = window.scrollY;
  state.result.dify_status = empty ? "empty_result_fallback" : "request_failed";
  showRankingProgress(false);
  for (const type of ["purchased", "diy"]) {
    const node = $("#" + type + "Status");
    const shelf=$("#"+type+"View .terrace:not([hidden]) .gr-eight");
    if(shelf)shelf.before(node);
    node.className = "result-status is-warning gr-kept-list";
    node.textContent = empty
      ? "没有新的推荐，保留了刚才的礼物和提醒。"
      : "AI 暂未回复，已保留本地推荐。";
  }
  window.scrollTo({top:y, behavior:"instant"});
  if (!letterDialog.open && /^(purchased|diy)View$/.test(state.activeView)) {
    const warning=document.querySelector(".workspace-view.active .gr-kept-list")?.getBoundingClientRect();
    if(!warning?.height||warning.bottom<0){
      showAppToast(empty?"没有新的合适礼物，已保留本地推荐":"AI 暂未回复，可以继续挑选本地推荐",3200);
    }
  }
}

// Preserve a visible local gift when the pending lane is replaced on mobile.
function rememberReadingPosition(type){
  const view=$("#"+type+"View");
  const scroller=view.closest("main.gr-split")||document.scrollingElement;
  const detail=[...view.querySelectorAll(".t-art,.t-titlebox,.t-check,.t-more details[open]")];
  if(detail.some(el=>{
    const r=el.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;
  }))return {y:scroller.scrollTop};
  const visible=[...view.querySelectorAll(".gr-local .gr-slot")].filter(el=>{
    const r=el.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;
  });
  const row=visible.find(n=>n===document.activeElement)||visible[0];
  return {y:scroller.scrollTop,id:row?.dataset.id,top:row?.getBoundingClientRect().top};
}
function restoreReadingPosition(type,reading){
  const view=$("#"+type+"View"),scroller=view.closest("main.gr-split")||document.scrollingElement;
  if(!reading.y||document.querySelector("dialog:modal"))return;
  const row=[...view.querySelectorAll(".gr-local .gr-slot")].find(n=>n.dataset.id===reading.id);
  scroller.scrollTo({top:row?scroller.scrollTop+row.getBoundingClientRect().top-reading.top:reading.y,behavior:"instant"});
}

function renderResults(payload, preserveState = false) {
  const types = ["purchased", "diy"];
  const active = types.find(type => state.activeView === type + "View");
  const reading = preserveState && active ? rememberReadingPosition(active) : null;
  const expandedNotes = preserveState ? $$(".scene-taboo details[open]").map(el => [
    el.closest(".scene-taboo").id, el.className,
  ]) : [];
  if (preserveState) {
    const ranked = rankedResults(payload);
    if (!ranked) {
      const notes=payload?.result?.scene_taboo_summary;
      if (notes && (giftDisplayCopy(notes.ai_note) || notes.items?.length)) {
        state.result.scene_taboo_summary=mergeSceneNotes(state.result.scene_taboo_summary,notes);
        state.result.dify_status="notes_only";
        renderSceneTaboo(state.result);
        showRankingProgress(false);
        return;
      }
      return finishWithPreview(true);
    }
    state.result = ranked;
    for(const card of ranked.candidates)reconcileGreeting(card);
  } else {
    const result = payload.result;
    const unique = new Set();
    const candidates = result.candidates
      .filter(card => {
        if (typeof card?.product_id !== "string" || !card.product_id || unique.has(card.product_id)) return false;
        if (!isCurrentOption(card)) return false;
        unique.add(card.product_id);
        return true;
      })
      .map(card => ({ ...card, is_llm_copy: payload.source === "dify" && isAiCard(card) }));
    state.result = {
      ...result, candidates, intent: { ...result.intent, ...state.requestPayload },
      dify_status: state.difyJobId ? "running" : (payload.dify_status || "not_configured"),
    };
    state.pages = { purchased: 1, diy: 1 };
    state.selected = { purchased: null, diy: null };
    state.expanded = { purchased: new Set(), diy: new Set() };
    cancelPreviousChat();
    state.resultStamp += 1;
    reportStates = new Map();
    window.shopStory?.reset();
  }

  const { candidates, intent } = state.result;
  const reqMode = state.requestPayload?.gift_mode || intent.gift_mode;
  const dual = reqMode === "all";
  const first = dual ? (candidates.find(isAiCard) || candidates[0]) : null;
  const primary = (reqMode === "diy" || (first?.gift_type || reqMode) === "diy") ? "diy" : "purchased";
  for (const type of types) {
    $("#" + type + "Tabs").classList.toggle("hidden", !dual);
    const id = state.selected[type];
    if (id && !candidates.some(card => card.gift_type === type && card.product_id === id)) {
      const oldName = $$("#" + type + "Cards [data-card-id]")
        .find(card => card.dataset.cardId === id)?.querySelector("h3")?.textContent;
      const note = "已选的" + (oldName ? "「" + oldName + "」" : "礼物") + "已不在推荐中，请重新选择。";
      state.selected[type] = null;
      const node = $("#" + type + "Status");
      node.className = "result-status is-warning";
      node.textContent = note;
      if (assistantDialog.open) assistantNotice(note);
      else showAppToast(note, 4500);
    }
  }
  giftCompare.sync();
  renderPageNotices(state.result);
  renderSceneTaboo(state.result);
  for (const [id, name] of expandedNotes) {
    const detail = $$("#" + id + " details").find(el => el.className === name);
    if (detail) detail.open = true;
  }
  showRankingProgress(state.result.dify_status === "running");

  if (!preserveState) {
    setView(primary + "View");
    return;
  }

  if (letterDialog.open && letterCardState?.candidate && !currentLetterGift()) {
    retirePackedGift();
  }
  // 仅同步助手里的上下文，不改写输入和回复，也不移动抽屉焦点。
  if (assistantDialog.open) syncChatContext();
  if (!active) return;
  if (reading.id) {
    const local = candidates.filter(card => card.gift_type === active && !isAiCard(card));
    const index = local.findIndex(card => card.product_id === reading.id);
    if (index >= 0) state.pages[active] = Math.floor(index / state.pageSize) + 1;
  }
  renderCategoryPage(active);
  restoreReadingPosition(active, reading);
  const fresh=candidates.filter(isAiCard).length;
  if(fresh && !letterDialog.open && !assistantDialog.open && !state.result.flow_sample){
    const heading=$("#"+active+"View .gr-ai .gr-heading");
    const rect=heading?.getBoundingClientRect();
    if(rect&&(rect.top>innerHeight||rect.bottom<0))showAppToast("已挑好 "+fresh+" 件礼物",2200);
    else if(heading&&counterMotion())playFeedback(heading,[{opacity:.58},{opacity:1}],380);
  }
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

// 向导仅提供已经浏览过的步骤，避免把尚未展示的默认关系、预算当成用户选择。
// 每次提问时读取最新表单或已提交快照。助手与主流程共享商品身份，浏览不等于选定。
function buildChatContext() {
  const editing = state.lastGiftView === "basicView";
  if (editing && !document.body.classList.contains("wizard-active")) return {};
  const result = editing ? {} : state.result || {};
  const intent = editing ? collectPayload() : { ...result.intent, ...state.requestPayload };
  const step = editing ? state.wizardProgress : 4;
  const context = {};
  const fields = ["occasion", "occasion_label", "occasion_custom"];
  if (step >= 2) fields.push("recipient_relation", "relation_label", "relation_custom", "recipient_gender");
  if (step >= 3) fields.push("gift_mode", "budget_min", "budget_max", "recipient_region", "user_region",
    "accepts_food_diy", "accepts_fragrance_diy");
  // 快捷场景在第三步可能已带入备注或限制。保留用户已声明的避开项与过敏原。
  fields.push("hard_preferences", "soft_preferences", "avoid_custom", "allergens_to_avoid", "free_text", "local_customs");
  const p = context.preferences = assistantFields(intent, fields);
  if (p.occasion) context.occasion = p.occasion_label || p.occasion;
  if (p.occasion_custom) context.occasion_custom = p.occasion_custom;
  if (p.recipient_relation) context.recipient_relation = p.relation_custom || p.relation_label || p.recipient_relation;
  if (p.budget_max != null) {
    context.budget = p.budget_min != null ? '¥' + p.budget_min + '–' + p.budget_max : '不超过 ¥' + p.budget_max;
  } else if (p.budget_min != null) context.budget = '¥' + p.budget_min + ' 起';
  if (p.gift_mode) context.gift_mode = p.gift_mode;
  if (p.hard_preferences?.length) context.hard_preferences = p.hard_preferences;
  if (p.allergens_to_avoid?.length) context.allergens_to_avoid = p.allergens_to_avoid;
  if (p.free_text) context.user_notes = p.free_text;
  if (p.avoid_custom) context.avoid = p.avoid_custom;
  if (editing) return context;

  const cards = (result.candidates || []).filter(c => c.gift_type + "View" === state.lastGiftView);
  const inquiry = currentInquiry();
  const type = state.lastGiftView === "diyView" ? "diy" : "purchased";
  const selected = cards.find(c => c.product_id === state.selected?.[type]);
  // 不使用对话打开时的旧对象，也不把已移出清单的咨询对象悄悄换成另一件。
  const active = inquiry ? cards.find(c => c.product_id === inquiry.product_id) : selected;
  if (selected) {
    context[type === "diy" ? "selected_diy" : "selected_gift"] = {
      product_id: selected.product_id, title: selected.title || selected.display_title,
      price: priceFor(selected), price_status: selected.price_status, price_note: selected.price_note,
    };
  }
  if (active) {
    context.gift_id = active.product_id;
    context.inquiry_gift = assistantGiftData(active);
    context.inquiry_gift.is_selected = active.product_id === selected?.product_id;
    context.inquiry_gift.role = context.inquiry_gift.is_selected ? "正在咨询的已选礼物" : "正在咨询，尚未选定";
  }
  if(result.trace_id){
    context.round_id=result.trace_id;
    if(priorGift?.stamp===state.resultStamp&&priorGift.product_id!==context.gift_id&&
        !window.skippedGift?.(priorGift.gift_type,priorGift.product_id)&&
        result.candidates?.some(c=>c.product_id===priorGift.product_id&&isCurrentOption(c)))context.previous_gift_id=priorGift.product_id;
  }
  const otherId = [selected?.product_id,context.previous_gift_id].find(id=>id && id!==context.gift_id);
  if (context.gift_id && otherId) context.compared_gifts = comparisonFacts([context.gift_id,otherId]);
  const recommendations=window.counterShelf?.(type)??cards;
  const titles = recommendations.map(c=>c.title||c.display_title).filter(Boolean).slice(0,8);
  if (titles.length) context.recommended_candidates = titles;
  return context;
}

// 仅取推荐页可用的业务字段，不带原始响应、调试跟踪、草稿和签名。
function assistantFields(source, fields) {
  const result = {};
  for (const key of fields) {
    const value = source[key];
    if (Array.isArray(value)) {
      const list = value.filter(item => typeof item === "string" && item.trim());
      if (list.length) result[key] = list;
    } else if (typeof value === "boolean" || Number.isFinite(value) || (typeof value === "string" && value.trim())) {
      result[key] = value;
    }
  }
  return result;
}

function assistantGiftData(card) {
  const data = assistantFields(card, [
    "product_id", "title", "display_title", "gift_type", "category", "description", "interest_tags",
    "price", "price_snapshot", "price_band", "price_note", "price_status", "price_quality", "price_date",
    "observed_date", "observed_at", "retrieved_at", "source_label", "source_title", "source_kind",
    "catalog_reason", "check_note", "watch_out", "soft_warnings", "specification", "specifications", "specs",
    "model", "brand", "region_note", "fulfillment_estimate", "delivery_days", "status", "allergens",
    "safety_notes", "risk_notes", "materials", "steps", "preservation", "difficulty", "prep_days",
  ]);
  const facts = cardFacts(card);
  data.display_price = priceFor(card);
  if (facts.reason) data.reason = facts.reason;
  if (facts.check) data.check = facts.check;
  if (card.gift_type === "diy" && card.cost) data.cost = card.cost;
  if (card.experience) data.experience = assistantFields(card.experience, [
    "platform", "city", "venue", "starts_at", "ends_at", "date_time", "date_range", "date_only",
    "event_status", "ticket_status", "observed_date", "price_note",
  ]);
  const safe = safeUrl(card.source_url);
  if (safe !== "#") {
    const url = new URL(safe);
    if (!url.username && !url.password) data.source_url = safe;
  }
  return data;
}

// 不改变自由提问。两个后端都把整个 context 放入云端查询，本地旧目录按 gift_id 精确查找。
function assistantRequest(question, context) {
  return { question, context };
}

function assistantPreferencesText(context) {
  const p = context.preferences || {};
  const names = { non_alcoholic: "不含酒精", halal: "清真", vegetarian: "素食",
    no_animal_products: "避免动物制品", avoid_fragrance: "避免香味", allergy_free: "有过敏原需避开" };
  const mode = { purchased: "现成礼物", diy: "手作礼物", all: "成品或手作" }[p.gift_mode];
  const lines = [];
  const who = [context.occasion, context.occasion_custom, context.recipient_relation,
    { male: "风格偏男", female: "风格偏女" }[p.recipient_gender], mode, context.budget && "预算 " + context.budget].filter(Boolean);
  if (who.length) lines.push(who.join(" · "));
  if (p.soft_preferences?.length) lines.push("送礼倾向 · " + p.soft_preferences.join("、"));
  if (p.free_text) lines.push("你写的偏好是「" + p.free_text + "」。");
  const avoid = (p.avoid_custom || "").split("、").filter(s => s && !p.allergens_to_avoid?.includes(s));
  const restrictions = [...(p.hard_preferences || []).map(key => names[key] || key), ...avoid];
  if (restrictions.length) lines.push("需留意「" + restrictions.join("、") + "」。");
  if (p.allergens_to_avoid?.length) lines.push("需避开的过敏原有" + p.allergens_to_avoid.join("、") + "。");
  const region = [p.recipient_region && "收礼地 " + p.recipient_region, p.user_region && "送礼地 " + p.user_region,
    p.local_customs && "参考当地习俗"].filter(Boolean);
  if (region.length) lines.push(region.join(" · "));
  if (p.gift_mode === "diy" || p.gift_mode === "all") {
    const exclude = [p.accepts_food_diy === false && "自制食品", p.accepts_fragrance_diy === false && "香味类手作"].filter(Boolean);
    if (exclude.length) lines.push("不考虑" + exclude.join("、") + "。");
  }
  return lines.join("\n");
}

function assistantBudgetText(gift, p) {
  const diy = gift.gift_type === "diy";
  let price = (diy ? "材料费 " : gift.experience ? "票价 " : "") + visibleGiftPrice(gift);
  const low = diy ? null : p.budget_min, high = p.budget_max;
  // 只按有明确定义的原始报价计算。目录区间、历史报价与场次说明不反推成交价。
  if (price !== "暂无价格" && !diy && !gift.experience && /^\d+(?:\.\d+)?$/.test(String(gift.price_snapshot)) && Number(gift.price_snapshot) > 0) {
    const cents = Math.round(Number(gift.price_snapshot) * 100);
    if (Number.isFinite(high) && cents > Math.round(high * 100)) price += "，高于预算上限";
    else if (Number.isFinite(low) && cents < Math.round(low * 100)) price += "，低于预算下限";
    else if (Number.isFinite(high) || Number.isFinite(low)) price += "，按这个价格算，没超预算";
  }
  return price + "。";
}

// 只回答能由表单和当前清单直接证明的具体问题，自由问答交给现有助手接口。
function assistantFact(question, context) {
  const q = String(question || "").trim().replace(/[\s，,。？?!！]/g, "").replace(/^(?:请问|请帮我|帮我|能否帮我|可以帮我)/, "");
  const p = context.preferences || {};
  const gift = context.inquiry_gift;
  const recap = /^(?:再)?(?:复述|回顾|总结|查看|说说|说|重复)?(?:一下|一遍)?(?:我|我刚才|我之前)?(?:的|填写的|填的)?(?:送礼)?(?:条件|偏好|需求|要求|预算|信息)(?:是什么|是哪些|有哪些|是多少|是啥|吗)?$/;
  if (recap.test(q) || /^(?:我|我刚才|我之前)(?:填写|填|选)了什么$/.test(q)) {
    const text = assistantPreferencesText(context);
    return text ? { answer: text, sources: [{ title: "本次填写的选礼条件", url: "" }] } : null;
  }
  const comparison = localComparison(q, context);
  if (comparison) return { answer: comparison, sources: [] };
  if (!gift) return null;
  const item = gift.title || gift.display_title || "当前礼物";
  let intent = q;
  const name = item.replace(/[\s，,。？?!！]/g,"");
  if (intent.startsWith(name)) intent = intent.slice(name.length);
  intent = intent.replace(/^(?:这(?:件|款|个|份|种)?(?:商品|产品|礼物|东西|方案)?|它|该商品|当前礼物|这件礼品)(?:的)?/, "");
  const who = [context.recipient_relation, context.occasion_custom || context.occasion].filter(Boolean).join(" · ");
  const check = giftDisplayCopy(gift.check || gift.check_note || gift.watch_out);
  const budget = assistantBudgetText(gift, p);
  const details = [gift.specifications, gift.specification, gift.specs, gift.model].filter(Boolean).join("、");
  const event = gift.experience;
  let answer;
  const recipient = context.recipient_relation;
  const personalFit = recipient && ["适合送给", "送给", "适合送", "适合", "送"].some(prefix =>
    ["吗", "合适吗"].some(end => [recipient, "我" + recipient, "我的" + recipient].some(name => intent === prefix + name + end)));
  if (/^(?:价格|报价|参考价|材料费|价钱|售价|卖|值|要|需要|大概|预算)?(?:是|要|大概|约)?(?:多少钱|多少元|是多少|多少|价格|价位|价格多少|什么价|什么价位)$/.test(intent)
      || /^(?:价格|报价|参考价|预算对比|比较预算|符合(?:我的?)?预算吗|在(?:我的?)?预算(?:内|范围内)吗|贵吗|超预算(?:了吗|吗|了没)|预算够吗|够预算吗|有没有超预算|会不会超预算|超出预算了吗|是否超出?预算|预算合适吗|和预算比怎么样|能买得起吗)$/.test(intent)) {
    return { answer: ["「"+item+"」", context.budget && "你的预算是 " + context.budget + "。", budget, priceEvidence(gift)].filter(Boolean).join("\n"), sources: [] };
  } else if (/^(?:送这份合适吗|适合吗|合适吗|适合我吗|符合(?:我的?)?(?:需求|条件|要求)吗|(?:和|与)?(?:我的?)?(?:需求|条件|要求)匹配吗|为什么(?:推荐|选)(?:它|这份|这个|这件|这款)?(?:礼物)?|推荐理由|有什么需要核对的|结合这次送礼的对象和场合送这份礼物合适吗有什么需要核对的)$/.test(intent) || personalFit) {
    const mayEatOrTouch = /食品|零食|茶|咖啡豆|曲奇|果酱|巧克|饼干|糖|酒|饮|护肤|护手|香薰|香水|精油|蜡烛|洗护|身体乳|口红|彩妆/.test(item + " " + (gift.category || ""));
    const caution = [
      p.avoid_custom && "已按你填的「" + p.avoid_custom + "」筛除同类项，下单前可再看一眼商品规格。",
      mayEatOrTouch && p.hard_preferences?.length && "涉及饮食或材质限制，下单前请再核对详情页说明。",
      mayEatOrTouch && p.allergens_to_avoid?.length && "有忌口时，还要看配料表和过敏原标注。",
    ].filter(Boolean);
    answer = [who, gift.reason || gift.description, budget, check && "还有一点，" + check + "。", ...caution].filter(Boolean);
  } else if (/^(?:有什么|有哪些|有啥|有什么要|购买前|下单前|需要|要|有什么需要)?(?:注意事项|注意什么|注意的|留意什么|核对什么|核对的|提醒|风险|避坑点)$/.test(intent)) {
    answer = [check, gift.safety_notes].map(giftDisplayCopy).filter(Boolean);
  } else if (/^(?:规格|型号|参数|尺寸|材质|具体规格|产品规格)(?:是什么|有吗|是多少|怎么样|有哪些)?$/.test(intent)) {
    answer = [details || "这件礼物还没有详细的规格。", check].filter(Boolean);
  } else if (/^(?:来源|商品来源|报价来源|商品链接|链接|购买链接|哪里买|在哪买|在哪里买|哪里可以买|哪里能买|从哪买|哪里查到的|来源是什么)$/.test(intent)) {
    const ref=priceEvidence(gift);
    return {answer:["「"+item+"」",visibleGiftPrice(gift),ref || (gift.gift_type==="diy"?"自己手作按材料费估算。":"请核对场次与票务信息。")].join("\n"), sources:[]};
  } else if (gift.gift_type === "diy" && /^(?:需要什么材料|要什么材料|材料有哪些|制作材料|材料|制作步骤|步骤|怎么做|如何制作|怎么制作|怎么保存|保存方法)$/.test(intent)) {
    answer = [gift.materials?.length && "材料有" + gift.materials.join("、") + "。", gift.steps?.join(" → "), gift.preservation, gift.safety_notes].filter(Boolean);
  } else if (event && /^(?:时间|地点|场次|演出时间|演出地点|哪天|什么时候|在哪|在哪里|什么时候开始|在哪里举办|票价|票价多少)$/.test(intent)) {
    answer = [[event.city, event.venue, event.date_time || event.starts_at].filter(Boolean).join(" · "), visibleGiftPrice(gift)].filter(Boolean);
  } else if (/^(?:详细信息|具体信息|商品详情|商品信息|基本信息|详细介绍|详细介绍一下|介绍一下|是什么|详情|有什么特点)$/.test(intent)
      || /^(?:详细)?介绍(?:一下)?这(?:款|个|份|件)(?:礼物|产品|商品)?$/.test(q)) {
    answer = [gift.reason || gift.description, details, budget, check].filter(Boolean);
  }
  if (!answer?.length) return null;
  return { answer: "「" + item + "」\n" + answer.map(giftDisplayCopy).filter(Boolean).join("\n"), sources: [] };
}

function clearPendingAiBanner() {
  state.pendingAiPayload = null;
  state.pendingAiStamp = null;
  const bar = $("#grAiReadyBar");
  if (bar) bar.remove();
}
function shouldDeferAiUpdate(payload) {
  const aiCount = (payload?.result?.candidates || []).filter(c => c?.is_llm_copy).length;
  if (!aiCount) return 0;
  // 仅在用户打开贺卡/打包弹窗时才暂缓刷新；浏览结果列表时直接渲染「AI 精选」列，避免左侧空白。
  if (typeof letterDialog !== "undefined" && letterDialog?.open) return aiCount;
  return 0;
}
function showPendingAiBanner(payload, stamp, aiCount) {
  state.pendingAiPayload = payload;
  state.pendingAiStamp = stamp;
  showRankingProgress(false);
  let bar = $("#grAiReadyBar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "grAiReadyBar";
    bar.className = "gr-ai-ready-bar";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");
    document.body.appendChild(bar);
  }
  bar.innerHTML = `<button type="button" class="gr-ai-ready-apply">AI 精选 ${aiCount} 件已就绪 · 点击定位查看</button><button type="button" class="gr-ai-ready-close" aria-label="稍后查看">×</button>`;
  bar.querySelector(".gr-ai-ready-apply").onclick = () => {
    const pending = state.pendingAiPayload;
    const ok = pending && state.pendingAiStamp === state.resultStamp;
    clearPendingAiBanner();
    if (!ok) return;
    try {
      renderResults(pending, true);
      const split = document.querySelector("main.gr-split");
      if (split) split.scrollTo({ top: 0, behavior: "smooth" });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      console.error("推荐更新未完成", error);
      finishWithPreview();
    }
  };
  bar.querySelector(".gr-ai-ready-close").onclick = () => clearPendingAiBanner();
}

async function pollDifyJob(jobId) {
  const stamp = state.resultStamp;
  const current = () => state.difyJobId === jobId && state.resultStamp === stamp;
  const deadline = Date.now() + 75000;
  let failures = 0;
  while (current() && Date.now() < deadline) {
    // Server returns immediately on completion, otherwise every 1.9 s.
    // Back off if an older backend answers a running job immediately.
    const t0 = performance.now();
    if (failures) await wait(Math.min(3000, failures * 1000));
    if (!current()) return;
    let status;
    try {
      const url = API_BASE + "/api/recommend/status?job_id=" + encodeURIComponent(jobId) + "&wait=1";
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (response.status === 404) break;
      if (!response.ok) throw new Error("status request failed");
      status = await response.json();
      failures = 0;
    } catch {
      if (++failures >= 3) break;
      continue;
    }
    // 取响应期间可能又提交了一次，同名任务也要比较结果版本。
    if (!current()) return;
    if (status?.status === "running") {
      showRankingProgress(true, status.elapsed_s);
      await wait(Math.max(80, 1980 - (performance.now() - t0)));
      continue;
    }
    if (status?.status !== "succeeded") break;
    state.difyJobId = null;
    const preview = state.result;
    const deferredCount = shouldDeferAiUpdate(status.payload);
    if (deferredCount > 0) {
      showPendingAiBanner(status.payload, stamp, deferredCount);
      return;
    }
    try {
      renderResults(status.payload, true);
    } catch (error) {
      console.error("推荐更新未完成", error);
      state.result = preview;
      finishWithPreview();
    }
    return;
  }
  if (current()) {
    state.difyJobId = null;
    finishWithPreview();
  }
}

async function submitRecommendation(event, pauseInterest = false) {
  event.preventDefault();
  if (!validateGiftForm()) return;
  const button = $("#nextButton");
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = "正在筛选…";
  window.shopStory?.finding();
  clearPendingAiBanner();
  if (state.difyJobId) {
    state.difyJobId = null;
    state.result.dify_status = "cancelled";
    showRankingProgress(false);
  }
  setResultStatus("loading",writingLine("正在挑礼物","按预算和偏好筛选本地清单。"));
  const originalForm = collectPayload();
  const request = pauseInterest ? { ...originalForm, free_text: "" } : originalForm;
  document.body.classList.add("finding");
  try {
    const response = await fetch(API_BASE + "/api/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(30000),
    });
    const payload = await response.json();
    if (!response.ok) {
      const reason = payload?.error?.message || "暂时无法生成推荐，请稍后重试。";
      setResultStatus("error", "<div><strong>未能生成推荐</strong><span>" + escapeHtml(reason) + "</span></div>");
      return;
    }
    if (!Array.isArray(payload?.result?.candidates)) throw new Error("invalid preview");
    setResultStatus(null, "");
    // 等待预览时仍可修改表单，过时的回复不应覆盖新条件。
    if (wizardStep !== 4 || JSON.stringify(originalForm) !== JSON.stringify(collectPayload())) return;
    if (event.type === "click" && state.activeView === "basicView") { setResultStatus(null, ""); return; }
    state.pausedInterest = pauseInterest ? originalForm.free_text : "";
    state.requestPayload = request;
    state.difyJobId = payload.dify_job_id || null;
    renderResults(payload);
    if (state.difyJobId) pollDifyJob(state.difyJobId);
  } catch {
    setResultStatus("error", "暂时没能生成推荐。填写的内容已保留，请重新提交。");
  } finally {
    window.shopStory?.found();
    document.body.classList.remove("finding");
    button.disabled = false;
    button.textContent = "查看推荐";
  }
}

const assistantAvatar = '<div class="chat-avatar"><span class="portrait" aria-hidden="true"></span></div>';

function assistantBubble(htmlContent, sourcesHtml = "") {
  return `
    ${assistantAvatar}
    <div class="chat-bubble">
      <div class="chat-text">${htmlContent}</div>
      ${sourcesHtml ? `<div class="chat-sources">${sourcesHtml}</div>` : ""}
    </div>
  `;
}
function renderAssistantMsg(htmlContent, sourcesHtml = "") {
  return '<div class="chat-message assistant">' + assistantBubble(htmlContent, sourcesHtml) + '</div>';
}

function renderUserMsg(textContent) {
  return `
    <div class="chat-message user">
      <div class="chat-bubble">
        <div class="chat-text">${escapeHtml(textContent)}</div>
      </div>
    </div>
  `;
}

let activeChat=null;
function lockChat(sending){
  $(".chat-send-btn").disabled=sending;
  $$("#chatPromptChips .prompt-chip").forEach(b=>{b.disabled=sending});
}
function cancelPreviousChat(){
  if(!activeChat)return;
  const job=activeChat;
  job.cancel();
  activeChat=null;
  job.controller.abort();
  lockChat(false);
}
async function submitChat(event) {
  event.preventDefault();
  const input = $("#chatInput");
  const question = input.value.trim();
  const submit = $(".chat-send-btn");
  if (!question || submit.disabled) return;
  releaseAssistantPrefill();
  assistantNotice();
  const context = buildChatContext();
  if (giftTurns.handleMessage(question)) return;
  if (giftGuide.handleMessage(question, context)) return;
  const job={controller:new AbortController()};
  const signal=job.controller.signal;
  const current=()=>activeChat===job;
  lockChat(true);
  activeChat=job;
  const messages = $("#chatMessages");
  if (context.inquiry_gift) {
    const item = context.inquiry_gift;
    const label = document.createElement("p");
    label.className = "message-topic";
    label.textContent = "关于 " + (giftCatalogName(item) || item.title || item.display_title);
    messages.append(label);
  }
  messages.insertAdjacentHTML("beforeend", renderUserMsg(question));
  input.value = "";

  const pending = document.createElement("div");
  pending.className = "chat-message assistant pending";
  pending.innerHTML = `
    ${assistantAvatar}
    <div class="chat-bubble">
      <span class="wait-dot" aria-hidden="true"></span> <span class="pending-stage-text">我想想…</span>
    </div>
  `;
  messages.appendChild(pending);
  messages.scrollTop = messages.scrollHeight;

  // 一次提问只占一行。切换商品时，后来的介绍始终排在这次回答之后。
  const topic = chatTopic(context.inquiry_gift);
  const following = () => assistantDialog.open && !assistantDialog.classList.contains("is-minimized")
    && pending === messages.lastElementChild && topic === activeAssistantTopic;
  const updateReply = change => {
    if(!current())return;
    change();
    if (following()) messages.scrollTop = messages.scrollHeight;
  };
  const finishReply = (html, sources = "") => updateReply(() => {
    pending.classList.remove("pending");
    pending.removeAttribute("id");
    pending.innerHTML = assistantBubble(html || (context.inquiry_gift ? escapeHtml(visibleGiftPrice(context.inquiry_gift)) : "还没有更多信息。"), sources);
  });
  job.cancel=()=>finishReply("条件刚改过，上一条我先停掉了，有需要再问我。");
  const deadline=setTimeout(()=>job.controller.abort(),90000);
  let answerText = "";
  let liveText;
  let stageShown = { received: true, retrieving: false };
  const setStage = text => {
    const stageEl = pending.querySelector(".pending-stage-text");
    if (stageEl) updateReply(() => { stageEl.textContent = text; });
  };

  try {
    const fact = assistantFact(question, context);
    if (fact) {
      const reply = escapeHtml(fact.answer).replace(/\n/g, "<br>");
      finishReply(reply);
      return;
    }
    const response = await fetch(`${API_BASE}/api/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify(assistantRequest(question, context)),
    });
    if (!current())return;
    if (!response.ok || !response.body) {
      // fall back to the old blocking endpoint for a plain error answer
      const alt = await fetch(`${API_BASE}/api/chat`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(assistantRequest(question, context)) });
      if (!alt.ok) throw new Error("chat unavailable");
      const data = await alt.json();
      finishReply(formatAiAnswerHtml(data.answer));
      return;
    }

    let fallbackPayload = null, completed = false;

    const handleEvent = (eventName, data) => {
      if (eventName === "stage") {
        if (data.stage === "retrieving" && !stageShown.retrieving) {
          stageShown.retrieving = true;
          setStage("在知识库里找相关内容…");
        } else if (data.stage === "local_answer") {
          setStage("在整理本地资料…");
        }
      } else if (eventName === "delta") {
        answerText += data.text || "";
        updateReply(() => {
          if (!liveText) {
            pending.classList.remove("pending");
            pending.id = "chatLiveAnswer";
            pending.innerHTML = assistantBubble("");
            liveText = pending.querySelector(".chat-text");
            liveText.id = "chatLiveText";
          }
          liveText.innerHTML = formatAiAnswerHtml(answerText);
        });
      } else if (eventName === "replace") {
        answerText = data.text || "";
        updateReply(() => {
          if (!liveText) {
            pending.classList.remove("pending");
            pending.id = "chatLiveAnswer";
            pending.innerHTML = assistantBubble("");
            liveText = pending.querySelector(".chat-text");
            liveText.id = "chatLiveText";
          }
          liveText.innerHTML = formatAiAnswerHtml(answerText);
        });
      } else if (eventName === "done") {
        completed=true;
      } else if (eventName === "fallback") {
        fallbackPayload = data.payload;
      }
    };

    const okStream = await readGiftSseStream(response, current, handleEvent);
    if (!okStream) return;


    if (fallbackPayload?.answer) {
      finishReply(formatAiAnswerHtml(fallbackPayload.answer));
    } else if (completed && answerText) {
      finishReply(formatAiAnswerHtml(answerText));
    } else {
      finishReply("回复未完成，请再问一次。");
    }
  } catch {
    if(current())finishReply("连接中断，回复未完成，请再问一次。");
  } finally {
    clearTimeout(deadline);
    if(current()){
      activeChat=null;
      lockChat(false);
      if (following()) window.shopStory?.answered();
    }
  }
}

function formatRate(value) {
  return `${(Number(value || 0) * 100).toFixed(1)}%`;
}

function renderResearch(data) {
  const summary = data?.summary || {};
  const primary = summary.gift_right_constraint_first || {};
  const metrics = [
    ["测试场景", `${data?.experiment?.scenario_count || 0} 个`, "离线场景库"],
    ["硬约束违反率", formatRate(primary.hard_constraint_violation_rate), "GiftRight 规则优先模式"],
    ["理由有据率", formatRate(primary.evidence_grounding_rate), "每条理由都有出处"],
  ];
  $("#researchMetrics").innerHTML = metrics.map(([label, value, note]) => `
    <div class="metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></div>
  `).join("");

  const labels = {
    gift_right_constraint_first: "GiftRight 约束优先",
    ablation_without_rules: "去除规则层",
    price_delivery_heuristic: "仅价格/时效启发式",
  };
  $("#researchRows").innerHTML = Object.entries(summary).map(([key, item]) => `
    <tr>
      <td>${escapeHtml(labels[key] || key)}</td>
      <td>${escapeHtml(formatRate(item.hard_constraint_violation_rate))}</td>
      <td>${escapeHtml(formatRate(item.evidence_grounding_rate))}</td>
      <td>${escapeHtml(formatRate(item.seed_scenario_hit_rate))}</td>
      <td>${escapeHtml(Number(item.average_eligible_candidates || 0).toFixed(2))}</td>
    </tr>
  `).join("");
}

async function openResearch() {
  $$(".workspace-view").forEach((view) => view.classList.add("hidden"));
  $("#researchPanel").classList.remove("hidden");
  $("#researchMetrics").innerHTML = '<div class="metric"><span>正在读取</span><strong>...</strong><small>加载离线评测结果</small></div>';
  try {
    const response = await fetch(`${API_BASE}/api/research`);
    if (!response.ok) throw new Error("research request failed");
    renderResearch(await response.json());
  } catch {
    $("#researchMetrics").innerHTML = '<div class="metric"><span>研究数据</span><strong>读不到</strong><small>评测结果文件不在</small></div>';
    $("#researchRows").innerHTML = "";
  }
}

$$(".top-link").forEach((item) =>
  item.addEventListener("click", () => {
    if (item.dataset.view === "basicView") {
      navigateToGiftView(false);
    } else {
      setView(item.dataset.view);
    }
  })
);

$$("[data-go]").forEach((item) =>
  item.addEventListener("click", () => {
    if (item.classList.contains("results-edit") || item.closest(".results-bottom-back")) {
      navigateToGiftView(true, 4);
    } else if (item.dataset.go === "basicView") {
      navigateToGiftView(false);
    } else {
      setView(item.dataset.go);
    }
  })
);
// 结果页的「买一件 / 亲手做」tab
$$(".tab[data-view]").forEach((item) => item.addEventListener("click", () => {
  setView(item.dataset.view);
  window.refreshGiftLists?.(true);
}));
$$(".choice").forEach((button) => button.addEventListener("click", () => {
  if (button.closest("#occasionChoices")) state.occasion = selectChoice("#occasionChoices", button);
  if (button.closest("#relationChoices")) state.relation = selectChoice("#relationChoices", button);
  if (button.closest("#recipientGenderChoices")) state.recipientGender = selectChoice("#recipientGenderChoices", button);
  if (button.closest("#giftModeChoices")) {
    button.classList.toggle("selected");
    state.giftModes = $$("#giftModeChoices .choice.selected").map((item) => item.dataset.value);
    if (!state.giftModes.length) {
      button.classList.add("selected");
      state.giftModes = [button.dataset.value];
    }
    const activeModeBtn = $$("#giftModeChoices .choice.selected")[0] || button;
    state.giftMode = {
      value: state.giftModes.length === 2 ? "all" : state.giftModes[0],
      label: state.giftModes.length === 2 ? "购买 + 自制礼物" : activeModeBtn.dataset.label,
    };
  }
  trailSync();
}));
$$(".examples button").forEach((button) => button.addEventListener("click", () => {
  const notes = $("#freeText");
  if (!notes.value.includes(button.dataset.text)) notes.value = [notes.value.trim(), button.dataset.text].filter(Boolean).join("，");
  trailSync();
}));
// 预算、自定义说法、心意、忌口变化都要更新左侧逐项回显。
// 2026-11-19：原来只绑了预算两个框，自定义说法和心意填了不回显。
["#budgetMin", "#budgetMax", "#occasionCustom", "#relationCustom", "#freeText", "#avoidCustom", "#giftMood", "#ownedItems"].forEach((id) => {
  $(id)?.addEventListener("input", trailSync);
});
$$("#preferenceChoices input").forEach((input) => input.addEventListener("change", trailSync));
$("#localCustomsToggle")?.addEventListener("change", trailSync);
$("#allergyPreference")?.addEventListener("change", syncAllergenOptions);
$$("#allergenOptions input[type=checkbox]").forEach((input) => input.addEventListener("change", trailSync));
$("#allergenCustom")?.addEventListener("input", trailSync);

function syncAllergenOptions() {
  const allergyPref = $("#allergyPreference");
  const allergenOpts = $("#allergenOptions");
  if (!allergyPref || !allergenOpts) return;
  const enabled = allergyPref.checked;
  allergenOpts.classList.toggle("hidden", !enabled);
  allergenOpts.disabled = !enabled;
  trailSync();
}
$("#giftForm").addEventListener("submit", submitRecommendation);
function focusChatDraft(input) {
  input.focus({preventScroll:true});
  input.setSelectionRange(input.value.length, input.value.length);
  if (input.getBoundingClientRect().bottom > window.innerHeight - 12) {
    input.scrollIntoView({block:"nearest"});
  }
}

$("#chatForm").addEventListener("submit", submitChat);
$("#chatInput").addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) $("#chatForm").requestSubmit();
});
// 研究证据视图是答辩/内部材料，不对普通用户露出入口。
// 保留完整渲染逻辑，用 URL 参数 ?debug=research 或控制台 openResearch() 仍可打开。
function isInternalUiEnabled() {
  try {
    return new URLSearchParams(window.location.search).has("debug");
  } catch {
    return false;
  }
}
const internalUi = isInternalUiEnabled();
const resBtn = $("#researchButton");
if (resBtn) {
  resBtn.classList.toggle("hidden", !internalUi);
  resBtn.addEventListener("click", openResearch);
}
const closeResBtn = $("#closeResearchButton");
if (closeResBtn) {
  closeResBtn.addEventListener("click", () => {
    $("#researchPanel")?.classList.add("hidden");
    setView(state.activeView === "researchPanel" ? "basicView" : state.activeView);
  });
}

// ── 四问向导 ──────────────────────────────────────────────
// 一次只问一个问题：1 场合 → 2 对象 → 3 方式/预算 → 4 心意。
// 最后一步的「帮我挑礼物」才真正提交表单。
const WIZARD_STEP_LABELS = ["场合", "对象", "方式与预算", "偏好与限制"];
// wizardStep 已提到文件顶部声明（trailSync 要读它），这里不再重复声明。

function wizardSync(options) {
  const opts = options || {};
  const previous = Number(document.body.dataset.visit || 1);
  if(previous!==wizardStep)clearCounterEffects();
  document.body.dataset.visit = String(wizardStep);
  state.wizardProgress = document.body.classList.contains("wizard-active")
    ? Math.max(state.wizardProgress, wizardStep) : 0;
  if (wizardStep !== 3) $("#presetConfirmBar").classList.add("hidden");
  $("#formStatus").classList.add("hidden");
  $$(".wizard-step").forEach((el) => el.classList.toggle("active", Number(el.dataset.step) === wizardStep));
  $$(".wizard-dot").forEach((el) => el.classList.toggle("on", Number(el.dataset.dot) <= wizardStep));
  const label = $("#wizardProgressLabel");
  if (label) label.textContent = `第 ${wizardStep} / 4 步 · ${WIZARD_STEP_LABELS[wizardStep - 1]}`;
  // 左侧问题栏跟随当前步（设计稿第 4 节：左问题、右选项的工作区）
  const stepCopy = SCENE_STEPS[wizardStep];
  if (stepCopy) {
    const q = $("#asideQuestion");
    const h = $("#asideHelp");
    if (q) q.innerHTML = stepCopy.question;
    if (h) h.textContent = stepCopy.help;
  }
  trailSync();
  $("#wizardPrev").classList.toggle("hidden", wizardStep === 1);
  // 第一步的「返回首页」：滚回页面顶部（hero）——设计稿的退出动作
  $("#wizardHome").classList.toggle("hidden", wizardStep !== 1);
  const last = wizardStep === 4;
  $("#wizardNext").classList.toggle("hidden", last);
  $("#nextButton").classList.toggle("hidden", !last);
  // 只在换步时滚动。初始化那次不滚——否则首屏的场景入口会被直接跳过，
  // 用户打开网站看到的是第 4 步表单，而不是「送礼这件事，先想想你要送给谁」。
  if (!opts.initial) {
    scrollToWizard();
    animateDesk(wizardStep,previous);
    window.shopStory?.step();
  }
}

function validateBudget() {
  const min = $("#budgetMin");
  const max = $("#budgetMax");
  max.setCustomValidity("");
  if (!min.disabled && min.value && max.value && Number(min.value) > Number(max.value)) {
    max.setCustomValidity("最高预算不能低于最低预算");
  }
  const invalid = [min, max].find(input => !input.disabled && !input.validity.valid);
  if (!invalid) return true;
  wizardStep = 3;
  wizardSync();
  invalid.reportValidity();
  return false;
}

function needsChoice(next) {
  for (const [step,field,word] of [[1,"occasion","场合"],[2,"relation","收礼人"]]) {
    if (next <= step || state[field].value) continue;
    const input = $("#"+field+"Custom");
    const group = "#"+field+"Choices";
    if (input.value.trim()) {
      state[field] = selectChoice(group, $(group+' [data-value="other"]'));
      trailSync();
      continue;
    }
    if(wizardStep!==step){wizardStep=step;wizardSync();}
    const error=$("#choiceHint"+step);
    error.hidden=false;
    error.textContent="先选一下"+word+"，也可以在下面自己写。";
    $(group+" .choice").focus({preventScroll:true});
    return true;
  }
  return false;
}
function advanceStep() {
  if (needsChoice(wizardStep+1)) return;
  if (wizardStep === 3 && !validateBudget()) return;
  if (wizardStep < 4) { wizardStep += 1; wizardSync(); }
}

function validateGiftForm() {
  if (wizardStep < 4) { advanceStep(); return false; }
  if (needsChoice(4) || !validateBudget()) return false;
  if ($("#allergyPreference").checked && !selectedAllergens().length) {
    const field = $("#allergenCustom");
    field.setCustomValidity("请勾选或填写需要避开的过敏原");
    field.reportValidity();
    field.setCustomValidity("");
    return false;
  }
  return true;
}

$("#wizardNext").addEventListener("click", advanceStep);
$$("[data-budget]").forEach(b => b.addEventListener("click", () => {
  [$("#budgetMin").value, $("#budgetMax").value] = b.dataset.budget.split(",");
  $("#budgetMax").setCustomValidity("");
  trailSync();
}));
$("#giftForm").addEventListener("input", () => $("#budgetMax").setCustomValidity(""));
$$("[data-trail]").forEach(item => {
  const step = Number(item.dataset.trail);
  item.setAttribute("role", "button");
  item.tabIndex = 0;
  const jump = () => {
    if(needsChoice(step)) return;
    if (step > 3 && !validateBudget()) return;
    wizardStep = step;
    wizardSync();
  };
  item.addEventListener("click", jump);
  item.addEventListener("keydown", event => {
    if (["Enter", " "].includes(event.key)) { event.preventDefault(); jump(); }
  });
});

$("#wizardPrev").addEventListener("click", () => {
  if (wizardStep > 1) { wizardStep -= 1; wizardSync(); }
});
$("#wizardHome").addEventListener("click", () => {
  // 2026-11-17：进向导时 hero 被 wizard-active 收起了，光滚回顶部是一片空白。
  // 退出向导必须同时撤掉这个状态，并把步骤退回第 1 步。
  // 传 initial 是不要它滚到向导 —— 这里要回的是首屏。
  document.body.classList.remove("wizard-active");
  wizardStep = 1;
  wizardSync({ initial: true });
  window.scrollTo({ top: 0, behavior: "instant" });
});
// 初始同步一次：让第一步的「返回首页」可见（设计稿第一步左下有它）。
// 传 initial 是为了不滚动——首屏必须停在场景入口，不能被自动带到表单。
wizardSync({ initial: true });

/* ============================================================
   融入像素方案优势：快捷情境预设、规则透明看板、手写贺卡与轻提示
   ============================================================ */

const PRESET_CONFIGS = {
  student: {
    occasion: { value: "birthday", label: "生日" },
    relation: { value: "classmate", label: "同学" },
    budgetMin: 50,
    budgetMax: 150,
    freeText: "实用小物件，日常用得上，预算友好无负担",
    avoid: [],
  },
  bestie: {
    occasion: { value: "birthday", label: "生日" },
    relation: { value: "friend", label: "朋友" },
    budgetMin: 100,
    budgetMax: 300,
    freeText: "",
    avoid: [],
  },
  elder: {
    occasion: { value: "holiday", label: "节日" },
    relation: { value: "family", label: "长辈/亲戚" },
    budgetMin: 300,
    budgetMax: 800,
    freeText: "体面得体，注重健康与日常实用，避开生冷禁忌",
    avoid: ["non_alcoholic"],
  },
  colleague: {
    occasion: { value: "thank_you", label: "答谢" },
    relation: { value: "colleague", label: "同事" },
    budgetMin: 80,
    budgetMax: 200,
    freeText: "分寸合适，适合答谢或庆祝的小礼物",
    avoid: [],
  },
};

function showAppToast(msg, duration = 2200) {
  const t = $("#appToast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(showAppToast.timer);
  showAppToast.timer = setTimeout(() => t.classList.remove("show"), duration);
}

function applyPreset(key) {
  const p = PRESET_CONFIGS[key];
  if (!p) return;

  state.occasion = { ...p.occasion };
  $$("#occasionChoices .choice").forEach((item) => {
    item.classList.toggle("selected", item.dataset.value === p.occasion.value);
  });

  state.relation = { ...p.relation };
  $$("#relationChoices .choice").forEach((item) => {
    item.classList.toggle("selected", item.dataset.value === p.relation.value);
  });

  const minEl = $("#budgetMin");
  const maxEl = $("#budgetMax");
  if (minEl) minEl.value = p.budgetMin;
  if (maxEl) maxEl.value = p.budgetMax;

  // 切换场景时保留用户已经声明的避讳和过敏原。
  const ftEl = $("#freeText");
  if (!ftEl.value || Object.values(PRESET_CONFIGS).some(row => row.freeText === ftEl.value)) {
    ftEl.value = p.freeText;
  }
  for (const cb of $$("#preferenceChoices input[value]")) {
    if (p.avoid.includes(cb.value)) cb.checked = true;
  }
  $("#occasionCustom").value = "";
  $("#relationCustom").value = "";
  syncAllergenOptions();

  document.body.classList.add("wizard-active");
  trailSync();
  wizardStep = 3;
  wizardSync();

  const bar = $("#presetConfirmBar");
  const summary = $("#presetConfirmSummary");
  if (bar && summary) {
    summary.textContent = p.relation.label + " · " + p.occasion.label;
    bar.classList.remove("hidden");
  }
}

$("#presetEditEarlyBtn")?.addEventListener("click", () => {
  $("#presetConfirmBar")?.classList.add("hidden");
  wizardStep = 1;
  wizardSync();
});
$("#startPair")?.addEventListener("click", () => {
  $("#presetConfirmBar")?.classList.add("hidden");
  document.body.classList.add("wizard-active");
  wizardStep = 1;
  wizardSync();
});

const letterDialog = $("#letterDialog");
const letterDrafts = new Map();
let letterDraftStamp;
let letterCardState = null;

// 同一轮、同一商品共用称呼与署名。每一种语气的每个版本分别留存正文。
// 只在当前页面内存中保存，既不写入浏览器存储，也不随推荐请求发送。
const letterRecipient = $("#letterRecipientTitle");
const letterMessage = $("#letterMessageText");
const letterSignature = $("#letterSenderSign");

// A relevant local first line remains immediately editable, even without Dify.
function localCardChoices(candidate,occasion,formal,options){
  if(!candidate)return;
  const title=String(candidate.title||candidate.display_title||"");
  const subject=String(candidate.category||"");
  const named=(giftCatalogName(candidate)||title).split(/[（(【|｜]/)[0].trim();
  const isDiy = candidate.gift_type === "diy";
  const genericCat = /^(未分类|其他|成品|商品|通用|运动用品|数码|DIY|礼物|礼品|手作|体验|家居日用|综合礼品|生活用品|日用百货|居家用品|数码配件|办公用品|餐饮具|厨房用品|厨具|家纺|服饰|美妆护肤|个护|食品饮品|文创礼品|传统纸艺|传统手作|缝纫工具)$|(?:手作|日用|用品|百货|礼品|配饰|收纳|周边|文具|包装|玩具|装饰)$/;
  const item = isDiy
    ? (named.length <= 10 ? named : "手作小礼")
    : (subject.length >= 2 && subject.length <= 8 && !genericCat.test(subject)
      ? subject
      : (named.length <= 10 ? named : "小礼物"));
  const you=formal?"您":"你";
  const scenes=[
    [/球包|羽毛球背包/,["背上球包，去赴下一场好球吧。","愿"+you+"的球包里，除了球拍和毛巾，还常常装着下班后留给自己的好时光。","球包已经就位，就差一声「开打」啦！"]],
    [/手胶|握把带/,["换上新手胶，愿每次挥拍都顺手。","给球拍缠上新手胶的时候，愿"+you+"也能把忙碌的一天轻轻放下。","手胶换新啦，今天多打几个漂亮球！"]],
    [/拾球器|收球/,["少弯几次腰，多打几个好球。","挑了这件收球的小帮手，盼"+you+"把力气都留给最喜欢的那一拍。","捡球的事交给它，漂亮的扣杀留给"+you+"！"]],
    [/球线|拍线/,["换副新球线，打场痛快球。","愿"+you+"每次听到球线清脆的响声，都能找回刚开始打球时的快乐。","新球线报到，来一拍漂亮的开场！"]],
    [/磨豆机|磨豆器/,["愿新磨的咖啡香陪"+you+"迎来好天气。","忙的时候也记得慢一点。愿"+you+"能听着磨豆的声音，留一个早晨给自己。","磨豆机上岗，从此周末的闹钟就用咖啡香吧！"]],
    [/滤杯|滤纸/,["愿这一杯手冲，滤出一整个好心情。","看热水慢慢穿过滤杯，也给自己留一点发呆的时间。愿"+you+"常有这样的清晨。","让滤杯留下咖啡渣，顺便把烦恼也留下吧！"]],
    [/相机包|摄影包|镜头包/,["背上相机包，去遇见好风景吧。","愿"+you+"每次拉开相机包，都恰好赶上喜欢的光，收好相机时也满心欢喜。","相机包装好了，今天让哪片云当主角？"]]
  ];
  const set=scenes.find(row=>row[0].test(subject+" "+title))?.[1];
  if(!set&&!item)return;
  const intro=/生日/.test(occasion)?"生日快乐！":/毕业/.test(occasion)?"毕业快乐！":/节日/.test(occasion)?"节日快乐！":/答谢|感谢/.test(occasion)?"谢谢"+you+"的关照。":"";
  const verb = isDiy ? "亲手做了" : "挑了";
  const lines=set||[verb+"这份"+item+"送给"+you+"，愿用得顺心。","准备这份"+item+"的时候，我想到了"+you+"。希望平常的日子里，它也能带来一点小小的欢喜。",(isDiy?"亲手做的"+item:"这份"+item)+"已经准备好啦，顺便替我捎来一整天的好心情！"];
  for(const [i,key] of ["custom","warm","casual"].entries()){
    const text=intro+lines[i];
    if(!options[key].includes(text))options[key].unshift(text);
  }
}

function buildGreetingOptions(candidate, rawTitle) {
  const request = state.requestPayload || {};
  const relationLabel = request.relation_label || state.relation?.label || "朋友";
  const occasionLabel = request.occasion_label || state.occasion?.label || "平时";
  const title = rawTitle || candidate?.title || candidate?.display_title || candidate?.name || "小礼物";
  const cleanTitle = title.replace(/（[^）]*）|\([^)]*\)/g, "").trim() || title;
  const formal = /导师|老师|长辈|上级/.test(relationLabel);
  const you = formal ? "您" : "你";
  const salutations = {
    "导师/老师": "敬爱的老师：", "长辈/亲戚": "敬爱的长辈：",
    "情侣/配偶": "亲爱的：", "上级": "您好：", "其他": formal ? "您好：" : "你好：",
  };
  const recipient = salutations[relationLabel] || (relationLabel==="朋友"?"嗨，朋友：":relationLabel==="同学"?"嗨，同学：":"你好：");

  const options = { custom: [], warm: [], casual: [] };
  const add = (short, warm, casual) => {
    options.custom.push(short);
    options.warm.push(warm);
    options.casual.push(casual);
  };

  if (occasionLabel.includes("生日")) {
    // 按商品本身判断用途，避开理由中提到的排除项和其他备选。
    const item = [candidate?.title, title, candidate?.category, ...(candidate?.tags || [])].join(" ");
    if (/羽毛球|羽球|蒸球器|badminton/i.test(item)) {
      add("生日快乐！\n下次打完球，一起去吃顿好的吧。",
          "生日快乐。新的一岁，希望你忙完手头的事，还有时间去球场上痛痛快快地打一场。",
          "生日快乐！祝每次约球都能订到场地，想打多久就打多久。");
      add("新的一岁，愿每次挥拍都尽兴。生日快乐！",
          "总觉得球场上的你特别开心。祝你生日快乐，往后多些这样的好日子。",
          "生日快乐！祝每个擦网球都刚好落在对面。");
    } else if (/咖啡|手冲|磨豆|滤杯|摩卡壶|意式浓缩|coffee|espresso/i.test(item)) {
      add("生日快乐！愿新的一岁，常有闲暇慢慢喝杯咖啡。",
          "生日快乐。祝你多几个不用赶早的周末，能慢悠悠地冲杯咖啡。",
          "生日快乐！祝每次随手一冲，都是刚刚好的味道。");
      add("生日快乐，今天的咖啡配块蛋糕吧。",
          "愿一杯咖啡的工夫，足够放下手边的忙碌，给自己留点时间。生日快乐！",
          "生日快乐！今天的咖啡，配一块最大的蛋糕吧。");
    } else if (/相机|摄[影像]|镜头|三脚架|快门|闪光灯|补光灯|单反|微单|摄影包|滤镜|camera/i.test(item)) {
      add("生日快乐！新的一岁，多拍几张自己喜欢的照片。",
          `愿新的一岁，常遇见值得按下快门的瞬间，也常有人为${you}拍下开怀的笑容。生日快乐！`,
          "生日快乐！祝每次带相机出门，都能碰上好光线。");
      add("愿镜头里常有惊喜。生日快乐！",
          `愿${you}看过的风景，翻开相册时还能让${you}心头一亮。生日快乐。`,
          "生日快乐！今天记得也给自己拍一张。");
    } else if (/茶叶|茶具|茶壶|花茶|茗茶|红茶|绿茶|乌龙茶/.test(item)) {
      add("生日快乐，愿常有闲心喝杯好茶。",
          "愿新的一岁，有慢慢品茶的闲暇，也有说得来的人相伴。生日快乐。",
          "生日快乐！祝茶总是刚好入口，点心总是刚好合口味。");
    } else if (/保温|围巾|暖手|毛毯|保暖|手套/.test(item)) {
      add("生日快乐！愿这份小礼物在天冷时多添一点暖意。",
          `愿${you}在风凉的日子里，也能感到有人惦记。生日快乐。`,
          "生日快乐！给新的一岁加一点暖意。");
    } else if (/按摩|肩颈|护眼|泡脚|热敷|筋膜/.test(item)) {
      add("生日快乐！新的一岁，多留点时间给自己。",
          "愿忙完一天，总有一段安静的时间，可以好好放松一下。生日快乐。",
          "生日快乐！今天给自己放个小假吧。");
    } else if (/键盘|鼠标|耳机|音箱|数码|充电|移动电源/.test(item)) {
      add("生日快乐！愿这份小礼物用得顺手。",
          `希望它能给${you}的日常添一点方便，让喜欢的事做起来更尽兴。生日快乐。`,
          "生日快乐！小装备到位，用起来开心就好。");
    } else if (/香薰|蜡烛|摆件|积木|手办|花瓶|台灯|夜灯|扩香/.test(item)) {
      add("生日快乐！愿这份礼物给家里添一点欢喜。",
          `愿${you}把喜欢的角落布置成自己心里的样子。生日快乐。`,
          "生日快乐！给这份小礼物挑个喜欢的位置吧。");
    } else if (/零食|坚果|点心|巧克力|蛋糕|糖果|饼干/.test(item)) {
      add("生日快乐，祝新的一岁有好胃口、好心情！",
          `愿${you}有时间好好吃饭，也有闲心慢慢尝遍喜欢的味道。生日快乐。`,
          "生日快乐！今天好吃的都留给寿星。");
    }
    add(`生日快乐，愿${you}总有时间做喜欢的事。`,
        `新的一岁，希望${you}遇见更多让自己笑起来的小事。生日快乐。`,
        "生日快乐！今天的愿望，记得多许一个。");
    add("又是新的一岁，平安、自在，生日快乐！",
        `生日快乐。愿${you}期待的事慢慢发生，普普通通的一天也过得有滋味。`,
        "生日快乐！今天想怎么过，就怎么过。");
    add("生日快乐，祝心里惦记的事都有好消息。",
        `把这份心意送给${you}，祝新的一岁过得从容，也常有惊喜。生日快乐。`,
        "生日快乐！祝今天的好心情一直延续到明天。");
  } else {
    if (/答谢|感谢/.test(occasionLabel)) {
      add(`谢谢${you}，这份小礼物是我的一点心意。`,
          `有些感谢想认真说一遍。谢谢${you}的帮助，我一直记在心里。`,
          `真的很谢谢${you}！希望这份小礼物能带来一点好心情。`);
      add("一点心意，向"+you+"道声感谢。", "感谢这份关照，愿往后的日子都顺心。", "谢谢啦，祝每天都有开心的事！");
    } else if (/毕业/.test(occasionLabel)) {
      add("毕业快乐，祝下一程一切顺利！", `毕业快乐。愿${you}慢慢找到自己的节奏，走向期待的生活。`, "毕业快乐！下一站也要玩得开心。");
      add("毕业快乐，愿前路开阔。", "从校园出发，把好奇和勇气也一起带上。毕业快乐！", "顺利毕业啦，今天一定要好好庆祝一下！");
    } else if (/入职/.test(occasionLabel)) {
      add("祝新工作顺利，事事顺手！", `愿${you}在新环境里慢慢找到自己的节奏，遇见合得来的伙伴。`, "开工顺利！祝每天都有准时下班的快乐。");
      add("新起点，祝工作愉快。", "愿这份小礼物陪伴新工作的开始，祝一切顺心。", "新工作加油！祝每天都比昨天更顺手。");
    } else if (/节日/.test(occasionLabel)) {
      add("节日快乐，平安顺心！", `祝${you}和家人节日快乐，常有相聚的好时光。`, "节日快乐！好好歇一歇，吃点喜欢的。");
      add("祝节日愉快，事事如意。", "借这个节日送上一点心意，愿日子过得舒心。", "过节啦，祝每天都有好心情！");
    } else if (/庆祝/.test(occasionLabel)) {
      add("送上一点心意，庆祝这个特别的日子。", `真心为${you}高兴，愿这份喜悦留得久一点。`, "今天值得庆祝！好好开心一场吧。");
    }
    add(`一点心意，希望${you}喜欢。`, `愿这份小礼物给${you}的日常添一点欢喜。`, "小礼物一份，祝今天有个好心情！");
    add("愿日子平安顺心，常有好消息。", `把祝福装进这份礼物里，愿${you}常有闲暇做喜欢的事。`, "祝好心情常在，小惊喜不断！");
  }
  const localLine=studioGreeting(candidate,occasionLabel,formal);
  if(localLine)options.custom=[localLine,...options.custom.filter(s=>s!==localLine)];
  localCardChoices(candidate,occasionLabel,formal,options);
  const dedicated = String(candidate?.card_message || "").trim();
  if (dedicated) options.custom = [dedicated, ...options.custom.filter(msg => msg !== dedicated)];
  return { candidate, title, cleanTitle, recipient, relationLabel, occasionLabel, options };
}

function renderLetterFeedback(message = "", manualCopy = "") {
  const status = $("#letterFeedback");
  if (!status) return;
  const id = letterCardState?.candidate?.product_id;
  const missing = id != null && !state.result?.candidates?.some(card => card.product_id === id);
  status.textContent = [missing && "刚换了一批推荐，这件不在里面了，卡片还是可以继续改。", message].filter(Boolean).join(" ");
  if (manualCopy) {
    const text = document.createElement("textarea");
    text.readOnly = true;
    text.rows = 3;
    text.setAttribute("aria-label", "手动复制贺卡全文");
    text.value = manualCopy;
    status.append(text);
    text.focus();
    text.select();
  }
}

function renderLetterCardContent() {
  const { options, currentStyle, styleIndices } = letterCardState;
  $$("#letterStyleTabs .letter-style-tab").forEach(tab => {
    const active = tab.dataset.style === currentStyle;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-pressed", String(active));
  });
  letterMessage.textContent = options[currentStyle][styleIndices[currentStyle]];
  postSwitchStyle();
  labelGreeting();
  renderLetterFeedback();
}

function openLetterDialogForGift(itemOrTitle, pack = false) {
  const cards = state.result?.candidates || [];
  const candidate = itemOrTitle && typeof itemOrTitle === "object" ? itemOrTitle :
    cards.find(card => card.product_id === itemOrTitle) ||
    cards.find(card => (card.display_title || card.title || card.name) === itemOrTitle);
  const fallbackTitle = typeof itemOrTitle === "string" ? itemOrTitle : "";
  if (letterDraftStamp !== state.resultStamp) {
    letterDrafts.clear();
    letterDraftStamp = state.resultStamp;
  }
  const key = candidate?.product_id != null ? "id:" + candidate.product_id : "title:" + fallbackTitle;
  if (!letterDrafts.has(key)) {
    letterDrafts.set(key, {
      ...buildGreetingOptions(candidate, candidate ? "" : fallbackTitle),
      touched:false,received:String(candidate?.card_message||"").trim(),signature: "", currentStyle: "custom", styleIndices: { custom: 0, warm: 0, casual: 0 },
    });
  }
  letterCardState = letterDrafts.get(key);
  $("#letterItemBadge").textContent = candidate?window.terraceName?.(candidate)||letterCardState.cleanTitle:letterCardState.cleanTitle;
  $("#letterCurrentDate").textContent = new Date().toLocaleDateString("zh-CN", {
    year: "numeric", month: "long", day: "numeric",
  });
  letterRecipient.textContent = letterCardState.recipient;
  letterSignature.textContent = letterCardState.signature;
  renderLetterCardContent();
  setupLetter(candidate, pack);
  studioReady();studioUndoLabel();
  letterDialog.scrollTop = 0;
  requestCardLine();
}

$("#closeLetterBtn").addEventListener("click", () => letterDialog.close());
letterDialog.addEventListener("click", event => {
  if (event.target === letterDialog) letterDialog.close();
});
letterDialog.addEventListener("input", event => {
  const draft = letterCardState;
  if (!draft||![letterRecipient,letterSignature,letterMessage].includes(event.target)) return;
  draft.touched=true;
  draft.protect=(draft.protect||0)+1;
  const text = event.target.innerText;
  if (event.target === letterRecipient) draft.recipient = text;
  if (event.target === letterSignature) draft.signature = text;
  if (event.target === letterMessage) {
    const book=cardBook(draft);
    book.revision++;book.automatic=true;book.source[draft.styleIndices[draft.currentStyle]]="手写";
    draft.options[draft.currentStyle][draft.styleIndices[draft.currentStyle]] = text;
    labelGreeting();
  }
  renderLetterFeedback();
});

$("#letterStyleTabs").addEventListener("click", event => {
  const style = event.target.closest(".letter-style-tab")?.dataset.style;
  if (!style || style === letterCardState.currentStyle) return;
  letterCardState.touched=true;
  letterCardState.currentStyle = style;
  renderLetterCardContent();
  requestCardLine();
});

// Versions belong to one product and one tone for the life of this result.
// Never use the editable DOM as model input. Only explicit polishing goes to chat.
function cardBook(d,style=d.currentStyle){
  d.books ||= {};
  if(!d.books[style]){
    const seed=style==="custom"&&d.received;
    const base=state.result?.flow_sample?"示例":seed?"AI 润色":"初稿";
    d.books[style]={order:[0],source:[base],automatic:!!seed,pending:false,
      revision:0,localSize:d.options[style].length};
  }
  return d.books[style];
}
function canAskForCard(){
  return state.result?.card_ai_available===true && !state.result.flow_sample &&
    !!state.result.trace_id && !!currentLetterGift();
}
function paintCardTools(){
  const d=letterCardState;if(!d)return;
  const b=cardBook(d), index=d.styleIndices[d.currentStyle], position=b.order.indexOf(index);
  const next=$("#shuffleLetterBtn"), busy=b.pending;
  next.disabled=busy;
  next.setAttribute("aria-busy",String(busy));
  next.querySelector("span").textContent=busy?"正在写…":"换一句";
  next.title=busy?"AI 正在写这一版":canAskForCard()?"让 AI 为这份礼物重新写一句":"换一条本地祝福";
  next.setAttribute("aria-label",busy?"AI 正在写贺卡":canAskForCard()?"换一句，让 AI 重新写":"换一句，使用本地祝福");
  const prev=$("#cardEarlier"), fwd=$("#cardLater");
  prev.hidden=fwd.hidden=b.order.length<2;
  prev.disabled=position<1;fwd.disabled=position>=b.order.length-1;
  const source=b.source[index]||"初稿";
  $("#cardVersion").textContent=source+(b.order.length>1?" "+(position+1)+"/"+b.order.length:"");
  $("#cardVersion").setAttribute("aria-live","polite");
  $("#cardHistory").title="本轮保留每份礼物、每种语气的版本，正文可直接编辑";
  $("#cardHistory").classList.toggle("multiple",b.order.length>1);
}
function moveCardVersion(step){
  const d=letterCardState,s=d.currentStyle,b=cardBook(d);
  const next=b.order[b.order.indexOf(d.styleIndices[s])+step];
  if(next===undefined)return;
  b.revision++;d.touched=true;d.styleIndices[s]=next;
  renderLetterCardContent();
}
$("#cardEarlier").onclick=()=>moveCardVersion(-1);
$("#cardLater").onclick=()=>moveCardVersion(1);

function keepCardLine(d,style,text,source){
  const b=cardBook(d,style),list=d.options[style];
  const index=list.push(text)-1;
  b.source[index]=source;b.order.push(index);
  return index;
}
function localCardChange(){
  const d=letterCardState,s=d.currentStyle,b=cardBook(d);
  const index=(d.styleIndices[s]+1)%b.localSize;
  if(!b.order.includes(index))b.order.push(index);
  d.styleIndices[s]=index;d.touched=true;
  renderLetterCardContent();
}
function reusesCardEnding(d,style,line){
  const b=cardBook(d,style);
  const end=t=>t.replace(/[\s\p{P}]/gu,"").slice(-6);
  const tail=end(line);
  if(tail.length<6)return false;
  return b.order.filter(i=>b.source[i]==="AI").slice(-3).some(i=>end(d.options[style][i])===tail);
}
async function requestCardLine(explicit=false){
  const d=letterCardState;
  if(!d||!letterDialog.open)return;
  const s=d.currentStyle,b=cardBook(d,s);
  if(b.pending||(!explicit&&b.automatic))return;
  if(!canAskForCard()){
    if(explicit)localCardChange();
    return;
  }
  if(explicit)d.touched=true;
  b.automatic=true;
  const stamp=state.resultStamp,round=state.result.trace_id,pid=d.candidate.product_id;
  const rev=b.revision, prior=d.styleIndices[s], protectedDraft=d.protect||0;
  const visible=()=>letterDialog.open&&letterCardState===d&&d.currentStyle===s&&state.resultStamp===stamp;
  b.pending=true;
  paintCardTools();
  renderLetterFeedback();
  try{
    const readLine=async()=>{
      const response=await fetch(API_BASE+"/api/card",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({round_id:round,product_id:pid,style:s}),
        signal:AbortSignal.timeout(54000)
      });
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"failed");
      if(state.resultStamp!==stamp||state.result?.trace_id!==round||
         !state.result?.candidates.some(g=>g.product_id===pid&&isCurrentOption(g)))return "";
      const line=typeof data.message==="string"?data.message.trim():"";
      if(data.provider!=="dify"||data.product_id!==pid||data.style!==s||data.round_id!==round||
         !line||line.length>80||d.options[s].includes(line))throw new Error("no_new_copy");
      return line;
    };
    let line=await readLine();
    if(!line)return;
    // Compare only AI versions of this tone. No draft text is sent on retry.
    if(explicit&&reusesCardEnding(d,s,line)){
      if(!visible()||b.revision!==rev||(d.protect||0)!==protectedDraft)return;
      line=await readLine();
      if(!line)return;
      if(reusesCardEnding(d,s,line))throw new Error("no_new_copy");
    }
    const index=keepCardLine(d,s,line,"AI");
    const follow=b.revision===rev&&d.styleIndices[s]===prior&&(d.protect||0)===protectedDraft&&
      (!visible()||(!postProof.open&&![letterRecipient,letterMessage,letterSignature].includes(document.activeElement)));
    if(follow)d.styleIndices[s]=index;
    if(visible()){
      if(follow)renderLetterCardContent();
      else if(!postProof.open)renderLetterFeedback("已保留原文，可点右箭头查看新祝福。");
    }
  }catch(error){
    if(!visible()||b.revision!==rev)return;
    const reason=error.message==="gift_expired"?"这轮选礼已更新，请重新选择礼物。":
      error.message==="no_new_copy"?"没写出合适的新句子，已保留原文。":
      "AI 暂时没写好，原文已保留。可再点「换一句」。";
    renderLetterFeedback(reason);
  }finally{
    b.pending=false;
    if(visible())paintCardTools();
  }
}

$("#shuffleLetterBtn").addEventListener("click",()=>requestCardLine(true));

$("#askAdvisorLetterBtn").addEventListener("click", () => {
  const body = letterMessage.innerText.trim();
  if (!body) {
    renderLetterFeedback("先写几句想说的话，我再帮你改顺点。");
    letterMessage.focus();
    return;
  }
  if (!state.result?.card_ai_available) {
    renderLetterFeedback("现在连不上 AI，先点「换一句」挑条现成的，或者直接改字也行。");
    letterMessage.focus();
    return;
  }
  const { cleanTitle, relationLabel, occasionLabel } = letterCardState;
  const niceTitle = (letterGift && (letterGift.display_title || giftDisplayCopy(letterGift.title))) || cleanTitle;
  letterDialog.close();
  discuss(letterGift);
  const draftText = `帮我把这张送给${relationLabel}的${occasionLabel}卡片改得更自然一点（礼物是「${niceTitle}」），保留原意两句话就行：「${body.replace(/\n+/g, " ")}」`;
  openAssistant(draftText);
  const ci = $("#chatInput");
  if (ci) { ci.value = draftText; $("#chatForm")?.requestSubmit(); }
});

$("#copyLetterBtn").addEventListener("click", async () => {
  const draft = letterCardState;
  const body = letterMessage.innerText.trim();
  if (!body) {
    renderLetterFeedback("先写点正文，再复制贺卡。");
    letterMessage.focus();
    return;
  }
  draft.protect=(draft.protect||0)+1;
  const signature = letterSignature.innerText.trim();
  const text = [letterRecipient.innerText.trim(), body, signature && "—— " + signature]
    .filter(Boolean).join("\n\n");
  try {
    await navigator.clipboard.writeText(text);
    if (letterDialog.open && letterCardState === draft) renderLetterFeedback("贺卡文字已复制。");
  } catch {
    if (letterDialog.open && letterCardState === draft) {
      renderLetterFeedback("未能自动复制，请手动复制下方文字。", text);
    }
  }
});

document.addEventListener("click", event => {
  const button = event.target.closest("[data-letter-card], .letter-card-button");
  if (!button) return;
  const id = button.dataset.letterCard || button.closest("[data-card-id]")?.dataset.cardId;
  const card = state.result?.candidates?.find(item => item.product_id === id);
  if (card) openLetterDialogForGift(card);
  else if (!id && button.dataset.cardTitle) openLetterDialogForGift(button.dataset.cardTitle);
  else showAppToast("刚换了一批推荐，这件不在里面了，重新挑一件吧。");
});

// 助手快速问答
function initChatPromptChips() {
  $$(".prompt-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (chip.dataset.action) {
        const action = chip.dataset.action;
        assistantDialog.close();
        if (action === "start") $("#startPair").click();
        if (action === "letter") {
          const gift = buildChatContext().inquiry_gift;
          if (gift) openLetterDialogForGift(lookupGift(gift.gift_type, gift.product_id));
        }
        return;
      }
      const prompt = chip.dataset.prompt;
      if (!prompt) return;
      const input = $("#chatInput");
      if (input) {
        if (input.value.trim() && input.value !== assistantPrefill) {
          input.focus({preventScroll:true});
          assistantNotice("输入框里还有没发出去的话。");
          return;
        }
        input.value = prompt;
        $("#chatForm")?.dispatchEvent(new Event("submit", { cancelable: true }));
      }
    });
  });
}
initChatPromptChips();

function postCoast(ctx,shade,pixel) {
  const c=ctx;
  c.save();
  c.beginPath();c.rect(0,0,1600,255);c.clip();
  c.lineJoin="round";c.lineCap="round";
  let seed=19591;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const rose=shade==="rose",jade=shade==="jade";
  const [sky,glow,far,mid,near,sea1,sea2,sea3,wave,sun,ink,wall,shadeWall,roof,under,
    turf,sage,fern,pine,deep,stone,rock,reef,sand] = (rose?
      "f1b5b1 fff2b7 e9bbbc cd9ea1 aa8a9c f7c6a1 d89192 99879f 825f80 fff4bf 664552 fff2d2 dbbac2 b64b42 7d3743 e5b96c b98c62 8e6f5a 605465 45394b f0b18d b07475 775061 ffdb9e":
      jade?
      "b5d8c4 fff0c3 c2dacc 98bfaf 669f94 c0dfc7 6cb8a7 328b84 226f72 fff6bd 214f4b fff9dc bed6c9 c96443 833f30 b9c766 83a654 54894d 30655a 19464a dabe8f 999578 5a726d f5d596":
      "a5d5eb fff0ce c2d7de 91bcd1 619bbb b1dbe2 69b6d5 3889b4 246e9e fff5c9 294e62 fff9e7 bcd4da ce5940 893e38 c5ce72 88aa5f 568953 2f6a5d 1c4654 e6bf97 a48170 60676c f9dfa6"
  ).split(" ").map(v=>"#"+v);
  const white="#fffdf1";
  function path(d,fill,stroke=null,w=1,alpha=1){
    const p=new Path2D(d);
    c.globalAlpha=alpha;
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke(p)}
  }
  const line=(d,col,w=1,alpha=1)=>path(d,null,col,w,alpha);
  function oval(x,y,a,b,col,alpha=1,angle=0){
    c.beginPath();c.ellipse(x,y,a,b,angle,0,Math.PI*2);
    c.globalAlpha=alpha;c.fillStyle=col;c.fill();
  }
  function bar(x,y,w,h,col,alpha=1){
    c.globalAlpha=alpha;c.fillStyle=col;c.fillRect(x,y,w,h);
  }
  function wash(y1,y2,...colors){
    const g=c.createLinearGradient(0,y1,0,y2);
    colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));
    return g;
  }
  function local(x,y,size,paint,angle=0){
    c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size);paint();c.restore();
  }
  // 柔和的天光从纸色里透出来，山后留一片暖色的薄雾。
  bar(0,17,1600,132,wash(17,149,"#fffaf000",sky+"49",sky+"b9",glow));
  c.save();c.translate(752,146);c.scale(1,.37);
  const light=c.createRadialGradient(0,0,0,0,0,318);
  light.addColorStop(0,glow);light.addColorStop(.29,glow+"9b");light.addColorStop(1,glow+"00");
  bar(-320,-319,640,322,light);c.restore();
  if(rose)oval(755,114,31,31,"#fff7d7",.86);
  function cloud(){
    path("M0 0Q29 -6 54 -7Q64 -20 78 -16C80 -25 94 -29 102 -25Q111 -30 124 -23Q137 -37 155 -31Q178 -47 199 -30Q213 -29 219 -17Q233 -18 237 -12Q265 -15 275 -7L330 -3C247 1 140 -3 108 1Z",white,null,1,.82);
    path("M78 -3Q104 -9 135 -9Q152 -19 177 -10Q187 -17 200 -12L213 -6L270 -3Z",sky,null,1,.23);
    line("M54 6Q103 4 136 6M230 3L296 4M43 6L35 6",white,2,.78);
  }
  local(10,87,1.2,cloud);local(534,111,.41,cloud);local(880,93,.83,cloud);local(1428,71,.98,cloud);
  path("M-1 81Q31 78 77 96L133 99L199 111L278 103L310 90L365 99L401 88L456 106L489 102L527 113L568 117L606 130L676 142L682 151H-1Z",far);
  path("M-1 95Q44 85 79 92L177 114L225 105L285 118L323 111L428 133L485 131L557 144V150H-1Z",mid);
  path("M-1 111L38 106L76 113L105 112L146 124L183 130L224 129L250 135L299 137L323 145H-1Z",near);
  path("M813 148L851 141L881 140L912 134L928 136L956 128L992 129L1049 110L1080 115L1124 100L1178 108L1250 81L1322 95L1438 85L1538 64L1601 72V152Z",far);
  path("M928 148L980 138L1010 138L1080 124L1142 128L1197 110L1234 105L1280 118L1358 118L1436 102L1510 112L1580 90L1601 95V153Z",mid);
  path("M1034 148Q1080 135 1113 139L1153 132L1180 135L1250 125L1288 129L1338 117L1389 121L1432 111L1552 120L1600 95V151Z",near);
  // 海平线、帆船和散开的反光。
  bar(0,146,1600,109,wash(146,255,sea1,sea2,sea3));
  const glint=c.createLinearGradient(300,0,1170,0);
  glint.addColorStop(0,glow+"00");glint.addColorStop(.5,glow+"88");glint.addColorStop(1,glow+"00");
  bar(300,146,870,109,glint);
  bar(0,145,1350,1.8,white,.85);
  for(let i=0;i<(pixel?83:170);i++){
    const v=rand(),y=147+v*v*109,x=rand()*1240,w=3+rand()*(v*62+6);
    const col=i%3?white:wave;
    oval(x,y,w,.35+v*.83,col,i%3?.25+rand()*.47:.17+rand()*.25);
  }
  for(let i=0;i<53;i++){
    const v=rand(),x=752+(rand()-.5)*(100+v*300),y=147+v*v*109;
    oval(x,y,rand()*17+3,.55+v,rand()>.56?sun:white,.47+rand()*.52);
  }
  function boat(){
    oval(2,2,58,3.3,wave,.56);
    line("M-59 4Q-44 1 -33 2L2 5M10 6L47 4L59 6M73 6L88 6",white,2);
    line("M-14 11L15 9M-24 17L-2 15L14 17M-13 21L3 23",white,2,.7);
    path("M-52 -12L46 -15L37 -4L28 0H-30L-43 -4Z",ink);
    path("M-45 -7L32 -7L22 -2H-35Z",roof);
    line("M-52 -12L46 -15",white,3);
    bar(-7,-103,2.5,91,ink);
    path("M-7 -104L-34 -98L-7 -94Z",roof);
    path("M-9 -92L-10 -20L-48 -18Q-20 -48 -9 -92Z",white);
    path("M-1 -93Q35 -69 38 -23L-1 -19Z",white);
    path("M-1 -90Q19 -66 13 -21L-1 -19Z",shadeWall);
    line("M-1 -32L35 -34M-37 -31L-10 -33",roof,3.5);
    line("M-48 -18L-9 -92M-2 -94Q39 -61 38 -22",ink,1.3,.68);
  }
  local(426,205,.842,boat);local(896,166,.313,boat);
  function gull(){line("M-17 -5Q-6 -6 0 3Q3 -6 16 -9",ink,2.65,.93)}
  local(237,51,.9,gull,.1);local(298,30,1.13,gull,-.08);local(335,65,.62,gull,-.16);
  local(994,64,.7,gull,.24);local(1052,49,.52,gull,-.13);
  // 岬角。用高低不同的色面区分岩层和草坡。
  oval(1270,199,325,10,wave,.46);oval(1246,211,233,5,wave,.32);
  path("M943 200L954 191L978 190L994 181L1033 180L1059 169L1110 166L1159 149L1230 146L1287 136L1338 133L1382 141L1450 135L1601 119V255H1362L1334 237L1315 231L1295 219L1224 207L1188 200L1149 198L1118 193L1078 196L1028 191L988 202Z",rock);
  path("M941 201L962 196L971 191L989 191L1032 184L1088 174L1147 160L1104 181L1118 192L1086 198L1030 192L1016 198L992 202Z",reef);
  path("M1138 195L1160 161L1191 158L1171 172L1178 187L1156 195ZM1186 202L1203 181L1215 188L1216 200L1249 211Z",reef);
  path("M1042 184L1057 171L1102 168L1094 174L1067 178L1060 189ZM1120 181L1149 162L1166 163L1138 176L1132 191ZM1220 191L1226 178L1241 171L1255 185L1243 200Z",stone);
  line("M1007 191L991 200M1087 184L1076 192M1186 175L1185 187M1195 157L1173 159",stone,2.5);
  line("M914 201L964 200L1018 203L1046 201M1056 200L1098 197L1123 196L1197 204L1221 213L1249 213M977 206L1007 207M1033 213L1099 211M1144 207L1172 209M1270 215L1305 226",white,2.2,.86);
  path("M1015 182Q1074 163 1104 163Q1150 140 1202 146L1288 128Q1369 119 1418 140L1506 129L1600 107V255H1350L1265 213L1204 178L1136 160L1102 173Z",sage);
  path("M1088 166Q1132 146 1213 144Q1336 111 1423 134L1538 120L1601 128V255H1510Q1386 202 1299 191L1181 153L1133 156Z",turf);
  function tree(){
    path("M-3 0L-1 -64L3 -64L4 0Z",deep);
    path("M-32 -20C-31 -27 -26 -33 -21 -33Q-24 -42 -17 -44Q-19 -52 -10 -57Q-15 -65 -6 -69Q-3 -78 5 -76Q13 -76 13 -69Q20 -68 18 -57Q26 -56 26 -48Q34 -42 32 -34Q42 -30 36 -22C31 -13 21 -16 16 -18C11 -9 -7 -11 -13 -18Q-24 -11 -32 -20Z",pine);
    path("M-33 -24Q-35 -34 -21 -36C-27 -43 -19 -46 -15 -46Q-20 -58 -7 -59Q-10 -74 4 -77L10 -74L7 -65L10 -59L3 -57L8 -49Q-3 -48 -1 -42Q-10 -42 -9 -35Q-20 -28 -33 -24Z",fern);
    path("M-22 -21Q-8 -28 3 -27L9 -34L18 -30L25 -32Q25 -23 36 -25Q36 -14 17 -19Q8 -9 -8 -16Z",deep);
  }
  local(1536,151,1.09,tree,.07);local(1588,142,1.37,tree,-.11);local(1497,145,.78,tree);
  local(1390,146,.56,tree,.12);local(1367,144,.42,tree);
  // 灯塔和灯室，红瓦檐在阳面留一丝细光。
  function lighthouse(){
    oval(5,1,46,4.5,pine,.37);
    path("M-22 -4L-18 -73L-15 -89H14L21 -3Q4 7 -22 -4Z",wall,ink,1.2);
    path("M6 -88H14L21 -3Q13 1 4 1Z",shadeWall);
    path("M-22 -10Q0 -5 21 -11L24 -3Q3 6 -24 -3Z",ink);
    path("M-19 -70Q-5 -67 17 -71L18 -54Q1 -50 -20 -54Z",roof);
    path("M5 -68L17 -71L18 -54L5 -52Z",under);
    path("M-15 -10V-27Q-9 -34 -4 -27V-9Z",ink);
    bar(-12,-25,4.5,6,sand);
    for(const y of [-75,-44]) {bar(-6,y,5.5,10,ink);bar(-5,y+1,3,3,sand)}
    path("M-24 -88H23L17 -82H-19Z",ink);
    path("M-16 -90V-111L12 -113L16 -89Z",ink);
    bar(-13,-106,9,14,"#ffd273");bar(-1,-106,8,14,"#ffeda0");bar(10,-106,3,14,sand);
    line("M-24 -96L-24 -87M-18 -96V-87M-10 -96V-87M0 -96V-87M10 -96V-87M18 -96V-87M24 -96V-87M-24 -96Q0 -94 24 -96",ink,1.6);
    line("M0 -124V-134",ink,2);
    oval(0,-135,2.3,2.3,roof);
    path("M-22 -111Q-20 -115 -15 -116Q-10 -127 0 -128Q10 -127 16 -116L22 -111Z",roof,under,1.1);
    path("M0 -127Q5 -124 6 -115L17 -114Q10 -126 0 -127Z",under);
    line("M-15 -116Q-11 -123 -6 -123",sand,1.6);
    bar(-22,-112,44,3,ink);
  }
  local(1310,136,.937,lighthouse);
  function cottage(){
    path("M-49 -7V-38L-23 -59H25L52 -36V-3Z",shadeWall,ink,1.1);
    path("M-49 -6V-38L-24 -58L1 -38V-4Z",wall);
    path("M-26 -59L31 -62L56 -37L0 -35Z",roof);
    path("M16 -53V-69L26 -69V-47Z",wall);bar(15,-70,13,4,under);
    line("M-54 -37L-25 -61L2 -36L54 -38",under,4);
    bar(-33,-27,13,23,ink);bar(-30,-24,7,8,sand);
    bar(-29,-44,7,8,shadeWall);
    for(const x of [7,29]){
      bar(x,-27,11,13,ink);bar(x+2,-25,3,9,sand);bar(x+7,-25,2,9,sand);
    }
  }
  local(1457,152,.797,cottage,.018);
  path("M1261 140C1346 136 1415 156 1488 148Q1553 122 1601 131V242Q1430 172 1251 144Z",sage);
  path("M1343 154Q1424 162 1455 154Q1544 134 1600 145V255H1522Q1455 193 1343 154Z",fern);
  path("M1297 135Q1261 142 1317 149C1408 160 1497 167 1442 177Q1393 182 1332 194L1382 203Q1431 186 1492 178Q1560 162 1343 147Q1268 140 1297 135Z",sand);
  path("M1171 162C1282 144 1357 206 1470 197L1600 192V255H1262Q1238 237 1213 233L1178 213L1160 199L1189 184Z",fern);
  path("M1157 207L1194 174L1230 177L1265 201L1355 220L1433 255H1253Q1214 244 1181 225Z",rock);
  path("M1160 207L1194 174L1207 177L1193 201L1221 218L1217 189L1232 187L1249 228L1271 222L1288 255H1252Z",reef);
  path("M1198 174L1239 171L1233 183L1221 202L1225 182L1200 183ZM1258 199L1294 206L1267 213Z",stone);
  path("M1137 165C1241 145 1313 185 1376 189C1462 193 1516 147 1601 163V255H1349L1299 218Q1265 193 1232 178Z",turf);
  path("M1298 209Q1390 218 1477 187L1601 159V255H1402Z",sage);
  path("M1413 183Q1375 190 1382 199Q1397 216 1598 249L1533 255Q1298 205 1377 187Z",sand);
  // 白栏杆和斜坡上的小路。
  for(let i=0;i<=8;i++){
    const x=1166+i*20,y=158+i*i*.19;
    line("M"+x+" "+(y-13)+"v14",pine,4);
    line("M"+(x-1)+" "+(y-13)+"v12",white,2.8);
  }
  line("M1166 148Q1258 149 1327 161M1166 154Q1258 155 1327 167",white,2);
  if(!pixel){
    // 海风把草尖压向同一个方向。
    for(const [x,y] of [[1254,169],[1332,183],[1398,163],[1530,179],[1433,239]]){
      for(let i=0;i<15;i++){
        const dx=rand()*47,dy=rand()*10;
        oval(x+dx,y+dy,1.1+rand()*3,.88,i%3?fern:white,.7,rand()*.72-.17);
      }
    }
    line("M1156 208L1192 228L1203 229M1160 213L1177 222M1206 234L1217 236",white,2,.81);
  }
  function bush(x,y,r){
    oval(x,y,r,r*.7,deep);
    for(let i=0;i<6;i++){
      const v=i*.51;
      oval(x-r*Math.cos(v),y-.61*r*Math.sin(v),r*(.22+rand()*.41),r*(.24+rand()*.32),i>3?deep:pine);
    }
    for(let i=0;i<(pixel?2:8);i++){
      const x1=x+r*(rand()-.7)*1.8;
      oval(x1,y-r*(.36+rand()*.62),r*.22,r*.105,i%3?fern:sage,1,rand()-.5);
    }
  }
  for(let n=0;n<8;n++)bush(1472+rand()*154,144+rand()*19,5+rand()*13);
  for(let n=0;n<9;n++)bush(1486+rand()*141,231+rand()*35,16+rand()*27);
  path("M0 168Q62 184 108 215L219 240L296 255H0Z",pine);
  for(let i=0;i<12;i++)bush(i*20,193+i*6.9,17+rand()*19);
  function daisy(){
    line("M0 2Q6 21 3 38",sage,2.4);
    oval(2+(rand()>.5?5:-4),19+rand()*9,8,2.2,turf,.9,-.75);
    if(!pixel)for(let n=0;n<7;n++){
      const a=n*.8976;
      oval(Math.cos(a)*4.4,Math.sin(a)*4.4,4.6,2.3,white,.98,a);
    }else oval(0,0,8,7,white);
    oval(0,0,3.6,3.6,"#efaa47");
  }
  for(const [x,y,s] of [[12,174,.85],[43,207,1.3],[66,187,.82],[84,217,1.1],[132,238,.86],[167,225,.68],[198,246,.82],[1470,229,.9],[1519,212,.8],[1536,238,1.35],[1578,191,1.05]]){
    local(x,y,s,daisy,rand()*.86-.3);
  }
  c.restore();
}

// All dimensions on the printing plate are in units of a 1600px-wide card.
const postInk={
  sea:{ink:"#214967",mid:"#497d99",pale:"#dfedf2",dark:"#1c4d6a",tape:"#96b5c4"},
  rose:{ink:"#833f39",mid:"#ba6156",pale:"#f9e0d4",dark:"#8c3936",tape:"#d2998d"},
  jade:{ink:"#215a50",mid:"#488c7a",pale:"#deeee1",dark:"#225f53",tape:"#84b7a1"}
};
const postArt=$("#postArt"), postMark=$("#postMark"), postPaper=$(".letter-paper");
const postProof=$("#postProof"), postImage=$("#proofImage");
let postImageURL="",postIcon=null,postToken=0,postFibre=null;
function postNoise(c,w,h,opacity=.048){
  if(!postFibre){
    postFibre=document.createElement("canvas");postFibre.width=postFibre.height=226;
    const ctx=postFibre.getContext("2d"),img=ctx.createImageData(226,226);
    let seed=67404;
    for(let i=0;i<img.data.length;i+=4){
      seed=Math.imul(seed,1664525)+1013904223|0;
      const a=(seed>>>22)&255;
      img.data[i]=a;img.data[i+1]=a*.93;img.data[i+2]=a*.8;img.data[i+3]=255;
    }
    ctx.putImageData(img,0,0);
  }
  c.save();c.globalAlpha=opacity;c.fillStyle=c.createPattern(postFibre,"repeat");c.fillRect(0,0,w,h);c.restore();
}
function postImprint(c,shade,pixel,icon){
  const {ink,mid,pale}=postInk[shade];
  c.clearRect(0,0,500,300);
  c.save();
  c.translate(333,146);c.rotate(pixel?0:.075);
  const slot=new Path2D();
  slot.rect(-90,-101,180,202);
  for(let i=-80;i<=80;i+=20)for(const y of [-101,101]){slot.moveTo(i+5.2,y);slot.arc(i,y,5.2,0,2*Math.PI)}
  for(let i=-90;i<=90;i+=20)for(const x of [-90,90]){slot.moveTo(x+5.2,i);slot.arc(x,i,5.2,0,2*Math.PI)}
  c.save();c.clip(new Path2D("M-90-101H90V101H-90Z"));
  c.fillStyle=mid;c.fill(slot,"evenodd");c.restore();
  c.fillStyle="#fff9e8";c.fillRect(-78,-89,156,178);
  c.fillStyle=pale;c.fillRect(-73,-84,146,168);
  c.fillStyle=mid;
  c.fillRect(-73,54,146,30);
  // No caption, price, SKU or product title is included on the printed stamp.
  c.strokeStyle="#ffffeb";c.lineWidth=2;
  for(const n of [-1,1]){
    c.beginPath();c.moveTo(n*15,69);c.lineTo(n*61,69);c.stroke();
  }
  c.fillStyle="#fffbeb";c.beginPath();c.moveTo(0,60);c.lineTo(6,69);c.lineTo(0,78);c.lineTo(-6,69);c.fill();
  c.imageSmoothingEnabled=!pixel;
  if(icon && icon.naturalWidth)c.drawImage(icon,-62,-76,124,124);
  c.restore();
  c.save();c.translate(174,164);c.rotate(-.19);c.globalAlpha=.74;
  c.strokeStyle=ink;c.fillStyle=ink;c.lineWidth=2.6;
  for(const rad of [79,70]){
    c.beginPath();c.arc(0,0,rad,0,2*Math.PI);c.stroke();
  }
  c.beginPath();c.moveTo(-58,-20);c.lineTo(58,-20);c.moveTo(-58,20);c.lineTo(58,20);c.stroke();
  c.font="bold 22px Georgia,serif";c.textAlign="center";c.textBaseline="middle";
  const date=$("#letterCurrentDate").textContent.match(/\d+/g)||[];
  c.fillText(date.map((n,i)=>i?n.padStart(2,"0"):n.slice(-2)).join(" · "),0,2,116);
  c.font='bold 21px "Microsoft YaHei",sans-serif';
  Array.from("海边来信").forEach((ch,i)=>{
    c.save();c.rotate((i-1.5)*.5);c.fillText(ch,0,-49);c.restore()
  });
  for(let k=0;k<2;k++){
    const y=37+k*10;
    c.beginPath();c.moveTo(-34,y);c.bezierCurveTo(-20,y-10,-10,y+10,1,y);c.bezierCurveTo(15,y-10,21,y+8,34,y);c.stroke();
  }
  for(const y of [-12,1,14]){
    c.beginPath();c.moveTo(81,y);
    c.bezierCurveTo(116,y+16,130,y-19,158,y-3);c.bezierCurveTo(184,y+12,193,y-11,217,y-3);c.stroke();
  }
  c.restore();
}
function postStationery(){
  const shade=ribbonShade||"sea",pixel=skin()==="pixel";
  const art=postArt, h=255;
  art.width=1600;art.height=h;
  const c=art.getContext("2d");
  if(pixel){
    const m=document.createElement("canvas");m.width=320;m.height=51;
    const low=m.getContext("2d");low.scale(.2,.2);postCoast(low,shade,true);
    c.imageSmoothingEnabled=false;c.drawImage(m,0,0,1600,h);
  }else postCoast(c,shade,false);
  postImprint(postMark.getContext("2d"),shade,pixel,postIcon);
}
function preparePost(gift){
  const token=++postToken;
  postIcon=null;postStationery();
  const icon=new Image();
  let svg=giftIcon(gift||{},skin(),true);
  svg=svg.replace(/<svg\b([^>]*)>/,(_,attrs)=>'<svg '+attrs.replace(/\b(?:width|height)="[^"]*"/g,"")+' width="320" height="320">');
  icon.onload=()=>{
    if(token!==postToken)return;
    postIcon=icon;
    postImprint(postMark.getContext("2d"),ribbonShade,skin()==="pixel",icon);
    if(letterDialog.open && !packFrame && letterDialog.classList.contains("unboxing"))seekPack(packTime);
  };
  icon.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
  return icon;
}
// Reuse the exact DOM line breaks, including newlines, mixed CJK text and right-aligned signatures.
function printPostText(c,el,box,k){
  const style=getComputedStyle(el);
  const size=parseFloat(style.fontSize)*k;
  c.save();c.fillStyle=style.color;
  c.font=style.fontWeight+" "+size+"px "+style.fontFamily;
  c.textAlign="left";c.textBaseline="middle";
  const nodes=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),r=document.createRange();
  const seg=typeof Intl.Segmenter==="function"?new Intl.Segmenter("zh",{granularity:"grapheme"}):null;
  let row="",left=0,at=0,top=0;
  const flush=()=>{if(row)c.fillText(row,(left-box.left)*k,(at-box.top)*k+size*.025);row=""};
  for(let node=nodes.nextNode();node;node=nodes.nextNode()){
    const s=node.data;let offset=0;
    for(const v of seg?seg.segment(s):s){
      const ch=seg?v.segment:v;
      r.setStart(node,offset);offset+=ch.length;r.setEnd(node,offset);
      if(ch==="\n"){flush();continue}
      const rect=r.getBoundingClientRect();if(!rect.width)continue;
      if(row && Math.abs(rect.top-top)>parseFloat(style.lineHeight)*.48)flush();
      if(!row){left=rect.left;top=rect.top;at=rect.top+rect.height/2}
      row+=ch;
    }
    flush();
  }
  c.restore();
}
async function postcardPng(){
  const draft=letterCardState;
  draft.exported=true;
  draft.protect=(draft.protect||0)+1;
  if(document.fonts)await document.fonts.ready;
  if(!postIcon && postLoading)await postLoading.decode();
  if(!letterDialog.open || draft!==letterCardState)throw new Error("closed");
  const box=postPaper.getBoundingClientRect();
  const k=1600/box.width,h=Math.round(box.height*k);
  if(h>8192 || !Number.isFinite(h))throw new Error("too long");
  const paper=document.createElement("canvas");paper.width=1600;paper.height=h;
  const c=paper.getContext("2d");
  c.fillStyle="#fffaf0";c.fillRect(0,0,1600,h);
  c.imageSmoothingEnabled=skin()!=="pixel";
  c.drawImage(postArt,0,h-255,1600,255);
  c.drawImage(postMark,1100,0,500,300);
  postNoise(c,1600,h,.039);
  for(const el of [letterRecipient,letterMessage,letterSignature,$("#letterCurrentDate")])printPostText(c,el,box,k);
  return new Promise((resolve,reject)=>paper.toBlob(b=>b?resolve(b):reject(new Error("encode")),"image/png"));
}
let postLoading=null, exportGeneration=0;
function invalidateExport(){
  ++exportGeneration;
  $("#previewPost").disabled=false;
  $("#savePostcard").disabled=false;
}
letterDialog.addEventListener("input",invalidateExport,true);
letterDialog.addEventListener("click",e=>{
  if(e.target.closest("button"))invalidateExport();
},true);
$("#previewPost").onclick=async e=>{
  if(!letterMessage.innerText.trim()){renderLetterFeedback("先写下要送出的祝福吧。");letterMessage.focus();return}
  const request=exportGeneration;
  const btn=e.currentTarget;btn.disabled=true;
  try{
    const blob=await postcardPng();
    if(!letterDialog.open||request!==exportGeneration)return;
    if(postImageURL)URL.revokeObjectURL(postImageURL);
    postImageURL=URL.createObjectURL(blob);
    postImage.src=postImageURL;$("#printPost").href=postImageURL;
    postProof.showModal();postProof.scrollTop=0;
  }catch(err){if(request===exportGeneration&&letterDialog.open)renderLetterFeedback(err.message==="too long"?"贺卡太长了，精简后可以再试。":"请稍后再试。")}
  finally{if(request===exportGeneration)btn.disabled=false}
};
$("#backPost").onclick=()=>postProof.close();
postProof.addEventListener("click",e=>{if(e.target===postProof)postProof.close()});
postProof.addEventListener("close",()=>{
  if(postProof.open)return;
  postImage.removeAttribute("src");$("#printPost").removeAttribute("href");
  if(postImageURL)URL.revokeObjectURL(postImageURL);
  postImageURL="";
});
function postSwitchStyle(){
  if(reduceMotion.matches || !letterDialog.open)return;
  playFeedback(letterMessage,[{transform:"translateY(4px)",opacity:.2},{transform:"translateY(0)",opacity:1}],230,{easing:"ease-out"});
}
function postBeat(){
  if(!reduceMotion.matches)playFeedback(postMark,[{transform:"scale(1.35) rotate(6deg)",opacity:0},{transform:"scale(.96) rotate(-1deg)",opacity:1,offset:.62},{transform:"none",opacity:1}],355,{easing:"ease-out"});
}

// The media timeline is the master clock for the gift, caption and card.
const filmLength=5000;
const stage=$("#wrapStage"),filmCanvas=$("#packCanvas"),cardPanel=$(".letter-modal-wrap");
const reduceMotion=matchMedia("(prefers-reduced-motion: reduce)"),narrowWrap=matchMedia("(max-width:860px)");
const silkButtons=[...stage.querySelectorAll("[data-silk]")];
const silkName=$("#silkName"),shot=stage.querySelector(".film");
const scrub=$("#packTime"),playControl=$("#playPack"),skipControl=$("#skipPack"),wrapCaption=$("#wrapTitle");
let packFrame=0,packTime=0,letterGift=null,ribbonShade="";
let packVideo=null,packKey="",packRun=0,packChanged=0,packLast=-1,packBlocked=false;
const putCaption=(el,word)=>{if(el.textContent!==word)el.textContent=word};
const easePack=(t,a,b)=>{const k=Math.max(0,Math.min(1,(t-a)/(b-a)));return k*k*(3-2*k)};
function stopPack(){
  ++packRun;
  cancelAnimationFrame(packFrame);packFrame=0;
  packVideo?.pause();
}
function discardPack(){
  stopPack();
  const old=packVideo;
  packVideo=null;
  if(old){old.onended=null;old.onerror=null;old.onloadedmetadata=null;reelDrop(old)}
  packKey="";
  filmCanvas.removeAttribute("src");
}
function packPoster(done){
  if(!packKey)return;
  const poster=done?"last":"still";
  if(filmCanvas.dataset.frame!==packKey+poster){
    filmCanvas.dataset.frame=packKey+poster;
    filmCanvas.src=reelAssets[packKey][poster];
  }
  if(packVideo)packVideo.hidden=done&&!packVideo.ended;
}
function packFallback(v){
  if(!packKey||v!==packVideo||!letterDialog.open||!letterDialog.classList.contains("unboxing"))return;
  stopPack();
  packBlocked=true;
  stage.dataset.static="true";
  seekPack(filmLength);
  if(playControl===document.activeElement)skipControl.focus({preventScroll:true});
}
function mountPack(){
  packKey=skin()==="pixel"?"packPixel":"packAnime";
  packBlocked=false;
  filmCanvas.dataset.frame="";
  stage.dataset.static=String(reduceMotion.matches);
  scrub.max=filmLength;
  packPoster(reduceMotion.matches);
  if(!reduceMotion.matches){
    const preview=new Image();
    preview.src=reelAssets[packKey].last;
    preview.decode().catch(()=>{});
  }
}
function startProjection(){
  if(packVideo||!packKey||reduceMotion.matches||packBlocked)return;
  const v=document.createElement("video");
  packVideo=v;
  v.className="wrap-movie";
  v.dataset.clip=packKey;
  v.tabIndex=-1;
  v.setAttribute("aria-hidden","true");
  v.disablePictureInPicture=true;
  v.setAttribute("muted","");
  v.defaultMuted=true;v.muted=true;v.playsInline=true;
  v.preload="auto";v.poster=reelAssets[packKey].still;
  v.onended=()=>{if(v===packVideo&&v.ended&&packFrame)completePack()};
  v.onerror=()=>packFallback(v);
  v.onloadedmetadata=()=>{if(v===packVideo&&!v.ended)positionPack(packTime)};
  shot.append(v);
  try{v.src=reelSource(packKey)}catch{queueMicrotask(()=>packFallback(v))}
}
function positionPack(time){
  const v=packVideo;
  if(!v||!Number.isFinite(v.duration)||v.duration<=0||time>=filmLength)return;
  const desired=v.duration*time/filmLength;
  if(Math.abs(v.currentTime-desired)>.006||v.ended)v.currentTime=desired;
}
function completePack(){
  if(!letterDialog.open||!letterDialog.classList.contains("unboxing"))return stopPack();
  if(!currentLetterGift())return retirePackedGift();
  seekPack(filmLength);
  stopPack();
}
function showSilk(value){
  ribbonShade=value;
  const n={sea:"海蓝",rose:"朱红",jade:"松绿"}[value];
  silkName.textContent="贺卡配色";
  silkName.setAttribute("aria-label","贺卡已选"+n);
  for(const button of silkButtons)button.setAttribute("aria-pressed",String(button.dataset.silk===value));
  letterDialog.dataset.ink=value;
  const p=postInk[value];
  for(const [name,key] of [["--post-ink","ink"],["--post-mid","mid"],["--post-pale","pale"],["--post-deep","dark"]])
    letterDialog.style.setProperty(name,p[key]);
  postStationery();
}
for(const b of silkButtons)b.addEventListener("click",()=>{
  const next=b.dataset.silk;
  if(ribbonShade===next)return;
  letterCardState.ribbonShade=next;
  showSilk(next);
  if(!reduceMotion.matches){
    playFeedback(b.querySelector("i"),[{transform:"translateY(-2px)"},{transform:"none"}],220);
    if(packTime===filmLength)postBeat();
  }
});
function resetPackMotion(){
  for(const node of [shot,cardPanel,postMark,letterMessage,...silkButtons.map(b=>b.querySelector("i"))]){
    if(node)for(const a of node.getAnimations())a.cancel();
  }
}
let justSkipped=-Infinity;
function seekPack(ms){
  if(packTime>=filmLength && ms<filmLength)resetPackMotion();
  const last=packTime;
  packTime=Math.max(0,Math.min(filmLength,ms));
  const time=packTime,done=time>=filmLength,px=packKey==="packPixel";
  const reveal=easePack(time,4140,4930);
  const label=time<(px?1410:1590)?"放入小包裹":time<(px?2160:2320)?"合上盒盖":
    time<(px?2850:2890)?"绕上缎带":time<3610?"系好蝴蝶结":time<4140?"礼盒包好了":!done?"附上贺卡":"礼物打包好了";
  putCaption(wrapCaption,label);
  packPoster(done);
  if(!done&&!packFrame)positionPack(time);

  const out=(1-reveal).toFixed(4);
  if(letterDialog.style.getPropertyValue("--out")!==out || time>=filmLength-390){
    letterDialog.style.setProperty("--out",out);
    cardPanel.style.opacity=String(easePack(reveal,0,.48));
    letterDialog.style.setProperty("--written",easePack(time,filmLength-360,filmLength-90).toFixed(4));
    postMark.style.opacity=String(easePack(time,filmLength-246,filmLength-114));
    const stamp=1-easePack(time,filmLength-225,filmLength-20);
    postMark.style.transform=stamp===0?"none":"scale("+(1+.22*stamp-.051*Math.sin((1-stamp)*Math.PI))+") rotate("+(stamp*4)+"deg)";
  }
  if(cardPanel.inert===done){
    cardPanel.inert=!done;
    if(!done && cardPanel.contains(document.activeElement))playControl.focus({preventScroll:true});
  }
  const percent=(time/filmLength*100).toFixed(2)+"%";
  scrub.value=String(time);
  const spokenProgress=String(Math.round(time/filmLength*100))+"%";
  if(scrub.getAttribute("aria-valuetext")!==spokenProgress){
    scrub.setAttribute("aria-valuetext",spokenProgress);
  }
  scrub.style.setProperty("--progress",percent);
  putCaption(playControl,done?"重播":packFrame?"暂停":"继续");
  playControl.toggleAttribute("data-playing",!!packFrame&&!done);
  putCaption(skipControl,done?"完成":"跳过");
  if(done!==letterDialog.classList.contains("wrapped")){
    const land=done&&narrowWrap.matches&&!reduceMotion.matches&&letterDialog.open&&!!packFrame;
    const film=filmCanvas.parentElement;
    const before=land&&film.getBoundingClientRect();
    letterDialog.classList.toggle("wrapped",done);
    if(land){
      const after=film.getBoundingClientRect();
      if(after.width>0&&before.width>0){
        // Both elements belong to the modal. Animate the measured geometry, not a guessed breakpoint.
        film.animate([
        {transformOrigin:"0 0",transform:"translate("+(before.x-after.x)+"px,"+(before.y-after.y)+"px) scale("+before.width/after.width+")"},
        {transformOrigin:"0 0",transform:"none"}
      ],{duration:310,easing:"cubic-bezier(.2,.7,.25,1)"});
        cardPanel.animate([{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],
          {duration:254,delay:58,fill:"backwards",easing:"cubic-bezier(.2,.61,.28,1)"});
      }
      postBeat();
    }
    if(done && !reduceMotion.matches && !land && ms===filmLength && !packFrame && last<filmLength-300){
      cardPanel.animate([{opacity:.4,transform:"translate(-16px,6px)"},{opacity:1,transform:"none"}],{duration:295,easing:"ease-out"});
    }
  }
}
function currentLetterGift(){
  if(letterDraftStamp!==state.resultStamp)return null;
  const id=letterCardState?.candidate?.product_id;
  return state.result?.candidates.find(g=>g.product_id===id && isCurrentOption(g));
}
// Keep the user's card in its editor. A withdrawn item can never reach the last frame.
function retirePackedGift(){
  if(letterDialog.classList.contains("unboxing")){
    const wasOnPack=stage.contains(document.activeElement);
    discardPack();resetPackMotion();
    letterDialog.classList.remove("unboxing","wrapped");
    letterDialog.style.removeProperty("--written");
    letterDialog.style.removeProperty("--out");
    cardPanel.inert=false;cardPanel.style.opacity="";
    postMark.style.opacity="";postMark.style.transform="";
    packTime=0;
    if(wasOnPack&&!postProof.open)letterMessage.focus({preventScroll:true});
  }
  studioReady();renderLetterFeedback();
  choiceBook.sync();
}
function tickPack(now){
  if(!letterDialog.open||!letterDialog.classList.contains("unboxing"))return stopPack();
  if(!currentLetterGift())return retirePackedGift();
  const v=packVideo;
  if(!v||v.ended)return completePack();
  const pos=Number.isFinite(v.duration)&&v.duration>0?v.currentTime/v.duration*filmLength:packTime;
  if(!v.seeking&&Math.abs(pos-packLast)>.01){
    packChanged=now;packLast=pos;
    seekPack(Math.min(filmLength-1,pos));
  }else if(now-packChanged>3000)return packFallback(v);
  packFrame=requestAnimationFrame(tickPack);
}
function playPack(from){
  stopPack();
  resetPackMotion();
  if(reduceMotion.matches||packBlocked){seekPack(filmLength);return}
  startProjection();
  const v=packVideo,run=packRun;
  if(!v){seekPack(filmLength);return}
  packChanged=performance.now();packLast=-1;
  packFrame=requestAnimationFrame(tickPack);
  positionPack(from);seekPack(from);
  v.play().catch(()=>{if(run===packRun&&v===packVideo)packFallback(v)});
}

function setupLetter(candidate,pack,fromEditor=false){
  invalidateExport();
  resetPackMotion();
  justSkipped=-Infinity;
  letterGift=candidate;discardPack();postIcon=null;
  packTime=0;
  letterDialog.style.removeProperty("--written");
  letterDialog.classList.toggle("unboxing",pack);
  letterDialog.classList.remove("wrapped");
  cardPanel.inert=false;cardPanel.style.opacity="";
  postMark.style.opacity="";postMark.style.transform="";
  letterDialog.style.removeProperty("--out");
  const item=candidate?.title||candidate?.display_title||letterCardState.cleanTitle||"随礼贺卡";
  $("#wrapItem").textContent=item;
  $("#wrapItem").title=item;
  const compactItem=candidate?(window.terraceName?.(candidate)||giftPassport(candidate,candidate.category||"礼物","").title):item;
  $("#wrapItem").dataset.caption=compactItem;
  $("#wrapItem").classList.toggle("tidy-title",compactItem!==item);
  $("#letterItemBadge").title=item;
  const wrapNote=$("#wrapCheckNote");
  if(wrapNote){
    const isDiyGift=candidate?.gift_type==="diy";
    const srcHref=!isDiyGift?safeUrl(candidate?.source_url):"";
    if(!candidate){wrapNote.hidden=true;wrapNote.textContent="";}
    else if(isDiyGift){wrapNote.textContent="打包的是随礼贺卡；手作前请先核对材料清单与工具。";wrapNote.hidden=false;}
    else if(srcHref){
      const isListing=candidate?.url_type==="listing";
      wrapNote.innerHTML=isListing
        ?'这边只帮你包好贺卡，点开是 <a target="_blank" rel="noopener noreferrer">同类分类页 ↗</a>，买前记得搜一下具体型号。'
        :'这边只帮你包好随礼贺卡，下单前记得 <a target="_blank" rel="noopener noreferrer">点原商品页 ↗</a> 看眼最新价和库存。';
      wrapNote.querySelector("a").href=srcHref;
      wrapNote.hidden=false;
    }
    else{wrapNote.textContent="打包的是随礼贺卡；下单前请先核对原商品页现价、规格与库存。";wrapNote.hidden=false;}
  }
  showSilk(letterCardState.ribbonShade || (skin()==="pixel"?"rose":"sea"));
  postLoading=preparePost(candidate);
  if(pack){
    if(skin()==="atelier")for(const f of $$(".parcel-flight"))f.remove();
    mountPack();
    if(reduceMotion.matches)seekPack(filmLength);else playPack(0);
  }
  if(!letterDialog.open)letterDialog.showModal();
  choiceBook.start(pack,fromEditor);
  reelSyncAll();
  if(pack)(reduceMotion.matches?skipControl:playControl).focus({preventScroll:true});
  else postBeat();
}
letterDialog.addEventListener("close",()=>{
  if(letterDialog.open)return;
  ++postToken;
  invalidateExport();
  discardPack();resetPackMotion();
  if(postProof.open)postProof.close();
});
reduceMotion.addEventListener("change",()=>{
  if(reduceMotion.matches){
    clearCounterEffects();
    resetPackMotion();
  }
  if(letterDialog.open && letterDialog.classList.contains("unboxing")){
    stage.dataset.static=String(reduceMotion.matches||packBlocked);
    if(reduceMotion.matches){
      const moveFocus=playControl===document.activeElement||scrub===document.activeElement;
      stopPack();seekPack(filmLength);
      if(moveFocus)skipControl.focus({preventScroll:true});
    }
  }
});


$("#confirmPack").onclick = () => {
  const type = state.activeView === "diyView" ? "diy" : "purchased";
  const candidate = lookupGift(type,state.selected[type]);
  if (candidate) openLetterDialogForGift(candidate, true);
};

$("#skipPack").onclick = () => {
  if (packTime >= filmLength) {
    // A double tap on Skip must not consume the newly displayed Done action.
    if(performance.now()-justSkipped>=360)letterDialog.close();
    return;
  }
  stopPack();
  seekPack(filmLength);
  justSkipped=performance.now();
};
$("#playPack").onclick = () => {
  if (packFrame) { stopPack(); seekPack(packTime); }
  else {
    if (packTime >= filmLength) letterDialog.scrollTop = 0;
    playPack(packTime >= filmLength ? 0 : packTime);
  }
};
$("#packTime").oninput = event => {
  if(reduceMotion.matches||packBlocked)return;
  stopPack();startProjection();seekPack(Number(event.target.value));
};
narrowWrap.addEventListener("change",()=>{
  if(!letterDialog.open||!letterDialog.classList.contains("unboxing"))return;
  resetPackMotion();
  
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && packFrame) { stopPack(); seekPack(packTime); }
});



$("#savePostcard").onclick = async event => {
  const button = event.currentTarget;
  const message = letterMessage.innerText.trim();
  if (!message) return renderLetterFeedback("先在贺卡上写几句话吧。");
  const draft = letterCardState, request=exportGeneration;
  button.disabled = true;
  try {
    const image = await postcardPng();

    if (request!==exportGeneration || !letterDialog.open || draft !== letterCardState) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(image);
    const rawGiftName = (letterCardState?.candidate?.display_title || letterCardState?.candidate?.title || "")
      .replace(/（[^）]*）|\([^)]*\)/g, "")
      .replace(/[\\/:*?"<>|\s（）()]+/g, "")
      .slice(0, 14);
    a.download = rawGiftName ? `GiftRight-贺卡-${rawGiftName}.png` : "GiftRight-随礼贺卡.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),30000);
    renderLetterFeedback("卡片存好啦，去浏览器下载记录里就能找到。");
  } catch (error) {
    if (request===exportGeneration && letterDialog.open && draft === letterCardState) renderLetterFeedback(error.message === "too long" ? "文字太长，请精简后保存图片，或直接复制全文。" : "未能保存图片，仍可复制贺卡文字。");
  } finally {
    if(request===exportGeneration)button.disabled = false;
  }
};

// 非模态助手。仅保存窗口布局，不写入对话、草稿或送礼条件。
const showFloatingAssistant = (() => {
  const box = assistantDialog, head = box.querySelector(".advisor-head"), title = $("#assistantTitle");
  const close = head.querySelector(".text-button"), content = document.createElement("div");
  const minBtn = document.createElement("button"), reset = document.createElement("button");
  const arrowKeys = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
  const limit = (n, lo, hi) => Math.max(lo,Math.min(n,hi));
  const collapsed = () => box.classList.contains("is-minimized");
  const grip = '<svg aria-hidden="true" width="16" height="20" viewBox="0 0 16 20"><path stroke="currentColor" stroke-width="2.7" stroke-linecap="round" d="M4 4h.01 M10 4h.01 M4 10h.01 M10 10h.01 M4 16h.01 M10 16h.01"/></svg>';
  let pref, key, mini, boxRect, drag;
  box.classList.add("float-window");
  box.setAttribute("aria-modal","false");
  content.className = "float-content";
  content.id = "chatContents";
  while (head.nextSibling) content.append(head.nextSibling);
  box.append(content);
  title.tabIndex = 0;
  title.title = "拖动标题或按方向键移动，按住 Shift 和方向键调整大小";
  title.setAttribute("aria-description",title.title);
  title.insertAdjacentHTML("afterbegin",grip);
  function tool(button,label,path) {
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label",label);
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  }
  reset.id = "chatReset";
  minBtn.id = "chatMinimize";
  minBtn.setAttribute("aria-controls",content.id);
  head.insertBefore(reset,close);
  head.insertBefore(minBtn,close);
  tool(reset,"恢复默认大小和位置","M4 5v5h5 M4 10a8 8 0 1 1 1.7 7.5");
  tool(close,"关闭对话窗","M5 5l14 14M5 19L19 5");
  function markMini(on) {
    tool(minBtn,on ? "展开对话窗" : "最小化对话窗",on ? "M5 6h14v13H5z M5 10h14" : "M5 16h14");
    minBtn.setAttribute("aria-expanded",String(!on));
    box.classList.toggle("is-minimized",on);
  }
  markMini(false);
  for (const dir of ["n","e","s","w","ne","nw","sw","se"]) {
    const handle = document.createElement("span");
    handle.dataset.resize = dir;
    handle.setAttribute("aria-hidden","true");
    handle.style.cursor = dir + "-resize";
    if (dir === "se") handle.title = "拖动边角调整大小";
    box.append(handle);
  }
  function bounds() {
    const vp = window.visualViewport;
    const vw = Math.min(document.documentElement.clientWidth,vp?.width || innerWidth);
    const vh = Math.min(innerHeight,vp?.height || innerHeight);
    const compact = vw < 720, gap = compact ? 9 : 14;
    const x = Math.round(vp?.offsetLeft || 0)+gap, y = Math.round(vp?.offsetTop || 0)+gap;
    const w = Math.max(1,Math.floor(vw)-2*gap), h = Math.max(1,Math.floor(vh)-2*gap);
    const results=!!document.querySelector('.workspace-view.active.has-terrace');
    const side=results && vw<965 && (vw>=720 || (vw>=540 && vh<=480));
    const below=results && vw<965 && !side;
    return {x,y,w,h,r:x+w,b:y+h,compact,side,below,
      minW:Math.min(w,side?242:286), minH:Math.min(h,results && !$("#chatGift").hidden ? 300 : side?205:below?230:305)};
  }
  function storageKey() {
    return "giftRight.assistantRect." + (document.documentElement.clientWidth<720 ? "mobile" : "desktop");
  }
  function load() {
    key = storageKey();
    pref = null;
    try {
      const data = JSON.parse(localStorage.getItem(key));
      if (data && [data.x,data.y,data.w,data.h].every(Number.isFinite)) pref = data;
    } catch {}
  }
  function defaultRect(v) {
    if(v.below){
      const h=Math.min(435,Math.max(230,Math.min(312,Math.round(v.h*.56)),Math.round(v.h*.465)));
      return {w:v.w,h,x:v.x,y:v.b-h};
    }
    if(v.side){
      const w=Math.min(344,Math.max(242,Math.round(v.w*.415)));
      const y=v.y+document.querySelector('.topbar').offsetHeight;
      return {w,h:Math.min(605,v.b-y),x:v.r-w,y};
    }
    const w = v.compact ? Math.min(350,v.w-14) : limit(Math.round(v.w*.285),346,414);
    const gift = !$("#chatGift").hidden;
    const h = v.compact ? (gift ? limit(Math.round(v.h*.64),432,580) : limit(Math.round(v.h*.45),340,435))
      : limit(Math.round(v.h*(gift ? .73 : .57)),425,618);
    const inset = v.compact ? 1 : Math.max(7,Math.floor((v.w-w-1080)/2));
    const home = state.lastGiftView==="basicView" && !document.body.classList.contains("wizard-active");
    // 首页先让出人物和开始按钮。手动拖动后，优先使用用户保存的位置。
    if (home && !v.compact && innerWidth > 760) {
      const image = $(".hero .stage").getBoundingClientRect();
      const coast = skin()==="atelier";
      const start = coast ? v.x : Math.ceil($("#startPair").getBoundingClientRect().right)+14;
      const end = Math.floor(image.left+image.width*(coast ? .465 : .347))-12;
      const freeWidth = limit(end-start,v.minW,w);
      return {w:freeWidth,h,x:Math.max(start,end-freeWidth),y:v.y+81};
    }
    return {w,h,x:v.r-w-inset,y:v.y+(v.compact ? 1 : 81)};
  }
  function fit(rect,v,small) {
    const w = small ? Math.min(v.w,205) : limit(rect.w,v.minW,v.w);
    const h = small ? Math.min(v.h,48) : limit(rect.h,v.minH,v.h);
    return {x:limit(rect.x,v.x,v.r-w),y:limit(rect.y,v.y,v.b-h),w,h};
  }
  const readingPane = document.querySelector("main");
  function layoutReadingPane(v,rect) {
    const split=v && (v.below || v.side);
    // Respect manual movement. A docked resize still reserves space for the list.
    const anchored=split && (v.below ? v.b-rect.y-rect.h<=4 && rect.y>=v.y+144 :
      v.r-rect.x-rect.w<=4 && rect.x>=275);
    const active=!collapsed() && split && (!pref || anchored);
    const was=readingPane.classList.contains("gr-split");
    if(!active && !was)return;
    const top=was ? readingPane.scrollTop : window.scrollY;
    readingPane.classList.toggle("gr-split",!!active);
    readingPane.classList.toggle("gr-beside",!!active && v.side);
    if(active){
      const bar=document.querySelector(".topbar").offsetHeight;
      readingPane.style.setProperty("--read-height",Math.max(90,(v.below?rect.y-8:v.b+v.y)-bar)+"px");
      readingPane.style.setProperty("--read-width",v.below?"100%":(rect.x-8)+"px");
      if(!was) window.scrollTo({top:0,behavior:"instant"});
      readingPane.scrollTop=top;
    }else{
      readingPane.style.removeProperty("--read-height");
      readingPane.style.removeProperty("--read-width");
      window.scrollTo({top,behavior:"instant"});
    }
  }
  function paint(rect, v = bounds()) {
    boxRect = fit(rect,v,collapsed());
    const {x,y,w,h} = boxRect;
    Object.assign(box.style,{left:x+"px",top:y+"px",width:w+"px",height:h+"px"});
    if (drag) return;
    const room = !collapsed() && x >= (innerWidth>=965 && state.lastGiftView!=='basicView' ? 585 : 842) && (!pref || v.r-x-w < 55);
    if (room) document.body.style.setProperty("--assistant-space",(v.r-x+v.x+29)+"px");
    box.classList.toggle("float-aside",room);
    layoutReadingPane(v,boxRect);
  }
  function place() {
    if (drag) return;
    if (storageKey() !== key) load();
    const v = bounds(), full = fit(pref || defaultRect(v),v,false);
    paint(collapsed() ? mini || {...full,x:full.x+full.w-205} : full,v);
  }
  function minimize() {
    const on = !collapsed();
    if (on) {
      mini = {...boxRect,x:boxRect.x+boxRect.w-205};
      if (!pref && bounds().compact) mini.y = bounds().y+59;
    }
    markMini(on);
    place();
  }
  minBtn.addEventListener("click",minimize);
  function resetWindow() {
    pref = mini = null;
    try { localStorage.removeItem(key); } catch {}
    markMini(false);
    place();
  }
  reset.addEventListener("click",resetWindow);
  head.addEventListener("dblclick",ev => { if (!ev.target.closest("button")) resetWindow(); });

  function remember() {
    if (collapsed()) { mini = boxRect; return; }
    pref = boxRect;
    try { localStorage.setItem(key,JSON.stringify(pref)); } catch {}
  }
  function modify(start,dir,dx,dy) {
    const v = bounds();
    const r = {...start};
    if (dir === "move") { r.x += dx; r.y += dy; }
    if (dir.includes("w")) {
      r.x = limit(start.x+dx,v.x,start.x+start.w-v.minW);
      r.w = start.w+start.x-r.x;
    }
    if (dir.includes("n")) {
      r.y = limit(start.y+dy,v.y,start.y+start.h-v.minH);
      r.h = start.h+start.y-r.y;
    }
    if (dir.includes("e") && dir !== "move") r.w = limit(start.w+dx,v.minW,v.r-start.x);
    if (dir.includes("s")) r.h = limit(start.h+dy,v.minH,v.b-start.y);
    paint(r,v);
  }
  box.addEventListener("pointerdown",ev => {
    const dir = ev.target.dataset.resize || (head.contains(ev.target) && !ev.target.closest("button") && "move");
    if (!dir || drag || !ev.isPrimary || ev.button !== 0) return;
    ev.preventDefault();
    drag = {id:ev.pointerId,dir,x:ev.clientX,y:ev.clientY,start:boxRect};
    box.setPointerCapture(ev.pointerId);
    box.classList.add("adjusting");
  });
  box.addEventListener("pointermove",ev => {
    if (ev.pointerId !== drag?.id) return;
    const dx = Math.round(ev.clientX-drag.x), dy = Math.round(ev.clientY-drag.y);
    if (!drag.moved && Math.hypot(dx,dy)<3) return;
    drag.moved = true;
    modify(drag.start,drag.dir,dx,dy);
  });
  function endDrag(ev) {
    if (ev.pointerId !== drag?.id) return;
    if (drag.moved) remember();
    drag = null;
    box.classList.remove("adjusting");
    place();
  }
  for (const name of ["pointerup","pointercancel","lostpointercapture"]) box.addEventListener(name,endDrag);
  title.addEventListener("keydown",ev => {
    const vector = arrowKeys[ev.key];
    if (!vector || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    const dx = vector[0]*16, dy = vector[1]*16;
    if (ev.shiftKey && !collapsed()) {
      const v = bounds();
      paint({...boxRect,w:boxRect.w+dx,h:boxRect.h+dy},v);
    } else modify(boxRect,"move",dx,dy);
    remember();
    place();
  });
  document.addEventListener("keydown",ev => {
    if (!box.open || ev.defaultPrevented || ev.key!=="Escape" || ev.isComposing || document.querySelector("dialog:modal")) return;
    ev.preventDefault();
    box.close();
  });
  box.addEventListener("close",() => {
    if (box.open) return;
    layoutReadingPane(null);
    drag = null;
    box.classList.remove("adjusting");
    markMini(false);
  });
  const refit = () => { if (box.open) place(); };
  const onResize=()=>{
    if(drag){
      const pointerId=drag.id;
      endDrag({pointerId});
      if(box.hasPointerCapture(pointerId))box.releasePointerCapture(pointerId);
    }
    refit();
  };
  window.addEventListener("resize",onResize);
  window.visualViewport?.addEventListener("resize",onResize);
  window.visualViewport?.addEventListener("scroll",refit);
  new MutationObserver(refit).observe($("#chatGift"),{attributes:true,attributeFilter:["hidden"]});
  const mainLayout = new MutationObserver(refit);
  mainLayout.observe(document.body,{attributes:true,attributeFilter:["class"]});
  mainLayout.observe(document.documentElement,{attributes:true,attributeFilter:["data-skin"]});

  // 条件在原表单中编辑。浮窗只刷新可读摘要，保留滚动、焦点和草稿。
  function updateContext() {
    if (box.open && state.lastGiftView==="basicView") syncChatContext();
  }
  $("#giftForm").addEventListener("input",updateContext);
  document.addEventListener("click",ev => {
    if (!box.open || box.contains(ev.target)) return;
    if (ev.target.closest("#giftForm,[data-trail],#startPair,[data-preset],#presetEditEarlyBtn,.results-edit")) updateContext();
  });
  return function showFloatingAssistant() {
    const old = document.activeElement;
    markMini(false);
    place();
    if (!box.open) {
      box.show();
      if (old?.matches(":not(body):not(:focus-visible)") && old.isConnected) old.focus({preventScroll:true});
    }
    content.scrollTop = 0;
  };
})();


// 海边礼物店 · 原片播放器。每个柜台只在可见时播放。
// 下一镜解出首帧后，才淡去上一镜。操作可以中断过场，不会排队。
const inkRigs = new WeakMap();
const reelData = document.getElementById("gr-clips");
const reelAssets = JSON.parse(reelData.textContent);
reelData.remove();
assistantDialog.style.setProperty("--reel-face",'url("'+reelAssets.listen.still+'")');
assistantDialog.style.setProperty("--pixel-portrait",'url("'+reelAssets.pxWave.still+'")');
const reelURLs = new Map();
const reelLoops = new Set(["listen","pen","browse"]);
const reelAfter = {greet:"listen",write:"pen",append:"pen",think:"pen",clear:"found",found:"browse",retract:"browse"};
let reelNotes = false, reelFirstList = false;
function reelSource(key) {
  if (reelAssets[key]?.videoUrl) return reelAssets[key].videoUrl;
  if (!reelURLs.has(key)) {
    const encoded = reelAssets[key].video;
    const bytes = typeof Uint8Array.fromBase64==="function" ? Uint8Array.fromBase64(encoded) :
      Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    reelURLs.set(key,URL.createObjectURL(new Blob([bytes],{type:"video/mp4"})));
    delete reelAssets[key].video;
  }
  return reelURLs.get(key);
}
function reelNode(key) {
  const v=document.createElement("video");
  v.className="gr-reel";
  v.dataset.clip=key;
  v.setAttribute("aria-hidden","true");
  v.tabIndex=-1;
  v.disablePictureInPicture=true;
  v.setAttribute("muted","");
  v.muted=true;
  v.playsInline=true;
  v.loop=false;
  v.preload="auto";
  v.poster=reelAssets[key].still;
  v.src=reelSource(key);
  return v;
}
function reelDrop(v) {
  if(!v)return;
  v.pause();
  v.onended=null;v.onerror=null;v.onloadeddata=null;
  v.remove();v.removeAttribute("src");v.load();
}
function reelVisible(r) {
  return !document.hidden && !scenesCovered && !r.offscreen && skin()==="atelier" &&
    !reduceMotion.matches && !!r.actor.getClientRects().length;
}
const reelObserver=new IntersectionObserver(entries=>{
  for (const entry of entries) {
    const r=inkRigs.get(entry.target);
    if(!r)continue;
    r.offscreen=!entry.isIntersecting;
    inkPlay(entry.target,r);
  }
});
function inkPlay(actor,r) {
  if(!r || inkRigs.get(actor)!==r)return;
  const v=r.current;
  if(!v)return;
  if(!reelVisible(r) || reelLoops.has(r.key)) {v.pause();return}
  if(v.paused&&!v.ended) v.play().catch(()=>{});  // 静音自动播放被关时保留首帧
}
function inkStop(actor,remove=true) {
  const r=inkRigs.get(actor);
  if(r){
    if(!remove){r.current?.pause();return}
    clearTimeout(r.discard);
    inkRigs.delete(actor);
    reelObserver.unobserve(actor);
    actor.querySelectorAll("video.gr-reel").forEach(reelDrop);
  }
  if(remove && actor.firstElementChild)actor.firstElementChild.style.removeProperty("--reel-still");
}
function reelStill(cel,key){
  cel.style.setProperty("--reel-still",'url("'+reelAssets[key].still+'")');
}
function reelCut(r,key,start=0) {
  if(r.key===key)return inkPlay(r.actor,r);
  const {actor,cel}=r;
  const old=r.live;
  clearTimeout(r.discard);
  for(const v of [...cel.children])if(v!==old)reelDrop(v);
  old?.pause();
  const v=reelNode(key);
  if(start>0)v.currentTime=start;
  r.current=v;
  r.key=key;
  if(!old)reelStill(cel,key);
  const valid=()=>inkRigs.get(actor)===r && r.current===v;
  function reveal(){
    if(!valid()||r.live===v||v.readyState<2)return;
    r.live=v;
    reelStill(cel,key);
    old?.classList.remove("is-live");
    v.classList.add("is-live");
    if(old){
      old.classList.add("gr-out");
      r.discard=setTimeout(()=>reelDrop(old),300);
    }
  }
  v.onloadeddata=()=>{
    if(start<0 && Number.isFinite(v.duration))v.currentTime=Math.max(0,v.duration-0.04);
    if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(reveal);
    requestAnimationFrame(()=>requestAnimationFrame(reveal));
  };
  v.onerror=()=>{
    if(!valid())return;
    r.current=r.live=null;
    if(old)reelDrop(old);
    reelDrop(v);
    reelStill(cel,key==="offer"?"finish":reelAfter[key]||key);
  };
  v.onended=()=>{
    if(!valid())return;
    // 递礼镜头以眯眼微笑结束。接点头片尾的睁眼停姿，等顾客决定。
    if(key==="offer" && r.kind==="offer")return reelCut(r,"finish",-1);
    const next=reelAfter[key];
    if(next)reelCut(r,next);
  };
  cel.append(v);
  inkPlay(actor,r);
}
function inkCue(actor,kind,pose,reduce) {
  const cel=actor.firstElementChild;
  const type=actor.closest("#diyView")?"diy":"purchased";
  const picked=kind==="offer" && !!state.selected[type];
  const any=kind!=="offer" || state.result?.candidates?.some(g=>g.gift_type===type);
  if(reduce || kind==="avatar"){
    inkStop(actor);
    reelStill(cel,kind==="offer" && any?(picked?"finish":"browse"):"listen");
    return;
  }
  let r=inkRigs.get(actor);
  if(!r || r.kind!==kind || (kind==="offer" && r.stamp!==state.resultStamp)){
    inkStop(actor);
    r={actor,cel,kind,stamp:state.resultStamp};
    inkRigs.set(actor,r);
    reelObserver.observe(actor);
  }
  if(kind==="home"){
    if(!r.key)return reelCut(r,pose===0?"greet":"listen");
  }else if(kind==="desk"){
    if(pose===2){
      const first=!reelNotes;
      reelNotes=true;
      if(!["write","append"].includes(r.key))return reelCut(r,first?"write":"append");
    }else if(!r.key || (r.key==="think"&&!document.body.classList.contains("finding"))){
      return reelCut(r,reelNotes?"pen":"listen");
    }
  }else if(kind==="offer"){
    if(!any)return reelCut(r,"listen");
    if(picked){
      if(r.key==="finish")return inkPlay(actor,r);
      const resume=r.key==="retract"?Math.max(0,(r.current?.duration||3.0)-(r.current?.currentTime||0)):0;
      return reelCut(r,"offer",resume);
    }
    if(r.key==="offer" || r.key==="finish"){
      const resume=r.key==="offer"?Math.max(0,(r.current?.duration||3.0)-(r.current?.currentTime||0)):0;
      return reelCut(r,"retract",resume);
    }
    if(!r.key||r.key==="listen"){
      const intro=reelFirstList;
      reelFirstList=false;
      return reelCut(r,intro?(reelNotes?"clear":"found"):"browse");
    }
  }
  inkPlay(actor,r);
}
function reelConsider(actor){
  const r=inkRigs.get(actor);
  if(r && !reduceMotion.matches && skin()==="atelier")reelCut(r,"think");
}
// Modal dialogs own the foreground. Keep the floating assistant and its draft intact.
let scenesCovered=false;
function reelSyncAll(){
  const previous=scenesCovered;
  scenesCovered=document.hidden || !!document.querySelector("dialog:modal");
  if(!previous && scenesCovered)clearCounterEffects();
  for(const actor of document.querySelectorAll(".story-screen")){
    inkPlay(actor,inkRigs.get(actor));
    const cut=pixelCuts.get(actor);
    if(!cut)continue;
    if(scenesCovered)cut.pause();else cut.resume();
  }
}
new MutationObserver(changes=>{
  if(changes.some(change=>change.target.tagName==="DIALOG"))reelSyncAll();
}).observe(document.body,{subtree:true,attributes:true,attributeFilter:["open"]});
document.addEventListener("visibilitychange",reelSyncAll);
letterDialog.addEventListener("close",()=>{if(!letterDialog.open)reelSyncAll()});

// One shot per pose. The video's own clock drives the cut, including after a
// background pause. A new gesture always supersedes a pending decode or end.
const pixelCuts=new WeakMap();
const pixelQuiet=matchMedia("(prefers-reduced-motion: reduce)");
const pixelShots=["pxWave","pxIdle","pxWrite","pxGive"];
const pixelWatch=new IntersectionObserver(entries=>{
  for(const item of entries){
    const cut=pixelCuts.get(item.target);
    if(!cut)continue;
    cut.visible=item.isIntersecting;
    if(cut.visible)cut.resume();else cut.pause();
  }
});
function cancelPixelCut(actor){
  const cut=pixelCuts.get(actor);
  if(cut){
    pixelCuts.delete(actor);
    pixelWatch.unobserve(actor);
    cut.cleanup?.();reelDrop(cut.current);
  }
  actor.firstElementChild.style.removeProperty("--px-poster");
}
function cutPixelPose(actor,from,to){
  const cel=actor.firstElementChild;
  const key=pixelShots[to],row=reelAssets[key];
  const thumb=actor.parentElement.id==="assistantTitle";
  const gift=to===3?actor.parentElement.dataset.reviewId:"";
  const before=pixelCuts.get(actor);
  if(before && !pixelQuiet.matches && before.key===key && before.gift===gift){
    before.resume();
    return;
  }
  // Bridge the two native video frames. Never draw a new pose by stretching the prior one.
  let bridge;
  const previous=before?.current;
  if(previous?.readyState>=2 && before.visible && !scenesCovered && !thumb && !pixelQuiet.matches){
    const frame=document.createElement("canvas");
    frame.width=previous.videoWidth;frame.height=previous.videoHeight;
    try {
      frame.getContext("2d").drawImage(previous,0,0);frame.className="px-bridge";
      bridge=frame;
    } catch {} // A poster alone is enough on devices with disabled canvas.
  }
  cancelPixelCut(actor);
  cel.replaceChildren();
  actor.dataset.art="pixel";
  actor.dataset.pose=String(to);
  const poster=src=>cel.style.setProperty("--px-poster",'url("'+src+'")');
  // The small chat portrait stays still, including while a text reply arrives.
  if(thumb){poster(reelAssets.pxWave.still);return}
  if(pixelQuiet.matches){poster((to!==0 && row.last)||row.still);return}
  poster(row.still);
  let timeout=0;
  function clearBridge(){
    clearTimeout(timeout);bridge?.remove();bridge=null;
  }
  if(bridge){
    cel.append(bridge);
    timeout=setTimeout(clearBridge,700);
  }
  const cut={
    key,gift,visible:false,current:null,failed:false,
    cleanup:clearBridge,
    cue(next){cutPixelPose(actor,to,next)},
    pause(){cut.current?.pause()},
    resume(){
      if(pixelCuts.get(actor)!==cut || cut.failed)return;
      if(!cut.visible || document.hidden || scenesCovered || pixelQuiet.matches ||
         skin()!=="pixel" || !actor.getClientRects().length){
        cut.pause();
        return;
      }
      if(!cut.current){
        const v=reelNode(key);
        cut.current=v;
        const owned=()=>pixelCuts.get(actor)===cut && cut.current===v;
        v.loop=false;
        v.onloadeddata=()=>{
          if(!owned())return;
          v.classList.add("is-live");
          if(bridge){
            const reveal=()=>{
              if(!owned() || !bridge)return;
              const motion=bridge.animate([{opacity:1},{opacity:0}],{duration:140,easing:"ease-out"});
              motion.onfinish=clearBridge;
            };
            if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(reveal);
            else requestAnimationFrame(()=>requestAnimationFrame(reveal));
          }
        };
        v.onerror=()=>{
          if(!owned())return;
          cut.current=null;
          cut.failed=true;clearBridge();
          poster((to!==0 && row.last)||row.still);
          reelDrop(v);
        };
        v.onended=()=>{if(owned())cut.resume()};
        cel.append(v);
      }
      const v=cut.current;
      if(v.ended){
        // Never replay the pickup, the wave or the handoff in a visible loop.
        if(to===0 || to===2)cutPixelPose(actor,to,1);
        return;
      }
      if(v.paused)v.play().catch(()=>{}); // A blocked autoplay retains its poster.
    }
  };
  pixelCuts.set(actor,cut);
  pixelWatch.observe(actor);
}

window.shopStory=(()=>{
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const hero = $(".stage"), desk = $(".notetaker");
  const panes = new Map();
  const waiting = new WeakMap();
  const last = new Map();
  let typing=0,hover=0,homeTimer=0;
  const later=(node,ms,fn)=>{
    clearTimeout(waiting.get(node));
    waiting.set(node,setTimeout(fn,ms));
  };
  const label=(text,cap=16)=>{
    const a=Array.from(String(text||"").trim().replace(/\s+/g," "));
    return a.length>cap?a.slice(0,cap-1).join("")+"…":a.join("");
  };
  const shortName=(item,max=15)=>{
    const name=item?.display_title || item?.title || "";
    const category=item?.category;
    // 部分短标题只保留了空格前的品牌。优先显示原题中能核实的品类。
    const missingType=category && !name.includes(category) && item.title?.includes(category);
    return category && category!=="其他" && (missingType || Array.from(name).length>max)
      ? label(category,max) : label(name,max);
  };
  const itemById=(type,id)=>id && lookupGift(type,id);
  const host=type=>$("#"+type+"View");
  const activeType=()=>state.activeView==="purchasedView"?"purchased":state.activeView==="diyView"?"diy":"";
  const inWizard=()=>state.activeView==="basicView" && document.body.classList.contains("wizard-active");
  function prepare(p) {
    const actor=document.createElement("span");
    actor.className="story-screen";
    actor.setAttribute("aria-hidden","true");
    actor.innerHTML='<span class="story-cel"></span><span class="air-light"></span>';
    p.prepend(actor);
    panes.set(p,actor);
  }
  function performanceCue(p,pose,talk=true) {
    const actor=panes.get(p);
    if(!actor) return;
    clearTimeout(waiting.get(actor));
    if(p.id==="assistantTitle")clearTimeout(waiting.get(p));
    const cel=actor.firstElementChild;
    const variant=skin();
    const changed=actor.dataset.pose!==String(pose) || actor.dataset.art!==variant;
    if(variant==="atelier") {
      cancelPixelCut(actor);
      if(actor.dataset.art!==variant)cel.replaceChildren();
      actor.dataset.art=variant;actor.dataset.pose=String(pose);
      inkCue(actor,p===hero?"home":p===desk?"desk":p.id==="assistantTitle"?"avatar":"offer",pose,reduced.matches);
    } else if(changed || !pixelCuts.has(actor)) {
      inkStop(actor);
      cutPixelPose(actor,Number(actor.dataset.pose),pose);
    } else {
      // Renew writing/speaking without restarting the current gesture.
      pixelCuts.get(actor).cue(pose,talk);
    }

    actor.classList.toggle("is-speaking",!!talk&&!reduced.matches);
    if(talk) later(actor,1760,()=>actor.classList.remove("is-speaking"));
  }
  function showText(node,text){
    if(!node || node.textContent===text)return;
    node.textContent=text;
    if(!reduced.matches)playFeedback(node,[{opacity:.55},{opacity:1}],165);
  }
  function say(node,pose,title,words,emblem=""){
    clearTimeout(waiting.get(node));
    const wizard=node===desk;
    const wrap=wizard ? $(".wizard-aside") : node.closest(".companion");
    if(!wrap)return;
    const writing=pose===2;
    const quiet=skin()==="atelier" && (writing || node.closest(".companion") && pose===1);
    performanceCue(node,pose,!quiet && !writing);
    showText(wrap.querySelector(wizard ? "#asideQuestion" : ".clerk-line"),title);
    showText(wrap.querySelector(wizard ? "#asideHelp" : ".clerk-tip"),words);
    const badge=node.querySelector(".received");
    if(badge){
      badge.innerHTML=emblem;
      badge.hidden=!emblem;
      if(emblem && skin()==="atelier")playFeedback(badge,[{opacity:0},{opacity:1}],195);
      else if(emblem)playFeedback(badge,[{transform:"translate(-13px,13px) rotate(-14deg)",opacity:0},{transform:"rotate(5deg)",opacity:1,offset:.72},{transform:"rotate(-3deg)"}],365);
    }
  }
  function hello(){
    if(state.activeView!=="basicView" || inWizard())return;
    clearTimeout(homeTimer);
    reelNotes=false;
    inkStop(panes.get(desk));
    performanceCue(hero,0);
    showText($(".greeting span"),"问店主");
    if(!reduced.matches && skin()==="atelier")homeTimer=setTimeout(()=>{
      if(!inWizard() && !activeType() && !assistantDialog.open && !hero.parentElement.matches(":focus-within")) performanceCue(hero,1,false);
    },2160);
  }
  const occ={
    birthday:["生日呀！","想想寿星最近总念叨什么。"],
    holiday:["要过节啦。","是哪一个节日？写在下面就好。"],
    thank_you:["想跟对方说声谢谢？","可以写写对方帮过你什么忙。"],
    graduation:["要毕业啦。","对方接下来要去哪里？"],
    onboarding:["新工作，第一份礼物。","对方会坐办公室，还是常出门？"],
    celebration:["有什么好消息？","搬新家、升职，还是别的喜事？"],
    other:["平常日子也能送。","这次为什么想起给对方挑礼物？"]
  };
  const rel={
    friend:["送朋友的呀。","最近见面，聊得最多的是什么？"],
    partner:["给另一半。","对方有没有提过想换掉的旧东西？"],
    mentor:["送老师的呀。","顺手写张小卡片，提一句最难忘的课会很暖。"],
    colleague:["给同事挑一份。","平常一起喝咖啡，还是常聊爱好？"],
    manager:["给领导挑的。","是自己送，还是和同事一起凑？"],
    family:["送家里长辈。","他们平常舍不得给自己买什么？"],
    classmate:["是同学呀。","你们平常下课后喜欢干什么？"]
  };
  const stepWords=()=>{
    return [
      [],["这次想挑份什么礼物？","没有特别的日子，选「其他」就行。"],
      ["这份礼物送给谁？","也可以写个更贴切的称呼。"],
      ["先定个大概的预算吧。","手作只算材料费。"],
      ["告诉我对方平时爱干嘛吧。","已经有的或不想要的，填在下面我帮你避开。"]
    ][wizardStep];
  };
  function step(){
    cancelFinding();clearTimeout(homeTimer);clearTimeout(typing);
    if(!inWizard())return;
    say(desk,1,...stepWords());
  }
  function record(title,text,key){
    if(!inWizard())return;
    cancelFinding();
    clearTimeout(typing);
    const stepNumber=wizardStep;
    say(desk,2,title,text,key?counterIcon(key,skin()):"");
    if(!reduced.matches && skin()==="atelier")later(desk,1840,()=>{
      if(inWizard() && wizardStep===stepNumber)performanceCue(desk,1,false);
    });
  }
  function budget(){
    const a=$("#budgetMin"),b=$("#budgetMax");
    const invalid=[a,b].find(input=>!input.disabled && !input.validity.valid && !input.validity.customError);
    if(invalid){
      const hint=invalid.validity.rangeUnderflow
        ? (invalid===b?"最高预算至少填 "+b.min+" 元，也可以留空。":"最低预算不能是负数。")
        : "请输入有效金额，最多保留两位小数。";
      record("再看一下预算吧。",hint,"coin");return;
    }
    if(!a.disabled && a.value && b.value && +a.value>+b.value){
      record("两个数是不是填反了？","最低预算比最高预算还高。","coin");return;
    }
    const amount=a.disabled||!a.value ? (b.value? "最多 "+b.value+" 元":"先不定上限") : b.value?a.value+" 到 "+b.value+" 元":a.value+" 元起";
    record(amount+"。",a.disabled?"我先按材料费来找。":"我记下了。下一步，说说对方的喜好吧。","coin");
  }
  function respond(b){
    const v=b.dataset.value, l=b.dataset.label;
    if(b.matches("[data-budget]"))return budget();
    if(b.closest("#occasionChoices"))return record(...(occ[v]||occ.other),v);
    if(b.closest("#relationChoices"))return record(...(rel[v]||["我记下了。","你们是怎么认识的？"]),v);
    if(b.closest("#giftModeChoices")){
      const mode=state.giftMode.value;
      return record(...(mode==="all"?["两种都看看。","买现成的和自己做的，我分开放。"]:mode==="diy"?["自己动手做。","手边有什么材料？一会儿可以告诉我。"]:["好，挑现成的。","填个大概的价位就行。"]),mode==="all"?v:mode);
    }
    if(b.closest("#recipientGenderChoices"))return record(l==="不限"?"风格不限。":"风格"+l+"。","还可以补一句你们的关系。");
    if(b.closest(".examples"))feedback($("#freeText"));
  }
  function feedback(el){
    if(!inWizard())return;
    const line=label(el.value,14);
    if(["budgetMin","budgetMax"].includes(el.id))return budget();
    if(!line)return step();
    if(el.id==="avoidCustom")record("好，这些就不选了。","想补充的话，随时可以改。");
    else if(el.id==="occasionCustom")record("原来是这样。","「"+line+"」我一起记下来了。");
    else if(el.id==="relationCustom")record("嗯，记下了。","挑的时候我会留意这层分寸。");
    else if(el.id==="freeText")record("记下了。","已经有的、不想送的，都可以写在下面。");
    else record("记在小本子上了。","还有别的想补的吗？");
  }
  let findingTimer=0,looking=false;
  function cancelFinding() {
    clearTimeout(findingTimer);looking=false;
  }
  function finding(){
    clearTimeout(typing);
    cancelFinding();
    findingTimer=setTimeout(()=>{
      if(!inWizard())return;
      looking=true;
      if(skin()==="atelier"){
        reelConsider(panes.get(desk));
        say(desk,1,"稍等，我去帮你翻翻。","先按预算挑，再照着喜好筛一遍。");
      }else{
        say(desk,2,"我再对一下笔记。","不合适的先放回架子上。");
      }
    },220);
  }
  function found(){
    const restore=looking && inWizard();
    cancelFinding();
    if(restore)step();
  }
  const tags={
    bestie:"给朋友过生日呀？",student:"同学的生日快到了？",
    colleague:"想跟同事说声谢谢？",elder:"过节去看长辈？"
  };

  function review(type,item,selected=false){
    const p=host(type).querySelector(".clerk-pose");
    if(!item||!p)return;
    const {check,reason}=cardFacts(item);
    const note=label(reason||check,55);
    p.dataset.reviewId=item.product_id;
    if(selected) say(p,3,"就这份吗？","选好了就打包吧。还可以配一张贺卡。",giftIcon(item,skin()));
    else say(p,1,shortName(item),note?note.replace(/[。；]+$/,"")+"。":"点礼物，我们聊聊细节。",giftIcon(item,skin()));
  }
  function showList(type) {
    const view=host(type),p=view.querySelector(".clerk-pose");

    const chosen=itemById(type,state.selected[type]);
    const key=JSON.stringify([skin(),state.resultStamp,state.pages[type],chosen?.product_id]);
    if(last.get(type)===key && (!p.dataset.reviewId||itemById(type,p.dataset.reviewId))){
      const actor=panes.get(p),r=inkRigs.get(actor);
      if(skin()==="atelier" && actor?.getClientRects().length){
        if(r)inkPlay(actor,r);
        else performanceCue(p,chosen?3:1,false);
      }else if(skin()==="pixel" && !pixelCuts.has(actor)){
        performanceCue(p,chosen?3:1,false);
      }
      return;
    }
    delete p.dataset.reviewId;
    last.set(type,key);
    if(skin()==="atelier" && chosen)return review(type,chosen,true);

    if(chosen)return review(type,chosen,true);
    const count=state.result?.candidates.filter(item=>item.gift_type===type).length||0;
    if(count && state.difyJobId && state.result?.dify_status==="running" && state.pages[type]===1){
      // The animation skin already has its clear → found → browse sequence.
      const jot=skin()==="pixel" && !reduced.matches;
      say(p,jot?2:1,"先看看这几件合不合眼缘。","推荐小记和贺卡我还在补。");
      
      return;
    }
    if(!count)say(p,1,"这回没找到合适的。","要不要改改预算，或是再说说对方的爱好？");
    else if(state.pages[type]>1)say(p,skin()==="pixel"?2:1,"再看这一页。","点礼物名称就能查看详情。");
    else say(p,1,type==="diy"?"想试试做哪一件？":"有没有看中哪件？", "点一件，我们聊聊它适不适合。");
  }
  function chosen(type,id){
    clearTimeout(hover);
    const current=itemById(type,id);
    last.delete(type);
    if(current)review(type,current,true);else showList(type);
    performanceCue($("#assistantTitle"),current?3:1);
  }
  function chat(){
    if(!assistantDialog.open)return;
    clearTimeout(hover);
    const item=currentInquiry();
    const type=activeType();
    if(type&&item && itemById(type,item.product_id))review(type,item,state.selected[type]===item.product_id);
    if(!type)performanceCue(inWizard()?desk:hero,1,false);
    performanceCue($("#assistantTitle"),1);
  }
  function answered(){
    if(!assistantDialog.open)return;
    performanceCue($("#assistantTitle"),0);
    later($("#assistantTitle"),1550,()=>{
      if(assistantDialog.open && !scenesCovered)performanceCue($("#assistantTitle"),1,false);
    });
  }
  function reset(){
    clearTimeout(hover);clearTimeout(typing);
    last.clear();reelFirstList=true;

  }
  function init(){
    $(".greeting").innerHTML='<svg aria-hidden="true"><use href="#bubble"/></svg><span>问店主</span>';
    prepare(hero);prepare(desk);prepare($("#assistantTitle"));
    desk.insertAdjacentHTML("beforeend",'<span class="received" aria-hidden="true" hidden></span>');
    for(const type of ["purchased","diy"]){
      const view=host(type),pane=view.querySelector(".companion");
      const pose=view.querySelector(".packer");
      pose.classList.add("clerk-pose");
      pose.innerHTML='<span class="received" hidden aria-hidden="true"></span><span class="ask-label">问店主</span>';
      pane.innerHTML='<div class="advice"><strong class="clerk-line"></strong><p class="clerk-tip"></p></div><div class="bench" hidden></div>';
      pane.prepend(pose);
      prepare(pose);
    }
    for (const b of $$(".scene")){
      const enter=()=>{
        if(inWizard()||activeType())return;
        clearTimeout(homeTimer);performanceCue(hero,1,skin()==="pixel");
        showText($(".greeting span"),tags[b.dataset.preset]||"问店主");
      };
      const leave=()=>{if(!inWizard()&&!activeType())showText($(".greeting span"),"问店主");};
      b.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse")enter();});
      b.addEventListener("focus",enter);b.addEventListener("blur",leave);b.addEventListener("pointerleave",leave);
    }
    document.addEventListener("visibilitychange",()=>{
      for(const actor of panes.values()){
        const r=inkRigs.get(actor);
        if(!r)continue;
        if(document.hidden)inkStop(actor,false);
        else if(actor.getClientRects().length)inkPlay(actor,r);
      }
    });
    // 指针经过插画不再反复触发招手，进入、倾听和确认各只演一次。
    reduced.addEventListener("change",()=>{
      if(!reduced.matches){
        if(skin()==="pixel")for(const actor of panes.values()) {
          if(actor.dataset.art==="pixel")cutPixelPose(actor,Number(actor.dataset.pose),Number(actor.dataset.pose));
        }
        if(skin()==="atelier")for(const [node,actor] of panes){
          if(actor.getClientRects().length)performanceCue(node,actor.dataset.pose==="3"?3:1,false);
        }
        return;
      }
      clearTimeout(homeTimer);clearTimeout(typing);cancelFinding();
      for (const [node,actor] of panes) {
        inkStop(actor);
        clearTimeout(waiting.get(node));
        clearTimeout(waiting.get(actor));
        cancelPixelCut(actor);
        if(skin()==="pixel" && actor.dataset.art==="pixel")
          cutPixelPose(actor,Number(actor.dataset.pose),Number(actor.dataset.pose));
        actor.classList.remove("is-speaking");
        if(skin()==="atelier" && actor.dataset.art==="atelier")
          performanceCue(node,actor.dataset.pose==="3"?3:1,false);
      }
    });
    $("#giftForm").addEventListener("click",e=>{
      const b=e.target.closest(".choice,[data-budget],.examples button");
      if(b)respond(b);
    });
    function suspendInput(){
      clearTimeout(typing);cancelFinding();
    }
    $("#giftForm").addEventListener("compositionstart",suspendInput);
    $("#giftForm").addEventListener("input",e=>{
      const el=e.target;
      if(!el.matches("input:not([type=checkbox]),textarea"))return;
      suspendInput();
      if(e.isComposing)return;
      if(skin()==="atelier"){
        // Let the user finish a phrase before taking notes. A flurry of keys is one cue.
        typing=setTimeout(()=>{if(inWizard()&&el.closest(".wizard-step.active"))feedback(el);},340);
        return;
      }
      clearTimeout(typing);
      clearTimeout(waiting.get(desk));
      performanceCue(desk,2,false);
      typing=setTimeout(()=>{if(el.closest(".wizard-step.active"))feedback(el);},520);
    });
    $("#giftForm").addEventListener("change",e=>{
      if(e.target.type==="checkbox"){
        const x=e.target.closest("label");
        record(e.target.checked?"我把这条圈起来。":"好，取消这一条。",label(x?.textContent,24));
      }
    });
    $("#wizardHome").addEventListener("click",hello);
    $("#chatForm").addEventListener("submit",()=>{if($("#chatInput").value.trim())performanceCue($("#assistantTitle"),2,false);},true);
    assistantDialog.addEventListener("close",()=>{
      if(assistantDialog.open)return;
      clearTimeout(waiting.get($("#assistantTitle")));

    });
    for(const b of $$("[data-skin-choice]"))b.addEventListener("click",()=>{
      suspendInput();
      for(const actor of panes.values()){inkStop(actor);cancelPixelCut(actor)}
      last.clear();
      if(inWizard())step();
      else if(activeType())showList(activeType());
      else hello();
      if(assistantDialog.open)performanceCue($("#assistantTitle"),1,false);
    });
    hello();
  }

  document.addEventListener("pointerover",e=>{
    if(e.pointerType!=="mouse"||assistantDialog.open || letterDialog.open)return;
    const row=e.target.closest(".gift-card");
    if(!row||row.contains(e.relatedTarget))return;
    const {cardType:type,cardId:id}=row.dataset;
    clearTimeout(hover);
    hover=setTimeout(()=>{
      if(row.matches(":hover") && row.isConnected && activeType()===type && !assistantDialog.open && !letterDialog.open && !state.selected[type]){
        review(type,itemById(type,id));
      }
    },640);
  });

  init();
  return {step,hello,chat,answered,chosen,reset,list:showList,finding,found};
})();


// The regular path starts in the wizard. The four preset cards are explicit shortcuts.
(() => {
 for(const [field,step] of [["occasion",1],["relation",2]]) {
   const choices=$("#"+field+"Choices"), text=$("#"+field+"Custom");
   const hint=document.createElement("p");
   hint.id="choiceHint"+step;hint.hidden=true;hint.className="choice-hint";
   hint.setAttribute("role","alert");choices.after(hint);
   const clear=()=>hint.hidden=true;
   choices.addEventListener("click",clear);text.addEventListener("input",clear);
   for(const tile of $$("#sceneEntries .scene"))tile.addEventListener("click",clear);
   $("#startPair").addEventListener("click",clear);
 }

 $("#presetEditEarlyBtn").textContent="修改";
 $(".preset-confirm-head strong").textContent="送给";
 $(".scene-head h2").textContent="常挑这些";
 $("#unsureStart").addEventListener("click", () => {
   if (!state.occasion.value) {
     state.occasion = selectChoice("#occasionChoices", $('#occasionChoices [data-value="other"]'));
   }
   $("#choiceHint2").hidden = true;
   navigateToGiftView(true, 2);
 });
 for (const button of $$("#briefSummary [data-brief]")) {
   button.addEventListener("click", () => navigateToGiftView(true, Number(button.dataset.brief)));
 }
 for(const tile of $$("#sceneEntries .scene")){
   const mini=tile.querySelector(".ink-mini");
   const icon=tile.querySelector(".scene-icon");
   const stamp=document.createElement("span");stamp.className="stamp-picture";
   stamp.setAttribute("aria-hidden","true");
   icon.before(stamp);stamp.append(icon);if(mini)stamp.append(mini);
   const name=tile.querySelector("strong");
   name.textContent=({bestie:"给好友庆生",student:"同学过生日",colleague:"谢谢同事",elder:"陪长辈过节"})[tile.dataset.preset]||name.textContent;
 }


 for(const type of ["purchased","diy"]){
   const controls=$("#"+type+"View .ri-aside");
   const edit=controls.querySelector(".results-edit");
   edit.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"><path d="M4 7h3m5 0h8M4 17h8m5 0h3"/><circle cx="9" cy="7" r="2.6"/><circle cx="15" cy="17" r="2.6"/></svg>修改条件';
   edit.setAttribute("aria-label","修改选礼条件");
 }
 const form=$("#giftForm");
 // Leave a useful note in place. The previous chip added a whole
 // prewritten statement even when a person only wanted a single hobby.
 const hints=$$(".examples button");
 [["羽毛球","喜欢打羽毛球"],["手冲咖啡","最近在学手冲咖啡"],["读书","喜欢读书"],["园艺","喜欢园艺"]].forEach(([word,detail],i)=>{
   let b=hints[i];
   if(!b){
     b=document.createElement("button");b.type="button";
     $(".examples").append(b);
     b.addEventListener("click",()=>{
       const field=$("#freeText");
       if(!field.value.includes(detail))field.value=[field.value.trim(),detail].filter(Boolean).join("，");
       trailSync();
     });
   }
   b.dataset.word=word;b.textContent="+ "+word;b.dataset.text=detail;
 });
 $(".examples span").textContent="常见爱好";
 const highlight=()=>{
   for(const b of $$(".examples button")){
     const active=$("#freeText").value.split("，").some(t=>t.trim()===b.dataset.text);
     b.classList.toggle("written",active);
     b.textContent=(active?"✓ ":"+ ")+b.dataset.word;
     b.setAttribute("aria-pressed",String(active));
   }
 };
 $(".examples").addEventListener("click",e=>{
   const b=e.target.closest("button.written");
   if(!b)return;
   const field=$("#freeText"),items=field.value.split("，");
   if(!items.some(v=>v.trim()===b.dataset.text))return;
   e.stopPropagation();
   field.value=items.filter(v=>v.trim()!==b.dataset.text).join("，");
   field.dispatchEvent(new Event("input",{bubbles:true}));
 },true);
 highlight();
 form.addEventListener("input",highlight);
 form.addEventListener("click",highlight);
 for(const link of $$("[data-preset]"))link.addEventListener("click",highlight);
 $("#wizardPrev").textContent="上一步";
 // The ruler edits the original currency values, the only values the API reads.
 const min=$("#budgetMin"),max=$("#budgetMax"), ruler=document.createElement("div");
 ruler.className="price-ruler";
 ruler.innerHTML='<input type="range" id="rangeLow" aria-label="拖动设置最低预算" min="0" step="5"><input type="range" id="rangeHigh" aria-label="拖动设置最高预算" min="0" step="5"><div class="price-scale-labels" aria-hidden="true"></div>';
 $(".budget-row").after(ruler);
 const low=$("#rangeLow"),high=$("#rangeHigh"),scaleLabels=ruler.querySelector(".price-scale-labels");
 let cap=1000;
 function syncScale(rebuild=true){
   const start=min.disabled?0:Math.max(0,Number(min.value)||0),end=max.value?Number(max.value):0;
   if(rebuild)cap=Math.max(1000,Math.ceil(Math.max(start,end)/500)*500);
   low.max=high.max=String(cap);
   low.value=String(start);high.value=max.value?String(end):String(cap);
   low.disabled=min.disabled;low.hidden=min.disabled;
   low.setAttribute("aria-valuetext",!min.value?"不限":min.value+" 元");
   high.setAttribute("aria-valuetext",!max.value?"不限":max.value+" 元");
   ruler.style.setProperty("--lo",100*Number(low.value)/cap+"%");
   ruler.style.setProperty("--hi",100*Number(high.value)/cap+"%");
   ruler.classList.toggle("at-top",+low.value>=cap*.95);
   ruler.classList.toggle("is-inverted",!!max.value&&end<start);
   if(scaleLabels){
     const steps=[0,0.25,0.5,0.75,1].map(f=>Math.round(cap*f/50)*50);
     scaleLabels.innerHTML=steps.map((v,i)=>`<span>${i===steps.length-1&&cap>1000?'¥'+v+'+':'¥'+v}</span>`).join("");
   }
 }
 syncScale();
 for(const [dial,input] of [[low,min],[high,max]]){
   dial.oninput=()=>{
     const next=Math.round(+dial.value);
     input.value=String(dial===low?Math.min(next,max.value?+max.value:cap):Math.max(5,next,min.disabled?0:+min.value));
     trailSync();syncScale(false);
   };
   dial.onchange=()=>input.dispatchEvent(new Event("input",{bubbles:true}));
   input.addEventListener("input",()=>syncScale());
 }
 document.addEventListener("click",e=>{
   if(e.target.closest('[data-budget],#giftModeChoices,[data-preset],#startPair,#wizardNext,#wizardPrev,[data-trail],#trySample,.brand')) syncScale();
 });
 ruler.onclick=e=>{
   if(e.target!==ruler)return;
   const rect=ruler.getBoundingClientRect(),v=Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left-9)/(rect.width-18)))*cap/5)*5;
   const dial=!low.disabled&&Math.abs(v-low.value)<Math.abs(v-high.value)?low:high;
   dial.value=v;dial.oninput();dial.onchange();dial.focus({preventScroll:true});
 };
 min.setAttribute("inputmode","decimal");max.setAttribute("inputmode","decimal");
 const p=$(".wizard-step[data-step='3'] .mode-help");if(p)p.textContent="可以同时选两种";
 const q=$(".wizard-step[data-step='3'] .wizard-question");q.lastChild.textContent="买一份，还是自己做？";
 for(const el of $$(".wizard-question-sub"))if(el.textContent==="预算区间")el.textContent="预算";
 const extra=$("#avoidCustom").closest(".field");
 const fold=document.createElement("details");fold.className="note-extra";
 const summary=document.createElement("summary");
 summary.textContent="其他要避开的东西";
 extra.before(fold);fold.append(summary,extra);
 $("#avoidCustom").addEventListener("focus",()=>{fold.open=true});
 const updateFold=()=>{
   const text=$("#avoidCustom").value.trim();
   summary.textContent=text?"还要避开 · "+text:"其他要避开的东西";
 };
 $("#avoidCustom").addEventListener("input",updateFold);
 for(const b of $$(".wizard-step[data-step='1'] .choice,.wizard-step[data-step='2'] .choice")){
   b.addEventListener("keydown",e=>{
     if(!["ArrowRight","ArrowDown","ArrowLeft","ArrowUp"].includes(e.key))return;
     e.preventDefault();
     const all=[...b.parentElement.querySelectorAll(".choice")];
     const pos=all.indexOf(b),n=getComputedStyle(b.parentElement).gridTemplateColumns.split(" ").length;
     const delta={ArrowLeft:-1,ArrowRight:1,ArrowDown:n,ArrowUp:-n}[e.key];
     const next=all[(pos+delta+all.length)%all.length];
     next.focus();next.click();
   });
 }
})();

// Keep the note independent of the actor, which may be replaced when the skin changes.
for(const type of ["purchased","diy"]){
  const desk=$("#"+type+"View .companion");
  const wrap=document.createElement("section");
  wrap.className="shop-memo";wrap.setAttribute("aria-label","送礼注意事项");
  const bar=$(type==="purchased"?"#difyWaiting":"#diyDifyWaiting");
  const note=$(type==="purchased"?"#sceneTaboo":"#diySceneTaboo");
  bar.setAttribute("role","status");
  note.setAttribute("aria-live","polite");
  wrap.append(bar,note);desk.append(wrap);
}



// A single counter for the active gift; keep the existing list, dialog, video and packing state.
(()=>{
  const es=s=>escapeHtml(String(s??"")), get=id=>document.getElementById(id);
  const panels=new Map();
  const byType=type=>state.result?.candidates.filter(g=>g.gift_type===type)||[];
  const path={
    next:'M3 12h18m-7-7 7 7-7 7',
    list:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
    arrow:'M8 5l7 7-7 7', close:'M5 5l14 14M5 19 19 5',

    ask:'M3 4h18v13H11l-5 4v-4H3zM7 10h.1M12 10h.1M17 10h.1',
    note:'M6 3h12v18l-6-5-6 5zM10 8h4',
    pen:'M3 21l1-5L17 3l4 4L8 20zM14 6l4 4M12 21h9',
    back:'M21 12H3m7 7-7-7 7-7'
  };
  function icon(key){return `<svg class="t-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path[key]}"/></svg>`}
  function subject(g){
    const title=g.title||g.display_title||"",cat=g.category||"", all=cat+" "+title;
    if(detailIconKey(g)==="overgrip")return "grip";
    if(grIndex.pick(g)===263)return "stand";
    if(/球包|拍包|球拍袋/.test(all))return "bag";
    if(/^(羽毛球拍|球拍)$/.test(cat)||/羽毛球拍/.test(title)&&!/线|手胶|架|套袋|配件/.test(title))return "racket";
    if(cat==="羽毛球"||(!/拾|收球|蒸球|球场|球鞋|鞋|拍|球衣|球服|服饰|发球机|护腕|球网/.test(all)&&/羽毛球/.test(title)))return "bird";
    if(/咖啡秤|咖啡电子秤|咖啡.*计时秤|手冲秤|咖啡称/.test(all))return "scale";
    if(/相机包|摄影包|镜头包|相机内胆包/.test(all))return "camerabag";
    if(/补光灯|摄影灯|口袋灯/.test(all))return "light";
    if(/手冲壶|手冲咖啡壶|细口壶|鹅颈壶/.test(all))return "kettle";
    if(/相机|摄影|镜头|拍立得|三脚架|单反|摄影包/.test(all))return "camera";
    if(/手冲|咖啡|滤杯|磨豆|滴滤|摩卡壶/.test(all))return "coffee";
    if(/曲奇|饼干/.test(all))return "cookies";
    if(/茶具|工夫茶|茶杯|茶壶|茶盏|茶器|盖碗|瓷杯|茶叶|红茶|绿茶|乌龙茶/.test(all))return "tea";
    return "wrap";
  }
  function name(g){
    if(g && g.gift_type!=="diy" && !g.experience){
      const clean = String(g.display_title || g.title || "").trim();
      if(clean && clean.length <= 24) return clean;
    }
    const catalogTitle=giftCatalogName(g); if(catalogTitle)return catalogTitle;
    if(state.result?.flow_sample && g.presentation_title)return g.presentation_title;
    return giftPassport(g,g.category||"","").title;
  }
  function kind(g){return g.category||giftKind(g)}
  function brief(g){
    let s=cardFacts(g).reason||cardFacts(g).check||"";
    return s.length>33?s.split(/[，。；、]/)[0].slice(0,30):s.replace(/。$/,"");
  }

  function note(g) {
    const key=({camerabag:"camera",light:"camera",scale:"coffee",kettle:"coffee"})[subject(g)]||subject(g);
    if(g.experience||g.gift_type==='diy')return "";
    return ({
      grip:"你平时缠手胶喜欢干一点的，还是带点黏性的？",
      bird:"下次我带球，你们最近用的是哪种？方便拍个球筒给我看看吗？",
      bag:"你打球一般带几支拍呀？球鞋也一起装在包里吗？",
      racket:"你那支拍用着顺手吗？如果换一支，想要轻一点的还是重一点的？",
      camera:"你现在出门拍照一般带哪台相机？平时最常带哪个镜头？",
      coffee:"你平时在家怎么冲咖啡？上次说还差件什么器具来着？",
      cookies:"你平时喜欢吃哪种饼干？有没有什么食材要避开的？",
      tea:"你平时喜欢一个人慢慢喝茶，还是常和朋友一起泡一壶？"
    })[key]||"";
  }
  function choiceReason(g,facts){
    return facts.reason;
  }
  function aside(g){
    if(isAiCard(g))return brief(g);
    if(subject(g)==="bag")return "平时要带好几件装备";
    if(subject(g)==="racket")return "想换拍，也知道偏好的手感";
    if(subject(g)==="bird")return "常约球，知道平时用哪种球";
    return brief(g);
  }
  // Preserve the viewed product when the recommendation order changes.
  const currentGift = id => state.result?.candidates.find(g=>g.product_id===id && isCurrentOption(g));
  const shelfPad = i => String(i).padStart(2,"0");
  const letterGlyph = '<svg class="t-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5.5h20v13H2zM3 6.5l9 7 9-7M3 17l6-5M21 17l-6-5"/></svg>';
  // Each view keeps only this round's choices. Never edit the server's candidate list.
  function choices(type) {
    const p=panels.get(type);
    const history=p?.stamp===state.resultStamp ? p.history : [];
    const hidden=new Set(), deprioritized=new Set(), liked=new Set();
    for (const {action,id,ids:exIds,category} of history) {
      if(action==="owned"||action==="skip") hidden.add(id);
      if(action==="exclude_term"&&Array.isArray(exIds)) exIds.forEach(eid=>hidden.add(eid));
      if(action==="skip"&&category) deprioritized.add(category);
      if(action==="like") liked.has(id)?liked.delete(id):liked.add(id);
    }
    const weight=g=>liked.has(g.product_id)?0:deprioritized.has(g.category)?2:1;
    const rows=byType(type).filter(isCurrentOption);
    const list=rows.filter(g=>!hidden.has(g.product_id));
    list.sort((a,b)=>weight(a)-weight(b)||Number(isAiCard(b))-Number(isAiCard(a)));
    return {list,liked,hidden};
  }

  function interval(g) {
    const label=visibleGiftPrice(g);
    if(/^(免费|免票)$/.test(label)) return [0,0];
    const m=label.match(/^(?:约 )?¥([\d.]+)(?:–([\d.]+))?$/);
    return m?[Number(m[1]),Number(m[2]||m[1])]:null;
  }
  const cheaper=(a,b)=>interval(a)?.[1]<interval(b)?.[0];
  const sameKind=(a,b)=>!!a.category&&a.category===b.category;
  const sameGroup=(a,b)=>!!a.standard_category&&a.standard_category===b.standard_category;

  function contrast(g,base) {
    if(cheaper(g,base)) return "参考价更低";
    if(sameKind(g,base)) return "同样是"+g.category+"，换个款式";
    if(sameGroup(g,base)) return "同属"+g.standard_category+"，换种选择";
    if(g.category&&base.category) return "从"+base.category+"换成"+g.category;
    return "换个选择";
  }
  function drawChoices(p,g) {
    const {list,liked}=choices(p.type);
    const first=list[0], primary=g===first;
    const alt=primary?(list.find(x=>cheaper(x,g))||list[1]):first;
    const label=primary?(liked.has(g.product_id)?"本轮首选 · 你喜欢的":isAiCard(g)?"首选 · "+(state.result.flow_sample?"示例":"AI 精选"):"首选 · 本地推荐"):"备选 · "+contrast(g,first);
    const plan=p.el.querySelector(".gr-plan");
    plan.innerHTML="<strong>"+es(label)+"</strong>";
    if(alt) {
      const btn=document.createElement("button");
      btn.type="button";
      btn.dataset.react="alternative";
      btn.dataset.target=alt.product_id;
      btn.textContent=(primary?"看备选 · "+contrast(alt,g)+"　":"回到首选　")+name(alt)+" "+visibleGiftPrice(alt)+" ›";
      plan.append(btn);
    }
    const box=p.el.querySelector(".gr-adjust");
    const on=liked.has(g.product_id);
    box.innerHTML='<div class="gr-react-buttons" role="group" aria-label="调整这次推荐"></div><div class="gr-response" role="status"></div>';
    const buttons=box.firstElementChild;
    const labels=[["like",on?"♥ 喜欢":"♡ 喜欢"],["similar","看类似"],["cheap","太贵"],["owned","已有"],["skip","不感兴趣"]];
    for(const [action,text] of labels) {
      const btn=document.createElement("button");
      btn.type="button";
      btn.dataset.react=action;
      btn.textContent=text;
      if(action==="like")btn.setAttribute("aria-pressed",String(on));
      buttons.append(btn);
    }
    buttons.insertAdjacentHTML("afterbegin",giftCompare.button(g));
    giftCompare.paintButtons(buttons);
    const status=box.lastElementChild;
    const msgSpan=document.createElement("span");
    msgSpan.className="gr-response-text";
    msgSpan.textContent=p.notice||"偏好仅用于这次选礼";
    status.append(msgSpan);
    const rightGroup=document.createElement("span");
    rightGroup.className="gr-response-actions";
    if(p.history.length) {
      const undo=document.createElement("button");
      undo.type="button";
      undo.dataset.react="undo";
      undo.textContent="撤销上一步";
      rightGroup.append(undo);
    }
    if(p.type==="purchased"&&!state.result.flow_sample){
      const rpt=document.createElement("button");
      rpt.type="button";
      rpt.dataset.react="report";
      rpt.textContent="链接或价格报错";
      bindReport(rpt,g);
      rightGroup.append(rpt);
    }
    if(rightGroup.childElementCount) status.append(rightGroup);
  }
  function react(p,b) {
    const action=b.dataset.react, g=currentGift(p.id);
    if(!g||p.stamp!==state.resultStamp||action==="report")return;
    const rows=choices(p.type).list.filter(x=>x!==g);
    let next=g;
    function explain(message) {
      p.notice=message;
      drawChoices(p,g);
    }
    if(action==="alternative") {
      next=rows.find(x=>x.product_id===b.dataset.target);
      if(!next)return;
      p.notice="";
    } else if(action==="undo") {
      const prev=p.history.pop();
      if(!prev)return;
      if(prev.action==="exclude_term"&&Array.isArray(prev.ids)){
        for(const eid of prev.ids) giftCompare.undo({action:"skip",id:eid});
      } else {
        giftCompare.undo(prev);
      }
      next=choices(p.type).list.find(x=>x.product_id===prev.id&&isCurrentOption(x))||choices(p.type).list[0];
      p.notice="已撤销上一步";
    } else {
      if(action==="cheap") {
        next=rows.find(x=>cheaper(x,g));
        if(!next)return explain("暂时没有能确认价格更低的候选，可修改预算。");
        p.notice="换到参考价更低的一件，原预算不变";
      } else if(action==="similar") {
        next=rows.find(x=>sameKind(x,g))||rows.find(x=>sameGroup(x,g));
        if(!next)return explain("这批没有其他同类礼物");
        p.notice=sameKind(next,g)?"同类推荐 · "+g.category:"同一大类 · "+g.standard_category;
      } else if(action==="owned"||action==="skip") {
        if(state.selected[p.type]===p.id)return explain("请先点「已选」取消选择，再跳过这件。");
        if(!rows.length)return explain("只剩这一件了，可修改条件再找找。");
        p.notice=action==="owned"?"本轮已隐藏这件":"本轮跳过这件，减少同类推荐";
      } else if(action==="like") {
        p.notice=choices(p.type).liked.has(p.id)?"已取消喜欢":"本轮优先展示喜欢的礼物";
      } else return;
      p.history.push({action,id:p.id,category:g.category});
      if(action==="owned"||action==="skip") {
        giftCompare.skip(p.history.at(-1));
        next=choices(p.type).list[0];
      }
    }
    focus(p.type,next.product_id);
  }

  window.counterShelf=type=>choices(type).list.slice(0,8);
  window.skippedGift=(type,id)=>choices(type).hidden.has(id);
  window.terraceAction=(action,opts={})=>{
    const type=state.lastGiftView==="diyView"?"diy":"purchased";
    const p=panels.get(type);
    if(!p||p.stamp!==state.resultStamp||!state.result?.candidates?.length){
      return {ok:false,message:"请先生成推荐清单，我再帮你调整。"};
    }
    const g=currentGift(p.id)||choices(type).list[0];
    const allValid=choices(type).list;
    const others=allValid.filter(x=>x.product_id!==g?.product_id);
    const keepSelected=(item)=>state.selected[type]===item.product_id;

    if(action==="cheap"){
      if(!g) return {ok:false,message:"当前没有可调整的礼物。"};
      const next=others.find(x=>cheaper(x,g));
      if(!next) return {ok:false,message:"暂时没有能确认价格更低的候选，原预算不变。你可以点「修改条件」调整预算。"};
      p.history.push({action:"cheap",id:g.product_id,category:g.category});
      p.notice="换到参考价更低的一件，原预算不变";
      focus(type,next.product_id);
      return {ok:true,action,item:next,prev:g,message:`已换到参考价更低的「${name(next)}」（${visibleGiftPrice(next)}），原预算保持不变。`};
    }
    if(action==="similar"){
      if(!g) return {ok:false,message:"当前没有可参考的礼物。"};
      const next=others.find(x=>sameKind(x,g))||others.find(x=>sameGroup(x,g));
      if(!next) return {ok:false,message:"这批里暂时没有其他同类或相近大类的礼物了。"};
      const basis=sameKind(next,g)?`同属「${g.category}」`:`同属大类「${g.standard_category}」`;
      p.history.push({action:"similar",id:g.product_id,category:g.category});
      p.notice=basis;
      focus(type,next.product_id);
      return {ok:true,action,item:next,prev:g,basis,message:`已换到「${name(next)}」（${visibleGiftPrice(next)}），依据：${basis}。`};
    }
    if(action==="exclude_current"||action==="owned"){
      if(!g) return {ok:false,message:"当前没有可排除的礼物。"};
      if(keepSelected(g)) return {ok:false,message:"这件目前是你的「已选」礼物，请先取消选择后再跳过。"};
      if(!others.length) return {ok:false,message:"当前只剩这一件了，可以修改条件再找找。"};
      const act=action==="owned"?"owned":"skip";
      const entry={action:act,id:g.product_id,category:g.category};
      p.history.push(entry);
      giftCompare.skip(entry);
      const next=choices(type).list[0];
      p.notice=act==="owned"?"本轮已隐藏这件":"本轮跳过这件，减少同类推荐";
      focus(type,next.product_id);
      return {ok:true,action:act,item:next,removed:[g.product_id],message:`本轮已跳过「${name(g)}」，已为你切换到「${name(next)}」（${visibleGiftPrice(next)}）。说「撤销」可恢复。`};
    }
    if(action==="exclude_term"){
      const term=String(opts.term||"").trim();
      if(!term) return {ok:false,message:"你想避开哪件礼物或哪一类呢？"};
      const SYNONYMS={
        "杯子":["杯子","杯","对杯","马克杯","保温杯","水杯","随行杯","茶杯","咖啡杯"],
        "茶具":["茶具","茶壶","茶杯","紫砂","盖碗","公道杯"],
        "香水":["香水","淡香","浓香","香氛","香精"],
        "香薰":["香薰","香氛","扩香","蜡烛","精油"],
        "酒":["酒","红酒","白酒","啤酒","清酒","威士忌","果酒"],
        "零食":["零食","糕点","饼干","巧克力","糖果","坚果","曲奇"],
        "口红":["口红","唇釉","唇膏","彩妆"],
        "包":["包","手提包","斜挎包","双肩包","托特包","钱包"],
      };
      const terms=SYNONYMS[term]||[term];
      const matches=allValid.filter(x=>{
        const hay=[x.title,x.display_title,x.category,x.standard_category].filter(Boolean).join(" ").toLowerCase();
        return terms.some(t=>hay.includes(t.toLowerCase()));
      });
      if(!matches.length) return {ok:false,message:`当前候选里没有包含「${term}」的礼物，已为你保留当前列表。`};
      const blocked=matches.filter(keepSelected);
      const removable=matches.filter(x=>!keepSelected(x));
      if(!removable.length&&blocked.length){
        return {ok:false,message:`「${name(blocked[0])}」目前是你的已选礼物，请先取消选择再排除「${term}」。`};
      }
      if(removable.length>=allValid.length){
        return {ok:false,message:`排除「${term}」后就没有剩余候选了，你可以修改条件或放宽范围。`};
      }
      const exIds=removable.map(x=>x.product_id);
      p.history.push({action:"exclude_term",term,ids:exIds,id:g?.product_id||exIds[0]});
      for(const eid of exIds) giftCompare.skip({action:"skip",id:eid});
      const next=choices(type).list[0];
      p.notice=`本轮已排除「${term}」（${exIds.length} 件）`;
      focus(type,next.product_id);
      const note=blocked.length?`（已选中的「${name(blocked[0])}」已为你保留）`:"";
      return {ok:true,action,term,removed:exIds,item:next,message:`本轮已隐藏 ${exIds.length} 件与「${term}」相关的礼物${note}，当前展示「${name(next)}」（${visibleGiftPrice(next)}）。说「撤销」可恢复。`};
    }
    if(action==="next_batch"){
      if(session!==state.resultStamp){visited.clear();session=state.resultStamp;}
      if(g) visited.add(g.product_id);
      const unseen=allValid.filter(x=>!visited.has(x.product_id));
      if(!unseen.length){
        return {ok:false,exhausted:true,message:"当前符合条件的候选都看过了。你可以说「撤销」返回上一件，或点「修改条件」换个方向。"};
      }
      const next=unseen.find(x=>x.category!==g?.category)||unseen[0];
      p.history.push({action:"next_batch",id:g?.product_id||next.product_id,category:g?.category});
      visited.add(next.product_id);
      p.notice="换到本轮还没看过的一件";
      focus(type,next.product_id);
      return {ok:true,action,item:next,remaining:unseen.length-1,message:`为你换到还没看过的「${name(next)}」（${visibleGiftPrice(next)}），已选和对比清单保持不变。`};
    }
    if(action==="undo"){
      const prev=p.history.pop();
      if(!prev) return {ok:false,message:"目前没有可撤销的操作。"};
      if(prev.action==="exclude_term"&&Array.isArray(prev.ids)){
        for(const eid of prev.ids) giftCompare.undo({action:"skip",id:eid});
      } else {
        giftCompare.undo(prev);
      }
      const restored=choices(type).list.find(x=>x.product_id===prev.id&&isCurrentOption(x));
      if(!restored){
        const fallback=choices(type).list[0];
        p.notice="原商品已不可用，已为你保持在当前有效候选";
        if(fallback) focus(type,fallback.product_id);
        return {ok:false,message:"上一步的礼物已不可用或被硬性排除，没有恢复它，已为你保留当前有效候选。"};
      }
      p.notice="已撤销上一步";
      focus(type,restored.product_id);
      return {ok:true,action,item:restored,undoneAction:prev.action,message:`已撤销上一步，恢复「${name(restored)}」（${visibleGiftPrice(restored)}）。`};
    }
    if(action==="compare"){
      const ids=giftCompare.getIds();
      if(ids.length<2){
        return {ok:false,needMore:true,count:ids.length,message:"请先在列表里点「＋ 对比」选 2–4 件想比的礼物，我再帮你一起对比。"};
      }
      const facts=comparisonFacts(ids);
      const lines=facts.map((f,i)=>`${i+1}. ${f.title}（${f.display_price}）`).join("<br>");
      return {ok:true,action,ids,facts,openCompare:true,message:`你加入了 ${facts.length} 件对比：<br>${lines}`};
    }
    return {ok:false,message:"暂时不支持这个操作。"};
  };
  // Store IDs only, scoped to this recommendation. One history across the two views.
  let visited=new Set(),session=-1,transfer=null;
  const eyeMark='<svg class="gr-seen" viewBox="0 0 20 14" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M1 7Q10-5 19 7Q10 19 1 7Z"/><circle cx="10" cy="7" r="2.5"/></svg>';
  const plateOf=p=>p.el.querySelector(skin()==='pixel'?'.t-pixel':'.t-paint');
  function departure(p,id,explicit){
    if(session!==state.resultStamp){visited.clear();session=state.resultStamp}
    if(!p.id||p.id===id)return null;
    visited.add(p.id);
    if(!counterMotion())return null;
    const list=choices(p.type).list.map(g=>g.product_id);
    const dir=explicit||Math.sign(list.indexOf(id)-list.indexOf(p.id))||1;
    return {dir};
  }
  function changePlate(p,travel){
    if(!travel||!counterMotion())return;
    const stage=plateOf(p),item=stage.querySelector('.gr-object');
    if(!item||!item.animate)return;
    // The stage already contains the new product. Keep a single silhouette
    // throughout an interruption, with just enough travel to show direction.
    const step=skin()==='pixel'?8:13;
    item.classList.add('gr-arrival');
    const settle=item.animate([
      {translate:(travel.dir*step)+'px -4px'},
      {translate:'0 0'}
    ],{duration:185,easing:'cubic-bezier(.2,.76,.28,1)',fill:'backwards'});
    settle.onfinish=settle.oncancel=()=>item.classList.remove('gr-arrival');
  }
  // Both columns share the same round, including when a click switches gift type.
  // Positions are independent; sorting one never reorders the other.
  let catalogStamp=-1;
  const browse={ai:{},local:{}};
  function groups(type){
    const {list,liked}=choices(type);
    return {ai:list.filter(isAiCard),local:list.filter(g=>!isAiCard(g)),liked};
  }
  function ordered(rows,order){
    if(order!=="low"&&order!=="high")return rows;
    const price=g=>{
      const label=String(visibleGiftPrice(g));
      if(/^(免费|免票)$/.test(label))return 0;
      const amount=label.replaceAll(',','').match(/\d+(?:\.\d+)?/);
      return amount?Number(amount[0]):null;
    };
    return [...rows].sort((a,b)=>{
      const x=price(a),y=price(b);
      return x==null||y==null?Number(x==null)-Number(y==null):order==="low"?x-y:y-x;
    });
  }
  const star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3Z" fill="currentColor" stroke="none"/><path d="M19 2v6m-3-3h6m-3 12v4m-2-2h4"/></svg>';
  const box='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11v10h16V11M2 7h20v4H2zM12 7v14M12 7C8 7 5 6 5 4c0-4 6-1 7 3Zm0 0c4 0 7-1 7-3 0-4-6-1-7 3Z"/></svg>';
  function listMarkup(key) {
    return `<section class="gr-column gr-${key}" data-set="${key}">
      <div class="gr-heading">
        <h3>${key==="ai"?star:box}<span></span></h3><span class="gr-count" role="status" aria-atomic="true"></span>
        <label class="gr-sorting"><select><option value="match">推荐顺序</option><option value="low">价格从低到高</option><option value="high">价格从高到低</option></select></label>
        <div class="gr-pager"><button type="button" data-t="prev">${icon("arrow")}</button><span aria-live="polite"></span><button type="button" data-t="next">${icon("arrow")}</button></div>
      </div>
      <div class="gr-stack" role="group"></div>
    </section>`;
  }
  function itemHtml(g,here,mixed,liked){
    const id=g.product_id, full=giftCatalogName(g)||giftDisplayCopy(g.title||name(g)), title=name(g)||full;
    const price=visibleGiftPrice(g), diy=g.gift_type==="diy", mode=diy?"手作":"成品";
    const check=cardFacts(g).check||"";
    const attrs=Array.isArray(g.decision_attrs)&&g.decision_attrs.length?g.decision_attrs.slice(0,3).join(" · "):"";
    const sub=diy?[g.difficulty,giftDisplayCopy(g.fulfillment_estimate)].filter(Boolean).join(" · "):(attrs||check);
    const desc=sub||check||g.category||"";
    const picked=state.selected[g.gift_type]===id;
    return `<div class="gc-item"><button type="button" class="gr-slot gift-choice" data-t="${here?'current':'focus'}" data-id="${es(id)}" data-eid="${es(id)}"
      aria-label="${es([picked?'已选':'',liked?'喜欢':'',mode,full,price,desc].filter(Boolean).join('，'))}" title="${es(full)}" ${here?'aria-current="true"':''}>
      <span class="gift-mini" aria-hidden="true">${detailProduct(g)}</span>
      <span class="gift-words"><span class="gift-caption">${mixed&&diy&&!String(title).startsWith('手作')?'<em>手作</em>':''}<span>${es(title)}</span></span>
      ${desc?'<span class="gift-hint">'+es(desc)+'</span>':''}</span>
      <span class="gift-value">${es(price)}${picked?'<small>已选</small>':liked?'<small>♥ 喜欢</small>':''}</span>
      <span class="gift-point" aria-hidden="true">${icon('arrow')}</span>
    </button>${giftCompare.button(g)}</div>`;
  }
  function renderRail(p,moveToCurrent=false){
    if(!state.result)return;
    if(catalogStamp!==state.resultStamp){
      catalogStamp=state.resultStamp;
      for(const key of ["ai","local"]) browse[key]={page:0,sort:"match",first:null};
    }
    if(session!==catalogStamp){visited.clear();session=catalogStamp}
    const tabType=p.el.closest("#diyView")?"diy":p.el.closest("#purchasedView")?"purchased":"";
    const board=p.el.querySelector(".gr-eight"),both=groups(tabType),sample=!!state.result.flow_sample;
    const busy=state.result.dify_status==="running"&&!!state.difyJobId;
    const haveAI=both.ai.length>0;
    const single=!(busy||haveAI)||!both.local.length;
    const mixed=false;
    const active=document.activeElement;
    const focusID=active?.closest(".gr-slot")?.dataset.id;
    const anchor=board.contains(active)&&focusID;
    board.classList.toggle("only-list",single);
    board.classList.toggle("is-searching",busy);
    board.dataset.source=haveAI?(sample?"example":"ai"):"local";
    for(const key of ["ai","local"]){
      const ai=key==="ai", col=board.querySelector(".gr-"+key), nav=browse[key];
      if(nav.tab!==tabType){nav.page=0;nav.first=null;nav.tab=tabType;}
      const list=ordered(both[key],nav.sort);
      const name=ai?(sample?"演示精选":"AI 精选"):(sample?"演示推荐":"本地推荐");
      col.hidden=!(list.length||(ai&&busy));
      const pending=ai&&busy;
      col.querySelector("h3 span").textContent=name;
      let subEl=col.querySelector(".gr-col-sub");
      if(!subEl){subEl=document.createElement("span");subEl.className="gr-col-sub";col.querySelector("h3").after(subEl);}
      subEl.textContent=ai?(pending?"按你的喜好深度匹配 · 通常 5–10 秒":"按喜好深度匹配"):(sample?"规则筛选示例":"按预算与场合先看候选");
      col.querySelector(".gr-count").textContent=pending?"挑选中…":list.length+" 件";
      const stack=col.querySelector(".gr-stack");
      stack.setAttribute("aria-label",name+"，共 "+list.length+" 件");
      stack.setAttribute("aria-busy",String(pending));
      const sort=col.querySelector("select");
      sort.value=nav.sort;
      sort.setAttribute("aria-label",name+"排序");
      sort.parentElement.hidden=pending||list.length<2;
      const size=single?8:6, total=Math.max(1,Math.ceil(list.length/size));
      if(nav.result!==state.result){
        // Preserve the first visible item while the workflow removes or promotes candidates.
        const start=list.findIndex(g=>g.product_id===nav.first);
        if(start>=0&&nav.page>0)nav.page=Math.floor(start/size);
        if(nav.page===0||nav.last!==catalogStamp||anchor||p.pinned){
          const keepID=anchor||p.id;
          const i=list.findIndex(g=>g.product_id===keepID);
          if(i>=0&&(anchor||moveToCurrent||nav.page===0||p.pinned))nav.page=Math.floor(i/size);
        }
        nav.result=state.result;nav.last=catalogStamp;
      }
      if(moveToCurrent){
        const i=list.findIndex(g=>g.product_id===p.id);
        if(i>=0)nav.page=Math.floor(i/size);
      }
      nav.page=Math.max(0,Math.min(nav.page,total-1));
      const first=nav.page*size, visible=list.slice(first,first+size);
      nav.first=visible[0]?.product_id;
      const pager=col.querySelector(".gr-pager");
      pager.hidden=pending||total<2;
      const btns=pager.querySelectorAll("button");
      for(const [i,b] of btns.entries()){
        b.setAttribute("aria-label",name+(i?"下一页":"上一页"));
        b.disabled=i?nav.page===total-1:!nav.page;
      }
      pager.querySelector("span").textContent=(nav.page+1)+" / "+total;
      stack.hidden=pending;
      const html=pending?"":visible.map(g=>itemHtml(g,p.id===g.product_id,mixed,both.liked.has(g.product_id))).join("");
      if(stack._rendered!==html){stack.innerHTML=html;stack._rendered=html}
    }
    giftCompare.paintButtons(board);
    if(anchor&&!document.querySelector('dialog:modal')){
      const b=[...board.querySelectorAll('.gr-slot')].find(n=>n.dataset.id===anchor);
      if(b&&b!==active)b.focus({preventScroll:true});
    }
  }
  function changePage(p,col,by,sort){
    const key=col.dataset.set,nav=browse[key];
    if(sort){nav.sort=sort;nav.page=0}else nav.page+=by;
    nav.first=null;
    const old=col.querySelector(".gr-heading").getBoundingClientRect().top;
    renderRail(p);
    const head=col.querySelector(".gr-heading");
    if(old<0)head.scrollIntoView({block:"start",behavior:counterMotion()?"smooth":"instant"});
    if(counterMotion())playFeedback(col.querySelector(".gr-stack"),[{opacity:.55,translate:"0 3px"},{opacity:1,translate:"0 0"}],170);
  }
  function openOnShelf(p,id,keyboard=false){
    const g=currentGift(id);if(!g)return;
    const type=g.gift_type;
    const pane=p.view.closest("main.gr-split")||document.scrollingElement;
    const top=p.el.querySelector('.t-titlebox').getBoundingClientRect().top;
    const oldY=pane.scrollTop;
    transfer=departure(p,id);
    if(type!==p.type)setView(type+"View");
    const panel=panels.get(type);
    if(!panel){transfer=null;return}
    panel.notice="";
    focus(type,id,false,true);
    if(keyboard)panel.el.querySelector('.gr-slot[aria-current=true]')?.focus({preventScroll:true});
    const hero=panel.el.querySelector('.t-stage');
    if((top<0||type!==p.type)&&!keyboard){
      hero.scrollIntoView({block:"start",behavior:counterMotion()?"smooth":"instant"});
    }else if(type!==p.type)pane.scrollTop=oldY;
  }
  function railTap(p,b){
    const key=b.dataset.t,id=b.dataset.id;
    if(key==='letter'){
      const g=currentGift(p.id);
      if(g){discuss(g);if(assistantDialog.open)syncChatContext();openLetterDialogForGift(g,false)}
      return;
    }
    if(key==='focus'||key==='current')return openOnShelf(p,id);
    if(key==='prev'||key==='next')changePage(p,b.closest(".gr-column"),key==='next'?1:-1);
  }
  function railKey(p,e){
    const button=e.target.closest('.gr-slot');
    if(!button||e.altKey||e.metaKey||e.ctrlKey)return;
    const stack=button.closest('.gr-stack');
    const items=[...stack.querySelectorAll('.gr-slot')],i=items.indexOf(button);
    let next=items[({ArrowUp:i-1,ArrowDown:i+1,Home:0,End:items.length-1})[e.key]];
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      const other=p.el.querySelector('.gr-column:not([hidden]):not(.gr-'+stack.closest('.gr-column').dataset.set+') .gr-stack');
      const peers=other?.querySelectorAll('.gr-slot');
      if(peers?.length)next=peers[Math.min(i,peers.length-1)];
      else next=items[i+(e.key==='ArrowLeft'?-1:1)];
    }
    if(!next)return;
    e.preventDefault();openOnShelf(p,next.dataset.id,true);
  }


  function setup(type){
    const view=get(type+"View"), cards=get(type+"Cards");
    const el=document.createElement('section');el.className='terrace';el.setAttribute('aria-label','挑选礼物');
    el.innerHTML=`<div class="t-context"></div><div class="t-stage">
      <div class="t-art"><button type="button" data-t="details" class="t-scene" aria-label="查看礼物详情"><span class="t-paint"></span><span class="t-pixel"></span></button><span class="t-sketch">品类示意</span><button type="button" class="gr-look" data-t="enlarge" aria-label="放大查看品类插画" title="看大图"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.2"/><path d="M16 16l5 5M7.4 10.5h6.2M10.5 7.4v6.2"/></svg></button></div>
      <div class="t-story"><div class="t-titlebox" aria-live="polite"></div>
        <div class="gr-plan"></div>
        <div class="t-guide"><div class="t-quote"></div></div>
        <div class="gr-adjust"></div><div class="t-actions"></div><div class="t-more"></div>
      </div><div class="t-check"></div></div>
      <section class="gr-eight gift-lists" aria-label="挑选礼物">
        <div class="gr-track">${listMarkup("ai")}${listMarkup("local")}</div>
      </section>`;
    const empty=document.createElement("div");
    empty.className="gr-skipped";
    empty.hidden=true;
    empty.innerHTML='剩下的礼物都已跳过，可以修改条件或<button type="button">恢复本轮跳过的礼物</button>';
    el.prepend(empty);
    giftCompare.mount(el);
    empty.querySelector("button").onclick=()=>{
      const skipped=p.history.filter(x=>x.action==="owned"||x.action==="skip");
      p.history=p.history.filter(x=>x.action!=="owned"&&x.action!=="skip");
      for(const entry of skipped.reverse())giftCompare.undo(entry);
      render(type);
      el.querySelector(".t-titlebox h2")?.focus();
    };
    const intro=view.querySelector(".results-intro");
    const memo=view.querySelector(".shop-memo");
    const wait=memo.querySelector(".dify-waiting");
    const desk=view.querySelector(".companion");
    memo.className="gr-guidance";memo.removeAttribute("aria-label");
    el.querySelector('.t-guide').prepend(desk);
    el.querySelector('.t-context').append(intro);
    el.querySelector('.gr-eight').before(memo);
    el.querySelector('.gr-ai .gr-stack').before(wait);
    cards.before(el);
    const p={type,view,el,cards,desk,memo,wait,intro,history:[],notice:"",stamp:-1,id:null,pinned:false,expanded:new Set()};
    el.addEventListener("change",e=>{
      if(e.target.matches('.gr-sorting select'))changePage(p,e.target.closest(".gr-column"),0,e.target.value);
    });
    panels.set(type,p);
    const onTap=e=>{
      const reaction=e.target.closest("[data-react]");
      if(reaction) {
        const key=reaction.dataset.react;
        react(p,reaction);
        if(!reaction.isConnected) {
          const target=el.querySelector('[data-react="'+key+'"]')||el.querySelector(".t-titlebox h2");
          target?.focus({preventScroll:true});
        }
        return;
      }
      const b=e.target.closest('[data-t]');if(!b)return;
      const g=lookupGift(type,p.id);
      switch(b.dataset.t){
        case "focus":case "current":case "prev":case "next":case "letter":return railTap(p,b);
        case "ask": return askAbout(g);
        case "pick": return selectGift(type,p.id);

        case "enlarge":return detailOpen(g);
        case "details":{
          const info=el.querySelector('.t-more details');
          if(!info)return detailOpen(g);
          info.open=!info.open;
          if(info.open){info.querySelector('summary').focus({preventScroll:true});info.scrollIntoView({block:'nearest'})}
          return;
        }
        case "question":{
          const q=el.querySelector('.t-sample');q.hidden=!q.hidden;
          b.textContent=q.hidden?'怎么问？':'收起问法';b.setAttribute("aria-expanded",String(!q.hidden));return;
        }
      }
    };
    el.addEventListener("click",onTap);
    el.querySelector('.gr-eight').addEventListener('keydown',e=>railKey(p,e));
    el.querySelector('.t-guide .clerk-pose').addEventListener('click',()=>discuss(lookupGift(type,p.id)),true);
    el.addEventListener('toggle',ev=>{
      if(ev.target.matches('.t-more details')&&ev.target.isConnected){
        if(ev.target.open)p.expanded.add(p.id);else p.expanded.delete(p.id);
      }
    },true);
    return p;
  }
  function mark(type){
    const p=panels.get(type);
    if(!p)return;
    const b=p.el.querySelector('[data-t=pick]');if(!b)return;
    const on=state.selected[type]===p.id;
    b.classList.toggle('is-selected',on);
    b.innerHTML=(on?'✓ 已选':'选这份')+(on?'':icon('next'));
    b.title=on?'点击取消选择':'选择这份礼物';
    b.setAttribute('aria-pressed',String(on));
  }
  function draw(p,motion=false,showCurrent=false){
    const {el,type}=p;
    const g=lookupGift(type,p.id);
    if(!g)return;

    const facts=cardFacts(g),reason=choiceReason(g,facts)||studioAdvice(g,facts),diy=type==="diy",a=subject(g);
    const who=state.result.intent.relation_custom||state.result.intent.relation_label;
    const question=note(g),plainCheck=facts.check||'';
    const model=isAiCard(g);
    const old=el.querySelector('.t-paint');
    for(const layer of el.querySelectorAll('.t-scene .gr-object'))for(const animation of layer.getAnimations({subtree:true}))animation.cancel();
    const image=old.cloneNode(false);
    const drawing=detailProduct(g);
    image.dataset.art=detailArtKey(g);image.innerHTML=drawing;old.replaceWith(image);
    el.querySelector('.t-pixel').innerHTML=drawing;
    el.querySelector('.t-sketch').textContent='品类示意';
    const nameText=name(g),ep=g.experience||{};
    const noteLine=[g.case_matched===true?"相似场景里有人选过":null,diy?g.difficulty:"",diy?giftDisplayCopy(g.fulfillment_estimate):"",ep.city,ep.date_time].filter(Boolean).join(' · ');
    const header=el.querySelector(".t-titlebox");
    const attrList=(Array.isArray(g.decision_attrs)&&g.decision_attrs.length?g.decision_attrs:[]).slice(0,4);
    const chipHtml=attrList.length?`<div class="gr-attr-chips">${attrList.map(a=>`<span class="gr-attr-chip">${es(a)}</span>`).join("")}</div>`:"";
    header.innerHTML=`${noteLine?'<div class="t-sub">'+es(noteLine)+'</div>':''}<div class="t-title-row"><h2 title="${es(nameText)}" tabindex="-1" class="${nameText.length>23?'t-long':nameText.length>13?'t-mid':''}">${es(nameText)}</h2>
        <div class="t-price">${diy?'材料费 ':g.experience?'票价 ':''}${es(facts.price)}</div></div>${chipHtml}`;
    const quote=el.querySelector('.t-quote');
    const aiMatch=(model&&typeof g.why_this==="string")?giftDisplayCopy(g.why_this).trim():"";
    const useAiCopy=Boolean(aiMatch&&aiMatch.length>=16);
    const reasonText=useAiCopy?aiMatch:(reason || (who?'拿不准对方用不用得上？可以和我聊聊。':'想知道这份礼物合不合适？'));
    const toBullets=txt=>String(txt||"")
      .split(/[。！？；\n]+/u)
      .map(s=>s.trim())
      .filter(s=>s.length>=2);
    const reasonItems=toBullets(reasonText);
    const reasonHtml=reasonItems.length>1
      ? `<ul class="gr-reason-bullets">${reasonItems.map(s=>`<li>${es(s)}</li>`).join("")}</ul>`
      : `<p class="gr-reason-line">${es(reasonText)}</p>`;

    // 商品级「留意」：AI 与本地卡片统一展示（暖橙米底色区分），自动去重且过滤已出现在理由里的内容。
    const aiCaution=(model&&typeof g.caution_optimized==="string")?giftDisplayCopy(g.caution_optimized).trim():"";
    const extraTaboos=(Array.isArray(g.taboo_notes)?g.taboo_notes:[])
      .map(tn=>typeof tn==="string"?tn:String((tn&&(tn.note||tn.reason||tn.text))||"").trim())
      .filter(Boolean);
    const localChecks=(!aiCaution&&Array.isArray(facts.checkItems))?facts.checkItems:(!aiCaution&&plainCheck?[plainCheck]:[]);
    const rawCautions=[];
    const pushCaution=s=>{
      const c=String(s||"").trim().replace(/[。；;，,]+$/,"").replace(/[，,]?拿不准时可考虑其他礼物$/,"").trim();
      if(!c||c.length<4)return;
      if(rawCautions.length>=3)return;
      if(_grOverlaps(reasonText,c,2,0.28))return;
      if(/香调|香味|气味|香型/.test(reasonText)&&/香水气味因人而异|气味因人而异/.test(c))return;
      if(rawCautions.some(x=>_grOverlaps(x,c,2,0.35)))return;
      rawCautions.push(c);
    };
    if(aiCaution){
      for(const part of toBullets(aiCaution)) pushCaution(part);
    }
    for(const t of [...extraTaboos, ...localChecks]){
      for(const part of toBullets(t)) pushCaution(part);
    }
    const buyerAsk=(typeof g.buyer_ask==="string")?g.buyer_ask.trim().replace(/^[“”"'「」]+|[“”"'「」]+$/g,""):"" ;
    const askHtml=(buyerAsk&&(diy||!rawCautions.some(c=>_grOverlaps(c,buyerAsk,2,0.45))))
      ? `<div class="gr-buyer-ask"><span class="gr-buyer-ask-label">${diy?"制作前可问":"买前可问"}</span>“${es(buyerAsk)}”</div>`
      : "";
    const cautionHtml=diy?askHtml:(rawCautions.length||askHtml)
      ? `<div class="gr-card-caution">${rawCautions.length?`<span class="gr-card-caution-label">留意</span><ul class="gr-caution-bullets">${rawCautions.map(s=>`<li>${es(s)}</li>`).join("")}</ul>`:""}${askHtml}</div>`
      : "";
    quote.innerHTML=reasonHtml+cautionHtml;

    // 底部场景级「注意事项」栏只保留通用礼仪（礼物寓意/送礼分寸/过敏提醒/贺卡怎么写），清理旧的卡片级补充行。
    const noticeNode=get(diy?"diySceneTaboo":"sceneTaboo");
    const staleExtra=noticeNode?.querySelector(".gr-card-notice-extra");
    if(staleExtra)staleExtra.remove();

    // DIY 仍保留制作提醒。
    const checkParts=Array.isArray(facts.checkItems)?facts.checkItems:(plainCheck?[plainCheck]:[]);
    const checkEl=el.querySelector('.t-check');
    if(diy&&checkParts.length){
      const checkBodyHtml=checkParts.length>1
        ? `<ul class="t-check-list">${checkParts.map(p=>`<li>${es(p)}</li>`).join("")}</ul>`
        : `<span>${es(checkParts[0]||"")}</span>`;
      checkEl.innerHTML='<div class="t-check-inner'+(checkParts.length>1?' is-multi':'')+'"><div class="t-check-head">'+icon('note')+'<b class="gr-attention">制作提醒</b></div><div class="t-check-body">'+checkBodyHtml+(question?` <button type="button" class="t-how" data-t="question" aria-expanded="false">怎么问？</button><p class="t-sample" hidden>“${es(question)}”</p>`:'')+'</div></div>';
    } else {
      checkEl.innerHTML='';
    }
    el.querySelector('.t-actions').innerHTML=`<button type="button" class="t-pick" data-t="pick" data-id="${es(g.product_id)}"></button><button type="button" data-t="letter" data-id="${es(g.product_id)}" aria-haspopup="dialog">${letterGlyph}看贺卡</button><button type="button" data-t="ask" data-id="${es(p.id)}" aria-haspopup="dialog">${icon('ask')}问店主</button>`;
    const more=el.querySelector('.t-more');
    more.innerHTML=diy?diyDetailsHtml(g,true):"";
    const moreDetails=more.querySelector('details');
    if(moreDetails)moreDetails.open=p.expanded.has(p.id);
    drawChoices(p,g);
    renderRail(p,showCurrent);
    giftCompare.sync();
    mark(type);
  
    if(motion&&counterMotion()){
      changePlate(p,motion);
      // The sticky heading must stay opaque while the next description enters behind it.
      for(const n of [...header.children,quote])playFeedback(n,[{opacity:.66,translate:'0 3px'},{opacity:1,translate:'0 0'}],200);
    }
  }
  function focus(type,id,scroll=false,anchored=false){
    const p=panels.get(type),g=lookupGift(type,id);
    if(!p||!g||!choices(type).list.includes(g))return;

    const changed=transfer||departure(p,id);
    transfer=null;
    p.id=id;p.pinned=true;
    discuss(g);draw(p,changed,true);
    if(assistantDialog.open)syncChatContext();
    if(scroll)p.el.querySelector(".t-stage").scrollIntoView({behavior:counterMotion()?"smooth":"instant",block:"start"});
  }
  function render(type){
    const p=panels.get(type)||setup(type);
    const rows=byType(type),isNew=p.stamp!==state.resultStamp;
    if(isNew){p.history=[];p.notice="";p.stamp=state.resultStamp;p.id=null;p.all=false;p.pinned=false;p.expanded.clear();p.el.querySelector('.t-stage').style.removeProperty('--gr-floor');p.view.style.removeProperty('--gr-tail')}
    p.view.classList.toggle("has-terrace",!!rows.length);
    if(!rows.length){
      p.el.hidden=true;p.cards.before(p.wait);
      p.cards.before(p.intro);p.intro.before(p.desk);p.view.classList.remove('show-shelf');
      p.view.classList.add('t-no-match');return;
    }
    p.view.classList.remove('t-no-match');
    p.el.hidden=false;
    if(!p.el.contains(p.wait))p.el.querySelector('.gr-ai .gr-stack').before(p.wait);
    if(!p.el.contains(p.desk)){p.el.querySelector('.t-guide').prepend(p.desk);p.el.querySelector('.t-context').prepend(p.intro)}
    const wasAsking=!!p.el.querySelector(".t-how[aria-expanded=true]");
    const previous=lookupGift(type,p.id);
    const keep=previous&&(p.pinned||p.expanded.has(p.id)||state.selected[type]===p.id||currentInquiry()?.product_id===p.id||p.el.querySelector(".t-how[aria-expanded=true]"));
    const available=choices(type).list;
    // A late ranking may remove every non-skipped choice. Restore only on request.
    p.el.classList.toggle("gr-all-skipped",!available.length);
    p.el.querySelector(".gr-skipped").hidden=!!available.length;
    if(!available.length) {
      p.id=null;
      p.pinned=false;
      renderRail(p);
      return;
    }
    const top=keep&&available.includes(previous)?previous:available[0];
    if(top!==previous)p.notice="";
    const current=p.el.contains(document.activeElement)?document.activeElement:null;
    const action=current?.dataset.t, fid=current?.dataset.id;
    const reaction=current?.dataset.react;
    if(!previous)p.pinned=false;
    p.id=top.product_id;

    draw(p);
    if(wasAsking&&p.id===previous?.product_id){
      const ask=p.el.querySelector(".t-how");
      if(ask){ask.setAttribute("aria-expanded","true");ask.nextElementSibling.hidden=false}
    }
    if(reaction&&!current.isConnected&&!document.querySelector("dialog[open]")){
      p.el.querySelector('[data-react="'+reaction+'"]')?.focus({preventScroll:true});
    }
    if(action&&!current.isConnected&&!document.querySelector("dialog[open]")&&!p.el.contains(document.activeElement)){
      const buttons=[...p.el.querySelectorAll('[data-t]')].filter(b=>b.dataset.t===action);
      (buttons.find(b=>b.dataset.id===fid)||buttons[0])?.focus({preventScroll:true});
    }

  }
  const clearShelfHeight=()=>{for(const p of panels.values()){
    p.el.querySelector('.t-stage').style.removeProperty('--gr-floor');
    p.view.style.removeProperty('--gr-tail');
  }};
  window.addEventListener('resize',clearShelfHeight);
  new MutationObserver(clearShelfHeight).observe(document.documentElement,{attributes:true,attributeFilter:['data-skin']});
  window.terraceRender=render;window.terraceFocus=focus;
  window.terraceName=name;

  window.refreshGiftLists=(moveToCurrent=false)=>{
    const p=panels.get(state.activeView==="diyView"?"diy":"purchased");
    if(p?.stamp===state.resultStamp&&p.id)renderRail(p,moveToCurrent);
  };
  window.terracePickChanged=(type,id)=>{
    const p=panels.get(type);if(!p)return;
    if(id===p.id){
      p.pinned=true;
  
      const btn=p.el.querySelector('[data-t=pick]');
      if(btn&&counterMotion()&&!assistantDialog.open&&!document.querySelector('.parcel-flight,dialog:modal')){
        playFeedback(btn,[{transform:"scale(.95)"},{transform:"scale(1.016)",offset:.64},{transform:"none"}],270);
        const art=get('pickedArt');
        if(art?.getClientRects().length)bounceArt(art);
      }
    }
    mark(type);renderRail(p);
  };
  new MutationObserver(()=>{for(const p of panels.values())if(p.stamp===state.resultStamp&&p.id&&lookupGift(p.type,p.id))draw(p)}).observe(document.documentElement,{attributes:true,attributeFilter:['data-skin']});
})();






// Presentation only. Use the actual item title and class, never interests or advice.
// Keep Terrace's subject(), shortlist, copy and all product records independent.
function detailIconKey(g) {
  const original = giftIllustrations.resolve(g);
  if (!g || g.experience || g.gift_type === "diy") return original;
  const title = String(g.title || g.display_title || g.name || "").replace(/\s+/g, "");
  const category = String(g.category || g.subtype || "").trim();
  const item = title + " " + category;

  if(/^手机支架/.test(category)||/磁吸手机支架|便携手机支架/.test(title))return "stand";
  // Accessories can name the sport or the racket they fit.
  if (/羽毛球|羽球|羽毛拍|球拍|拾球|捡球|收球|扫球|蒸球/.test(item)) {
    if (/[拾捡收扫]球|球收集器|推球杆/.test(item)) return "shuttleSweep";
    if (/蒸球|球加湿器/.test(item)) return "steam";
    if (/球线|拍线|大盘线/.test(item)) return "spool";
    if (/手胶|握把带|吸汗带|缠把带|握把胶|薄款防滑/.test(item) && !/[赠送]手胶/.test(title)) return "overgrip";
    if (!/羽毛球|羽球|羽毛拍/.test(item)) return original;
    if (/护腕|护肘|腕带/.test(item)) return "strap";
    if (/袜/.test(item)) return "socks";
    if (/球鞋|运动鞋|比赛鞋|训练鞋/.test(item)) return "shoe";
    if (/毛巾|汗巾/.test(item)) return "textile";
    if (/球衣|球服|训练服|球裤|短袖/.test(item)) return /^court/.test(original) ? original : "courtTop";
    if (/零钱包|挂件|钥匙扣/.test(item)) return /挂件|钥匙扣/.test(title) ? "tag" : "tote";
    if (/小夜灯|摆件/.test(item)) return /灯/.test(title) ? "lamp" : "decor";
    if (/羽毛球拍.*双拍套装/.test(title) && !/包|袋/.test(title)) return "shuttleRacket";
    if (/球包|拍包|背包|肩包|矩形包|拍袋|球袋|拍套(?!装)|保护[套袋]|收纳袋/.test(item))
      return /双肩|背包|双背/.test(title) && !/手提|单肩/.test(title) ? "courtPack" : "racketCase";
    if (/发球机|喂球|训练器|发球器|球网|球架|球场|配件|拍框|拍柄/.test(item)) return "gift";
    if (/羽毛球拍|羽球拍|羽毛拍/.test(item)) return "shuttleRacket";
  }

  // An included memory card or strap need not be the product being sold.
  if (/相机|拍立得|单反|微单|摄影|镜头|相纸|相片纸|胶片|胶卷|存储卡|补光灯|口袋灯/.test(item)) {
    if (/^书籍$/.test(category)) return "books";
    if (/智能眼镜/.test(category)) return "glasses";
    if (/望远镜|观星/.test(category)) return "scope";
    if (/帽子|头套/.test(title)) return "cap";
    if (/阿胶片/.test(item)) return "food";
    if (/摄影|拍照|拍摄/.test(item) && /几何|展示台|展示架|立方体|木墩|背景板/.test(title)) return "plinth";
    if (/钥匙扣/.test(title)) return "tag";
    if (/相框|画框/.test(item)) return "frame";
    if (/相册|相簿|收纳册|照片收纳|卡册|底片袋|胶片袋|底片收纳/.test(item)) return "album";
    if (/打印机|冲印机|冲印/.test(item)) return "print";
    if (/相纸|相片纸|胶片(?!相机)|胶卷(?!相机)/.test(item) && !/[含赠送配](?:相纸|胶卷|胶片)/.test(title)) return "frame";
    if (/清洁|清洗|除尘|镜头[笔布纸]|气吹|清理棒/.test(item)) return "blower";
    if (/灯罩|闪光灯座/.test(title)) return "gift";
    if (/灯架|灯支架/.test(title)) return "tripod";
    if (/补光灯|摄影灯|口袋灯|外拍灯|拍摄灯|影室灯|闪光灯/.test(item)) return "flash";
    if (/脚架|三角架|自拍杆|支架|手机架|云台/.test(item) && !/相机背带/.test(category)) return "tripod";
    if (/相机[腕背肩]带|快挂背心|相机包肩带|替换带/.test(item)) return "strap";
    if (/阅读器|电子书|电纸书/.test(title)) return "tote";
    if (/微单/.test(item) && /内胆|ibox/i.test(title)) return "bag";
    if (/防水箱|收纳箱/.test(title)) return "box";
    if (/相机包|摄影包|单反包|微单包|镜头包|(?:相机|摄影|镜头)(?:收纳|内胆|单肩|双肩|斜挎|背)包/.test(item)) return "bag";
    if (/肩带|腕带|背带|快拆扣|挂绳|手绳/.test(item)) return "strap";
    if (/存储卡|储存卡|内存卡|读卡器|SD卡|TF卡|microSD|SDXC/i.test(item)) {
      if (/存储卡|读卡器/.test(category)) return "card";
      if ((category === "运动相机" && /运动相机$/.test(title)) ||
          /相机.*[配含赠送](?:\d+GB?)?(?:内存卡|存储卡|SD卡|TF卡)/i.test(title)) return "camera";
      return "card";
    }
    if (/充电器|相机电池/.test(item)) return "power";
    if (/配件|保护壳|贴膜|镜头盖|滤镜|遮光罩|摄影道具/.test(item)) return "gift";
  }

  // A coffee scale, consumable or carafe takes priority over brewing keywords.
  if (/咖啡|手冲|滤杯|滤纸|磨豆|分享壶|鹅颈壶/.test(item)) {
    if (/电子[秤称]|[计称]重器|计时[秤称]|咖啡.{0,8}[秤称]|手冲.{0,8}[秤称]|厨房秤/.test(item)) return "scale";
    if (/滤纸|过滤纸/.test(item) && !/手冲套装/.test(category)) return "filterSheet";
    if (/除垢|清洗液|气瓶/.test(title)) return "bottle";
    if (/滤杯托|滤杯支架/.test(title)) return "gift";
    if (/手冲套装/.test(category) && /滤杯|过滤杯|V60|漏斗/i.test(title)) return "filter";
    if (/分享壶/.test(category) || /冷萃壶|云朵壶|奶泡壶|玻璃壶|咖啡壶\/茶壶/.test(title)) return "server";
    if (/咖啡滤杯/.test(category)) return "filter";
    if (/分享壶|咖啡下壶/.test(title)) return "server";
    if (/手冲壶/.test(category)) return "kettle";
    if (/手冲壶|细[嘴口]壶|鹅颈壶|手冲咖啡壶/.test(title) && !/磨豆机|手磨咖啡机/.test(title)) return "kettle";
    if (/滤杯|过滤杯|蛋糕杯/.test(title)) return "filter";
    if (/磨豆机|手磨咖啡机|咖啡研磨机/.test(title)) return "grinder";
    if (/咖啡机/.test(title)) return "espresso";
    if (/旅行箱/.test(title)) return "travel";
    if (/手冲套装/.test(category) || /手冲咖啡(?:套装|全套)/.test(title)) return "filter";
    if (/咖啡厅/.test(title) && /干花/.test(title)) return "flower";
    if (/咖啡花束/.test(title)) return "flower";
    if (/带盖罐/.test(title)) return "box";
    if (/打沫器/.test(title)) return "kitchen";
    if (/保温杯/.test(title)) return "bottle";
  }
  if (/鲜花饼|棉花糖/.test(title)) return original;
  if (/曲奇|饼干/.test(item) && !/模具|饼干盒/.test(title)) return "cookie";
  if (/键盘/.test(item) && /茶轴/.test(title)) return "keyboard";
  if (/茶包|袋泡茶/.test(title)) return "infusion";
  if (/茶具收纳盒|茶叶盒/.test(title)) return "box";
  if (/茶具托盘|茶滤$/.test(title)) return "kitchen";
  if (/茶杯|主人杯|茶具.*单杯|杯子.*茶具/.test(title) && !/茶壶|茶具套装|一壶/.test(title)) return /保温|随行/.test(title) ? "bottle" : "cup";
  if (/茶壶|茶具|一壶.{1,2}杯/.test(title) && !/咖啡/.test(title)) return "teapot";
  return original;
}

// Only choose a painted scene when the depicted object itself is identifiable.
// All other items use detailIconKey() as the vector subject of the wrap scene.
function detailArtKey(g) {
  if (!g || g.experience || g.gift_type === "diy") return "wrap";
  const title = String(g.title || g.display_title || g.name || "").replace(/\s+/g, "");
  const category = String(g.category || g.subtype || "").trim();
  const item = title + " " + category;
  switch (detailIconKey(g)) {
    case "bird": case "shuttleTin":
      if (category === "羽毛球" || /羽毛球$|耐打|比赛用球|训练用球|鸭毛球|鹅毛球|尼龙球|筒装|\d+[支只个]装/.test(title)) return "bird";
      break;
    case "courtPack": case "racketCase": case "kitbag":
      if (/羽毛球|羽球/.test(item) && !/拍套(?!装)|绒布袋|保护[套袋]|收纳袋|拍袋|抽绳/.test(title)) return "bag";
      break;
    case "shuttleRacket": return "racket";
    case "scale": if (/咖啡|手冲/.test(item)) return "scale"; break;
    case "filter": if (/手冲|咖啡|滴滤|V60|折纸滤杯/i.test(item)) return "coffee"; break;
    case "kettle": if (/手冲|鹅颈壶|细[口嘴]壶/.test(item)) return "kettle"; break;
    case "bag": if (/相机|摄影|单反|微单|镜头包/.test(item)) return "camerabag"; break;
    case "flash": if (/补光灯|摄影灯|口袋灯|拍摄灯|影室灯|外拍灯/.test(item)) return "light"; break;
    case "camera": case "foldCamera":
      if (/相机|拍立得|微单|单反/.test(item) && !/相机镜头|镜头(?!相机)|望远镜|手机夹/.test(title)) return "camera";
      break;
    case "cookie": if (/曲奇|饼干/.test(item) && !/模具|饼干盒|鲜花饼|棉花糖/.test(title)) return "cookies"; break;
    case "teapot": if (/茶壶|茶具|一壶.{1,2}杯/.test(title) && !/配件|茶具托盘|养生壶|电热水壶/.test(title)) return "tea"; break;
  }
  return "wrap";
}

// One set of clear category illustrations for both skins. Never synthesize a product photo.
// Keep one SVG definition per category. The shelf, dock, chat and flying
// selection share the same artwork. A file export needs a self-contained SVG.
function detailMiniature(card,standalone=false,key=detailArtKey(card)) {
  if(key==="wrap"||!document.body)return "";
  const id="gr-art-"+key;
  let symbol=document.getElementById(id);
  if(!symbol) {
    const ns="http://www.w3.org/2000/svg";
    let library=document.getElementById("gr-plates");
    if(!library){
      library=document.createElementNS(ns,"svg");
      library.id="gr-plates";
      library.setAttribute("aria-hidden","true");
      library.style.cssText="position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none";
      document.body.append(library);
    }
    const node=document.createElement("span");
    node.className="gr-object";node.dataset.prop=key;
    node.style.cssText="position:fixed;visibility:hidden";
    document.body.append(node);
    const style=getComputedStyle(node);
    const val=name=>style.getPropertyValue("--"+name).trim();
    const url=val("art").match(/^url\(["']?(data:image\/(?:webp|svg\+xml);base64,[a-z0-9+/=]+)["']?\)$/i)?.[1];
    const number=name=>parseFloat(val(name))||0, size=val("z")==="contain"?100:200;
    const x=-number("x"),y=-number("y");
    node.remove();
    if(!url)return "";
    symbol=document.createElementNS(ns,"symbol");symbol.id=id;
    symbol.setAttribute("viewBox","0 0 100 100");
    const img=document.createElementNS(ns,"image");
    for(const [k,v] of Object.entries({x,y,href:url,width:size,height:size}))img.setAttribute(k,v);
    symbol.append(img);library.append(symbol);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="gr-mini" viewBox="0 0 100 100" aria-hidden="true">${standalone?symbol.innerHTML:'<use href="#'+id+'"/>'}</svg>`;
}
function detailProduct(card) {return grIndex.art(card)}
function detailOpen(card) {
  let sheet=document.getElementById("detailPlate");
  if(!sheet) {
    sheet=document.createElement("dialog");
    sheet.id="detailPlate";
    sheet.setAttribute("aria-labelledby","detailCaption");
    sheet.innerHTML=`<div class="gr-paper"><div class="gr-proof"></div><footer><strong id="detailCaption"></strong><small>品类插画，仅供参考</small></footer><button type="button" aria-label="关闭大图" autofocus><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button></div>`;
    document.body.append(sheet);
    sheet.querySelector("button").onclick=()=>sheet.close();
    sheet.addEventListener("click",e=>{if(e.target===sheet)sheet.close()});
    sheet.addEventListener("close",()=>{if(!sheet.open)sheet.querySelector(".gr-proof").replaceChildren()});
  }
  sheet.querySelector(".gr-proof").innerHTML=detailProduct(card);
  sheet.querySelector("strong").textContent=giftCatalogName(card)||card.display_title||card.title||card.name||"礼物";
  if(!sheet.open)sheet.showModal();
}

// A card can be opened, edited or packed while a Dify job is still running.
// Merge the new choice by product ID, without changing a touched draft or the export.
function reconcileGreeting(card){
  if(letterDraftStamp!==state.resultStamp)return;
  const d=letterDrafts.get("id:"+card.product_id);if(!d)return;
  d.candidate=card;
  const line=String(card.card_message||"").trim();
  if(!line||d.received===line||d.options.custom.includes(line))return;
  const b=cardBook(d,"custom");
  d.received=line;b.automatic=true;
  const showing=letterDialog.open&&letterCardState===d;
  const i=keepCardLine(d,"custom",line,state.result?.flow_sample?"示例":"AI");
  const follow=!d.touched&&!d.exported&&!d.protect&&!b.pending&&d.styleIndices.custom===0&&
    (!showing||(!letterDialog.classList.contains("unboxing")&&document.activeElement!==letterMessage&&!postProof.open));
  if(follow)d.styleIndices.custom=i;
  if(showing&&d.currentStyle==="custom"){
    if(follow){letterGift=card;renderLetterCardContent();studioReady()}
    else paintCardTools();
  }
}
function labelGreeting(){
  if(letterCardState)paintCardTools();
}

// Presentation-only names. Identity and the complete merchant title remain on the product.
function giftCatalogName(g) {
  if (!g || g.gift_type === "diy" || g.experience) return "";
  const clean = String(g.display_title || g.title || "").trim();
  return (clean && clean.length <= 24) ? clean : "";
}
function studioName(g,fallback){
  const catalogTitle=giftCatalogName(g); if(catalogTitle)return catalogTitle;
  if(!g||g.gift_type==="diy"||g.experience)return fallback;
  const raw=String(g.title||fallback||"").trim();
  const clean=t=>t.replace(/\s+/g," ").replace(/^[\s·|｜,，/、:：-]+|[\s·|｜,，/、:：-]+$/g,"").trim();
  const whole=clean(raw.replace(/【(?:正品|官方|送礼|旗舰店|新品|爆款|现货|热卖|包邮)[^】]*】/g,"").replace(/^正版\s+/,"").replace(/威克多VICTOR|VICTOR威克多/gi,"威克多"));
  if(!whole)return fallback;
  const first=clean(whole.split(/[（(]/)[0]);
  if(/羽毛球短袖/.test(first))return clean(first.slice(0,first.indexOf("羽毛球短袖")+5));
  if(/羽毛球鞋/.test(first)&&first.length>10)return clean(first.slice(0,first.indexOf("羽毛球鞋")+4));
  if(/阅读架书书立/.test(first))return clean(first.split('架书书立')[0]+'架');
  const format=t=>clean(t.replace(/([\u4e00-\u9fff])([a-zA-Z]{2,})/g,'$1 $2').replace(/([A-Za-z0-9+])([\u4e00-\u9fff])/g,'$1 $2')).replace(/\s+/g,' ');
  if(/网球包羽毛球拍?包|羽毛球拍?包网球包/.test(first)){
    const brand=clean(first.split(/羽毛球拍?包|网球包/)[0]);
    return format((brand.length<14?brand:"")+(first.includes("单肩")?"单肩":"")+"球包");
  }
  if(g.category==="羽毛球"&&/^羽毛球鹅毛/.test(first)&&first.length>20){
    const qty=first.match(/\d+只装/)?.[0];
    return "鹅毛羽毛球"+(qty?" · "+qty:"");
  }
  if(detailIconKey(g)==="overgrip"){
    const stem=clean(first.split(/羽毛球拍|网球拍|手胶|吸汗带|缠把带|握把带|握把胶/)[0]).replace(/([A-Za-z]+)\/[\u4e00-\u9fff]+/,"$1");
    const accessory=whole.includes("手胶")?"球拍手胶":(whole.match(/吸汗带|缠把带|握把带|握把胶/)?.[0]||"握把带");
    return format((stem.length<=17?stem:"")+accessory);
  }
  if(/护手霜[\s、+＋和与]+身体乳/.test(whole))return format((first.match(/(?:冷荔枝玫瑰|玫瑰|小狗|白茶|桂花)/)?.[0]||"")+"护手霜与身体乳");
  if(/手工diy.*干花压花相框/i.test(whole))return '干花压花相框';
  if(/故宫淘宝[｜|]/.test(whole)&&whole.includes('书签'))return format(whole.split(/[｜|]/)[1].split('书签')[0]+'书签');
  if(/MA38/i.test(whole)&&/手机支架|手机夹/.test(whole))return (whole.includes('优篮子')?'优篮子 ':'')+'MA38 '+(whole.includes('磁吸')?'磁吸':'')+'手机支架';
  if(first.length>=4&&first.length<=18&&!/送礼|生日礼|新年礼|男女|伴手礼|小众|闺蜜|实用|202\d|包邮/.test(first))return format(first);
  const base=first.length>=4?first:whole;
  const named=base.match(/扩香石香薰礼盒|护颈枕|香薰蜡烛礼盒|香薰蜡烛|香氛礼盒|香薰礼盒|香水礼盒|护肤套装|彩妆套装|化妆品套装|香包|护手霜|手账礼盒|压花相框|陶瓷滤杯|手冲咖啡壶|咖啡电子秤|手动磨豆机|手摇磨豆机|电子秤|手冲滤杯|分享壶|书签|阅读架|台灯|夹子灯|阅读灯|设定集|蓝牙耳机|入耳式耳机|耳机|移动电源|游戏机|相机包|镜头包|摄影包|三脚架|手机支架|电动气吹|肩带腕带二合一|补光灯|拍立得相纸|保温杯|主人杯|马克杯|茶杯礼盒|花茶礼盒|手账本|羽毛球蒸球器|羽毛球拍|羽毛球包|羽毛球鞋|羽毛球服|羽毛球背包|睡衣礼盒|睡衣|手链|项链|发夹|热敷眼罩|礼品套装/);
  if(named){
    const end=named.index+named[0].length;
    const start=clean(base.slice(0,named.index).replace(/^(?:手工diy|礼品|正品)/i,""));
    const model=base.slice(end).match(/^[A-Za-z]{1,5}\d{3,6}/)?.[0]||"";
    const useful=!/送女|生日礼|新年礼|女友|礼物|礼品|实用|高级感|全套|同款|小众/.test(start)&&start.length<=17;
    const title=(useful?start:"")+named[0]+model;
    if(title.length>=3&&title.length<=24)return format(title);
  }
  const n=clean(String(fallback||"").split(/[（(]/)[0]);
  if(n.length>=3&&n.length<=22&&!/生日礼|送男|送女|礼物送|小众|202\d|男女通用/.test(n))return format(n);
  const cut=clean(base.split(/生日礼物|送男友|送女|送闺蜜|新年礼|送长辈|过年礼物|女朋友|男朋友|旗舰店|[\s,，]送|小众|高级感|实用礼物/)[0]);
  if(cut.length>=4&&cut.length<=24)return format(cut);
  const cat=String(g.category||"").trim();
  if(cat.length>1&&cat.length<12&&base.includes(cat)&&!/综合|其他|美妆个护|家居日用|礼品|摆件|数码$|实用|食品$|文创书籍/.test(cat)){
    const i=base.indexOf(cat);
    if(i>0&&i+cat.length<=22&&!/套|包|器|座|卡|线|架|垫|带|罩|配件|保护|收纳/.test(base[i+cat.length]||''))return format(base.slice(0,i+cat.length));
  }
  const display=String(g.display_title||'').trim();
  if(display.length>3&&display.length<=22&&(!cat||!raw.includes(cat)||display.includes(cat))&&!/生日礼物|送女|送男|[（(]$/.test(display))return format(display);
  if(cat.length>=2&&cat.length<=10&&raw.includes(cat)&&raw.indexOf(cat)>0&&raw.indexOf(cat)<26&&raw.indexOf(cat)+cat.length>21)return format(raw.slice(0,raw.indexOf(cat)+cat.length));
  return format(Array.from(base).length<=24?base:Array.from(base).slice(0,21).join('').replace(/[、,，|（\-\/\s]+$/,'')+'…');
}
function studioShort(g,full,list){
  if(full.length<=8||g.gift_type==='diy'||g.experience)return full;
  const bits=full.replace(/\s/g,'').match(/袖珍数码相机|数码相机|CCD相机|相机包|手机支架|相机肩带|三脚架|电动气吹|镜头包|耳机|护手霜与身体乳|睡衣礼盒|扩香石|香薰蜡烛|香氛礼盒|护肤套装|化妆品套装|个性化照片书|护颈枕|相框|茶杯礼盒|花茶礼盒|咖啡电子秤|分享壶|陶瓷滤杯|咖啡壶|手冲壶|磨豆机|羽毛球蒸球器|羽毛球拍|羽毛球背包|羽毛球包|羽毛球鞋|拾球器|收球神器|羽毛球服|书签|手账礼盒|阅读架|(?:阅读|夹子)灯|设定集|游戏机|蓝牙音箱/);
  if(bits&&!list.some(x=>x!==g&&(x.title||'').includes(bits[0])))return bits[0];
  return full;
}
// Do not feed editorial examples back into the workflow as facts.
function studioCopy(g){
  if(!g||g.experience)return null;
  const text=String(g.title||g.name||'')+' '+(g.category||'');
  const rows=[
    [/睡衣|家居服/,'先看看对方常穿的睡衣是宽松款还是合身款。尺码拿不准，留一张换货凭证会更贴心。','忙完一天，换上舒服的衣服，今晚早点休息吧。'],
    [/护手霜|身体乳/,'如果对方习惯用无香款，先确认一下能不能接受这款香味。','把一点香气留在手边，忙起来也记得照顾自己。'],
    [/香水[（(]/,'如果不确定对方平时喜欢的味道，可以先挑一支小容量的。','愿今天这份好心情，和喜欢的香气一起留得久一点。'],
    [/香薰蜡烛|香氛蜡烛|蜡片/,'喜欢烛光的人会享受点蜡烛的过程。住处不方便用明火的话，可以看看香薰片。','愿夜里留给自己的那一点时间，安静又自在。'],
    [/扩香石|香包|香囊/,'挑个对方熟悉的味道。香味很私人，可以先聊聊平时最喜欢哪种花香。','留一缕喜欢的香气，给平常的日子做个小记号。'],
    [/护肤套装|护肤品|水乳霜/,'看看对方洗手台上常用的是哪一款。有固定习惯的话，照着原款挑会更合适。','愿每天清早照镜子时，都能看见一个好心情。'],
    [/化妆品|彩妆|口红/,'如果不清楚常用色号，可以先看看对方随身带的那支。','今天就挑最喜欢的颜色，出门去见想见的人。'],
    [/香水|香氛|扩香|香薰/,'比起只看香调名字，我会先问问对方喜欢清淡一点，还是留香久一点。','愿偶尔闻到这缕香气，也会想起今天的好心情。'],
    [/笔记本电脑|平板电脑/,'先确认经常用到的软件和配件支不支持这台设备。','愿那些一直想动手的点子，都有机会慢慢做出来。'],
    [/书签|书夹/,'可以把它夹在一本想推荐的书里，再写下最想让对方读到的那一页。','下次读到喜欢的句子，记得也讲给我听。'],
    [/手账|手帐|笔记本|钢笔/,'在第一页写下一件想和对方一起做的事，剩下的空白留给对方。','愿纸上写下的期待，一件一件都有回音。'],
    [/相框|照片书|纪念册|相册/,'挑一张对方自己也喜欢的照片，背面留一行拍摄那天的日期。','愿以后的相册里，装满笑到眯起眼睛的瞬间。'],
    [/阅读灯|台灯|夹子灯/,'先看看对方通常在哪儿看书，再决定是放在桌上还是夹在书边。','愿夜里总有一盏灯，陪你读完舍不得放下的那一页。'],
    [/阅读架|书立|书架/,'先量一量桌面能空出多宽，再看看平时读的书有多厚。','愿书桌上总有一本，让你盼着回家继续读的书。'],
    [/翻译|设定集|画册|漫画|图书|书籍/,'先看看收藏里有没有这一本。喜欢的作者、版本和装帧，都是挑书的线索。','翻开这一页，去看看还没去过的世界吧。'],
    [/三脚架|手机支架/,'常一个人出门拍照的话，这件能帮上忙。先确认设备重量和固定方式。','愿你也常常走进镜头，和喜欢的风景合一张影。'],
    [/背带|相机肩带|腕带/,'先看相机的挂扣和重量，再选适合肩背或手持的款式。','挂上相机出门吧，希望今天遇见的光正好。'],
    [/气吹|镜头布|镜头刷|清洁套装/,'经常带相机出门，收纳包里给清洁小工具留一点位置很实用。','愿镜头里的风景，总像雨后初晴一样清亮。'],
    [/相机包|摄影包|镜头包|内胆包/,'先问问平时会带几只镜头，再核对包的内尺寸和隔层。','带上相机轻装出发，路上遇到好风景就停一停。'],
    [/相机|拍立得/,'如果喜欢随手拍，先留意机身大小和日常使用成本。','愿这一年按下快门的瞬间，都是想好好收藏的日子。'],
    [/咖啡电子秤|咖啡秤|手冲秤/,'想复现一次好喝的配方时，记下每次的粉量和注水量就很有用。','愿每个不用赶时间的早晨，咖啡的浓淡都刚刚好。'],
    [/磨豆机|磨豆器/,'先问对方用手冲还是意式，磨豆机的粗细调节得跟冲煮方式合得来。','从磨豆的香气里，慢悠悠地开始新的一天吧。'],
    [/分享壶/,'常和朋友一起喝咖啡的话，看看一壶平时要分几杯。','下次冲咖啡，给我也留一杯，好吗？'],
    [/咖啡滤杯|陶瓷滤杯|滤杯/,'对方平时用什么形状的滤纸？滤杯和手边的滤纸合用，拆开就能试。','愿每一次慢慢滴落，都换来一杯值得等的咖啡。'],
    [/手冲壶|手冲咖啡壶/,'习惯手冲的人会在意水流好不好控制。先了解常冲几人份，再挑容量。','水慢慢注，咖啡慢慢喝，自己的时间也多留一点。'],
    [/羽毛球包|羽毛球背包|球拍包/,'除了能放下几支拍，也可以问问平常会不会把球鞋一起带上。','装好球拍，带上好心情，下一场我来约。'],
    [/收球|拾球/,'常做多球练习的话，捡球能省不少弯腰的工夫。偶尔约球就未必需要。','愿以后在球场上，多一点畅快挥拍的时间。'],
    [/蒸球器/,'先问问球友有没有给球加湿的习惯，免得送到手后一直闲着。','愿你每次去球场，都有好球，也有好搭档。'],
    [/羽毛球拍|羽球拍/,'知道对方惯用的拍重和握把尺寸，再挑新拍会更稳妥。','希望新球拍越打越顺手，下次一起上场试试。'],
    [/羽毛球鞋|运动鞋|跑鞋/,'运动鞋的脚感很重要，确认脚型和常穿尺码，也留意能不能换码。','愿每一次起步都轻快，每一场球都尽兴。'],
    [/羽毛球服|运动服|速干衣/,'选一件常穿的运动上衣对一下尺寸，比只看身高更准。','汗可以尽情流，回家路上记得给自己买瓶喜欢的饮料。'],
    [/羽毛球|羽球/,'如果常约球，可以从对方正在用的球筒上找型号。','下次打完球，一起去吃顿好的吧。'],
    [/旅行枕|护颈枕/,'常坐高铁或飞机的话，可以先看看收起来占不占地方。','下次在路上安心打个盹，醒来就是想去的地方。'],
    [/耳机|音箱|音响/,'平常在通勤路上听，还是在房间里放？使用的地方决定了什么最重要。','把最近喜欢的歌放给你听，也等你分享下一首。'],
    [/游戏机|掌机|手柄/,'先问问对方最想玩的游戏，再确认设备支不支持。','愿总能抽出一点时间，痛痛快快地玩上一局。'],
    [/微景观|盆栽|绿植/,'先看看窗边的光照和桌面大小，再决定适合养什么植物。','给桌上添一点绿，愿你也有时间慢慢等一片新叶。'],
    [/茶杯|马克杯|保温杯|茶具/,'挑杯子时，留意平时一杯喝多少、杯口和把手用起来顺不顺手。','愿手边总有一杯温热的茶，身边总有聊得来的人。'],
    [/花茶|茶叶|茶饮|手作茶包/,'留意平时爱喝的口味，配料里也别漏看需要避开的食材。','愿常有闲暇，泡壶喜欢的茶，慢慢喝完。'],
    [/巧克力|饼干|曲奇|果酱|糕点|坚果/,'先确认有没有忌口。散装或手作的点心，可以把配料和制作日期一起写上。','愿你今天吃到的这一口，刚好是最喜欢的甜度。'],
    [/项链|吊坠|首饰|耳环/,'看一看平时最常戴的款式，材质和长度也一起确认。','愿每次戴上它，都想起一件让你开心的小事。'],
    [/鲜花|花束/,'如果见面后还要到处走，选一束方便拿的小花会更合适。','把今天的花送给你，愿这一周都有好心情。']
  ];
  return rows.find(row=>row[0].test(text))||null;
}
// One stable suggestion per visible gift, without claiming any Dify authorship.
function studioGreeting(g,occasion,formal){
  if(!g||g.card_message)return "";
  const intro=/生日/.test(occasion)?"生日快乐！":/毕业/.test(occasion)?"毕业快乐！":/入职/.test(occasion)?"祝新工作顺利！":/答谢|感谢/.test(occasion)?"谢谢你的照顾。":/节日/.test(occasion)?"节日快乐！":/庆祝/.test(occasion)?"真替你高兴！":"";
  const spare=[
    '愿你往后的日子里，时常有意料之外的好消息。',
    '愿忙碌的日子里，也总有一段留给自己的时间。',
    '这份小小的心意送给你，希望拆开的这一刻你会笑。',
    '愿你总有说得来的人相伴，做喜欢的事也能尽兴。',
    '挑这份礼物的时候，想的是你收到它的样子。希望你喜欢。',
    '愿你走过的路上，有想看的风景，也有可以停下来的地方。',
    '把这份礼物和一句祝福放在一起，愿你平安顺心。',
    '愿你最近惦记的事，很快就有好结果。'
  ];
  const special=[
    [/羽毛球包|羽毛球背包|球拍包/,'收好球拍，一起出发。愿每一次赴约都能打得尽兴。'],
    [/短袖|速干|训练服/,'愿你在球场上忘掉烦恼，痛痛快快地出一身汗。'],
    [/羽毛球|羽球/,'愿你总能约到好球友，打到尽兴再回家。'],
    [/磨豆机|磨豆器/,'让新鲜的咖啡香，替你叫醒下一个好天气。'],
    [/滤纸|滤杯|咖啡|手冲/,'愿每个周末，都有时间给自己好好冲一杯。'],
    [/三脚架|支架|自拍杆/,'架好镜头，留张合照吧。愿照片里的我们都笑得开怀。'],
    [/相机包|内胆包|摄影包|镜头包/,'愿你每趟出门，回来时都带着满满的好风景。'],
    [/相机|镜头|摄影/,'留一点时间给沿途的风景，也留几张照片给自己。'],
    [/扩香石|香薰石/,'愿你推开家门的时候，就闻到自己喜欢的味道。'],
    [/香氛|香薰|香水|香包|香囊|蜡烛/,'愿你总有一个舒服的小角落，放下手边的忙碌。'],
    [/书架|书立|阅读|书签|画册|画集/,'愿你翻过的每一页，都藏着一点新的惊喜。'],
    [/靠垫|懒人沙发|护腰/,'愿你能舒服地窝上一下午，做点自己喜欢的事。']
  ];
  const say=s=>formal?(intro+s).replaceAll("你","您"):intro+s;
  const cards=state.result?.candidates||[];
  const order=window.counterShelf?.(g.gift_type||'purchased')||[];
  const used=new Set(cards.map(c=>String(c.card_message||'').trim()).filter(Boolean));
  const seen=new Set();
  for(const x of [...order,...cards,g]){
    if(x.card_message||seen.has(x.product_id))continue;
    seen.add(x.product_id);
    const alt=special.filter(([re])=>re.test(x.title||x.name||'')).map(r=>r[1]);
    const pool=[studioCopy(x)?.[2],...alt,...spare].filter(s=>s&&!(formal&&/我来约|一起去吃|下次一起|给我也|里的我们/.test(s)));
    const line=say(pool.find(s=>!used.has(say(s)))||pool[0]);
    if(x.product_id===g.product_id)return line;
    used.add(line);
  }
  return "";
}
function studioAdvice(g,facts){
  if(facts.reason)return facts.reason;
  if(g.experience)return "先和对方约定哪天有空，再一起看场次。挑好时间，比猜一个惊喜更省心。";
  if(g.gift_type==='diy'){
    return Number(g.prep_days)>1?'把制作和晾干的时间也算进去。可以先写好卡片，做好后一起装进盒子。':'在卡片里写下为什么想亲手做这份礼物，和成品放在一起。';
  }
  if(studioCopy(g))return studioCopy(g)[1];
  const intent=state.result?.intent||{};
  if(intent.occasion==='graduation')return "毕业时经常要搬东西。送之前，想想它能不能轻松放进行李箱。";
  if(intent.recipient_relation==='colleague')return "要是在办公室送，我会选方便带走、也方便私下收下的那一件。";
  if(intent.occasion==='birthday')return "可以在贺卡里写一句，为什么第一眼看到它就想到了对方。";
  return "先想想对方会在哪儿用上它。要是已经有了相似的，可以和另外两件比一比。";
}
function studioParcelTip(){
  const draft=letterCardState;
  const g=draft?.candidate;
  if(!letterDialog.open||!letterDialog.classList.contains('unboxing')||!g)return;
  const scene=state.result?.scene_taboo_summary||{};
  const actual=state.result?.candidates.find(x=>x.product_id===g.product_id);
  const hint=actual?cardFacts(actual).check:'';
  const sceneText=giftDisplayCopy(cleanChatText(scene.ai_note||'')).replace(/[*#]+/g,'').trim()
    ||giftDisplayCopy(scene.items?.find(i=>i?.note)?.note||'')||localEtiquette(state.result?.intent||{});
  const text=[hint,sceneText].filter(Boolean).map(v=>v.trim().replace(/[。；]+$/,'')+'。');
  const short=[...new Set(text)].join(' ');
  for(const d of $$('.gr-handover')){
    d.hidden=!actual||!short;d.querySelector('p').textContent=short;
    d.querySelector('summary span').textContent=short.split(/[。！？；\n]/)[0];
  }
}
function studioReady(){
 const g=letterCardState?.candidate;
 const id=g?.product_id;
 const eligible=!!currentLetterGift();
 const go=$("#grWrapHere");
 go.disabled=!eligible;go.hidden=!eligible||letterDialog.classList.contains("unboxing");
 const selected=state.selected[g?.gift_type];
 const replace=!!selected && selected!==id;
 const target=g&&window.terraceName?.(g)||letterCardState?.cleanTitle;
 go.firstChild.textContent=replace?"改选并打包 ":selected?"确认打包 ":"选这份并打包 ";
 go.title=replace?"改选「"+target+"」并打包，原贺卡草稿仍保留":"打包「"+target+"」";
 const style=$("#letterStyleTabs [data-style=custom]");
 style.textContent="随礼";
 paintCardTools();
 for(const d of $$('.gr-handover'))d.open=false;
 studioParcelTip();
}
$("#grWrapHere").addEventListener("click",()=>{
 const draft=letterCardState;
 if(!draft||letterDraftStamp!==state.resultStamp||letterDialog.classList.contains('unboxing'))return;
  draft.protect=(draft.protect||0)+1;
 const g=currentLetterGift();
 if(!g)return renderLetterFeedback('推荐刚更新过，这件已经不在列表里了。');
 const type=g.gift_type;
 if(type+'View'!==state.activeView)setView(type+'View');
 if(state.selected[type]!==g.product_id)selectGift(type,g.product_id);
 if(state.selected[type]!==g.product_id)return;
 // Do not tear down or reopen the native modal. Keep its draft, signature and ribbon.
 setupLetter(g,true,true);letterDialog.scrollTop=0;studioReady();
});
$("#grUndo").onclick=()=>{
 const d=letterCardState, prior=d?.lastChange;if(!prior)return;
 const now={recipient:d.recipient,signature:d.signature,style:d.currentStyle,n:d.styleIndices[d.currentStyle],text:letterMessage.innerText,source:cardBook(d).source[d.styleIndices[d.currentStyle]]};
  d.protect=(d.protect||0)+1;
  cardBook(d,prior.style).source[prior.n]=prior.source;
 d.options[prior.style][prior.n]=prior.text;d.currentStyle=prior.style;d.styleIndices[prior.style]=prior.n;
 letterRecipient.textContent=d.recipient=prior.recipient;
 letterSignature.textContent=d.signature=prior.signature;
 d.lastChange=now;d.redo=!d.redo;d.touched=true;
 renderLetterCardContent();studioUndoLabel();
};
function studioUndoLabel(){
 const d=letterCardState,b=$("#grUndo");b.hidden=!d?.lastChange;
 b.textContent=d?.redo?'重做':'撤销编辑';
}
function studioSnapshot(event){
 const d=letterCardState;
 if(!d||![letterRecipient,letterSignature,letterMessage].includes(event.target))return;
 if(d.lastChange&&!d.redo&&d.editNode===event.target&&d.lastChange.style===d.currentStyle&&d.lastChange.n===d.styleIndices[d.currentStyle])return;
 d.editNode=event.target;d.redo=false;
 d.lastChange={recipient:d.recipient,signature:d.signature,style:d.currentStyle,n:d.styleIndices[d.currentStyle],text:d.options[d.currentStyle][d.styleIndices[d.currentStyle]],source:cardBook(d).source[d.styleIndices[d.currentStyle]]};
 studioUndoLabel();
}
letterDialog.addEventListener('focusout',ev=>{if(letterCardState&&[letterRecipient,letterSignature,letterMessage].includes(ev.target))letterCardState.editNode=null});
letterDialog.addEventListener('input',studioSnapshot,true);
// R8. An opt-in is scoped to an open draft, this round and one product.
// A tab keeps only opaque withdrawal receipts and their times after refresh.
const choiceBook = (() => {
  const disabled = {start(){}, sync(){}};
  if(location.protocol==="file:" || !["127.0.0.1","localhost","[::1]"].includes(location.hostname)) return disabled;
  const stamp = "GiftRight.caseReceipts.v1";
  const entries = new Map(), busy = new Set(), notices = new Map();
  let draft = null, persistent = true;
  try {
    const rows=JSON.parse(sessionStorage.getItem(stamp) || "[]");
    if(Array.isArray(rows))for(const row of rows){
      if(typeof row?.receipt==="string" && Number.isFinite(row.time))entries.set(row.receipt,row);
    }
  } catch {persistent=false}
  cardPanel.querySelector(".letter-actions").insertAdjacentHTML("afterend",
    '<div id="caseRow" hidden>'+
      '<label title="只在本机保存，审核后用于推荐相似场景的礼物"><input type="checkbox" id="caseConsent" autocomplete="off" aria-describedby="caseNotice caseScope"><span></span></label>'+
      '<span role="status" aria-live="polite" id="caseNotice"></span>'+
      '<button type="button" id="caseWithdraw" hidden>撤回</button>'+
      '<button type="button" id="caseInfo" aria-haspopup="dialog">说明</button>'+
    '</div>');
  document.querySelector(".topbar-inner .top-link").insertAdjacentHTML("beforebegin",
    '<button id="caseBook" type="button" aria-haspopup="dialog" aria-label="选礼簿，管理本页记录" title="管理本页选礼记录" hidden>'+
    '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path d="M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h12M17 17v4M9 3v14M12 7h4m-4 4h3"/></svg><span>选礼簿</span></button>');
  document.body.insertAdjacentHTML("beforeend",
    '<dialog id="caseHelp" aria-labelledby="caseHelpTitle"><header><h2 id="caseHelpTitle">选礼簿</h2><button type="button" autofocus>关闭</button></header>'+
    '<p id="caseScope">纯属自愿，跳过也能直接打包。只存在你自己电脑里，用来记住这次挑礼的经验。</p>'+
    '<p>不保存称呼、署名、贺卡正文和对话。改选后再勾选，会替换本轮的旧记录。</p>'+
    '<div id="caseRows"></div><p id="caseRetention"></p><p id="caseResult" role="status"></p></dialog>');
  const row=$("#caseRow"), consent=$("#caseConsent"), label=consent.parentElement, note=$("#caseNotice");
  const book=$("#caseBook"), help=$("#caseHelp"), rows=$("#caseRows"), result=$("#caseResult"), withdrawBtn=$("#caseWithdraw");
  function remember(){
    try {
      const list=Array.from(entries.values(),({receipt,time,label})=>({receipt,time,label:label||""}));
      if(list.length)sessionStorage.setItem(stamp,JSON.stringify(list));else sessionStorage.removeItem(stamp);
      persistent=true;
    }catch{persistent=false}
  }
  function listRows(){
    book.hidden=!entries.size;
    if(!help.open)return;
    rows.replaceChildren();
    for(const item of [...entries.values()].reverse()){
      const line=document.createElement("div"), btn=document.createElement("button");
      const time=new Date(item.time).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
      btn.type="button";btn.textContent="撤回";btn.disabled=busy.has(item.round||item.receipt);
      btn.onclick=()=>withdraw(item);
      const name=document.createElement("span");name.textContent=item.label?(time+" · "+item.label):(time+" 的选择");
      line.append(name,btn);rows.append(line);
    }
    $("#caseRetention").textContent=(persistent?"可在关闭此标签页前，从页顶的选礼簿撤回。":"浏览器未启用暂存，请在刷新前撤回。")+"关闭页面后，仍可在本机工作台删除。";
  }
  function openBook(){result.textContent=""; help.showModal();listRows()}
  help.querySelector("header button").onclick=()=>help.close();
  help.onclick=e=>{if(e.target===help)help.close()};
  book.onclick=$("#caseInfo").onclick=openBook;
  function active(){
    const data=state.result, gift=currentLetterGift();
    return data?.case_recording_available===true && !data.flow_sample && data.trace_id && gift?
      {round:data.trace_id, id:gift.product_id, type:gift.gift_type, label:(gift.display_title||gift.title||"").trim().slice(0,14)}:null;
  }
  const currentRow=ref=>ref && [...entries.values()].find(x=>x.round===ref.round);
  function sync(){
    const ref=active(), item=currentRow(ref);
    listRows();
    row.hidden=!ref;
    if(!ref || !draft || draft.round!==ref.round || draft.id!==ref.id){row.hidden=true;return}
    const saved=item?.id===ref.id, waiting=busy.has(ref.round);
    const packed=letterDialog.classList.contains("unboxing");
    label.hidden=saved||waiting;
    consent.disabled=saved||waiting;
    consent.checked=!!draft.opted && !saved;
    label.querySelector("span").textContent=(packed?"":"打包时")+(item?"更新本轮匿名记录":"匿名记入本机选礼簿");
    withdrawBtn.hidden=!item||waiting;
    withdrawBtn.textContent=saved?"撤回":"撤回旧记录";
    note.textContent=waiting?"正在更新选礼簿…":notices.get(ref.round) ||
      (saved?"本轮已提交 · 可撤回":draft.opted?"待打包":"");
    $("#caseInfo").textContent=saved?"管理":"用途";
  }
  async function request(path,body){
    const response=await fetch("/api/cases"+path,{method:"POST",mode:"same-origin",credentials:"same-origin",
      headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
    const data=await response.json();
    if(!response.ok || data?.ok!==true)throw new Error("Case request failed");
    return data;
  }
  async function withdraw(item){
    if(!item)return;
    const key=item.round||item.receipt;
    if(busy.has(key))return;
    busy.add(key);result.textContent="";sync();
    try{
      await request("/withdraw",{receipt:item.receipt});
      entries.delete(item.receipt);remember();
      if(draft?.round===key)draft.opted=false;
      notices.set(key,"已撤回");result.textContent="已撤回该条记录。";
    }catch{
      notices.set(key,"撤回未确认，请重试");result.textContent="未能确认撤回，凭据已保留，请重试。";
    }finally{busy.delete(key);sync()}
  }
  async function record(){
    const ref=active(), submitted=draft;
    if(!submitted?.opted || !ref || ref.round!==submitted.round || ref.id!==submitted.id ||
       !letterDialog.open || !letterDialog.classList.contains("unboxing") || state.selected[ref.type]!==ref.id)return;
    const prev=currentRow(ref);
    if(prev?.id===ref.id || busy.has(ref.round))return;
    busy.add(ref.round);notices.delete(ref.round);sync();
    try{
      const data=await request("",{round_id:ref.round,product_id:ref.id,consent:true});
      if(!data.receipt || typeof data.receipt!=="string")throw new Error("Missing receipt");
      if(prev)entries.delete(prev.receipt);
      entries.set(data.receipt,{...ref,time:Date.now(),receipt:data.receipt});remember();
      if(!letterDialog.open || draft!==submitted)showAppToast("本轮已提交，可在页顶撤回。");
    }catch{
      notices.set(ref.round,"记录未确认，可重新勾选");
      if(!letterDialog.open || draft!==submitted)showAppToast("选礼记录未确认，可重新打开贺卡再试。");
    }finally{
      submitted.opted=false;busy.delete(ref.round);sync();
    }
  }
  consent.onchange=()=>{
    if(!draft)return;
    notices.delete(draft.round);draft.opted=consent.checked;sync();
    if(draft.opted && letterDialog.classList.contains("unboxing"))record();
  };
  withdrawBtn.onclick=()=>withdraw(currentRow(active()));
  letterDialog.addEventListener("close",()=>{if(!letterDialog.open){draft=null;consent.checked=false}});
  listRows();
  return {
    start(pack,fromEditor){
      const ref=active();
      if(!fromEditor || !ref || !draft || ref.id!==draft.id || ref.round!==draft.round){
        draft=ref&&{...ref,opted:false};
        if(ref)notices.delete(ref.round);
      }
      sync();
      if(pack && draft?.opted)record();
    },sync
  };
})();

/* === R8 Selection UX Polish 2026-12-18 START === */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // 1) 第 3 步纯手作材料费快捷档
  const diyBudgetWrap = $(".diy-budget-shortcuts");
  if (diyBudgetWrap) {
    diyBudgetWrap.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-diy-budget]");
      if (!btn) return;
      const maxVal = btn.dataset.diyBudget;
      const maxInput = $("#budgetMax");
      if (maxInput && maxVal) {
        maxInput.value = maxVal;
        maxInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
      $$("button[data-diy-budget]", diyBudgetWrap).forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn))
      );
    });
  }

  // 2) 第 3 步香氛手作 <-> 第 4 步避免香味 双向互斥联动
  const fragDiy = $("#acceptFragranceDiy");
  const avoidFrag = $('#preferenceChoices input[value="avoid_fragrance"]');
  if (fragDiy && avoidFrag) {
    avoidFrag.addEventListener("change", () => {
      if (avoidFrag.checked && fragDiy.checked) {
        fragDiy.checked = false;
        if (typeof showAppToast === "function") {
          showAppToast("已自动取消「接受香氛手作」，与「避免香味」保持一致");
        }
      }
    });
    fragDiy.addEventListener("change", () => {
      if (fragDiy.checked && avoidFrag.checked) {
        avoidFrag.checked = false;
        if (typeof trailSync === "function") trailSync();
        if (typeof showAppToast === "function") {
          showAppToast("已自动取消「避免香味」，以保留香氛手作选项");
        }
      }
    });
  }

  // 3) 第 4 步「参考当地传统习俗」与第 3 步「收礼人所在地区」双向联动
  const customsToggle = $("#localCustomsToggle");
  const regionInput = $("#recipientRegion");
  const userRegionInput = $("#userRegion");
  const hintBox = $("#localCustomsRegionHint");
  const quickRegion = $("#localCustomsQuickRegion");

  function syncCustomsRegionHint() {
    if (!customsToggle || !regionInput || !hintBox) return;
    const needQuick = customsToggle.checked && !regionInput.value.trim();
    hintBox.hidden = !needQuick;
    if (quickRegion && quickRegion.value !== regionInput.value) {
      quickRegion.value = regionInput.value;
    }
  }

  if (regionInput) {
    regionInput.addEventListener("input", () => {
      if (quickRegion && quickRegion.value !== regionInput.value) {
        quickRegion.value = regionInput.value;
      }
      syncCustomsRegionHint();
      if (typeof trailSync === "function") trailSync();
    });
  }
  if (userRegionInput) {
    userRegionInput.addEventListener("input", () => {
      if (typeof trailSync === "function") trailSync();
    });
  }
  if (quickRegion && regionInput) {
    quickRegion.addEventListener("input", () => {
      regionInput.value = quickRegion.value;
      if (typeof trailSync === "function") trailSync();
    });
  }
  if (customsToggle) {
    customsToggle.addEventListener("change", () => {
      syncCustomsRegionHint();
      if (customsToggle.checked && !regionInput?.value.trim() && quickRegion) {
        quickRegion.focus({ preventScroll: true });
      }
    });
    syncCustomsRegionHint();
  }

  // 4) 第 1/2 步选择「其他」时自动聚焦自定义输入框
  const occasionGrid = $("#occasionChoices");
  const relationGrid = $("#relationChoices");
  if (occasionGrid) {
    occasionGrid.addEventListener("click", (e) => {
      const btn = e.target.closest(".choice[data-value='other']");
      if (btn) $("#occasionCustom")?.focus({ preventScroll: true });
    });
  }
  if (relationGrid) {
    relationGrid.addEventListener("click", (e) => {
      const btn = e.target.closest(".choice[data-value='other']");
      if (btn) $("#relationCustom")?.focus({ preventScroll: true });
    });
  }

  // 5) 问店主快捷 chips 动态适配当前绑定礼物
  const defaultChips = [
    { text: "开始挑礼物 →", action: "start" },
    { text: "生日送手表有讲究吗？", prompt: "生日送手表有什么讲究吗？" },
    { text: "爱喝咖啡送什么好？", prompt: "对方很爱喝手冲咖啡，送什么不容易踩雷？" },
    { text: "手作曲奇怎么包好看？", prompt: "自己做的手作曲奇怎么包装既体面又不容易碎？" },
  ];

  function refreshChatPromptChips() {
    const wrap = $("#chatPromptChips");
    if (!wrap || typeof buildChatContext !== "function") return;
    const ctx = buildChatContext();
    const gift = ctx?.inquiry_gift;
    const buttons = $$(".prompt-chip", wrap);
    if (buttons.length < 4) return;
    if (!gift) {
      defaultChips.forEach((cfg, idx) => {
        const btn = buttons[idx];
        if (!btn) return;
        btn.textContent = cfg.text;
        if (cfg.action) {
          btn.dataset.action = cfg.action;
          delete btn.dataset.prompt;
        } else {
          btn.dataset.prompt = cfg.prompt;
          delete btn.dataset.action;
        }
      });
      return;
    }
    const rawName = (gift.display_title || gift.title || "这份礼物").trim();
    const shortName = rawName.length > 12 ? rawName.slice(0, 12) + "…" : rawName;
    const rel = (typeof state !== "undefined" && state?.relation?.label) ? state.relation.label : "对方";
    const dynamicPrompts = [
      {
        text: `「${shortName}」送${rel}合适吗？`,
        prompt: `「${rawName}」送给${rel}合适吗？有没有什么要注意的雷区？`,
      },
      {
        text: "怎么包装更显用心？",
        prompt: `我打算送「${rawName}」，怎么包装和搭配会更体面、更有仪式感？`,
      },
      {
        text: "配什么风格贺卡好？",
        prompt: `送「${rawName}」给${rel}，贺卡写什么风格和内容比较自然得体？`,
      },
    ];
    for (let i = 1; i <= 3; i++) {
      const btn = buttons[i];
      const item = dynamicPrompts[i - 1];
      if (!btn || !item) continue;
      btn.textContent = item.text;
      btn.dataset.prompt = item.prompt;
      delete btn.dataset.action;
    }
  }

  const chatDialog = $("#chatView");
  if (chatDialog) {
    new MutationObserver(() => {
      if (chatDialog.classList.contains("active") || chatDialog.open) {
        refreshChatPromptChips();
      }
    }).observe(chatDialog, { attributes: true, attributeFilter: ["class", "open"] });
  }

  // 顶部「简要切换」条已按反馈移除（避免与下方双列列表重复）。
  window.r8SyncQuickJump = () => {};
})();
/* === R8 Selection UX Polish 2026-12-18 END === */
