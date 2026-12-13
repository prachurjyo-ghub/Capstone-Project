# AI Mechanic Assistant

Open **AI Mechanic Assistant** in the mechanic portal. Start from an assigned job or register a walk-in vehicle. The latter creates a standard garage job assigned to the signed-in mechanic, which the garage owner can see in the existing workspace. Complete an inspection to save a printable report, or reopen it from **Inspection history**.

| Workspace | What to demonstrate |
| --- | --- |
| Parts inspection | Capture or upload JPEG/PNG photos. Upload or record an MP4/WebM clip, or use an MP4 already on the job. Scrub to a frame and save it, or sample three frames from a clip with a known duration. Run a parts analysis on a selected photo or process up to six pending photos at once. Open a valid detection region to see its findings and enable **Show original** to compare the image. |
| Parts change | Open **Parts change** from an assigned job or the inspection. Enter the part name, then capture the old and new parts together and the new part installed. **Save to report** makes both photos available in the internal garage job and printable inspection summary. This workflow runs without an AI provider. A newly assigned job offers three sample replacements with two preloaded photos each. Saved samples are marked **Demo sample** in the report. |
| Repair evidence | Record the part, reason and notes. Add up to two original photos per stage. Compare before, replacement and installed views. Record the mechanic's physical observations to confirm a repair with before and after evidence. |
| Diagnostic copilot | Save vehicle details, complaint, symptoms, observations, OBD-II codes and repair history. Review proposed causes and checklist items based on the saved context. Record a result or dismissal reason, then request a fresh review. The **Diagnostic references** section includes links to AAA and DENSO. |
| Overview and history | View active sessions, mechanic-confirmed repairs, pending checks and saved reports. Open a session, review the timeline and use **Print summary** to print or save a PDF. |

The assistant is private to the mechanic currently assigned to the job. Use the existing job report flow for customer handover. The visual comparison assesses the evidence available and requires workshop confirmation. Video frame extraction runs in the browser. Gemini receives selected stills for analysis, and the original clips stay in private evidence storage.

For a presentation, open **New inspection → Use assigned job**, select the vehicle, then choose **Demo 1**, **Demo 2**, or **Demo 3**. The samples cover increased fuel consumption, grinding brakes, and slow cranking. **Start inspection** opens the diagnostic review and submits the fictional details through the configured provider. The inspection stays linked to the assigned job, and the demo diagnostic request uses only sample data.

## Local setup

From the repository root, follow the existing [PartsArc setup](../README.md). From `backend`, run `npm ci`, `npm run db:generate`, and `npm run db:migrate`. From `garageend`, run `npm ci`. Run `npm run dev` in both directories and open the garage portal at `http://localhost:3003`.

Append these values to **`backend/.env`** for your local API. Add the real key locally and restart Express.

```dotenv
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
AI_ENABLED=false
AI_DEV_MOCK=false
AI_DEV_DEMOS=false
```

- Set `AI_ENABLED=true` and supply `GEMINI_API_KEY` to enable live analysis. The SDK uses the Gemini Developer API with the configured model and project. Use a Google AI Studio free-tier project for the capstone. Model availability and quota are project-specific. [Model capabilities](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) · [Rate limits](https://aistudio.google.com/docs/rate-limits)
- For a keyless workshop demo, set `AI_DEV_MOCK=true` with `NODE_ENV=development` and keep `AI_ENABLED=false`. The overview offers dirty air filter replacement, a worn brake pad, battery terminal corrosion, poor fuel economy and incomplete repair evidence. Fixtures are labeled, have dedicated sessions and use [attributed reference photographs](../backend/demo/assistant/ATTRIBUTION.md). Seeded demo jobs are hidden from the standard garage job list. A configured live provider takes precedence over fixtures.
- Set `AI_DEV_DEMOS=true` in development to show the same one-click sample inspections with live Gemini enabled. Sample evidence is labeled, and a live analysis uses the configured provider.
- With Gemini unconfigured, intake, private evidence, mechanic confirmation, manual checks, saved reports and printing are available. `AI_INSPECTION_ENABLED` and `AI_SERVICE_URL` still configure the earlier exterior inspection service.

## Gemini requests and evidence

The server uses the official `@google/genai` SDK. Separate methods handle parts, comparison and diagnostics. Zod validates structured JSON. Coordinates follow the normalized `[top, left, bottom, right]` 0–1000 convention. Invalid boxes are omitted and the associated observation can remain visible. The assistant shows qualitative uncertainty and approximate image regions. [Structured output](https://aistudio.google.com/docs/structured-output) · [Image understanding](https://aistudio.google.com/docs/image-understanding)

Sharp sends resized, oriented JPEG copies with metadata removed. Original evidence is stored under `${REQUEST_ATTACHMENT_DIR}-garage-evidence/assistant`. Avoid submitting faces, number plates, contact details, or non-demo customer data to the capstone free-tier project. The [Gemini terms](https://ai.google.dev/gemini-api/terms) describe how unpaid requests and responses may be used.

Database-backed fingerprinting returns identical saved analyses and prevents duplicate in-flight calls. The API allows six new analysis requests per mechanic per minute and twelve across a provider mode. Each provider request has a 23-second timeout and at most one retry for transient failures. A Google quota error returns HTTP 429 with a retry interval. Evidence stays available when the provider fails or quota is exhausted.

## API and database

All assistant API paths start with `/api/v1/garage/assistant` and use the existing garage access token.

| Endpoint | Operation |
| --- | --- |
| `GET /overview` | Counts, searchable-history data, provider availability and references |
| `POST /sessions` | Create a walk-in inspection or open an existing assigned job |
| `GET /sessions/:sessionId` | Job metadata, repair records, media, checks and analyses |
| `PATCH /sessions/:sessionId` | Update diagnostic context, complete or reopen a session |
| `PUT /sessions/:sessionId/checks` | Save a pending, completed or dismissed check |
| `POST /sessions/:sessionId/repairs` | Record repair activity |
| `POST /sessions/:sessionId/repairs/:repairId/confirm` | Record mechanic confirmation and notes |
| `POST /sessions/:sessionId/media` | Upload a private original or frame with a stage and optional source timestamp |
| `GET /sessions/:sessionId/media/:mediaId` | Read authorized evidence |
| `POST /sessions/:sessionId/analyses` | Run or retrieve a parts, repair or diagnostic analysis |
| `POST /demos/:scenario` | Create a fixture session when development demos are enabled |

The [assistant migration](../backend/prisma/migrations/20261213110000_garage_mechanic_assistant/migration.sql) adds garage assistant session, repair, media and analysis tables linked to the existing garage job. Sessions store vehicle details and versioned manual checks. Analysis rows store input media IDs, model, result, status and timestamps. Repair and checklist changes are auditable through the existing log.

## Tests and deployment

Use a separate PostgreSQL database for `TEST_DATABASE_URL` and apply the migrations to it. From `backend`, run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run openapi:check` and `npm run routes:inventory:check`. The existing exterior AI regression suite requires the original localhost service and cached models. The new Gemini tests run with a stub transport or explicit development fixtures. From `garageend`, run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`.

1. On the existing backend host, set the Gemini variables on the **Express** service only. Use `NODE_ENV=production` and omit `AI_DEV_MOCK`. Leave `AI_ENABLED=false` until the key and project are ready. For Render, use the service's **Environment** settings and set `API_BIND_HOST=0.0.0.0` so its proxy can reach Express. [Render environment variables](https://render.com/docs/configure-environment-variables) · [Render port binding](https://render.com/docs/web-services#port-binding)
2. Apply the backend Prisma migrations. Locally use `npm run db:migrate`. On the backend host, use `node scripts/prisma-direct.mjs deploy` as a migration command with `DATABASE_URL_UNPOOLED` in the service environment. Generate Prisma Client before compiling the backend.
3. Keep the existing evidence path on a persistent volume. All backend instances serving these requests need the same evidence storage. Render disks attach to a single instance, so use the existing single Express instance when using that disk-backed adapter. Back up the evidence directory alongside PostgreSQL. [Render persistent disks](https://render.com/docs/disks)
4. Deploy `garageend` with its existing public API URL and add the deployed garage origin to `CLIENT_ORIGINS` on Express. Keep the Gemini key on Express and configure only public frontend variables on the portal host. [Vercel environment variables](https://vercel.com/docs/environment-variables)
5. Verify one assigned inspection and one walk-in with fictional data. With live Gemini enabled, try one attributable sample photo first, then verify comparison and diagnostic review within the project's quota.
