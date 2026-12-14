# PartsArc Development Journal

- **Period:** 24 November–14 December 2026 (Asia/Dhaka, UTC+06:00)
- **Repository baseline:** [`main` at `b35df42`](https://github.com/prachurjyo-ghub/Capstone-Project/commit/b35df4210a9adbeb206617e3f6ea7bf814d9aa5e)
- **Scope:** 44 commits reachable from the baseline, including five PR merges. Author attribution follows Git metadata. Larger imports are broken down by work item within their original commit.

## Contributions

| Contributor | Git record | Areas of work |
| --- | --- | --- |
| Shahadathaque Fardin | 12 authored commits | Supplier and admin integration, Part 2 verification, mobile and navigation fixes, local AI inspection, project structure, and submission diagrams. |
| Golam Azizul Hakim Prachurjyo | 27 implementation commits and 5 PR merge commits | Repository and shared backend setup, customer storefront, garage workflows, hosted garage API routing, Gemini assistant, commerce changes, and supplier sign-in follow-up. |

Part 1 reused the backend and customer app from Parts Ark revision `b6b9154`. Part 2 incorporated prepared portal source from the [supplier/admin handoff branch](https://github.com/prachurjyo-ghub/for-Fardin/tree/feature/supplier-admin-portals) as `S_db/` and `A_db/`. The current folders are `supplierend/` and `adminend/`. See the [archived handoff](docs/archive/part-2-handoff.md).

## 24 November 2026 · Part 1 and garage prototype

**Prachurjyo**

| Commit | Work recorded |
| --- | --- |
| `623cca5` | Initialized the Capstone repository. |
| `f406eed` | Imported the Express API and Prisma migration chain, configured local PostgreSQL and Redis, and set up filesystem storage and local outboxes. |
| `65235ad` | Imported the customer storefront and bundled assets, wrote fresh database and local startup instructions, and documented the supplier/admin handoff. |
| `1c7575e` | Patched Next.js and finalized local portal setup. |
| `162c345` | Prototyped the garage finder and inspection workspaces. |
| `c225295` | Refined mobile garage layouts and added finance and handover views. |
| `5fc8405` | Added dark mode to the garage workspaces. |

**Progress at this point.** The API and storefront were merged through PRs #1 and #2. Supplier/admin integration and end-to-end garage inspection were still ahead.

## 25 November 2026 · Part 2 integration and acceptance

**Fardin**

| Commit | Work recorded |
| --- | --- |
| `3a5e82c` | Integrated the supplier portal with the shared Capstone API. |
| `53713b3` | Integrated the admin portal with the shared Capstone API. |
| `e6947ad`, `91ca116` | Recorded fresh local database setup, migration and worker checks, builds and automated tests, and audited the gaps against the handoff. |
| `dd2a78c` | Applied scoped overrides for Prisma configuration dependencies and recorded compatibility checks. |
| `b672496` | Recorded live customer registration, request and photo submission, admin access, and attachment authorization checks. |
| `3bf33d8` | Fixed the admin mobile drawer, narrow-screen detail layouts, and operational forms. |
| `1cdddfd` | Fixed mobile customer notifications and sticky navigation offsets. |
| `aa6ce89` | Fixed supplier request search, deep links, and narrow-screen request rows. |
| `9e8248c` | Recorded the UI corrections and build, typecheck, lint, and targeted test results. |

**Prachurjyo** merged Part 2 in `4afa514` through [PR #3](https://github.com/prachurjyo-ghub/Capstone-Project/pull/3). The merge record reports 113 backend, 24 admin, and four supplier tests, plus builds and typechecks for the three portals. It records browser verification of supplier invitation, activation, entitlement, and session restoration at phone width. Live API walkthroughs covered listing moderation, fixed-price confirmation, used-part quotation, photo sourcing through invoice, and worker notifications.

**Progress at this point.** The two portals and their verification were on `main`. The [archived verification notes](docs/archive/part-2-verification.md) capture earlier interim gaps. The merge record documents the subsequent browser and API checks. The garage workflow was integrated in the next PR.

## 25–26 November 2026 · Garage integration

**Prachurjyo**

| Commit | Work recorded |
| --- | --- |
| `ca96944` | Brought the garage branch up to date with merged Part 2. |
| `15be736` | Connected garage discovery, admin provisioning, owner/mechanic access, inspection jobs, and customer reports and handover. |
| `7faff3e` | Moved garage evidence serving to the private local directory. |
| `f916734` | Redesigned garage sign-in and added owner password recovery. |

**Progress at this point.** PRs #4 and #5 published the integrated garage workflow and garage sign-in changes to `main`. Automated photo inference and the later managed-credential workflow had yet to land.

## 2 December 2026 · Local AI inspection and report

**Fardin**

| Commit | Work recorded |
| --- | --- |
| `b8526bb` | Added a private FastAPI service with ONNX inference for damage, parts, and tyres, pinned model downloads, sample assets, and smoke and unit tests. |
| `b8526bb` | Connected garage photo uploads and inspection results through the backend and mechanic review workflow. |
| `b8526bb` | Renamed portal directories to `clientend/`, `supplierend/`, `adminend/` and `garageend/`, and updated setup and inspection documentation. |
| `c178dcc` | Polished the diagrams in the CA2/CA3 submission PDF and updated Git attributes. |

**Progress at this point.** Local inference and report diagrams were on `main`. Walk-in jobs and the Gemini-assisted repair evidence workflow came in the next batch.

## 13 December 2026 · Garage, assistant, and commerce updates

**Prachurjyo**

| Commit | Work recorded |
| --- | --- |
| `044ff83` | Simplified managed garage and supplier credentials and added walk-in garage jobs. |
| `cbb40d0` | Added the Gemini mechanic assistant for media review, repair evidence, and diagnostic checklists. |
| `f66d1c3` | Added local sample inspections alongside live Gemini. |
| `ca71eda`, `965f618` | Added username-based access with short PINs, then supported email sign-in and flexible short garage passwords. |
| `f3b7c6c` | Isolated owner and mechanic browser sessions. |
| `6068895` | Simplified parts offers, customer confirmation, and delivery across the API and customer, admin, and supplier portals. |
| `3db91d0` | Added garage demo images and parts-change evidence workflows. |

**Progress at this point.** The remote branch contained the walk-in, assistant, and revised commerce flows. The next batch added deployed garage routing, expanded area discovery, and addressed supplier sign-in.

## 14 December 2026 · Garage discovery and supplier sign-in

**Prachurjyo**

| Commit | Work recorded |
| --- | --- |
| `a712e10` | Configured the hosted garage portal to proxy API requests to Render. |
| `cd7df58` | Aligned managed sign-in validation and provisioning with configured passwords. |
| `ad70ce1`, `72d8ecf` | Added district-level garage provisioning and discovery, covered optional phone and discovery in integration tests, and updated the garage and customer interfaces. |
| `b875c3e` | Normalized pasted supplier login email addresses. |
| `981d617` | Updated supplier sign-in and bounded recovery request time. |
| `8040335` | Restored the supplier authentication error helper. |
| `b35df42` | Bounded request waits during admin and garage sign-in. |

## GitHub publishing record

Dates and times below are in Asia/Dhaka. Merge times come from the merge commits. Push and fetch observations come from the local `origin/main` reflog.

| Date and time | Event | Evidence |
| --- | --- | --- |
| 24 Nov, 22:23:44 | Shared API merged | [PR #1](https://github.com/prachurjyo-ghub/Capstone-Project/pull/1), `5b4f2bf` |
| 24 Nov, 22:26:35 | Customer storefront merged | [PR #2](https://github.com/prachurjyo-ghub/Capstone-Project/pull/2), `9dbc0ec` |
| 25 Nov, 11:02:01 | Part 2 supplier/admin integration merged | [PR #3](https://github.com/prachurjyo-ghub/Capstone-Project/pull/3), `4afa514` |
| 25 Nov, 11:30:14 | Garage workflow merged | [PR #4](https://github.com/prachurjyo-ghub/Capstone-Project/pull/4), `d430db6` |
| 26 Nov, 00:16:48 | Garage sign-in and recovery merged | [PR #5](https://github.com/prachurjyo-ghub/Capstone-Project/pull/5), `4027eca` |
| 2 Dec, 07:52:01 | Local Git recorded a successful push | `b8526bb` |
| 2 Dec, 09:47:59 | Local Git recorded a successful push | `c178dcc` |
| 13 Dec, 23:46:35 | Fetch saw the December garage and commerce batch on GitHub | `3db91d0` |
| 14 Dec, 11:22:57 | Fetch saw the garage and supplier follow-up on GitHub | `8040335` |

Exact push times for individual feature-branch and 13–14 December commits are unavailable in the local record. Git history can be reproduced with `git log b35df42 --reverse --format='%h %aI %an %s'`.

## Remaining at the 14 December baseline

The local documentation review checked all 44 commit references and ran the four supplier request-navigation tests successfully on Node 22.23.2.

| Work | Status and remaining check |
| --- | --- |
| December regression verification | Changes and test coverage are present on `main`. A fresh full run at `b35df42` and a browser walkthrough of supplier sign-in, district discovery, and the revised offer-to-delivery flow remain unverified in this journal. |
| Live garage and Gemini checks | Local demo workflows and hosted proxy configuration are in the repository. Live provider output and the hosted garage-to-API workflow still need confirmation. |
| Emergency garage assistance | Implementation and a migration exist in the local `feature/emergency-service` working tree and remain outside the published baseline. Integration and acceptance are pending. |

See [README.md](README.md) for the current setup and documentation index.
