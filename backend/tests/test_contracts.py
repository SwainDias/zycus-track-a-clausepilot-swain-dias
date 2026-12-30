import unittest
from datetime import datetime
from io import BytesIO
from zoneinfo import ZoneInfo

from docx import Document
from fastapi import HTTPException

from app.documents import SAMPLE, make_template, parse_upload, render
from app.models import Decision, Draft
from app.rules import normalize, review_special, validate

SPECIAL = "SPECIAL CLAUSE, IF ANY"


def sample():
    draft = Draft(name="Example", template=make_template("NDA", SAMPLE), inputs={
        "DISCLOSING PARTY": "Example & Co.",
        "RECEIVING PARTY": "Test Inc.",
        "PURPOSE OF DISCLOSURE": "integration",
        "TERM": "2 years from effective date",
        "SURVIVAL PERIOD": "3 years after termination",
        "EFFECTIVE DATE": "use today's date",
        "GOVERNING LAW": "Delaware",
        SPECIAL: "Allow affiliates to access the information.",
    })
    normalize(draft)
    return draft


class AuthoringTests(unittest.TestCase):
    def test_nda_exceptions_and_word_export(self):
        draft = sample()
        draft.findings = validate(draft, {})
        review_special(draft, {}, {})
        self.assertEqual([f.token for f in draft.findings if f.pending], [SPECIAL])
        self.assertEqual(draft.inputs["EFFECTIVE DATE"], datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat())
        self.assertEqual(draft.inputs["TERM"], "2 years")
        self.assertEqual(draft.inputs["SURVIVAL PERIOD"], "3 years")
        self.assertIn("Not applicable", [f.category for f in draft.findings])
        choice = draft.findings[-1]
        for action, expected in [("Accepted", choice.suggestion), ("Rejected", "")]:
            draft.decisions[SPECIAL] = Decision(token=SPECIAL, action=action, text=expected)
            result = Document(BytesIO(render(draft, None)))
            text = "\n".join(p.text for p in result.paragraphs)
            self.assertNotIn("[", text)
            self.assertNotIn("Payment terms", text)
            self.assertIn("Example & Co.", text)
            self.assertEqual("affiliates" in text, action == "Accepted")

    def test_missing_ambiguous_and_conflicting_inputs(self):
        draft = sample()
        draft.inputs.update({"GOVERNING LAW": "TBD", "TERM": "", "RECEIVING PARTY": "Example & Co."})
        issues = {f.token: f.category for f in validate(draft, {})}
        self.assertEqual(issues["GOVERNING LAW"], "Ambiguous information")
        self.assertEqual(issues["TERM"], "Missing information")
        self.assertEqual(issues["RECEIVING PARTY"], "Conflicting terms")

    def test_commercial_playbook(self):
        template = make_template("Supply", ["[PAYMENT TERMS]", "[INDEMNIFICATION CAP]"])
        draft = Draft(name="Supply", template=template, inputs={"PAYMENT TERMS": "Net 90"})
        self.assertEqual(len(validate(draft, {})), 2)
        draft.inputs.update({"PAYMENT TERMS": "Net 30", "INDEMNIFICATION CAP": "10000 USD"})
        self.assertFalse(validate(draft, {}))

    def test_formatted_runs_and_tables(self):
        document = Document()
        p = document.add_paragraph("For ")
        p.add_run("[VEN").bold = True
        p.add_run("DOR] and [VENDOR].")
        document.add_table(1, 1).cell(0, 0).text = "Service: [SERVICE]"
        stream = BytesIO()
        document.save(stream)
        template, data = parse_upload("custom.docx", stream.getvalue())
        self.assertEqual([f.token for f in template.fields], ["VENDOR", "SERVICE"])
        draft = Draft(name="Custom", template=template, inputs={"VENDOR": "A&B", "SERVICE": "Delivery"})
        result = Document(BytesIO(render(draft, data)))
        self.assertEqual(result.paragraphs[0].text, "For A&B and A&B.")
        self.assertTrue(result.paragraphs[0].runs[1].bold)
        self.assertEqual(result.tables[0].cell(0, 0).text, "Service: Delivery")

    def test_invalid_uploads(self):
        for name, content in [("nda.docx", b""), ("nda.txt", b"sample"), ("broken.docx", b"broken")]:
            with self.assertRaises(HTTPException):
                parse_upload(name, content)
