import json
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from zoneinfo import ZoneInfo
import os

from .documents import TOKEN, key, payment, special
from .models import Draft, Finding, Mapping, NDA

BOOK = json.loads(Path(__file__).with_name("playbook.json").read_text())
TODAY = re.compile(r"(?i)(?:use )?today(?:['’]s date)?|to be filled\s*[-—–]\s*use today['’]s date")


def normalize(draft: Draft):
    day = datetime.now(ZoneInfo(os.getenv("APP_TIMEZONE", "Asia/Kolkata"))).date().isoformat()
    for field in draft.template.fields:
        token = field.token
        value = draft.inputs.get(token, "").strip()
        if payment(token) and draft.template.type == NDA:
            draft.inputs.pop(token, None)
            continue
        if field.type == "Date" and (draft.inputs.get("today:" + token) or TODAY.fullmatch(value)):
            draft.inputs["today:" + token] = "yes"
            value = day
        if key(token) == "PURPOSE OF DISCLOSURE" and any(
            "wish to explore [" + token + "]" in p for p in draft.template.paragraphs
        ):
            value = re.sub(r"^Evaluating ", "evaluating ", value)
        if field.type == "Duration":
            value = re.sub(r"(?i)\s+(?:from (?:the )?effective date|after termination)$", "", value)
            value = re.sub(r"^1 (day|month|year)s$", r"1 \1", value)
        draft.inputs[token] = value


def clarify(field: Mapping, reason: str, category: str = "Ambiguous information") -> Finding:
    return Finding(token=field.token, title=field.label, category=category, explanation=reason,
                   rule=BOOK["general"], recommendation="Provide a precise value and revalidate.",
                   confidence="Needs clarification", severity="Medium", pending=True)


def info(token: str, label: str, category: str, reason: str, rule: str) -> Finding:
    return Finding(token=token, title=label, category=category, explanation=reason,
                   rule=rule, recommendation="No further action required.",
                   confidence="High confidence", severity="Info", pending=False)


def problem(field: Mapping, value: str) -> Finding | None:
    if not value:
        if field.required:
            return clarify(field, "This required field is blank.", "Missing information")
        return None
    if TOKEN.search(value) or re.fullmatch(r"(?i)(tbd|tbc|unknown|unsure|n/?a|to be confirmed|to be decided|\?+)", value):
        return clarify(field, "This value is still a placeholder.")
    if field.type == "Duration" and not re.fullmatch(r"[1-9]\d* (days?|months?|years?)", value, re.I):
        return clarify(field, "Specify a positive duration and its unit.")
    if field.type == "Date":
        try:
            if date.fromisoformat(value).isoformat() != value:
                raise ValueError
        except ValueError:
            return clarify(field, "Choose an exact calendar date.")
    if field.type == "Number":
        try:
            amount = Decimal(value)
            if not amount.is_finite() or amount < 0:
                raise ValueError
        except (InvalidOperation, ValueError):
            return clarify(field, "Enter a valid nonnegative amount.")
    if payment(field.token):
        days = re.fullmatch(r"(?:net\s*)?(\d{1,4})(?:\s*days?)?", value, re.I)
        if not days or not 0 < int(days[1]) <= BOOK["commercial"]["max_payment_days"]:
            return clarify(field, BOOK["commercial"]["rule"], "Conflicting terms")
    return None


def validate(draft: Draft, uncertain: dict[str, str]) -> list[Finding]:
    findings = {}
    parties = {}
    for field in draft.template.fields:
        token = field.token
        if payment(token) and draft.template.type == NDA:
            continue
        value = draft.inputs.get(token, "")
        issue = problem(field, value)
        if key(token) in ("RECEIVING PARTY", "DISCLOSING PARTY") and value:
            parties[key(token)] = value.casefold()
        if issue:
            findings[token] = issue
        elif token in uncertain and value and not special(token):
            findings[token] = clarify(field, uncertain[token])
        elif field.type == "Date" and draft.inputs.get("today:" + token):
            findings[token] = info(token, field.label, "Automatically resolved",
                                   f"Effective date set to {value}.", "Use the date of analysis.")
    if len(parties) == 2 and len(set(parties.values())) == 1:
        field = next(f for f in draft.template.fields if key(f.token) == "RECEIVING PARTY")
        findings[field.token] = clarify(field, "Enter distinct parties.", "Conflicting terms")
    if draft.template.type == NDA:
        token = next((f.token for f in draft.template.fields if payment(f.token)), "PAYMENT TERMS")
        findings[token] = info(token, "Payment terms", "Not applicable", "Excluded from this NDA.",
                               BOOK["nda"]["payment"])
    return list(findings.values())


def review_special(draft: Draft, proposals: dict[str, str], concerns: dict[str, str]):
    existing = {f.token for f in draft.findings}
    for field in draft.template.fields:
        token = field.token
        request = draft.inputs.get(token, "")
        if token in existing or not special(token) or not request:
            continue
        affiliate = draft.template.type == NDA and "affiliate" in request.casefold()
        if affiliate:
            suggestion = BOOK["nda"]["affiliate"]
            rule = BOOK["nda"]["disclosure"]
            reason = "The request adds affiliates to the permitted recipients and removes prior consent."
        else:
            suggestion = proposals.get(token) or request
            rule = BOOK["general"]
            reason = "A custom term needs human approval."
        if concerns.get(token):
            reason += " " + concerns[token]
        draft.findings.append(Finding(
            token=token, title="Affiliate disclosure" if affiliate else field.label,
            category="Non-standard clause", explanation=reason, rule=rule,
            recommendation="Check the proposed wording or retain the standard terms.",
            confidence="Human review required", severity="High", pending=token not in draft.decisions,
            suggestion=suggestion,
        ))
