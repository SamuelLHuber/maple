import { PGlite } from "@electric-sql/pglite"
import { expect, it } from "@effect/vitest"
import { Array as Arr, Effect } from "effect"
import { encodeLocalSyncKey, installLocalSyncCapture, normalizeSyncValue } from "./local-sync"

it("encodes composite keys without separator collisions", () => {
	expect(encodeLocalSyncKey(["org", "rule", "a:b"])).not.toBe(encodeLocalSyncKey(["org", "rule:a", "b"]))
	expect(encodeLocalSyncKey(["org", "rule", "a:b"])).toBe(
		Arr.join(
			Arr.map(["org", "rule", "a:b"], (part) => Buffer.from(part, "utf8").toString("hex")),
			":",
		),
	)
})

it("keeps typed values in Electric's Postgres text wire format", () => {
	expect(normalizeSyncValue(true, "bool")).toBe("true")
	expect(normalizeSyncValue(42, "int4")).toBe("42")
	expect(normalizeSyncValue('{"proof":true}', "jsonb")).toBe('{"proof":true}')
	expect(normalizeSyncValue({ proof: true }, "jsonb")).toBe('{"proof":true}')
})

it("trigger keys match the snapshot key encoding", async () => {
	const pg = new PGlite()
	try {
		for (const table of [
			"dashboards",
			"alert_rules",
			"alert_incidents",
			"api_keys",
			"alert_destinations",
			"investigations",
		]) {
			await pg.exec(`CREATE TABLE ${table} (org_id text NOT NULL, id text NOT NULL)`)
		}
		await pg.exec(
			"CREATE TABLE alert_rule_states (org_id text NOT NULL, rule_id text NOT NULL, group_key text NOT NULL, flag boolean, amount integer, payload jsonb, tags text[], happened_at timestamptz)",
		)
		await Effect.runPromise(installLocalSyncCapture(pg))
		await pg.query(
			`INSERT INTO alert_rule_states (org_id, rule_id, group_key, flag, amount, payload, tags, happened_at)
			 VALUES ($1, $2, $3, true, 42, '{"proof":true}'::jsonb, ARRAY['a','b'], '2026-01-01 12:34:56+00'::timestamptz)`,
			["org", "rule", "a:b"],
		)
		const result = await pg.query<{ key: string; row_json: Record<string, unknown> }>(
			"SELECT key, row_json FROM maple_local_sync_events WHERE table_name = 'alert_rule_states'",
		)
		expect(result.rows[0]?.key).toBe(encodeLocalSyncKey(["org", "rule", "a:b"]))
		expect(result.rows[0]?.row_json.flag).toBe("true")
		expect(result.rows[0]?.row_json.amount).toBe("42")
		expect(typeof result.rows[0]?.row_json.payload).toBe("string")
		expect(JSON.parse(String(result.rows[0]?.row_json.payload))).toEqual({ proof: true })
		expect(result.rows[0]?.row_json.tags).toBe("{a,b}")
		expect(String(result.rows[0]?.row_json.happened_at)).not.toContain("T")

		await pg.query(
			"UPDATE alert_rule_states SET flag = false, amount = 7 WHERE org_id = 'org' AND rule_id = 'rule'",
		)
		const update = await pg.query<{ row_json: Record<string, unknown> }>(
			"SELECT row_json FROM maple_local_sync_events WHERE table_name = 'alert_rule_states' AND op = 'UPDATE'",
		)
		expect(update.rows[0]?.row_json.flag).toBe("false")
		expect(update.rows[0]?.row_json.amount).toBe("7")

		await pg.query("DELETE FROM alert_rule_states WHERE org_id = 'org' AND rule_id = 'rule'")
		const deletion = await pg.query<{ row_json: unknown; old_json: Record<string, unknown> }>(
			"SELECT row_json, old_json FROM maple_local_sync_events WHERE table_name = 'alert_rule_states' AND op = 'DELETE'",
		)
		expect(deletion.rows[0]?.row_json).toBeNull()
		expect(deletion.rows[0]?.old_json.flag).toBe("false")
		expect(deletion.rows[0]?.old_json.amount).toBe("7")
	} finally {
		await pg.close()
	}
})
