# ClausePilot

React and TypeScript frontend for the Zycus Track A contract authoring prototype.

## Local development

Use Node.js 24 and npm. In PowerShell, run these commands from the frontend folder.

```powershell
npm.cmd ci
npm.cmd run dev
```

Use `npm.cmd run build` for a production bundle and `npm.cmd run lint` for static checks.

## Try the workflow

Choose Create contract, then Use sample NDA. Confirm the mappings, load sample data and run analysis. Review the affiliate exception, choose a decision and finalize the draft. Download the Word document.

For custom templates, upload a .docx file with bracketed placeholders in the document body. Confirm unknown field mappings before entering values. The API extracts document text for the preview and uses the original file for Word export.

## Integration

Live mode is the default. Start the containers in ../backend before opening the app. The Vite dev and preview servers proxy /v1 to http://127.0.0.1:8000.

To use a different API host, set VITE_API_BASE_URL including the /v1 suffix. For an isolated frontend demo set VITE_USE_MOCKS=true in .env.local and restart Vite. Demo drafts live in browser storage. Keep provider keys in backend/.env.
