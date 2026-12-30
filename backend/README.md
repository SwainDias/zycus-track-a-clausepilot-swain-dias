# ClausePilot API

The FastAPI service runs a three-agent LangGraph workflow in one Uvicorn process. Docker Compose runs PostgreSQL separately for application records and LangGraph checkpoints. The API listens on loopback port 8000.

## Start locally

Run the following in PowerShell from the backend folder on a fresh checkout.

```powershell
Copy-Item .env.example .env
```

Set GROQ_API_KEY and a new POSTGRES_PASSWORD in .env. Use the same database password for later starts with the same volume. The default model is openai/gpt-oss-120b. APP_TIMEZONE controls relative dates.

```powershell
docker compose up -d --build --wait
docker compose ps
```

Start the frontend from the sibling frontend folder with npm.cmd run dev. The API provides a health check at http://127.0.0.1:8000/health and an interactive API reference at http://127.0.0.1:8000/docs.

Run docker compose stop to stop both containers. Use docker compose up -d --wait to start again. Rebuild with --build after Python source changes. The image uses Python 3.12 and the frozen uv.lock dependency set.

## Workflow

- Upload a Word template or select the bundled NDA. Use square brackets for placeholders. Confirm mappings for unknown tokens. Uploads support up to 10 MB, 100 distinct placeholders and 150,000 text characters. A supplied Track A input pack is reduced to its NDA section.
- The Business Analyst calls the validation tool, the Contract Author fills the template and proposes wording, and the Contract Reviewer checks the proposed draft against the playbook. Groq receives field values, relevant template text and draft excerpts. The reviewer sees the first 5,500 characters of the rendered draft. The complete document goes through field validation and export verification.
- Each analysis uses its own checkpoint thread. The UI polls the read-only status endpoint while the process runs. A human reviews special terms through a LangGraph interrupt. Approval, editing, rejection and finalization use Command to resume the thread. Correcting inputs triggers a fresh analysis and clears earlier approvals.
- PostgreSQL row locks and version checks reject stale changes. When the API restarts, it recovers unfinished runs. Keep one API process for this prototype. The local workspace has no authentication and all users of the instance share the same drafts.
- The NDA rules in app/playbook.json are based on the assignment sample. The 60-day commercial payment limit is illustrative. Replace the example rules with the company playbook when supplied.

## File storage

The default Docker volume stores uploaded and generated files under /data. To use Supabase, create a private bucket and set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_BUCKET in backend/.env before starting. Startup checks that the bucket is private. Switching storage providers requires copying existing files to the new store with their existing names. Keep the service key server-side.

## Regression checks

Run from the backend folder to check rule handling, file validation and document rendering without spending Groq quota.

```powershell
docker compose run --rm --no-deps -v "${PWD}/tests:/service/tests:ro" api python -m unittest discover -s tests -v
```
