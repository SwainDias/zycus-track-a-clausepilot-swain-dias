import json
import re
from datetime import date
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt
from docxtpl import DocxTemplate
from fastapi import HTTPException

from .models import NDA, Draft, Mapping, Template, uid

SAMPLE = json.loads(Path(__file__).with_name("sample.json").read_text())
TOKEN = re.compile(r"\[([^\[\]\r\n]+)\]")
KNOWN = {
    "DISCLOSING PARTY": "Text", "RECEIVING PARTY": "Text", "EFFECTIVE DATE": "Date",
    "TERM": "Duration", "SURVIVAL PERIOD": "Duration", "GOVERNING LAW": "Text",
    "PURPOSE OF DISCLOSURE": "Long text", "PAYMENT TERMS": "Text", "CONTRACT VALUE": "Number",
    "COUNTERPARTY": "Text", "INDEMNIFICATION CAP": "Text",
}


def key(token: str) -> str:
    return " ".join(token.upper().replace("_", " ").split())


def special(token: str) -> bool:
    return bool(re.search(r"SPECIAL CLAUSE|SPECIAL REQUEST|ADDITIONAL CLAUSE", key(token)))


def payment(token: str) -> bool:
    return "PAYMENT TERMS" in key(token)


def mapping(token: str) -> Mapping:
    name = key(token)
    kind = "Long text" if special(token) else KNOWN.get(name, "Text")
    return Mapping(token=token, label=name.capitalize(), type=kind, required=not special(token),
                   confirmed=special(token) or name in KNOWN)


def make_template(name: str, lines: list[str], size: int = 0) -> Template:
    text = "\n".join(lines)
    tokens = list(dict.fromkeys(TOKEN.findall(text)))
    if not tokens or len(tokens) > 100 or len(text) > 150000:
        raise HTTPException(422, "Use a template with 1–100 bracketed fields and up to 150,000 characters.")
    if any(not t.strip() or len(t) > 128 or t.startswith("today:") or
           t in {"__proto__", "constructor", "prototype"} for t in tokens):
        raise HTTPException(422, "Use short, named placeholders in square brackets.")
    nda = re.search(r"non[- ]?disclosure|\bNDA\b", text[:1000], re.I)
    return Template(id=uid() if size else "sample", name=name[:220], paragraphs=lines,
                    fields=[mapping(t) for t in tokens], size=size, type=NDA if nda else "Other agreement")


def validate_fields(template: Template, fields: list[Mapping]):
    if [f.token for f in fields] != [f.token for f in template.fields]:
        raise HTTPException(422, "The mappings must match the original placeholders.")
    for field in fields:
        if not field.confirmed:
            raise HTTPException(422, "Confirm each mapping first.")
        if template.type == NDA and key(field.token) in KNOWN and not payment(field.token):
            if not field.required or field.type != KNOWN[key(field.token)]:
                raise HTTPException(422, f"Keep {field.label} required with its original data type.")


def paragraphs(document):
    # Walk Word XML in order, including tables and placeholders split by run formatting.
    roots = [document.element.body]
    roots.extend(part.element for part in document.part.package.parts
                 if str(part.partname).startswith(("/word/header", "/word/footer")))
    for root in roots:
        for node in root.iter(qn("w:p")):
            runs = [x for x in node.iter(qn("w:t")) if next(x.iterancestors(qn("w:p"))) is node]
            text = "".join(x.text or "" for x in runs)
            if text.strip():
                yield text, runs


def parse_upload(name: str, data: bytes) -> tuple[Template, bytes]:
    if not name.lower().endswith(".docx") or not data:
        raise HTTPException(422, "Choose a nonempty .docx file.")
    try:
        with ZipFile(BytesIO(data)) as archive:
            if len(archive.infolist()) > 1200 or sum(p.file_size for p in archive.infolist()) > 40_000_000:
                raise HTTPException(413, "The uncompressed document is too large.")
            for path in archive.namelist():
                if path.lower().endswith("vbaproject.bin"):
                    raise HTTPException(422, "Use a Word file without macros.")
                if path.endswith((".xml", ".rels")) and b"<!DOCTYPE" in archive.read(path):
                    raise HTTPException(422, "Unsupported Word XML.")
        doc = Document(BytesIO(data))
        lines = [text for text, _ in paragraphs(doc)]
        # The provided assignment pack also contains instructions and sample inputs.
        if any("Track A" in line and "Sample Input Pack" in line for line in lines[:3]):
            start = lines.index(SAMPLE[0])
            end = next(i for i in range(start, len(lines)) if "IN WITNESS WHEREOF" in lines[i])
            lines = lines[start:end + 1]
            data = plain_document(lines)
        return make_template(Path(name).stem, lines, len(data)), data
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, "Unable to read this Word document. Check the file and placeholders.") from exc


def plain_document(lines: list[str]) -> bytes:
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Cambria"
    style.font.size = Pt(11)
    style.paragraph_format.space_after = Pt(10)
    for index, line in enumerate(lines):
        if not index:
            doc.add_heading(line, level=0)
        else:
            doc.add_paragraph(line)
    output = BytesIO()
    doc.save(output)
    return output.getvalue()


def values(draft: Draft) -> dict[str, str]:
    result = {}
    for field in draft.template.fields:
        token = field.token
        value = draft.inputs.get(token, "").strip()
        if special(token):
            value = draft.decisions[token].text if token in draft.decisions else ""
        elif payment(token) and draft.template.type == NDA:
            value = ""
        elif field.type == "Date" and value:
            parsed = date.fromisoformat(value)
            value = f"{parsed:%B} {parsed.day}, {parsed.year}"
        result[token] = value
    return result


def replace_runs(text, runs, fields):
    offsets = []
    for index, node in enumerate(runs):
        offsets.extend((index, pos) for pos in range(len(node.text or "")))
    for match in reversed(list(TOKEN.finditer(text))):
        first, left = offsets[match.start()]
        last, right = offsets[match.end() - 1]
        suffix = runs[last].text[right + 1:]
        runs[first].text = runs[first].text[:left] + fields[match[1]] + suffix
        runs[first].set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        for node in runs[first + 1:last + 1]:
            node.text = ""


def render(draft: Draft, original: bytes | None) -> bytes:
    fields = values(draft)
    output = BytesIO()
    if original is None:
        # Only the bundled sample is interpreted as a Jinja template.
        names = {key: f"field{i}" for i, key in enumerate(fields)}
        lines = [TOKEN.sub(lambda match: "{{ " + names[match[1]] + " }}", line) for line in SAMPLE]
        template = DocxTemplate(BytesIO(plain_document(lines)))
        template.render({names[k]: v for k, v in fields.items()}, autoescape=True)
        template.save(output)
    else:
        doc = Document(BytesIO(original))
        for text, runs in paragraphs(doc):
            if TOKEN.search(text):
                replace_runs(text, runs, fields)
        doc.save(output)
    data = output.getvalue()
    actual = [text for text, _ in paragraphs(Document(BytesIO(data)))]
    expected = [TOKEN.sub(lambda m: fields[m[1]], line) for line in draft.template.paragraphs]
    normalize = lambda lines: " ".join(" ".join(lines).split())
    if normalize(actual) != normalize(expected) or any(TOKEN.search(line) for line in actual):
        raise HTTPException(422, "Word verification failed. Check for unresolved fields or unsupported formatting.")
    return data
