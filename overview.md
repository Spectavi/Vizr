# Vizr Overview

High-level design overview for Vizr: a local web app that schedules recurring agent tasks based on a Codex/Claude Code directory + prompt, and exposes job/run history with output assets. Frontend is ReactJS.

## Overview
Vizr manages “Agent Tasks” (jobs) that run on a recurring schedule (Hourly/Daily/Weekly). Each job links to a local agent directory and a prompt, and produces output assets per run. The UI has:
- A main jobs list view with a “+ Add Agent Task” CTA.
- A job detail view showing directory, prompt, and run history; each run exposes its assets.
- A new task form to select directory, schedule, and prompt.

## Diagrams
```mermaid
flowchart LR
  A[Jobs List] --> B[New Agent Task]
  A --> C[Job Detail]
  C --> D[Run Detail / Assets]
```

## Key file references
- `src/App.jsx` (or `src/App.tsx`)
- `src/routes/JobsList.jsx`
- `src/routes/JobDetail.jsx`
- `src/routes/NewTask.jsx`
- `src/components/JobRow.jsx`
- `src/components/RunList.jsx`
- `src/components/AssetViewer.jsx`

## Backend / service notes
- Local service (daemon or embedded server) that handles scheduling, runs, and asset indexing.
- API endpoints (illustrative):
  - `GET /jobs` -> list jobs with lastSuccessAt/nextRunAt
  - `POST /jobs` -> create job (directory, schedule, prompt)
  - `GET /jobs/:id` -> job details + prompt
  - `GET /jobs/:id/runs` -> run history
  - `GET /runs/:id` -> run metadata + outputs
  - `GET /runs/:id/assets` -> asset list
  - `GET /assets/:id` -> asset metadata / download
- Directory validation: ensure target contains Codex/Claude Code config before creating job.
- Scheduler: cron-like cadence for Hourly/Daily/Weekly; update nextRunAt on completion.
- Asset storage: file paths on disk with metadata indexed for quick UI display.

## Backend / services for frontend (Linux + Node)
- Node service handles scheduling, runs, and asset indexing; exposes a local HTTP API for the React UI.
- Run organization: assets stored under a per-job/per-run tree (jobId/runId) so the UI can browse historical runs.
- Scheduling: cron-like scheduler (Hourly/Daily/Weekly) updates nextRunAt and enqueues execution.
- Startup option: systemd user service to auto-start on login or system boot (Fedora/RHEL-like).
- systemd notes: provide a `.service` unit with `ExecStart=/usr/bin/node /home/aem/Code/Vizr/server/index.js`, `WorkingDirectory=/home/aem/Code/Vizr`, `Restart=on-failure`, and `EnvironmentFile=/home/aem/Code/Vizr/.env`.
- API port: `42424` (store in `.env` as `PORT=42424`).
- CORS: set `CORS_ALLOW_ORIGINS` in `.env` (comma-separated) for Vite dev origins like `http://localhost:5173`.

## Auth / routing / behavior notes
- Local-only app; no auth assumed.
- Routes:
  - `/` jobs list
  - `/jobs/:id` job detail + runs
  - `/jobs/new` new agent task form
- Jobs list rows show: Name, directory, last successful run date/time, next scheduled run date/time.
- New task form fields: Directory picker (must be Codex/Claude Code configured), Schedule (Hourly/Daily/Weekly), Prompt editor.

## Data model / API notes
- Job: `id`, `name`, `directory`, `schedule`, `prompt`, `createdAt`, `lastSuccessAt`, `nextRunAt`
- Run: `id`, `jobId`, `status`, `startedAt`, `endedAt`, `outputs[]`
- Output asset: `id`, `runId`, `type`, `path`, `metadata`
- Backend/API TBD; React consumes a local API or filesystem index.

## Quick start (dev)
- Copy `.env.example` to `.env` and confirm `PORT=42424` and `CORS_ALLOW_ORIGINS`.
- Start backend: `node server/index.js`
- Start frontend (Vite): `npm install` then `npm run dev` (defaults to `http://localhost:5173`)
- Health check: `curl http://localhost:42424/health`
