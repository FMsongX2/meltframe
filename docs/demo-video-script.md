# MELTFRAME Demo Video Script & Storyboard

- **Target Duration:** 2:17 final rendered MP4 (strictly under the 3:00 maximum)
- **Published Demo Video:** https://youtu.be/UYp0umKn4eA
- **Aspect Ratio:** 16:9 (1920×1080, 60 FPS screen capture)
- **Audio:** Clear voiceover + MELTFRAME's original procedural Web Audio ASMR foley (no copyrighted music, no third-party sound effects)
- **Mandatory Verbal Disclosure:** Included at 0:08–0:14 (*"I built MELTFRAME for the AWS Amplify your Ideas Competition."*)

---

## Storyboard & Voiceover Script

| Time | Visual / Action | Voiceover |
|---|---|---|
| **0:00 – 0:18** | Open Studio (`/`) on `Espresso` + `Photo Shelf`. Click `Melt It` immediately so rich amber honey starts dripping over the walnut shelf. | "Static liquify filters warp pixels like flat rubber. Generative video APIs take half a minute and hand you a 25-megabyte file you cannot touch. I built **MELTFRAME** for the **AWS Amplify your Ideas Competition**—every photo has a melting point." |
| **0:18 – 0:42** | Toggle `Tilt Pour` and brush with `Heat Torch`, then drag `Stir` and switch materials (`Honey → Mercury → Jelly`). Point at clean walnut background visible behind falling droplets. | "There is zero login and zero inference wait. A pure-TypeScript Q16.16 fixed-point Position-Based Fluids solver runs off the main thread in a Web Worker, while a 5-pass WebGL2 renderer refracts strictly from the reconstructed clean background plate—so there are no ghostly duplicates inside transparent droplets." |
| **0:42 – 1:18** | Switch to `Ruby Apple` + **`3D Cascade`**. Click `Melt It`. As glossy ruby jelly pours down the marble chutes, drives the golden wheel, and lands in the crystal bowl, smoothly sweep the **`Granularity`** slider from **`0% Liquid`** → **`50% Gel`** → **`100% Beads`**. Click **`Auto-Orbit`** and switch `Grain Size` to `Fine` (5,500 particles). Let procedural ASMR audio breathe for 3 seconds. | "In **3D Cascade**, any 2D cutout inflates into a closed 3D sculpture via a linear-time Euclidean Distance Transform. Watch this single **Granularity** slider morph both the `R32F` screen-space fluid shader and the physics live—from silky refracting jelly ribbons, to thick merging gel, to bouncing gleaming beads—paired with procedural Web Audio ASMR baked directly into recorded WebM Shorts." |
| **1:18 – 1:42** | Click `Upload Photo`, load `apple.webp`, show crisp foreground cutout (highlight intact, green leaf preserved) and clean background plate, drag the brush slider, briefly note optional `Auto Physics`. | "Upload any photo and segmentation plus clean-plate reconstruction stay right on your device. Optionally, **Auto Physics** sends a small 512-pixel preview to **Amazon Bedrock Nova 2 Lite** on our **AWS Amplify Gen 3** backend for material, lighting, and ledge hints—with a deterministic local fallback." |
| **1:42 – 2:06** | Open **`/gallery`**, click `Ceramic Robot · 3D Liquid-to-Beads` (`/m/toy-beads-3d`), let replay stream live across `Liquid → Gel → Beads`, highlight **`Remix Lineage`** and compact recipe size. | "Instead of storing 25-megabyte videos, every melt compiles into a canonical binary recipe under one kilobyte—replayed deterministically with SHA-256 verification. Published melts live on managed **Aurora PostgreSQL 17** with `ltree` remix lineage trees, `pgvector` similarity, and strict Row Level Security." |
| **2:06 – 2:24** | Open **`/benchmark`**, click `Run Live Benchmark`, show all 6 materials `PASS`, `939 bytes` (`26,624×` smaller than 25 MB video), matching Tick 60/120/240 SHA-256 hashes, and the `2k–12k` scaling chart below `16.6 ms`. | "Our live benchmark verifies 100% mass and pigment conservation across all six materials, zero ledge tunneling, identical replay hashes, and 12,000 particles running under the 16.6-millisecond 60 FPS budget." |
| **2:24 – 2:30** | Return cleanly to `3D Cascade` auto-orbiting with title card overlay: `MELTFRAME · Live on AWS Amplify Gen 3 · MIT License`. | "Built with the AWS Agent Toolkit Amplify skill on the Amplify free tier. Try MELTFRAME live—and melt your own photo." |

---

## YouTube Description (Copy-Paste Template)

```text
#AWSAmplifyCompetition

MELTFRAME — Every photo has a melting point.
Built for the AWS Amplify your Ideas Competition (#personal-expression).

Upload or capture any photo and watch it melt into real-time 2.5D and 3D optical liquid and granular beads in the browser—driven by a pure-TypeScript Q16.16 deterministic PBF solver, WebGL2 R32F screen-space fluid fusion, procedural Web Audio ASMR, and sub-1 KB replayable binary recipes (26,624x smaller than a 25 MB video).

Live App (AWS Amplify Gen 3): https://meltframe.amplify.app
Source Code (MIT License): https://github.com/FMsongX2/meltframe
Builder Center Article: https://builder.aws.com/project/3O3QCJqBg0DFJNjooX7FrRe8drB/meltframe-turn-any-photo-into-real-time-3d-optical-liquid-and-granular-physics-on-aws-amplify-gen-3

Built with:
- AWS Amplify Gen 3 Hosting & Managed Aurora PostgreSQL 17 (ltree, pgvector, pgcrypto, RLS)
- Better Auth (optional sign-in for cloud publishing & remix attribution)
- Amazon Bedrock (Nova 2 Lite, optional scene physics hints) & Amazon S3
- AWS SAM (EventBridge Scheduler + Lambda daily health probe)
- Next.js 16, React 19, TypeScript, raw WebGL2, Web Audio API

Audio: Original procedural Web Audio ASMR generated live by MELTFRAME. No third-party music or copyrighted assets used.
```

---

## Pre-Upload Compliance Checklist

- [ ] Total video length is strictly under `3:00` (`2:30` target).
- [ ] Verbal mention of **"AWS Amplify your Ideas Competition"** is clearly audible inside the first 15 seconds.
- [ ] Description begins with `#AWSAmplifyCompetition` on the very first line.
- [ ] Uploaded as **Public** on YouTube (or Vimeo / Facebook Video / Youku).
- [ ] Zero copyrighted background music and zero third-party logos/trademarks (use only MELTFRAME's original studio demos `espresso`, `apple`, `toy` and procedural Web Audio ASMR).
