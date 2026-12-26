# AWS Agent Toolkit Proof

This directory records factual evidence of installing and using the AWS Amplify skill (`aws-amplify` v3) from the AWS Agent Toolkit to scaffold and build MELTFRAME.

## Scope Split

- **Built with the AWS Amplify Gen 3 skill (`aws-amplify` v3):** `web/` (Next.js 16 frontend and API routes, `amplify.jsonc`, `migrations/20261226000001_meltframe_core.sql`, `migrations/20261226000002_meltframe_helpers.sql`, Better Auth, managed Aurora PostgreSQL 17 with `ltree`/`pgvector`/`pgcrypto` and RLS, Bedrock and S3 integration wiring).
- **Deployed separately with AWS SAM (since Amplify Gen 3 has no built-in cron):** `housekeeping/` (`template.yaml` using `ScheduleV2` on EventBridge Scheduler invoking a Node.js 24 Lambda daily).

## Logs

- `add-skill-pi.log`: Installation log for the `aws-amplify` (v3) skill installed at `~/.pi/agent/skills/aws-amplify`.
- `local-init.log`: Exact output from `aws amplifygen3 local init --type fullstack` run inside `web/`.

Cloud deployment outputs (`aws amplifygen3 create`, `deploy`, `integration connect bedrock`, `integration connect s3`) will be recorded here once cloud AWS credentials are configured.
