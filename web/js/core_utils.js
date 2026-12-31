/* GiftRight R8 Frontend Core State & Text Utilities (extracted from app.js) */
const state = {
  occasion: { value: "", label: "" },
  relation: { value: "", label: "" },
  // 收礼人偏向：value 为空 = 不指定（默认）。不指定时不做任何性别推断。
  recipientGender: { value: "", label: "不指定" },
  giftMode: { value: "purchased", label: "购买礼物" },
  giftModes: ["purchased"],
  result: null,
  requestPayload: null,
  difyJobId: null,
  pageSize: 6,
  pages: { purchased: 1, diy: 1 },
  selected: { purchased: null, diy: null },
  // 独立的推荐批次，隔离迟到的响应和贺卡草稿。
  resultStamp: 0,
  expanded: { purchased: new Set(), diy: new Set() },
  activeView: "basicView",
  lastGiftView: "basicView",
  wizardProgress: 0,
};

const API_BASE = window.location.protocol === "file:" ? "http://127.0.0.1:8787" : "";
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

let wizardStep = 1;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}

function shortDisclaimer(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  return "各地讲究不一样，最后还是看收礼人的习惯。";
}

function cleanChatText(value) {
  let text = String(value ?? "");
  text = text.replace(/avoid_fragrance|no_fragrance|fragrance_free/gi, "避免香味");
  text = text.replace(/non_alcoholic|avoid_alcohol/gi, "避免酒精");
  text = text.replace(/avoid_nuts/gi, "避免坚果").replace(/allergy_free/gi, "避开过敏原");
  text = text.replace(/accepts_fragrance_diy/gi, "接受香味类手作");
  text = text.replace(/hard_preferences/gi, "硬性要求");
  text = text.replace(/gift_mode/gi, "礼物类型");
  text = text.replace(/[#*_>`~]/g, "");
  const META = [
    /^(当前|目前)?(未|没有)(提供|找到|检索到)/,
    /不代表知识库/,
    /知识库中的具体条目/,
    /以下为一般建议/,
    /^(以上|以下)(内容|建议)?(仅|只)供参考/,
  ];
  const isMeta = (sentence) => META.some((re) => re.test(sentence));
  const paras = text.split(/\n/);
  if (paras.length) {
    const kept = paras[0]
      .split(/(?<=[。；;])/)
      .filter((sentence) => sentence.trim() && !isMeta(sentence.trim()))
      .join("");
    if (kept.trim()) {
      paras[0] = kept;
    } else {
      paras.shift();
    }
    text = paras.join("\n");
  }
  text = text.replace(/\s*\n{3,}/g, "\n\n");
  return text.trim();
}

function formatAiAnswerHtml(rawText) {
  let cleaned = typeof giftDisplayCopy === "function" ? giftDisplayCopy(cleanChatText(rawText)) : cleanChatText(rawText);
  if (!cleaned) return "";
  cleaned = cleaned.replace(/(?<!^|\n)\s+(?=(?:\d{1,2}[.、）)]|[-•])\s+)/g, "\n");
  const lines = cleaned.split(/\r?\n/);
  const blocks = [];
  let listType = null;
  let listItems = [];

  const flushList = () => {
    if (!listItems.length) return;
    const tag = listType === "ol" ? "ol" : "ul";
    blocks.push(`<${tag} class="ai-list">${listItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</${tag}>`);
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    const olMatch = line.match(/^\d{1,2}[.、）)]\s*(.+)$/);
    const ulMatch = line.match(/^[-•·]\s*(.+)$/);
    if (olMatch) {
      if (listType && listType !== "ol") flushList();
      listType = "ol";
      listItems.push(olMatch[1].trim());
    } else if (ulMatch) {
      if (listType && listType !== "ul") flushList();
      listType = "ul";
      listItems.push(ulMatch[1].trim());
    } else {
      flushList();
      blocks.push(`<p class="ai-para">${escapeHtml(line)}</p>`);
    }
  }
  flushList();
  return blocks.join("");
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "#";
  } catch {
    return "#";
  }
}

function selectChoice(container, target) {
  $$(container + " .choice").forEach((button) => button.classList.remove("selected"));
  target.classList.add("selected");
  return { value: target.dataset.value, label: target.dataset.label };
}
