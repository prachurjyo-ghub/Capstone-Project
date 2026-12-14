# PartsArc

PartsArc is a university capstone for sourcing automotive parts and managing garage inspections. Customers can find parts or submit sourcing requests, suppliers can respond with offers, and Operations can oversee orders and fulfillment. Garage owners and mechanics can manage walk-ins and registered-customer jobs, record inspection evidence, and share reports with customers.

## Project status

| Milestone | Contribution | Outcome on `main` |
| --- | --- | --- |
| Part 1 | Prachurjyo | Set up the shared API and local services, imported the customer storefront, and documented onboarding. Merged on 24 November 2026. |
| Part 2 | Fardin | Integrated the supplier and admin portals, validated workflows, and fixed mobile and request-navigation issues. Prachurjyo merged the integration on 25 November 2026. |
| Garage workflow | Prachurjyo | Integrated garage discovery, owner and mechanic workspaces, private evidence, and customer handover on 25–26 November. |
| AI inspection and submission | Fardin | Added local damage, part, and tyre inference, organized the app directories, and revised the report diagrams on 2 December. |
| Garage and commerce follow-up | Prachurjyo | Added walk-in intake, Gemini-assisted repair evidence, revised offers and delivery, and updated garage discovery and supplier login on 13–14 December. |

The [project journal](Journal.md) records the commit breakdown, GitHub merge and push evidence, historical verification, and remaining work as of 14 December 2026.

## Project structure

| Directory | Responsibility |
| --- | --- |
| `clientend/` | Customer storefront, vehicle records, garage finder, and shared reports |
| `supplierend/` | Supplier portal |
| `adminend/` | Administrator workspace and garage provisioning |
| `garageend/` | Garage owner and mechanic workspace; inspection UI lives in `components/inspection/` |
| `backend/` | Express API, Prisma schema, migrations, authorization, and private evidence storage |
| `aiservice/` | Python package in `src/partsarc_ai/`, with separate `scripts/`, `tests/`, and attributed demo assets |
| `docs/` | Architecture and workflow documentation |

## Documentation

- Garage workflows and private evidence. [Garage inspection](docs/garage-inspection.md)
- Local ONNX inspection and the Gemini mechanic assistant. [AI vehicle inspection](docs/AI_VEHICLE_INSPECTION.md) · [AI Mechanic Assistant](docs/AI_MECHANIC_ASSISTANT.md)
- API setup, database and commerce. [Backend guide](backend/README.md) · [OpenAPI specification](backend/openapi.yaml)
- CA2 and CA3 submission. [Software engineering report](output/pdf/Software_Engineering_CA2_CA3_Documentation.pdf)
- November integration records. [Part 2 handoff](docs/archive/part-2-handoff.md) · [Part 2 verification](docs/archive/part-2-verification.md)

## Requirements

- Node.js 22.23.2 and npm
- Python 3.11 for AI inference
- Docker with Docker Compose, or local PostgreSQL 17 and Redis 8
- A browser and Git

Install dependencies from the lockfile in each app directory with `npm ci`.

## Start the database, cache, and API

From the repository root:

```sh
docker compose up -d --wait
cd backend
npm ci
cp .env.example .env
```

The Compose project uses its own database and volumes. PostgreSQL is exposed on loopback port `5433` and Redis on `6380`. If you run the services directly, create an empty database and user with permission to run the migrations. Set both `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to that local database and set `REDIS_URL` to your local Redis instance.

Generate two independent values with `openssl rand -hex 48` and set them as `ACCESS_TOKEN_SECRET` and `TOKEN_HASH_SECRET` in `backend/.env`. Keep the file local. Keep `NODE_ENV=development`, `ATTACHMENT_STORAGE_PROVIDER=local`, and `EMAIL_DELIVERY_PROVIDER=local`. Use `localhost` consistently in portal and API URLs so authentication origins and cookies match.

Run these commands from `backend`:

```sh
npm run db:migrate
npm run db:generate
npm run dev
```

In a second terminal, also from `backend`, run `npm run worker:dev`. Verify the API, database, Redis and worker at `http://localhost:4000/api/v1/health/readiness`.

## Start the portals

Each portal runs in its own terminal. Copy its `.env.example` to `.env.local` and leave `NEXT_PUBLIC_API_BASE_URL` set to `http://localhost:4000/api/v1`.

| Portal | Directory | Start command | Local URL |
| --- | --- | --- | --- |
| Customer | `clientend` | `npm run dev -- -H localhost` | `http://localhost:3000` |
| Supplier | `supplierend` | `npm run dev -- -H localhost -p 3001` | `http://localhost:3001` |
| Admin | `adminend` | `npm run dev -- -H localhost` | `http://localhost:3002` |
| Garage owner and mechanic | `garageend` | `npm run dev -- -H localhost` | `http://localhost:3003/login` |

## Start AI inference

From `aiservice`, create the ignored Python environment, install the free dependencies, download the pinned ONNX models, and start the private localhost service:

```sh
python3.11 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
PYTHONPATH=src .venv/bin/python scripts/download_models.py damage parts tyres
PYTHONPATH=src .venv/bin/uvicorn partsarc_ai.api:app --host 127.0.0.1 --port 8001
```

Set `AI_INSPECTION_ENABLED=true` and `AI_SERVICE_URL=http://127.0.0.1:8001` in `backend/.env`, then restart the API. Model weights stay in the ignored `.local/ai-models` cache. See the [AI vehicle inspection guide](docs/AI_VEHICLE_INSPECTION.md) for model attribution, tests, report review, and deployment boundaries.

## Accounts and assets

The migrations initialize the schema. Create demonstration data through the application. You can register a customer immediately. To provision the first admin from `backend`, supply a local `ADMIN_EMAIL`, `ADMIN_NAME`, and `ADMIN_PASSWORD` through your shell environment and run `node --env-file=.env --import tsx scripts/provision-admin.ts`. Use a password of 12 to 128 characters containing a letter and a number. Sign in to the admin portal to onboard suppliers, create catalogue data, and provision garages.

- Keep storefront assets under [`clientend/public/assets`](clientend/public/assets). The app serves them at `/assets/...`, which is the format accepted by catalogue image fields. The storefront retains the existing asset credits.
- Customer photos and message attachments are stored in `backend/.local/request-attachments`. Supplier listing uploads use `backend/.local/request-attachments-listing-images`. Use the portal upload flows so the API maintains access rules and image approval.
- Password reset and invitation links are written to `backend/.local/recovery-outbox`. The worker writes local notification deliveries to `backend/.local/notification-outbox`. Use test addresses such as `customer@example.test`.

### Garage inspection

Admin creates the garage and owner under **Garages**. The owner signs in with a username or email and their assigned password, then creates mechanic accounts with a username in the garage workspace. Use up to 6 characters for new garage passwords and share them privately. Garage users and suppliers contact PartsArc Operations for resets. Admin can set a replacement password from the member's row.

In **New Job**, enter an existing customer's account email to link the report to **Garage Reports**, or leave it blank for a walk-in. The owner can assign an active mechanic during intake or later. Walk-in reports are available from the garage owner.

Inspection media is stored privately in `backend/.local/request-attachments-garage-evidence` by default. Assigned mechanics can run real damage, parts, and tyre inference on job photos, review the findings, and submit a report. Customers can download specific files after the owner shares them in response to a request. Keep this directory with the local database if you need to restore reports with their original evidence. See [Garage inspection workflow](docs/garage-inspection.md) and [AI vehicle inspection](docs/AI_VEHICLE_INSPECTION.md).

The mechanic portal also includes the [AI Mechanic Assistant](docs/AI_MECHANIC_ASSISTANT.md) for parts photos, video frames, repair evidence and diagnostic checklists. Gemini configuration goes in `backend/.env`.

## Verify and stop

Run `npm run build` and `npm run typecheck` in the API and each portal. Check customer and garage sign-in, a walk-in inspection upload, model inference, mechanic review, owner sharing, and customer report access. From `aiservice`, run `PYTHONPATH=src .venv/bin/python -m unittest discover -s tests -v` and `PYTHONPATH=src .venv/bin/python scripts/smoke_test.py`.

For API integration tests, create and migrate a separate empty test database. For the default Compose configuration, run the following from the repository root, then enter `backend`:

```sh
docker compose exec postgres createdb -U capstone partsark_capstone_test
cd backend
DATABASE_URL='postgresql://capstone:capstone_local_db@localhost:5433/partsark_capstone_test?schema=public' npx prisma migrate deploy
npm test
```

The test runner uses `TEST_DATABASE_URL` from `backend/.env`. Keep the test database distinct from your demo database. Stop the app processes with Ctrl+C and run `docker compose down` from the root to stop the services and retain their volumes.
