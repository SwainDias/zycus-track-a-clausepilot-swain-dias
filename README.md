<div align="center">

<img src="frontend/public/clausepilot.svg" width="64" alt="">

# ClausePilot

**AI-assisted contract authoring for procurement teams**

Zycus Product Intern Assignment · Track A · [Swain Ajit Dias](https://github.com/SwainDias)

[Try the NDA](#try-the-nda) · [Run locally](#run-locally) · [Architecture](#architecture) · [Test cases](#test-cases) · [Debugging notes](#debugging-notes)

</div>

A vendor wants permission to share confidential information with its affiliates. The standard agreement permits disclosure to employees, officers and professional advisors. **Should the vendor’s request go into the draft?**

ClausePilot brings that decision to the reviewer. Upload a Word template, enter the deal terms and review the exceptions alongside the clauses they affect. Once the open questions are resolved, download an editable `.docx` draft.

![ClausePilot showing the Northwind NDA, the approved exception highlighted in Section 4, and the three review findings](docs/nda-review.png)

*The Northwind NDA after review. Section 4 now permits affiliate disclosure only on a need-to-know basis and requires equivalent confidentiality protections.*

## Try the NDA

With the [local app](http://127.0.0.1:5173/) running, choose **Create contract → Use sample NDA → Business inputs → Load sample data**. Select **Run AI analysis**.

The sample pairs Zycus Inc. with Northwind Vendor Solutions Pvt. Ltd. for a two-year agreement with three years of confidentiality after termination. Watch how the system handles three different kinds of input.

| Business input | What ClausePilot does | Who decides |
| --- | --- | --- |
| “Use today’s date” | Resolves the calendar date using the configured time zone and shows it in the draft. | Automatic |
| Payment terms | Recognizes the NDA and omits commercial payment terms. | Automatic |
| Share with affiliates without prior consent | Flags the conflict with Sections 4 and 5, explains the rule and proposes narrower wording. | Human reviewer |

**Try both outcomes.** Choose **Reject exception** and inspect Section 4. The original restriction stays in place. Then choose **Accept suggestion** or **Edit wording** and inspect the change before selecting **Finalize draft → Download Word (.docx)**.

> **Why pause here?** The vendor’s request is clear. The open question is whether the business accepts a wider group of recipients. Even a confident model can’t answer that on the company’s behalf.

## Run locally

You’ll need Docker Desktop with Compose, Node.js 24 with npm, and a [Groq API key](https://console.groq.com/keys). The commands below use PowerShell from the repository root.

**1. Configure the backend on first setup.**

```powershell
Set-Location backend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set `GROQ_API_KEY` and choose a `POSTGRES_PASSWORD` in `backend/.env`. Keep the same password when reusing the database volume. Docker installs Python 3.12 and the dependencies pinned in `uv.lock`.

**2. Start the API, database and frontend.**

```powershell
docker compose up -d --build --wait
docker compose ps
Set-Location ../frontend
npm.cmd ci
npm.cmd run dev
```

| Local service | Open |
| --- | --- |
| ClausePilot workspace | [127.0.0.1:5173](http://127.0.0.1:5173/) |
| Interactive API reference | [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |
| Service health, model and storage mode | [127.0.0.1:8000/health](http://127.0.0.1:8000/health) |

Stop Vite with **Ctrl+C** and run `docker compose stop` from `backend/`. PostgreSQL and the document volume retain their data.

<details>
<summary><strong>Bring your own Word template</strong></summary>

Choose **Create contract → Browse files**. Use square brackets to mark the values you want to supply, for example:

```text
This agreement takes effect on [EFFECTIVE DATE].
[VENDOR] will provide [SERVICE] for [TERM].
[SPECIAL CLAUSE, IF ANY]
```

Confirm unfamiliar field names, input types and required fields. Repeated placeholders share a single value. The parser handles placeholders in tables and across formatted Word runs. For the supplied Track A input pack, it extracts the agreement and leaves the assignment instructions out of the draft.

The prototype accepts up to 10 MB, 100 distinct placeholders and 150,000 text characters per template. Use the sample NDA to exercise the full disclosure playbook.

</details>

## Architecture

One FastAPI process runs three specialized agents. Each agent uses the same Groq model with its own instructions and callable tool. LangGraph controls execution order and records progress in PostgreSQL.

```mermaid
flowchart TD
    UI["React workspace"] --> API["FastAPI · validate and save inputs"]
    API --> A["Business Analyst"]
    A --> B["Contract Author"]
    B --> C["Contract Reviewer"]
    C --> R{"Review findings"}
    R -->|Missing or unclear| I["Correct business inputs"]
    I --> A
    R -->|Clause exception| H["Accept, edit or reject"]
    H --> R
    R -->|All resolved| F["User finalizes draft"]
    F --> D["Render and verify Word document"]
    D --> S["Private file storage"]
    API <--> DB[("PostgreSQL · drafts and checkpoints")]
    R -. Save and resume .-> DB
```

| Agent | Judgment delegated to the model | What the tool enforces |
| --- | --- | --- |
| Business Analyst | Identify ambiguous business language. | `validate_business_inputs` checks missing values, dates, durations and conflicting party names. |
| Contract Author | Propose wording for special requests. | `populate_template` fills confirmed fields and keeps proposals outside the draft until approval. The sample affiliate request uses the playbook’s predefined wording. |
| Contract Reviewer | Compare the draft and proposed changes with the playbook. | `check_playbook` records conflicts and requires human review of special terms. |

**Decision controls.** Each finding carries a rule, explanation, recommendation and confidence label. **High confidence** covers rule-based resolutions. **Needs clarification** asks for a corrected value. **Human review required** asks for an explicit clause decision. The API blocks finalization while any finding is pending.

**Recovery and consistency.** LangGraph pauses with `interrupt()` and resumes with `Command`. PostgreSQL checkpoints preserve the review across restarts. Row locks and version checks prevent stale browser tabs from overwriting decisions. Changing inputs starts a fresh analysis and clears prior approvals.

<details>
<summary><strong>Technical stack and source map</strong></summary>

| Layer | Technologies | Source |
| --- | --- | --- |
| Workspace | React, Vite, TypeScript, Tailwind CSS, TanStack Query | [Workflow](frontend/src/Workflow.tsx) · [Review](frontend/src/Review.tsx) |
| API | FastAPI, Pydantic, Uvicorn | [Endpoints](backend/app/main.py) · [Frontend client](frontend/src/api.ts) |
| Agent workflow | LangGraph, LangChain, Groq, `openai/gpt-oss-120b` | [Agents and tools](backend/app/workflow.py) |
| Policy | Python validation and JSON rules | [Validation](backend/app/rules.py) · [Playbook](backend/app/playbook.json) |
| Persistence | PostgreSQL, SQLAlchemy, Psycopg, AsyncPostgresSaver | [Database](backend/app/database.py) |
| Word and storage | python-docx, docxtpl, Docker volume or private Supabase bucket | [Documents](backend/app/documents.py) · [Storage](backend/app/storage.py) |
| Runtime | Python 3.12, uv, Docker Compose | [Dockerfile](backend/Dockerfile) · [Compose](backend/compose.yaml) |

See the [backend guide](backend/README.md) for storage configuration and the [frontend guide](frontend/README.md) for API configuration and optional mock mode.

</details>

## Test cases

| Try this | Expected result |
| --- | --- |
| Clear governing law or enter `TBD`. | The draft requires clarification. Supply a value and revalidate. |
| Enter the same name for both parties. | The reviewer flags conflicting terms. |
| Remove the affiliate request and run analysis again. | The affiliate warning disappears. |
| Refresh while review is pending. | The saved draft reopens with its pending decisions. |
| Submit an older version of the draft through the API. | The server returns HTTP 409 and protects the newer decision. |
| Download the finished agreement. | The Word text matches the final preview and contains no unresolved fields. |

The connected browser checks covered the sample NDA, a custom Word upload, saved drafts and text comparisons between previews and downloads. A separate API check resumed a pending approval after a container restart.

<details>
<summary><strong>Run the automated checks</strong></summary>

From the repository root, with the Docker image built and frontend dependencies installed:

```powershell
Set-Location backend
docker compose run --rm --no-deps -v "${PWD}/tests:/service/tests:ro" api python -m unittest discover -s tests -v
Set-Location ../frontend
npm.cmd run lint
npm.cmd run build
```

The [five backend tests](backend/tests/test_contracts.py) cover NDA approvals and exports, ambiguous and conflicting values, commercial rules, formatted Word fields and malformed uploads. These tests run without calling Groq.

</details>

## Debugging notes

During the first end-to-end run, all three agents finished, yet the API reported an interrupted analysis. PostgreSQL showed that the review checkpoint existed by the time we inspected it.

The API had stopped consuming LangGraph’s event stream as soon as it saw the interrupt. That allowed the next read to race the pending database write. The [analysis handler](backend/app/main.py) now drains the stream before checking the saved state. We verified the fix by refreshing during review, restarting the API and completing the decision from the saved checkpoint.

**AI-assisted development.** OpenAI Codex helped scaffold the application, implement the agent tools, investigate the checkpoint failure and exercise the connected workflow in Chrome.

## Prototype scope

The sample NDA is the primary evaluation case. The playbook reflects the assignment’s example rules. Its 60-day commercial payment threshold is illustrative. The output is an editable draft for human review.

The local workspace shares drafts across users and has no sign-in. Live analysis sends field values and document excerpts to Groq. The reviewer receives the first 5,500 characters of the rendered preview. Export verification checks the full extracted text. Files use a persistent Docker volume by default, with private Supabase Storage available through configuration.
