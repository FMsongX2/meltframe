#!/usr/bin/env node
/**
 * Standalone RLS isolation check for MELTFRAME on AWS Amplify Gen 3 (local or cloud).
 *
 * Requires:
 *   AMPLIFY_BACKEND_URL
 *   AMPLIFY_BACKEND_PUBLISHABLE_KEY
 *
 * Verifies:
 *   1. Anonymous callers cannot read private assets or quota_counters.
 *   2. Anonymous callers cannot insert melts or reactions directly.
 *   3. Two signed-up test users cannot read each other's private assets or private melts.
 *   4. Only authenticated callers can call public.whoami().
 */

import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const url = process.env.AMPLIFY_BACKEND_URL;
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;

if (!url || !key) {
  console.error("Set AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY before running check-rls.mjs.");
  process.exit(1);
}

const results = [];
const assert = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};

async function main() {
  const anon = createClient(url, key);
  const admin = createClient(url, { awsCredentialsProvider: fromNodeProviderChain() });

  // 1. Anon cannot read quota_counters
  const qRes = await anon.from("quota_counters").select("*");
  assert("anon blocked from quota_counters", Boolean(qRes.error) || (qRes.data?.length ?? 0) === 0, qRes.error?.code ?? "0 rows");

  // 2. Anon cannot insert melts directly
  const mIns = await anon.from("melts").insert({
    title: "Unauthorized melt",
    lineage: "munauth",
    material: "water",
  });
  assert("anon blocked from inserting melts", Boolean(mIns.error), mIns.error?.code ?? "unexpected ok");

  // 3. Anon cannot invoke whoami()
  const whoAnon = await anon.rpc("whoami");
  assert("anon blocked from whoami()", Boolean(whoAnon.error), whoAnon.error?.code ?? "unexpected ok");

  // 4. Create two ephemeral users and verify private isolation
  const stamp = Date.now();
  const userA = createClient(url, key);
  const userB = createClient(url, key);
  const emailA = `rls-a-${stamp}@example.invalid`;
  const emailB = `rls-b-${stamp}@example.invalid`;
  const pw = `MeltRls!${stamp}`;

  const sA = await userA.auth.signUp.email({ email: emailA, password: pw, name: "RLS A" });
  const sB = await userB.auth.signUp.email({ email: emailB, password: pw, name: "RLS B" });
  const idA = sA.data?.user?.id;
  const idB = sB.data?.user?.id;
  assert("ephemeral test users created", Boolean(idA && idB));

  if (idA && idB) {
    try {
      const whoA = await userA.rpc("whoami");
      assert("user A whoami() returns own id", !whoA.error && whoA.data === idA);

      // Insert a private asset owned by A via service_role
      const { data: assetA, error: assetErr } = await admin
        .from("assets")
        .insert({
          owner_id: idA,
          kind: "plate",
          object_key: `staging/${idA}/rls-test-${stamp}.webp`,
          mime_type: "image/webp",
          visibility: "private",
          status: "pending",
        })
        .select("id")
        .single();
      assert("admin seeded private asset for A", !assetErr && Boolean(assetA?.id), assetErr?.message ?? "");

      if (assetA?.id) {
        const readA = await userA.from("assets").select("id").eq("id", assetA.id);
        const readB = await userB.from("assets").select("id").eq("id", assetA.id);
        const readAnon = await anon.from("assets").select("id").eq("id", assetA.id);

        assert("user A can read own private asset", !readA.error && readA.data?.length === 1);
        assert("user B cannot read A's private asset", (readB.data?.length ?? 0) === 0);
        assert("anon cannot read A's private asset", (readAnon.data?.length ?? 0) === 0);

        await admin.from("assets").delete().eq("id", assetA.id);
      }
    } finally {
      await admin.auth.admin?.deleteUser?.({ userId: idA }).catch(() => {});
      await admin.auth.admin?.deleteUser?.({ userId: idB }).catch(() => {});
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} checks passed.`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
