# MELTFRAME

**Every photo has a melting point.**

Upload or snap any photo, isolate the foreground object, reconstruct the background behind it, and watch the object melt into real-time optical liquid—dripping across scene ledges with its original photographic textures and colors intact. Built on **AWS Amplify Gen 3** for the **Amplify Your Ideas Competition** (`#personal-expression`).

- **Live URL:** https://meltframe.amplify.app (AWS Amplify Gen 3, `us-east-1`)
- **Demo Video:** https://youtu.be/UYp0umKn4eA (`2:17`, `#AWSAmplifyCompetition`)
- **AWS Builder Center Project:** https://builder.aws.com/project/3O3QCJqBg0DFJNjooX7FrRe8drB/meltframe-turn-any-photo-into-real-time-3d-optical-liquid-and-granular-physics-on-aws-amplify-gen-3
- **Category:** `#personal-expression`
- **License:** [MIT](./LICENSE)

## Why It Is Not an AI Wrapper

The flagship melting interaction requires **zero login, zero inference latency, and zero video storage**. Even if Amazon Bedrock is disconnected completely:

1. A pure-TypeScript **Q16.16 fixed-point 2D Position-Based Fluids (PBF)** solver runs off the main thread in a Web Worker over flat typed arrays (`Int32Array`, `Uint16Array`, `Uint32Array`) with a 2-rebuild-per-tick counting-sort spatial grid.
2. A **5-pass WebGL2 screen-space optical fluid renderer** (with Canvas2D fallback) converts particles into continuous glossy liquid via thickness splatting, separable blur, normal gradients, Blinn-Phong specular, Schlick Fresnel, **clean-plate background refraction** (sampling strictly from the reconstructed plate to prevent ghosting), subsurface glow for `Jelly`, and edge-concentrated incandescence for `Molten Glass`.
3. Every melt compiles into a **canonical binary recipe** (`MFR1` v1/v2 format) typically under **1 KB** (measured: **939–945 bytes** for 80 interaction events plus a melt wave—**26,624x smaller** than a 25 MB video) with bit-identical SHA-256 replay hashes verified across Node.js and Chromium.
4. Optional **9:16 vertical satisfying courses** (`Golden Cascade` with a real fluid-momentum-driven 6-blade golden waterwheel, opposing gold-trimmed marble chutes, brass Plinko pegs, and crystal glass catch bowl; `Plinko Drop`; and **True `3D Cascade`** built with zero-dependency linear-time 2D EDT silhouette inflation, a Q16.16 3D PBF solver, raw WebGL2 `DEPTH_TEST` + `gl_FragDepth` sphere impostors, translucent revolved glass bowl, and 360° orbit camera) pair with a **procedural Web Audio ASMR foley engine** (zero external audio files) baked directly into exported WebM Shorts recordings.

**Wave 6: True Photo -> 3D Model Pipeline & Per-Location Atomic Color Melting.** `3D Cascade` now runs a true multi-stage 3D reconstruction pipeline on AWS Amplify Gen 3 Basic (`$0/mo`):
- **360° `.glb` (glTF 2.0) studio sculptures & direct `.glb` upload:** Zero-dependency parser (`web/src/lib/physics/glb3d.ts`) loads three Blender-sculpted, multi-part, vertex-colored 360° models (`espresso/model.glb`, `apple/model.glb`, `toy/model.glb`, plus any user-uploaded `.glb`) and atomizes each mesh into surface-shell (`72%`) and contrasting inner-core (`28%`) particles with exact per-location RGB.
- **In-browser neural Photo -> 3D (`Depth Anything V2`):** User-uploaded photos run `onnx-community/depth-anything-v2-small` inside a client-only Web Worker (`onnxruntime-web` WebGPU with WASM fallback, self-hosted `/ort/` runtime via `postinstall`, Cache API persistence, 15s timeout + instant local photometric-3D fallback) to sculpt watertight textured 3D meshes (`Build 3D & Melt` in `UploadPrepModal`). Optional server hook `/api/reconstruct-3d` passes through cleanly when `IMAGE_TO_3D_URL` is configured and otherwise falls back to browser-native neural depth at `$0/mo`.
- **Per-Location Atomic Color Modes & sharp marbling:** Switch live between **`True Pigment`**, **`Shell + Core`** (revealing contrasting interior flesh/core atoms as the outer shell melts away), and **`Thermal`** (incandescent molten edges cooling into jewel tones). Near-surface SSFR pigment weighting (`82%+` front pigment) preserves distinct multi-color ribbons across all six materials, paired with organic multi-lobe 3D mesh erosion and glowing molten meniscus rims.

**Wave 5: Granularity.** Drag the slider continuously from **0% Pure Liquid** through **50% Gel** to **100% Crisp Beads** in real time. In 3D, screen-space fluid rendering (SSFR) uses 32-bit `R32F` depth, narrow-range bilateral filtering and background refraction, then blends toward analytical bead normals. Dual-lobe highlights and stronger absorption give droplets a glossy finish. Honey and Jelly tint the refracted scene without hiding the geometry behind them. In 2.5D, a full-resolution glossy bead pass complements the five-pass liquid renderer.

Granularity changes cohesion, repulsion, drag and restitution in the deterministic Q16.16 simulation and drives procedural ASMR bead clinks. Backward-compatible binary recipe opcode `8` records slider changes. **Grain Size** separately controls particle count (`Chunky`, `Standard`, `Fine`). Try the raised 3D chute guardrails and lower funnel in the tenth curated showcase, `toy-beads-3d`.

Amazon Bedrock (`Nova 2 Lite`), Amazon S3, and AWS Amplify Gen 3 managed Aurora PostgreSQL 17 power scene physics estimation, immutable asset storage, authenticated publishing, `ltree` remix lineage trees, and `pgvector` similarity discovery.

## Architecture

```mermaid
flowchart LR
  U[Browser: Next.js 16 + WebGL2 + PBF Worker] -->|Zero-login static demos| H[AWS Amplify Gen 3 Hosting]
  U -->|Data API + Better Auth JWT + RLS| P[(Managed Aurora PostgreSQL 17\nltree + pgvector + pgcrypto)]
  U -->|Presigned PUT/GET| S[(Amazon S3)]
  H -->|/api/analyze| B[Amazon Bedrock\nNova 2 Lite Vision]
  H -->|/api/melts & /api/assets| P
  H -->|presign & HeadObject verify| S
  E[EventBridge Scheduler\nSAM ScheduleV2] --> L[Housekeeping Lambda\nNode.js 24]
  L -->|Daily health probe| P
```

| Service | Managed Via | Role in MELTFRAME |
|---|---|---|
| **AWS Amplify Gen 3 Hosting** | `aws-amplify` skill | Next.js 16 SSR/static app delivery, env vars, managed HTTPS & WAF |
| **Managed Aurora PostgreSQL 17** | `aws-amplify` skill | `assets`, `melts`, `melt_reactions`, `quota_counters`, RLS, `ltree` remix lineage, `pgvector` HNSW similarity, `pgcrypto` canonical recipe SHA-256 |
| **Better Auth** | `aws-amplify` skill | Optional email/password sign-in for cloud publishing, remix attribution, and reactions |
| **Amazon Bedrock (Nova 2 Lite)** | Amplify integration (`BEDROCK_MODEL_ID`) | Optional multimodal scene physics hints (material, light vector, collision ledges) with strict Zod validation and deterministic local fallback |
| **Amazon S3** | Amplify integration (`BUCKET_NAME`) | Private staging bucket with 5-minute presigned uploads, magic-byte/size verification, and immutable prepared assets |
| **EventBridge Scheduler + Lambda** | Separate AWS SAM (`housekeeping/`) | Daily backend health probe and maintenance scaffold (Amplify Gen 3 has no built-in cron) |

## Measured Benchmarks

Recorded results from local checks, Chromium `/benchmark` runs and live Studio QA on macOS arm64:

| Metric | Measured Result |
|---|---|
| Physics optimization (`7 -> 2` spatial-grid rebuilds/tick, 2k particles) | `4.65 ms -> 2.29 ms` median tick (**2.03x speedup**) |
| Live desktop studio (`8,500` particles, Espresso Honey) | **67 FPS / 10.0 ms physics** (up from 56 FPS / 18.0 ms) |
| Live desktop studio (`8,500` particles, Apple Mercury) | **56 FPS / 11.0 ms physics** (up from 36 FPS / 28.0 ms) |
| Live Chrome physics-only scaling (`8,500` particles) | **8.25 ms / tick** (well under 16.6 ms 60 FPS budget) |
| Live Chrome physics-only scaling (`12,000` particles) | **12.09 ms / tick** (82.69 est. FPS) |
| Mass & pigment conservation (all 6 materials incl. Jelly, 240 ticks) | **100% / 100%** (0 NaN, 0 wall escapes) |
| Golden Cascade (`8,500` particles, 300 ticks) | **987 wheel hits**, **7,056 in bowl**, **0 bowl escapes**, **53 FPS live** |
| Plinko Drop (`8,500` particles, 300 ticks) | **8,496 in bowl**, **0 bowl escapes**, **36 FPS live** |
| One-way ledge stress test | **16,498 contacts**, **0 tunneling crossings** |
| Live `3D Cascade` (`3,200` particles) | **63 FPS / 3.0 ms physics** |
| Live `3D Cascade` (`5,500` particles, Fine) | **56 FPS / 3.0 ms physics** |
| `3D Cascade` simulation (400 particles, 260 ticks) | `234` peg hits, `486` wheel hits, **0 bowl leaks** |
| Desktop and mobile QA | **0 console or WebGL errors**, **0 clipped controls** |
| Wave 6 verification | Vitest **68/68** (incl. 14 `mesh3d` tests); `tsc --noEmit` 0 errors; `eslint` **0 errors, 0 warnings**; `next build` **12/12 routes** |
| Canonical binary recipe (80 interactions + melt wave) | **939 B** (v1 shelf) / **945 B** (v2 cascade/plinko) / **96 B** (v2 `cascade3d` demo) |
| Procedural Web Audio ASMR in recorded WebM | Decodable Opus audio track verified (**peak 0.2395**; omitted when muted) |
| Cross-engine deterministic replay (Node Vitest vs Chrome V8) | **Bit-identical SHA-256** at ticks 60, 120, and 240 |

Use `/benchmark` or `npm test` for simulation checks. Measure live frame rates and inspect controls in the Studio.

## Prior Art Comparison

| Capability | Static Photo Filters / Liquify Tools | Generative Video APIs | **MELTFRAME** |
|---|---|---|---|
| Interactive real-time physics (torch, stir, gravity tilt, ledges) | No | No (baked video) | **Yes (60 FPS WebGL2 + PBF Worker)** |
| Clean background reconstruction behind melting subject | No | Often hallucinates background drift | **Yes (plate-only refraction)** |
| Deterministic shareable replay size | N/A | 10–30 MB MP4/WebM | **< 1 KB canonical binary recipe** |
| Cryptographic state verification | No | No | **SHA-256 recipe & state hashes** |
| Forkable physics lineage | No | Re-roll prompt | **PostgreSQL `ltree` remix trees** |

## Local Setup

Prerequisites: Node.js 24 (or 22+), npm, and Docker (optional, for the local Amplify Gen 3 backend stack).

```bash
cd web
npm ci
npm test
npx tsc --noEmit
npm run lint
npm run build
npm run start
```

Open `http://localhost:3000`:
- `/` — Instant zero-login Studio (`Espresso`, `Ruby Apple`, `Ceramic Robot`, plus Photo Upload / Camera with refine brush & clean-plate preview)
- `/gallery` — Curated + cloud melts with material filters and `ltree` remix lineage badges
- `/m/[id]` and `/m/recipe?s=...&r=...` — Live deterministic WebGL2 replay, SHA-256 verification, and 1-click Remix
- `/benchmark` — Interactive physics conservation, replay hash, particle scaling SVG chart, and JSON report download

### Optional Local Amplify Gen 3 Backend

```bash
cd web
aws amplifygen3 local run
# In a second terminal after Docker stack is up:
aws amplifygen3 local migration apply
```

Verify RLS isolation once backend URL and publishable key are configured:

```bash
cd web
AMPLIFY_BACKEND_URL=... AMPLIFY_BACKEND_PUBLISHABLE_KEY=... node scripts/check-rls.mjs
```

### Environment Variables (Cloud / Full-Stack Mode)

Browser-safe (inlined in `web/next.config.ts`):
- `AMPLIFY_BACKEND_URL`
- `AMPLIFY_BACKEND_PUBLISHABLE_KEY`

Server-only (Amplify secrets / integrations — never exposed to clients):
- `BEDROCK_MODEL_ID` (e.g., an active Amazon Nova 2 Lite model/inference profile ID; do **not** use `amazon.nova-canvas-v1:0`, retired Sept 30, 2026)
- `BEDROCK_REGION` (defaults to `AWS_REGION` or `us-east-1`)
- `BUCKET_NAME` and `BUCKET_REGION` (attached via `aws amplifygen3 integration connect s3`)

## Estimated Running Cost (Free-Tier / Hobby Scenario)

| Component | Free-Tier / Basic Allowance | Estimated Cost at 1,000 Melts/Month |
|---|---|---|
| **Amplify Hosting & Aurora Postgres** | Basic plan ($0, 1M CDN req, 100 BCU-h, 2 GB DB) | **$0.00** |
| **Recipe Storage (1,000 melts)** | ~1 KB/recipe (~1 MB total vs ~25 GB for video) | **~$0.00** |
| **Amazon Bedrock (optional `/api/analyze`)** | Small resized preview, Nova 2 Lite Vision | **~$0.10 – $0.50** |
| **Amazon S3 (optional published assets)** | ~500 KB prepared set per published melt (~0.5 GB) | **~$0.01** |
| **EventBridge Scheduler + Lambda** | 1 daily invocation (30/month) | **$0.00** |

## AWS Agent Toolkit Proof

See [`docs/agent-toolkit/`](./docs/agent-toolkit/) for the `aws-amplify` (v3) skill installation log, `aws amplifygen3 local init --type fullstack` log, cloud app creation, Bedrock/S3 integration wiring, and `preview`/`production` deployment logs, plus the explicit boundary between the Amplify skill-managed app and the SAM housekeeping stack.

## Open-Source Credits

Built with Next.js (MIT), React (MIT), Tailwind CSS (MIT), TypeScript (Apache-2.0), Lucide Icons (ISC), Zod (MIT), Vercel AI SDK (`ai`, `@ai-sdk/amazon-bedrock`, Apache-2.0), AWS SDK for JavaScript v3 (Apache-2.0), and Vitest (MIT).
