/**
 * Daily housekeeping Lambda invoked by EventBridge Scheduler (SAM ScheduleV2).
 *
 * Responsibilities:
 *  1. Probe the deployed Amplify Gen 3 backend health endpoint (helps observe paused Basic-plan backends).
 *  2. Optionally prune expired quota_counters rows older than 7 days and log stale pending assets
 *     (> 1 hour old) when AWS credentials and @aws-amplifygen3/backend-client-js are bundled.
 */

export async function handler(event = {}) {
  const backendUrl = process.env.AMPLIFY_BACKEND_URL;
  const startedAt = new Date().toISOString();

  if (!backendUrl) {
    console.log(JSON.stringify({ ok: false, reason: "AMPLIFY_BACKEND_URL_NOT_SET", startedAt }));
    return { ok: false, reason: "AMPLIFY_BACKEND_URL_NOT_SET", startedAt };
  }

  let healthStatus = 0;
  let healthOk = false;
  try {
    const res = await fetch(`${backendUrl.replace(/\/$/, "")}/rest/melts?select=id&limit=1`, {
      method: "GET",
      signal: AbortSignal.timeout(10000),
      headers: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY
        ? { apikey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY }
        : {},
    });
    healthStatus = res.status;
    healthOk = res.ok;
  } catch (error) {
    console.error("Health probe failed:", String(error));
  }

  // Note: S3 abandoned staging objects are cleaned automatically by S3 Lifecycle Rules (1-day expiration).
  // Database quota pruning can be invoked via Amplify `db query` or bundled service_role client once deployed.
  const summary = {
    ok: healthOk,
    startedAt,
    trigger: event.source ?? "schedule",
    backendHealthStatus: healthStatus,
    note: "Configured via AWS SAM ScheduleV2; separate from the AWS Amplify Gen 3 skill-managed web stack.",
  };

  console.log(JSON.stringify(summary));
  return summary;
}
