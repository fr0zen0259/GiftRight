# -*- coding: utf-8 -*-
"""Dify Code node: pass only facts needed for ranking and human-readable KB content.

The rule node and output validator retain the complete product objects. This node
only changes what the ranking LLM reads; it must never decide eligibility.
"""

import json


PRODUCT_FIELDS = (
    "product_id", "title", "gift_type", "category", "price", "cost",
    "delivery_days", "prep_days", "status", "tags", "description",
    "product_family_label", "risk_notes", "safety_notes", "allergens",
    "materials", "steps", "preservation", "difficulty", "source_platform",
)
KNOWLEDGE_CHAR_LIMIT = 5000


def _value(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except (TypeError, ValueError):
            return None
    return value


def _records(value):
    parsed = _value(value)
    if isinstance(parsed, dict):
        parsed = parsed.get("result", [])
    return parsed if isinstance(parsed, list) else []


def _knowledge_text(value, limit=KNOWLEDGE_CHAR_LIMIT):
    parts = []
    seen = set()
    used = 0
    for row in _records(value):
        if not isinstance(row, dict):
            continue
        content = str(row.get("content") or "").strip()
        if not content or content in seen:
            continue
        if used + len(content) > limit:
            parts.append("其余检索记录省略；不要将省略理解为没有风险。")
            break
        seen.add(content)
        parts.append(content)
        used += len(content)
    return "\n".join(parts)


def main(rule_result=None, occasion_knowledge=None, regional_taboos=None, **kwargs):
    source = _value(rule_result)
    if not isinstance(source, dict):
        source = {}
    rule = source.get("rule_result")
    if not isinstance(rule, dict):
        rule = {}
    products = source.get("eligible_products")
    if not isinstance(products, list):
        products = []
    compact = {
        "intent": source.get("intent") or {},
        "rule_result": {
            "eligible_products": rule.get("eligible_products") or [],
            "soft_warnings": rule.get("soft_warnings") or [],
        },
        "eligible_products": [
            {key: row[key] for key in PRODUCT_FIELDS if key in row and row[key] not in (None, "", [], {})}
            for row in products if isinstance(row, dict)
        ],
    }
    occasion = _knowledge_text(occasion_knowledge)
    regional = _knowledge_text(regional_taboos)
    knowledge = "\n\n".join(
        f"{label}：\n{content}" for label, content in (
            ("场合知识", occasion), ("地域与禁忌提醒", regional)
        ) if content
    )
    return {
        "ranker_context": json.dumps(compact, ensure_ascii=False, separators=(",", ":")),
        "knowledge_context": knowledge,
    }
