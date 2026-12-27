# MELTFRAME: Turning Any Photo into Real-Time 2.5D & 3D Optical Liquid and Granular Physics on AWS Amplify Gen 3

**Category:** `#personal-expression` (Personal Expression)

- **Live App (AWS Amplify Gen 3):** [https://meltframe.amplify.app](https://meltframe.amplify.app)
- **Public GitHub Repository (MIT License):** [https://github.com/FMsongX2/meltframe](https://github.com/FMsongX2/meltframe)
- **Demo Video (< 3 min):** [https://youtu.be/UYp0umKn4eA](https://youtu.be/UYp0umKn4eA)

---

## Overview: Why MELTFRAME Matters and What Problem It Solves

Photographers, designers, and everyday storytellers love turning ordinary objects into tactile, oddly-satisfying motion art. Yet today, anyone who wants to watch a photo of their morning espresso, a ruby apple, or a favorite desk toy physically melt faces two frustrating options:

1. **Static warp / liquify filters**, which smear pixels like flat rubber without gravity, surface tension, refraction, or interaction.
2. **Generative video APIs**, which cost credits on every roll, take 30–60 seconds to render, frequently hallucinate drifting backgrounds, and produce 15–30 MB video files that cannot be touched, tilted, stirred, or forked.

**MELTFRAME** (*"Every photo has a melting point."*) bridges that gap. Upload or capture any photo—or drop in any `.glb` 3D model, or jump straight into one of three built-in studio demos with zero sign-in—and MELTFRAME isolates the foreground subject locally, reconstructs the clean background plate behind it, and turns every pixel or 3D vertex into conserved physical particles driven by a custom real-time fluid and granular physics engine.

You can melt a photo directly onto its own table or shelf (`Photo Shelf`), drop it through vertical 9:16 oddly-satisfying courses (`Golden Cascade` with a fluid-momentum-driven 6-blade golden waterwheel, opposing marble chutes, brass Plinko pegs, and a crystal glass bowl; or `Plinko Drop`), or melt true **360° `.glb` sculptures** and **browser-native `Depth Anything V2` neural-depth 3D models** (`3D Cascade`) with full 360° orbit controls. A real-time **Granularity** slider continuously morphs both rendering and physics mid-drop from **0% Pure Liquid** (sharp marbled ribbons with 82%+ front-pigment retention) through **50% Gel** to **100% Crisp Beads** (gleaming bouncing marbles), while a live **Atom Color** selector switches between **True Pigment**, **Shell + Core**, and **Thermal**—paired with procedural Web Audio ASMR foley baked directly into exported WebM Shorts.

Instead of saving 25 MB videos, every interactive melt compiles into a **canonical binary recipe (`MFR1`) under 1 KB** (measured: **939 bytes** for 80 interaction events plus a melt wave—**26,624× smaller** than a 25 MB video) that replays bit-identically across Node.js and Chromium with cryptographic SHA-256 verification and forkable PostgreSQL `ltree` remix trees.

### How AWS Amplify Gen 3 and AWS Services Fit Together

MELTFRAME was scaffolded, configured, and deployed using the official **`aws-amplify` (v3) skill** installed via the **AWS Agent Toolkit**. Complete, verifiable command logs are archived in the public repository at [`docs/agent-toolkit/`](https://github.com/FMsongX2/meltframe/tree/main/docs/agent-toolkit) (`add-skill-pi.log`, `local-init.log`, `cloud-create.log`, `integrations-preview.log`, `preview-deploy.log`, `integrations-production.log`, `production-deploy.log`, and `production-deploy-w6.log`, plus live `check-rls.mjs` verification passing `9/9` Row Level Security isolation checks against both `preview` and `production`):

- **AWS Amplify Gen 3 Hosting (Basic free tier):** Delivers the Next.js 16 (Node.js 24) application with managed HTTPS, WAF, and zero-login instant access to `/`, `/gallery`, `/m/[id]`, and `/benchmark`.
- **Managed Aurora PostgreSQL 17 (Amplify Gen 3 Backend):** Stores prepared asset metadata, published melts, reactions, and quotas across four additive SQL migrations (`web/migrations/20261226000001`–`000004`), combining `pgcrypto`, `ltree` (forkable remix lineage trees), `pgvector` HNSW indexes (visual similarity discovery), `pg_trgm`, and strict Row Level Security using `(select auth.uid())`.
- **Better Auth:** Powers optional sign-in for cloud publishing, remix attribution, and reactions—never gating the core creative studio.
- **Amazon Bedrock (Nova 2 Lite):** Connected via Amplify's first-party `bedrock` integration (`BEDROCK_REGION`, `BEDROCK_MODEL_ID`) to inspect an optional 512 px preview and estimate material preset, light direction, and collision ledges—protected by prompt-injection guards, Zod validation, and a deterministic local heuristic fallback.
- **Amazon S3:** Connected via Amplify's first-party `s3` integration (`BUCKET_NAME`, `BUCKET_REGION`) for private staging and presigned uploads verified by size and magic bytes.
- **EventBridge Scheduler + AWS Lambda (`housekeeping/` via AWS SAM):** Because Amplify Gen 3 intentionally has no built-in cron and pauses idle Basic-plan backends after 7 days, a lightweight standalone SAM `ScheduleV2` Lambda runs a daily health probe.

---

## Key Insights & "Aha" Moments

### 1. Clean-Plate Refraction + Pure-TypeScript Determinism
Early in the build, transparent materials (`Water`, `Honey`, `Jelly`, `Molten Glass`) showed ghostly duplicates of the original solid cup inside falling droplets. The fix was architectural: every screen-space refraction pass samples strictly from the **reconstructed clean background plate**, never the unedited source photo.

At the same time, we pivoted away from a Rust/WASM physics engine to a **pure-TypeScript Q16.16 fixed-point Position-Based Fluids (PBF)** solver over flat typed arrays (`Int32Array`, `Uint16Array`, `Uint32Array`) running in a Web Worker. That single choice eliminated native toolchain friction on Amplify Gen 3's Node.js 24 build pipeline while guaranteeing bit-identical SHA-256 replay across Node.js and browser engines. Refactoring our spatial hash grid from 7 rebuilds per tick down to 2 delivered a **2.03× speedup** (`4.65 ms → 2.29 ms` median tick at 2k particles), letting 8,500–12,000 particles run well inside the 16.6 ms (60 FPS) budget (`6.06 ms/tick` at 8.5k and `9.19 ms/tick` at 12k in live Chromium benchmarks).

### 2. The Float16 Quantization Surprise in 3D Screen-Space Fluid Rendering
Our biggest "aha" moment came when building the live 3D `Granularity` slider (`0% Liquid ↔ 100% Beads`) in `webgl-3d.ts`. At `100% Beads`, analytical sphere impostors looked crisp immediately. At `0% Liquid`, however, our initial `RGBA16F` screen-space fluid depth buffer looked strangely chalky and faceted even after narrow-range bilateral smoothing.

Doing the floating-point math explained it in seconds: at camera distance `z ≈ 4.65`, IEEE-754 half-float (`RGBA16F`) has `1 ULP = 0.00391` world units—almost identical to one full pixel span (`0.00386` world units at `540×960`, `fov = 0.76`). Every reconstructed surface normal was quantizing into discrete 45° stair-steps! Switching fluid depth and bilateral ping-pong targets to single-channel **`R32F`** (32-bit float) delivered **8,192× finer depth precision at half the memory bandwidth**, transforming chalky blobs into silky, refracting ruby jelly running at **59–63 FPS** (`3,200` 3D particles, `2–4 ms` physics) and **56 FPS** (`5,500` Fine 3D particles).

---

## Practical Tips for the AWS Builder Community

1. **Start with the `aws-amplify` v3 skill and validate RLS early.** In Amplify Gen 3 managed Aurora Postgres 17, every table migration must grant access, enable RLS, and write policies using `(select auth.uid())`—never `USING (true)` on private tables. Keep `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` in `next.config.ts` `env`, and keep all Bedrock/S3 integration variables strictly server-side.
2. **Check Bedrock model lifecycles before wiring vision pipelines.** During planning we verified that `amazon.nova-canvas-v1:0` reached EOL on September 30, 2026. Using an active Nova 2 Lite inference profile via `@ai-sdk/amazon-bedrock` with explicit `region: process.env.BEDROCK_REGION` and `credentialProvider: fromNodeProviderChain()` avoids both retired-model errors and local SigV4 credential surprises.
3. **Plan for Amplify Basic's 7-day idle pause and regional coverage.** Amplify Gen 3 SSR and backends run in supported regions such as `us-east-1` and `ap-northeast-1` (not `ap-northeast-2`), and Basic backends pause after 7 days of inactivity. Pairing Amplify with a tiny standalone SAM `ScheduleV2` Lambda probe keeps monitoring automated without introducing non-AWS infrastructure.
4. **Keep `cacheComponents: true` clean in Next.js 16.** Read client query parameters inside `useEffect` (or wrapped in `<Suspense>`) instead of bare `useSearchParams()`, and avoid incompatible route segment configs like `export const dynamic = 'force-dynamic'`.

---

## What We Learned and What We Would Do Differently

Running automated unit tests (`68/68` passing across physics conservation, 3D GLB/depth sculpting, recipe determinism, AI fallback, backend validation, and photo preparation) caught mathematical bugs fast, while multi-viewport live browser screenshot QA across desktop (`1440px`), laptop (`985×615`), tablet (`800px`), and narrow mobile (`266px`–`390px`) caught real-world craft issues that unit tests never see:

- The `RGBA16F` depth stair-stepping in 3D `0% Liquid`
- A subtle border-segmentation bug where interior bright specular highlights on uploaded photos got punched out instead of running strict border-seeded BFS
- Above-the-fold height framing on 9:16 vertical courses, mobile pill clipping, and an SVG legend line overlapping a chart label

If we started over, we would run visual screenshot QA across narrow mobile and short laptop viewports from Wave 1 onward, and adopt a shared header component immediately instead of unifying it in a polish pass. Next, we plan to add optional WebGPU compute shaders (preserving WebGL2 and Canvas2D fallbacks), multi-subject photo segmentation, and user-editable 3D obstacle courses.

---

## Cost of Running MELTFRAME

MELTFRAME is engineered to run comfortably on the **AWS Amplify Gen 3 Basic ($0)** free tier, keeping heavy real-time simulation, Depth Anything V2 neural 3D reconstruction, and optical rendering on the user's device (estimated monthly cost at 1,000 melts/month):

- **AWS Amplify Gen 3 Hosting & Aurora PostgreSQL 17:** **$0.00 / month** (Basic plan: 1M CDN requests, 100 BCU-h, 2 GB DB)
- **Recipe Storage (1,000 melts):** **$0.00 / month** (~1 KB canonical binary recipe each, ~1 MB total vs ~25 GB for video)
- **Amazon Bedrock (Nova 2 Lite, optional `/api/analyze`):** **~$0.10 – $0.50 / month** (resized ≤512 px preview; **$0.00** when using the instant local heuristic fallback)
- **Amazon S3 (optional published custom photo sets):** **~$0.01 / month** (~500 KB per published melt, ~0.5 GB total)
- **EventBridge Scheduler + Lambda (`housekeeping/`):** **$0.00 / month** (1 daily probe = 30 invocations/month, well within free tier)
- **Total Estimated Monthly Cost:** **$0.00 – $0.51 / month**

Core zero-login studio demos, 2.5D/3D real-time melting, Granularity morphing, Shorts WebM recording with procedural ASMR, `/benchmark`, and stateless `/m/recipe` replays incur **$0.00** in inference or media-storage cost.
