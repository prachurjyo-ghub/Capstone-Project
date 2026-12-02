# PartsArc — AI-Powered Vehicle Entry Inspection

## Feature overview

An assigned garage mechanic uploads a consented vehicle photo to an existing garage job, chooses a camera angle and model, and starts genuine CPU-based inference. The garage backend forwards the privately stored image to the FastAPI service, saves the detections and segmentation geometry in PostgreSQL, and builds an initial rule-based report. The mechanic confirms, rejects, or corrects detections and can edit the report before submitting it for owner review. The owner may share only a reviewed report with the linked customer. The customer portal shows the resulting report and selected evidence. Browser printing provides **Save as PDF**.

The workflow is for visible-condition evidence. A model confidence score is detection confidence, not damage severity. An image-only result does not certify mechanical condition or road safety.

```mermaid
flowchart LR
  G[Garage & Mechanics UI :3003] -->|garage bearer session| E[Express API :4000]
  E -->|private model request| P[FastAPI :8001]
  P --> O[ColCar Vision ONNX models]
  E --> D[(PostgreSQL garage jobs)]
  E --> F[Private local evidence files]
  C[Customer portal :3000] -->|shared report only| E
```

```mermaid
sequenceDiagram
  actor Mechanic
  participant GarageUI
  participant Express
  participant FastAPI
  participant Database
  Mechanic->>GarageUI: Upload vehicle photo and select angle/model
  GarageUI->>Express: POST job evidence (authenticated)
  Express->>Database: Save private evidence reference
  GarageUI->>Express: POST AI inspection for evidence ID
  Express->>FastAPI: Forward validated photo
  FastAPI-->>Express: Real detections, boxes, masks, confidence
  Express->>Database: Save original AI output and generated report
  Express-->>GarageUI: Inspection result
  Mechanic->>GarageUI: Confirm, reject, or correct a finding
  GarageUI->>Express: POST review decision
  Express->>Database: Preserve model result and review status
```

## Integrated architecture

The existing `garageend` Next.js app supplies the owner and mechanic workspace. `backend` remains the only application API and continues to enforce garage membership, job assignment, evidence consent, customer linkage, and share visibility. `aiservice` has no customer accounts or database access. The backend forwards an image only after checking that the authenticated mechanic is assigned to the job and the file belongs to that job. It uses a configurable timeout and returns a service error without changing the job if inference fails. FastAPI uses ONNX Runtime CPU, OpenCV image handling, model metadata class names, Ultralytics-style letterboxing and class-wise NMS. Detection boxes and polygon masks are scaled to original image pixels. Repeated requests reuse each loaded model session.

Existing private evidence storage holds the original image. `GarageJob.aiInspection` is an additive JSONB column containing per-image model metadata, original detections, polygons, association (when unambiguous), review decisions, a deterministic summary, and timestamp. Existing `GarageJob.report` remains the editable mechanic report. A report can be shared after all damage/tyre AI findings have been reviewed. The share snapshot contains only confirmed or corrected AI findings; images remain private unless the owner explicitly selects them through the existing evidence-sharing flow.

## Models and licenses

All three model files come from [beaunix/colcar-vision](https://huggingface.co/beaunix/colcar-vision), pinned at revision `e7339008e63e60891ad7d030735561072439a362`. The repository's API, rather than the older filenames in the model card, establishes the downloadable filenames. The model card labels the repository **AGPL-3.0** and identifies training datasets under **CC BY 4.0**. Confirm the AGPL and dataset obligations before distributing the application or publicly hosting model inference; the local capstone demo keeps weights in an ignored cache.

| Model | File | SHA-256 | Model metadata | Local demo result |
| --- | --- | --- | --- | --- |
| Damage | `car_defects_model.onnx` | `8cd9bd96c22491ce5f09b7f5124259e11dd53cf52f8e8665f50d53584578042a` | YOLO11 segmentation; crack, dent, glass_shatter, lamp_broken, scratch, tire_flat | 4 detections on the attributed damaged-vehicle photo; 191–303 ms CPU inference in observed runs |
| Parts | `car_parts_model.onnx` | `0aa64f4d1ef79829c41425cb7f9132cd649ac0d5fefca094365e522deed9565e` | YOLO11 segmentation; 23 classes from embedded ONNX metadata | 8 component detections on the same photo; 268 ms observed |
| Tyres | `tyres_defect_model.onnx` | `66add98d8a0aa8e86a09781f86b5f7a0811d654d847fa998d856edb4ffc5bef6` | YOLO8 detection; Bulge, Cracks, Flat spots, Good, Pitting, Puncture | 1 model detection on an attributed tyre crop; 73 ms observed |

The times above are measurements from a local Apple Silicon CPU run, not accuracy or performance guarantees. Model outputs can contain false positives. The tyre crop's `Flat spots` candidate is particularly suitable for demonstrating mechanic rejection or correction; it should not be presented as a verified physical fault.

The demo images are two views/crops of the same vehicle. The source is [Wikimedia Commons: Vehicle damaged in repair shop with visible scratches and missing parts](https://commons.wikimedia.org/wiki/File:Vehicle_damaged_in_repair_shop_with_visible_scratches_and_missing_parts.jpg), © Shixart1985, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). They are **Camera Simulation Mode** images, never prerecorded detection JSON.

Corrosion detection is not integrated. The suggested `Lite_YOLO8_v1.pt` is a third-party PyTorch checkpoint; the tested path uses ONNX files and avoids unsafe checkpoint loading. Video clips can be stored by the existing garage evidence flow but are not sent to the image inference endpoint. No webcam hardware is required.

## Directory and configuration

```text
aiservice/
  src/partsarc_ai/
    api.py               FastAPI routes
    inference.py         model loading, preprocessing, NMS, mask polygons
  scripts/
    download_models.py   pinned, checksum-verified downloads
    smoke_test.py        annotated example and JSON output
  tests/test_inference.py real inference and invalid-image tests
  demo-assets/           CC BY 2.0 example images
  results/               ignored generated output
  .venv/                 ignored Python 3.11 environment
.local/ai-models/         ignored model weights
backend/src/modules/garages/ai-inspection.ts
backend/prisma/migrations/20261202020000_garage_ai_inspection/
garageend/components/inspection/ai-inspection-panel.tsx
garageend/public/demo-inspection/
```

Backend environment variables:

| Variable | Local value | Purpose |
| --- | --- | --- |
| `AI_INSPECTION_ENABLED` | `true` | Enable inspection routes and model status. Defaults to false. |
| `AI_SERVICE_URL` | `http://127.0.0.1:8001` | Private FastAPI base URL. |
| `AI_SERVICE_TIMEOUT_MS` | `120000` | Abort slow inference requests. |
| `AI_SERVICE_TOKEN` | unset for localhost | Set the same strong secret on both services if networked. |
| `REQUEST_ATTACHMENT_DIR` | existing backend setting | Private garage evidence directory is derived from this path. |

The AI service accepts `AI_MODEL_DIR` to override the ignored model cache and `AI_SERVICE_TOKEN` for private server-to-server authentication. The garage frontend uses its existing `NEXT_PUBLIC_API_BASE_URL`. Do not put service tokens or database credentials in public frontend environment variables.

## Local setup and startup

The repository already has a local PostgreSQL configuration in `backend/.env`. Check that it points to your **development** database before running migrations. The new migration only adds the nullable `aiInspection` JSONB column; the newly pulled garage migrations create their tables. It does not reset data.

1. Start PostgreSQL using the repository's existing method. In this workspace the native instance can be started with:

   ```bash
   pg_ctl -D .local/postgres -l .local/postgres.log -o '-p 5433 -h 127.0.0.1' start
   ```

   `docker compose up -d postgres redis` is the alternative when Docker is installed.

2. Start the AI service:

   ```bash
   cd aiservice
   python3.11 -m venv .venv
   .venv/bin/pip install -r requirements-dev.txt
   PYTHONPATH=src .venv/bin/python scripts/download_models.py damage parts tyres
   PYTHONPATH=src .venv/bin/uvicorn partsarc_ai.api:app --host 127.0.0.1 --port 8001
   ```

3. Start the existing API in a second terminal:

   ```bash
   cd backend
   npm ci
   npm run db:generate
   npm run db:migrate
   AI_INSPECTION_ENABLED=true npm run dev
   ```

4. Start the garage app in a third terminal:

   ```bash
   cd garageend
   npm ci
   npm run dev
   ```

5. Start the admin and customer portals as needed for provisioning and report viewing: `cd adminend && npm ci && npm run dev` (port 3002), then `cd clientend && npm ci && npm run dev` (port 3000). The garage app is at [http://localhost:3003/login](http://localhost:3003/login), API health at [http://localhost:4000/api/v1/health](http://localhost:4000/api/v1/health), and AI health at [http://127.0.0.1:8001/health](http://127.0.0.1:8001/health).

The backend must also run locally for this demo. A remote Render backend cannot reach a developer laptop's `127.0.0.1:8001`.

## API routes

FastAPI: `GET /health`, `GET /models`, `POST /inspect/damage`, `POST /inspect/parts`, `POST /inspect/tyres`, `POST /inspect`. Multipart requests use `image`, `angle`, and `threshold`. Successful no-detection requests return `detectionCount: 0`, not an error.

Express (all under `/api/v1`): `GET /garage/ai/models`; `POST /garage/jobs/:jobId/ai-inspections/:fileId`; `POST /garage/jobs/:jobId/ai-findings/review`. The scan body is `{ "model": "damage", "angle": "front", "threshold": 0.30 }`. Review bodies use `{ "findingId": "...", "action": "confirm" | "reject" | "correct", "label": "..." }`. The existing garage workspace route returns the saved `aiInspection` alongside each authorized job. The existing customer shared-report endpoint returns confirmed/corrected AI findings only after the owner shares the report.

## Demo walkthrough

1. In the admin portal, create a garage and owner account. Sign in as owner at `localhost:3003/login`, change the temporary password, create a mechanic, and create a consented job linked to an existing customer account.
2. Assign the job to the mechanic. Sign in as that mechanic and change the temporary password.
3. Open **My Jobs**, select the job, and upload a JPEG/PNG or select **Load Demo Images** under **Camera Simulation Mode**. These demo images show one attributed vehicle.
4. In **AI vehicle inspection**, choose the front photo and **Vehicle damage**, then select **Start AI inspection**. Observe actual boxes, masks, classes, confidence, and duration. Run **Vehicle parts** on the same photo. Choose the tyre crop and run **Tyre defects**.
5. Confirm, reject, or correct each damage/tyre candidate. Check the generated summary and edit the report text if needed. Submit the report. The owner reviews and shares it with the linked customer.
6. In the customer portal, open **Garage Reports**. Review the report and selected evidence. Use **Print or save report as PDF** in the browser's print dialog.

## Tests and troubleshooting

Run `PYTHONPATH=src .venv/bin/python -m unittest discover -s tests -v` and `PYTHONPATH=src .venv/bin/python scripts/smoke_test.py` from `aiservice`; generated JSON and annotated images go to ignored `results/`. Run `npm run typecheck`, `npm run lint`, and `npm run build` from `backend`; run `npm run typecheck` and `npm run build` from `garageend`. The database-backed tests are `./node_modules/.bin/vitest run tests/garage.integration.test.ts tests/garage-ai.integration.test.ts` from `backend`, using the isolated `TEST_DATABASE_URL`. The AI integration test requires the localhost inference service running with all three models.

- **AI model unavailable:** verify `.local/ai-models` filenames, checksums, service health, and `AI_INSPECTION_ENABLED=true` on Express.
- **503 from Express:** start FastAPI on port 8001; check the URL and timeout; if a token is configured, it must match on both services.
- **No detections:** a successful result can have zero findings. Try a clearer photo or inspect at the documented threshold. Do not convert a zero result into a claim that the vehicle is fault-free.
- **Unable to share:** the assigned mechanic must review all damage/tyre findings, then submit the report. The owner can share the submitted report.
- **Images not visible to customer:** the existing selective evidence handover still requires the customer request and owner selection. A report alone does not expose all private photos.
- **Database error after pulling garage commits:** apply the three pending additive garage migrations to the intended local development database and regenerate Prisma Client.

## Deployment boundaries

`aiservice/Dockerfile` supports CPU hosting, with model files mounted into `/models`. Do not expose its port publicly without network controls and `AI_SERVICE_TOKEN`. Store model weights and customer evidence outside Git and persistent container layers. A remote Express service needs a reachable private AI endpoint; a localhost URL works only when both run on the same host. Review the AGPL model license and dataset attribution before public deployment. No paid service or GPU is needed for the local demo.
