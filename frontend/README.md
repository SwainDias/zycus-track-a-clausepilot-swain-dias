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

For custom templates, upload a .docx file with bracketed placeholders in the document body. Confirm unknown field mappings before entering values. The browser extracts the document text for preview and uses the original Word file for export.

## Integration

Mock mode is enabled by default. Browser storage holds draft metadata and inputs in localStorage and Word files in IndexedDB. The simulated analysis rules are in src/analysis.ts.

Set VITE_USE_MOCKS=false and VITE_API_BASE_URL to the FastAPI base URL including its version prefix to use the HTTP adapter in src/api.ts. The routes and response shapes there are proposed integration contracts. The backend must implement them before switching modes.
