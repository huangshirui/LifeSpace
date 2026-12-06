import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PRODUCTION_PROVING_MODELS } from "./production-expectations.mjs";
import { PROVING_MODELS as STAGING_PROVING_MODELS } from "./staging-expectations.mjs";

const modelAdminVerifier = new URL("./verify-production-model-admin.mjs", import.meta.url);
const productionWorkflow = new URL("../../.github/workflows/production-deploy.yml", import.meta.url);

test("production preflight uses the same platform proving semantics as staging", () => {
  assert.equal(
    PRODUCTION_PROVING_MODELS,
    STAGING_PROVING_MODELS,
    "production preflight must evaluate the exact platform semantics proven in staging",
  );

  for (const model of STAGING_PROVING_MODELS) {
    assert.match(model.key, /^[a-z][a-z0-9_]*$/u);
    assert.ok(Number.isInteger(model.minimumVersion) && model.minimumVersion >= 1);
    assert.match(model.hash, /^[a-f0-9]{64}$/u);
  }
});

test("production Model Contract verification matches the current published Registry snapshot exactly", () => {
  const source = readFileSync(fileURLToPath(modelAdminVerifier), "utf8");

  assert.match(source, /LIFESPACE_PRODUCTION_MODEL_ADMIN_BEARER/u, "production requires a pre-provisioned service token");
  assert.match(source, /lsp_svc_/u, "production must use canonical Service Token");
  assert.doesNotMatch(source, /\/bootstrap\/v1\/|BOOTSTRAP_SECRET|wrangler|DELETE FROM|INSERT INTO|app_production_model_probe_/u, "no temporary root identity or production Identity D1 writes");
  assert.match(source, /actualVersion < expected\.minimumVersion/u, "published production models must satisfy the release floor");
  assert.match(source, /actual\.schemaHash !== expected\.hash/u, "published production models must keep exact schema identity");
  assert.match(source, /currentPublishedModels/u, "production verification must remember actual environment-local published versions");
  assert.match(source, /Number\(model\.version\) !== published\.version/u, "active Model Contract must pin the exact current Registry version");
  assert.match(source, /model\.schemaHash !== published\.schemaHash/u, "active Model Contract must pin the exact current schema hash");
  assert.match(source, /publishedVersion <= currentVersion/u, "semantic reconciliation must remain monotonic");
  assert.match(source, /publishedVersion < expected\.minimumVersion/u, "semantic reconciliation must not publish below the release floor");
  assert.doesNotMatch(source, /expected\.version\s*-\s*1/u, "production must not assume a fixed predecessor version");
  assert.doesNotMatch(source, /Number\(actual\.version\) !== expected\.version/u, "production must not require one exact environment-local published version");
});

test("production release verifies the platform Model Contract without downstream consumer gates", () => {
  const workflow = readFileSync(fileURLToPath(productionWorkflow), "utf8");

  assert.match(workflow, /node infra\/scripts\/verify-production-model-admin\.mjs/u);
  assert.match(workflow, /LIFESPACE_PRODUCTION_MODEL_ADMIN_BEARER: \$\{\{ secrets\.LIFESPACE_PRODUCTION_MODEL_ADMIN_BEARER \}\}/u);
  assert.match(workflow, /Preflight production Model Admin service token/u);
  assert.match(workflow, /Preflight explicit Bootstrap Secret recovery/u);
  assert.doesNotMatch(workflow, /check-production-release-readiness\.mjs/u, "consumer promotion must not gate platform production release");
});


const REFERENCE_LABEL_RELEASE = Object.freeze({
  task: Object.freeze({ field: "name", minimumVersion: 10 }),
  wish: Object.freeze({ field: "title", minimumVersion: 9 }),
  day_record: Object.freeze({ field: "name", minimumVersion: 7 }),
  event: Object.freeze({ field: "summary", minimumVersion: 8 }),
});

function schema75ReferenceLabelHash(sql, key) {
  const start = sql.indexOf(`-- ${key}:`);
  if (start < 0) throw new Error(`schema 75 is missing ${key} publication`);
  const match = sql.slice(start).match(/'([a-f0-9]{64})','breaking',\s*'service'/u);
  if (!match) throw new Error(`schema 75 has no breaking published hash for ${key}`);
  return match[1];
}

function schema89TaskHash(sql) {
  const match = sql.match(/'([a-f0-9]{64})','compatible',\s*'service'/u);
  if (!match) throw new Error("schema 89 has no compatible Task publication hash");
  return match[1];
}

function schema94TaskHash(sql) {
  const match = sql.match(/'([a-f0-9]{64})','breaking',\s*'service'/u);
  if (!match) throw new Error("schema 94 has no breaking Task publication hash");
  return match[1];
}

function schema95TaskHash(sql) {
  const match = sql.match(/'([a-f0-9]{64})','breaking',\s*'service'/u);
  if (!match) throw new Error("schema 95 has no breaking Task publication hash");
  return match[1];
}

function provingReferenceLabelDrift(models, schema75, schema89, schema94, schema95) {
  const byKey = new Map(models.map((model) => [model.key, model]));
  return Object.entries(REFERENCE_LABEL_RELEASE).flatMap(([key, published]) => {
    const actual = byKey.get(key);
    const labelHash = schema75ReferenceLabelHash(schema75, key);
    if (key === "task" && !schema89.includes("schema_hash='" + labelHash + "'")) {
      throw new Error("schema 89 does not guard the historical Task label publication");
    }
    if (key === "task" && !schema94.includes("schema_hash='" + schema89TaskHash(schema89) + "'")) {
      throw new Error("schema 94 does not guard the historical Task v11 publication");
    }
    if (key === "task" && !schema95.includes("schema_hash='" + schema94TaskHash(schema94) + "'")) {
      throw new Error("schema 95 does not guard the historical Task v12 publication");
    }
    const releasedHash = key === "task" ? schema95TaskHash(schema95) : labelHash;
    const minimumVersion = key === "task" ? 13 : published.minimumVersion;
    if (actual?.hash !== releasedHash || actual.minimumVersion < minimumVersion) {
      return [key + " verification does not match latest published definition"];
    }
    return [];
  });
}

const schema75 = readFileSync(new URL("../../apps/core/migrations/0075_baseline_reference_labels.sql", import.meta.url), "utf8");
const schema89 = readFileSync(new URL("../../apps/core/migrations/0089_task_subject_query.sql", import.meta.url), "utf8");
const schema94 = readFileSync(new URL("../../apps/core/migrations/0094_recurrence_expiry.sql", import.meta.url), "utf8");
const schema95 = readFileSync(new URL("../../apps/core/migrations/0095_task_cancel_recurrence.sql", import.meta.url), "utf8");

test("staging and production proving-model hashes match current publications and retain reference labels", () => {
  const catalog = JSON.parse(readFileSync(new URL("../../apps/core/model-catalog/baseline-models.json", import.meta.url), "utf8"));
  for (const [key, release] of Object.entries(REFERENCE_LABEL_RELEASE)) {
    assert.equal(catalog[key].referenceLabel?.field, release.field, key + " canonical reference label");
  }
  assert.ok(catalog.task.query.filterable.includes("subject"));
  assert.ok(catalog.task.fields.status.values.includes("expired"));
  assert.equal(catalog.task.fields.expiresOn.type, "date");
  assert.equal(catalog.task.fields.expiresOn.nullable, true);
  assert.notEqual(catalog.task.fields.expiresOn.readOnly, true);
  assert.deepEqual(Object.keys(catalog.task.actions).sort(), ["cancel", "complete", "reopen"]);
  assert.deepEqual(provingReferenceLabelDrift(STAGING_PROVING_MODELS, schema75, schema89, schema94, schema95), []);
});

test("stale pre-reference-label, pre-subject-filter, pre-expiry and pre-cancel-only Task hashes fail release verification", () => {
  for (const hash of [
    "8628fc7c392776e943f9279d1841be17983d092f7e3045dce6a976dde9ad39de",
    schema75ReferenceLabelHash(schema75, "task"),
    schema89TaskHash(schema89),
    schema94TaskHash(schema94),
  ]) {
    const stale = STAGING_PROVING_MODELS.map((model) => model.key === "task"
      ? { ...model, hash }
      : model);
    assert.deepEqual(provingReferenceLabelDrift(stale, schema75, schema89, schema94, schema95), [
      "task verification does not match latest published definition",
    ]);
  }
  const staleVersion = STAGING_PROVING_MODELS.map((model) => model.key === "task"
    ? { ...model, minimumVersion: 12 }
    : model);
  assert.deepEqual(provingReferenceLabelDrift(staleVersion, schema75, schema89, schema94, schema95), [
    "task verification does not match latest published definition",
  ]);
});
