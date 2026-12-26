# AWS Agent Toolkit Proof

This directory records factual evidence of installing and using the AWS Amplify skill (`aws-amplify` v3) from the AWS Agent Toolkit to scaffold and build MELTFRAME.

## Scope Split

- **Built with the AWS Amplify Gen 3 skill (`aws-amplify` v3):** `web/` (Next.js 16 frontend and API routes, `amplify.jsonc`, migrations `20261226000001_meltframe_core.sql` through `20261226000004_add_cascade3d_course.sql`, Better Auth, managed Aurora PostgreSQL 17 with `ltree`/`pgvector`/`pgcrypto` and RLS, Bedrock and S3 integration wiring).
- **Deployed separately with AWS SAM (since Amplify Gen 3 has no built-in cron):** `housekeeping/` (`template.yaml` using `ScheduleV2` on EventBridge Scheduler invoking a Node.js 24 Lambda daily).

## Logs

- `add-skill-pi.log`: Installation log for the `aws-amplify` (v3) skill installed at `~/.pi/agent/skills/aws-amplify`.
- `local-init.log`: Exact output from `aws amplifygen3 local init --type fullstack` run inside `web/`.
- `cloud-create.log`: Cloud app creation output (`arn:aws:amplifygen3:us-east-1:669597026331:app/meltframe`, `preview` and `production` environments).
- `integrations-preview.log`: First-party Bedrock (`meltframe_ai`, `us.amazon.nova-2-lite-v1:0`) and S3 (`meltframe_assets`, `meltframe-assets-669597026331`) integration creation and connection to `preview`.
- `preview-deploy.log`: `aws amplifygen3 deploy` output for `preview` (`pzb0x1ond4`, `1m 01s`, 4 migrations applied, `https://preview-rylq--meltframe.amplify.app`).
- `integrations-production.log`: First-party Bedrock and S3 integration connection to `production` and `integration get` verification showing both environments wired.
- `production-deploy.log`: `aws amplifygen3 deploy -e production` output (`a8lbou9z32`, `58s`, 4 migrations applied, `https://meltframe.amplify.app`).
- `production-deploy-w6.log`: Wave 6 `aws amplifygen3 deploy -e production` output (`8i4u4vk3b2`, `48s`, 4 migrations already applied, `https://meltframe.amplify.app`, verified serving `.glb` demos and `/ort/` WASM binaries built via `postinstall`).

Note: Both `preview-deploy.log` and `production-deploy.log` report that local container-based `db lint` was skipped because no verified local `psql` image was present on the machine. To verify row level security directly against the deployed Aurora PostgreSQL 17 instances, `web/scripts/check-rls.mjs` was executed against both environments and passed `9/9` checks on each (anonymous blocking on `quota_counters`, `melts` inserts, `whoami()`, and cross-user isolation for private `assets`).
