import asyncio
import logging
import os
import re
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from groq import APIStatusError
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.types import Command
from psycopg_pool import AsyncConnectionPool
from sqlalchemy import select, text
from starlette.concurrency import run_in_threadpool

from .database import Base, DraftRow, TemplateRow, all_drafts, conninfo, edit, engine, get_row, session, template_file
from .documents import SAMPLE, TOKEN, make_template, parse_upload, render, validate_fields
from .models import Change, Create, Draft, Mapping, NDA, Review, Template, uid
from .rules import normalize
from .storage import MIME, Storage
from .workflow import build_graph

log = logging.getLogger("uvicorn.error")
storage = Storage()
jobs: set[asyncio.Task] = set()


def schedule(draft: Draft):
    task = asyncio.create_task(analyze(draft.model_copy(deep=True)))
    jobs.add(task)
    task.add_done_callback(jobs.discard)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with session.begin() as db:
        if not await db.get(TemplateRow, "sample"):
            sample = make_template(NDA + " (NDA)", SAMPLE)
            db.add(TemplateRow(id="sample", payload=sample.model_dump()))
    if os.getenv("RENDER") and not storage.remote:
        raise RuntimeError("Configure private Supabase Storage for Render.")
    await storage.check()
    async with AsyncConnectionPool(conninfo, min_size=1, max_size=3,
                                   kwargs={"autocommit": True, "prepare_threshold": 0}, open=False) as pool:
        saver = AsyncPostgresSaver(pool)
        await saver.setup()
        app.state.graph = build_graph(saver)
        # Only one application process owns analysis tasks. Recover incomplete runs after restart.
        for draft in await all_drafts():
            if draft.step == 2 and not draft.failure:
                schedule(draft)
        yield
        for job in list(jobs):
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)
    await storage.close()
    await engine.dispose()


api = FastAPI(title="ClausePilot", lifespan=lifespan)
api.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["GET", "POST"], allow_headers=["Content-Type"])


@api.exception_handler(httpx.HTTPError)
async def storage_failure(request, exc):
    return JSONResponse(status_code=503, content={"detail": "Document storage unavailable. Retry shortly."})


@api.get("/health")
async def health():
    async with session() as db:
        await db.execute(text("SELECT 1"))
    return {"status": "ok", "storage": "supabase" if storage.remote else "volume",
            "model": os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")}


@api.get("/v1/templates")
async def templates() -> list[Template]:
    async with session() as db:
        return [Template.model_validate(item) for item in await db.scalars(select(TemplateRow.payload))]


@api.get("/v1/templates/{identifier}")
async def template(identifier: str) -> Template:
    async with session() as db:
        return Template.model_validate((await get_row(db, TemplateRow, identifier)).payload)


@api.post("/v1/templates", status_code=201)
async def upload(file: UploadFile) -> Template:
    raw = await file.read(10_000_001)
    if len(raw) > 10_000_000:
        raise HTTPException(413, "Choose a Word file smaller than 10 MB.")
    parsed, data = await run_in_threadpool(parse_upload, file.filename or "", raw)
    name = await storage.put(data)
    async with session.begin() as db:
        db.add(TemplateRow(id=parsed.id, payload=parsed.model_dump(), file=name))
    return parsed


@api.post("/v1/templates/{identifier}/mappings")
async def mappings(identifier: str, fields: list[Mapping]) -> Template:
    async with session.begin() as db:
        row = await get_row(db, TemplateRow, identifier, lock=True)
        result = Template.model_validate(row.payload)
        validate_fields(result, fields)
        result.fields = fields
        if identifier != "sample":
            row.payload = result.model_dump()
        return result


@api.post("/v1/drafts", status_code=201)
async def create(body: Create) -> Draft:
    source = await template(body.templateId)
    draft = Draft(template=source, name=source.name)
    async with session.begin() as db:
        db.add(DraftRow(id=draft.id, payload=draft.model_dump()))
    return draft


@api.get("/v1/drafts")
async def list_drafts() -> list[Draft]:
    return await all_drafts()


@api.get("/v1/drafts/{identifier}")
@api.get("/v1/drafts/{identifier}/status")
async def get_draft(identifier: str) -> Draft:
    async with session() as db:
        return Draft.model_validate((await get_row(db, DraftRow, identifier)).payload)


def config(draft: Draft):
    return {"configurable": {"thread_id": draft.run}}


def project(draft: Draft, result: dict):
    # Checkpoints contain graph state. Only project workflow-owned fields into the versioned DB record.
    state = Draft.model_validate(result["draft"])
    draft.agent = state.agent
    draft.summaries = state.summaries
    draft.findings = state.findings
    draft.decisions = state.decisions


async def analyze(start: Draft):
    graph = api.state.graph
    cfg = config(start)
    try:
        last = await graph.aget_state(cfg)
        if not last.interrupts:
            initial = None if last.values else {"draft": start.model_dump()}
            async for change in graph.astream(initial, cfg, stream_mode="updates", durability="sync"):
                if "__interrupt__" in change:
                    # Exhaust the stream so pending interrupt writes reach PostgreSQL.
                    continue
                async with edit(start.id) as draft:
                    if draft.run != start.run:
                        return
                    project(draft, next(iter(change.values())))
        snapshot = await graph.aget_state(cfg)
        if not snapshot.interrupts:
            raise RuntimeError("Missing review checkpoint")
        async with edit(start.id) as draft:
            if draft.run == start.run:
                project(draft, snapshot.values)
                draft.step = 3
    except Exception as exc:
        # Keep provider exceptions and contract data out of logs.
        code = exc.status_code if isinstance(exc, APIStatusError) else None
        log.warning("Analysis %s stopped: %s %s", start.run, type(exc).__name__, code)
        async with edit(start.id) as draft:
            if draft.run == start.run:
                draft.failure = {
                    429: "Groq rate limit reached. Wait and retry the analysis.",
                    401: "Groq rejected the configured API key.",
                    400: "The model could not process these inputs. Check their length and retry.",
                }.get(code, "Analysis interrupted. Retry or edit the business inputs.")


async def resume(draft: Draft, reply: dict):
    if draft.step != 3 or not draft.run:
        raise HTTPException(409, "Finish analysis before submitting review decisions.")
    graph = api.state.graph
    cfg = config(draft)
    previous = await graph.aget_state(cfg)
    # A crash can leave the checkpoint one decision ahead of the business record.
    if previous.values.get("revision") == draft.version:
        if previous.values.get("last_reply") != reply:
            raise HTTPException(409, "Retry the previous decision or run analysis again.")
        result = previous.values
    else:
        if not previous.interrupts:
            raise HTTPException(409, "Review checkpoint unavailable. Run analysis again.")
        result = await graph.ainvoke(Command(resume={**reply, "version": draft.version}), cfg, durability="sync")
    project(draft, result)


def apply_inputs(draft: Draft, body: Change):
    validate_fields(draft.template, body.fields)
    allowed = {f.token for f in body.fields}
    allowed.update("today:" + f.token for f in body.fields)
    if set(body.inputs) - allowed:
        raise HTTPException(422, "The input fields do not match this template.")
    if any(any(ord(char) < 32 and char not in "\t\n\r" for char in v) for v in body.inputs.values()):
        raise HTTPException(422, "Remove unsupported control characters.")
    draft.template.fields = body.fields
    draft.name = body.name
    draft.inputs = {k: v for k, v in body.inputs.items() if not k.startswith("today:") or v}


def clear_review(draft: Draft):
    draft.failure = draft.run = draft.document = None
    draft.decisions = {}
    draft.agent = 0
    draft.findings = []
    draft.summaries = []


@api.post("/v1/drafts/{identifier}/analysis", status_code=202)
@api.post("/v1/drafts/{identifier}/revalidate", status_code=202)
async def start_analysis(identifier: str, body: Change) -> Draft:
    async with edit(identifier, body.version) as draft:
        if draft.template.id != body.templateId or (draft.step == 2 and not draft.failure):
            raise HTTPException(409, "Reload the current draft.")
        apply_inputs(draft, body)
        clear_review(draft)
        normalize(draft)
        if sum(len(v) for v in draft.inputs.values()) > 7000:
            raise HTTPException(422, "Shorten the business inputs to 7,000 characters for this model.")
        draft.run = uid()
        draft.step = 2
    schedule(draft)
    return draft


@api.post("/v1/drafts/{identifier}/decisions")
async def decision(identifier: str, body: Review) -> Draft:
    async with edit(identifier, body.version) as draft:
        choice = body.decision
        finding = next((f for f in draft.findings if f.token == choice.token and f.suggestion), None)
        if not finding:
            raise HTTPException(422, "This field needs clarification, not an approval.")
        if choice.action == "Rejected":
            choice.text = ""
        else:
            choice.text = finding.suggestion if choice.action == "Accepted" else choice.text.strip()
            if not choice.text or TOKEN.search(choice.text) or re.search(r"[\x00-\x08\x0b-\x1f]", choice.text):
                raise HTTPException(422, "Enter complete clause wording without unresolved placeholders.")
        if draft.decisions.get(choice.token) != choice:
            await resume(draft, {"action": "decide", "decision": choice.model_dump()})
    return draft


@api.post("/v1/drafts/{identifier}")
async def save(identifier: str, body: Change) -> Draft:
    async with edit(identifier, body.version) as draft:
        if draft.step == 2 and not draft.failure:
            raise HTTPException(409, "Analysis is still running.")
        if body.step == 4:
            if draft.step != 3 or any(f.pending for f in draft.findings):
                raise HTTPException(409, "Review every pending finding before finalizing.")
            source = await template_file(draft.template.id)
            original = await storage.get(source) if source else None
            content = await run_in_threadpool(render, draft, original)
            draft.document = await storage.put(content)
            await resume(draft, {"action": "finalize"})
            draft.step = 4
        elif body.step == 3 and draft.step == 4:
            # Opening completed decisions is read-only. Edits require a new review.
            return draft
        elif body.step in (0, 1):
            if body.templateId != draft.template.id:
                if body.step != 0:
                    raise HTTPException(409, "Map the replacement template first.")
                draft.template = await template(body.templateId)
                draft.name = draft.template.name
                draft.inputs = {}
            else:
                apply_inputs(draft, body)
            clear_review(draft)
            draft.step = body.step
        else:
            raise HTTPException(409, "Use the analysis and review actions to advance this draft.")
    return draft


@api.get("/v1/drafts/{identifier}/download")
async def download(identifier: str):
    draft = await get_draft(identifier)
    if draft.step != 4 or not draft.document:
        raise HTTPException(409, "Finalize this draft before downloading.")
    return Response(content=await storage.get(draft.document), media_type=MIME,
                    headers={"Content-Disposition": 'attachment; filename="contract.docx"'})
