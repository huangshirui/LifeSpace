import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";

type TestEnv = {
  DB: D1Database;
};

describe("final migration state", () => {
  it("does not retain platform-bootstrap application model access after convergence", async () => {
    const db = (env as unknown as TestEnv).DB;
    const row = await db.prepare(`SELECT COUNT(*) count FROM application_model_access
      WHERE application_id='app_platform_bootstrap'`).first<{ count: number }>();
    expect(Number(row?.count ?? -1)).toBe(0);
  });

  it("keeps resource_records in place and adds exact Entity Type audit columns", async () => {
    const db = (env as unknown as TestEnv).DB;
    const columns = await db.prepare("PRAGMA table_info(resource_records)").all<{ name: string }>();
    expect(new Set(columns.results.map((row) => row.name))).toEqual(expect.objectContaining(new Set([
      "created_by_entity_type",
      "updated_by_entity_type",
    ])));
  });

  it("keeps generic Delegation persistence and bounded chain evidence after schema 48", async () => {
    const db = (env as unknown as TestEnv).DB;
    const delegationColumns = await db.prepare("PRAGMA table_info(delegations)").all<{ name: string }>();
    expect(new Set(delegationColumns.results.map((row) => row.name))).toEqual(expect.objectContaining(new Set([
      "principal_type",
      "principal_id",
      "actor_type",
      "actor_id",
      "parent_delegation_id",
      "remaining_redelegation_depth",
    ])));

    const evidenceColumns = await db.prepare("PRAGMA table_info(resource_change_delegations)").all<{ name: string }>();
    expect(evidenceColumns.results.map((row) => row.name)).toEqual([
      "change_id",
      "delegation_id",
      "chain_position",
    ]);
  });

  it("relies on the external field-key UNIQUE index without a duplicate ordinary index", async () => {
    const db = (env as unknown as TestEnv).DB;
    const indexes = await db.prepare("PRAGMA index_list(external_field_bindings)").all<{ name: string; unique: number }>();
    expect(indexes.results.some((row) => row.name === "idx_external_field_bindings_key")).toBe(false);
    expect(indexes.results.some((row) => row.unique === 1)).toBe(true);
  });

  it("adds independent Content storage, audit and parent-order index", async () => {
    const db = (env as unknown as TestEnv).DB;
    const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'content_%'").all<{ name: string }>();
    expect(tables.results.map(row => row.name).sort()).toEqual([
      "content_entries", "content_entry_change_delegations", "content_entry_changes", "content_file_links",
    ]);
    const indexes = await db.prepare("PRAGMA index_list(content_entries)").all<{ name: string }>();
    expect(indexes.results.some(row => row.name === "idx_content_entries_parent_order")).toBe(true);
    const cols=await db.prepare("PRAGMA table_info(content_entries)").all<{name:string;notnull:number}>();
    expect(cols.results.find(row=>row.name==="value_json")?.notnull).toBe(1);
    expect(cols.results.some(row=>["text_value","link_url","file_id"].includes(row.name))).toBe(false);
  });

  it("reports the latest Core schema version", async () => {
    const db = (env as unknown as TestEnv).DB;
    const row = await db.prepare("SELECT value FROM schema_metadata WHERE key='schema_version'").first<{ value: string }>();
    expect(row?.value).toBe("95");
  });
});
