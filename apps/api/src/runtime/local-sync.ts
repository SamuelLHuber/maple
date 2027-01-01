// SAFETY-FILE: Electric shape messages and PostgreSQL trigger row payloads are schema-less JSON at this replication boundary.
import type { PGlite } from "@electric-sql/pglite"
import {
	lookupSubscription,
	ScopeValue,
	SubscriptionNameSchema,
	subscriptionPermissions,
	subscriptionScopeColumn,
	type SubscriptionName,
} from "@maple/domain/electric-shapes"
import * as Policy from "@maple/domain/policy"
import {
	Array as Arr,
	Clock,
	Context,
	Duration,
	Effect,
	Number as Num,
	Record as Rec,
	Result,
	Schema,
	String as Str,
} from "effect"
import { randomUUID } from "node:crypto"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { AuthService } from "@maple/backend-core/auth/AuthService"

/** PostgreSQL transaction ids are exact, but this control-plane log is Maple-local replication. */
const LOCAL_SYNC_TABLE = "maple_local_sync_events"
// Keep local long-polls short. Browsers cap one HTTP/1.1 origin to six
// connections, and six always-live Electric shapes can otherwise crowd out
// first-render requests for several seconds.
const LIVE_LONG_POLL_MS = 1000
const LIVE_POLL_INTERVAL_MS = 150
const EVENT_BATCH_LIMIT = 1000

const syncPrimaryKeys = (table: string): ReadonlyArray<string> => {
	switch (table) {
		case "alert_rule_states":
			return ["org_id", "rule_id", "group_key"]
		case "alert_rules":
		case "alert_incidents":
		case "alert_destinations":
		case "api_keys":
			return ["id"]
		default:
			return ["org_id", "id"]
	}
}

type Row = Record<string, unknown>
type SchemaByColumn = Record<string, { readonly type: string }>

interface SyncSelection {
	readonly subscription: SubscriptionName
	readonly scope: { readonly column: string; readonly value: string } | null
}

interface SyncEvent extends Row {
	readonly seq: number | string
	readonly op: string
	readonly key: string
	readonly txid: string
	readonly row_json: Row | null
	readonly old_json: Row | null
}

class LocalSyncError extends Schema.TaggedError<LocalSyncError>()("@maple/local/LocalSyncError", {
	message: Schema.String,
	cause: Schema.Defect(),
}) {}

const syncError = (message: string) => (cause: unknown) => new LocalSyncError({ message, cause })

const UnknownJson = Schema.fromJsonString(Schema.Unknown)
const encodeJson = Schema.encodeSync(UnknownJson)
const decodeJsonResult = Schema.decodeUnknownResult(UnknownJson)

const quoteIdent = (name: string) => `"${Str.replaceAll('"', '""')(name)}"`

const numberOf = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0))

const asRows = <T extends Row>(result: unknown): ReadonlyArray<T> => {
	const rows = (result as { readonly rows?: unknown }).rows
	return Arr.isArray(rows) ? (rows as ReadonlyArray<T>) : []
}

const jsonObject = (value: unknown): Row => {
	if (value !== null && typeof value === "object" && !Arr.isArray(value)) {
		// SAFETY: trigger payloads are Postgres row objects at this internal boundary.
		return value as Row
	}
	if (typeof value === "string") {
		const decoded = decodeJsonResult(value)
		if (
			Result.isSuccess(decoded) &&
			decoded.success !== null &&
			typeof decoded.success === "object" &&
			!Arr.isArray(decoded.success)
		) {
			// SAFETY: the decoded trigger payload is a Postgres row object.
			return decoded.success as Row
		}
	}
	return {}
}

const projectRow = (row: Row, columns: ReadonlyArray<string>, schema: SchemaByColumn): Row => {
	const out: Row = {}
	for (const column of columns) {
		if (column in row) out[column] = normalizeSyncValue(row[column], schema[column]?.type)
	}
	return out
}

// Electric streams Postgres text values; its client uses the schema header to parse them.
export const normalizeSyncValue = (value: unknown, type: string | undefined): Schema.Json => {
	if (typeof value === "string" || value === null) return value
	if (typeof value === "boolean") return value ? "true" : "false"
	if (typeof value === "number" || typeof value === "bigint") return String(value)
	if ((type === "jsonb" || type === "json") && value !== undefined) return encodeJson(value)
	if (value instanceof Date) return value.toISOString()
	// SAFETY: PGlite row values are Postgres JSON-representable values here.
	return value as Schema.Json
}

const sqlString = (value: string) => `'${Str.replaceAll("'", "''")(value)}'`

const rowObjectExpression = (prefix: "NEW" | "OLD", columns: ReadonlyArray<string>) =>
	`jsonb_build_object(${Arr.join(
		Arr.flatMap(columns, (column): ReadonlyArray<string> => [
			sqlString(column),
			`${prefix}.${quoteIdent(column)}::text`,
		]),
		", ",
	)})`

// Hex-encoded components keep composite keys unambiguous when a group key contains ":".
export const encodeLocalSyncKey = (values: ReadonlyArray<string | number | bigint>) =>
	Arr.join(
		Arr.map(values, (value) => Buffer.from(String(value), "utf8").toString("hex")),
		":",
	)

const keyExpression = (prefix: "NEW" | "OLD", columns: ReadonlyArray<string>) =>
	`concat_ws(':', ${Arr.join(
		Arr.map(
			columns,
			(column) => `encode(convert_to(${prefix}.${quoteIdent(column)}::text, 'UTF8'), 'hex')`,
		),
		", ",
	)})`

const captureFunctionSql = (
	table: string,
	primaryKeys: ReadonlyArray<string>,
	columns: ReadonlyArray<string>,
) => {
	const fn = `maple_local_capture_${table}`
	const newKey = keyExpression("NEW", primaryKeys)
	const oldKey = keyExpression("OLD", primaryKeys)
	const newRow = rowObjectExpression("NEW", columns)
	const oldRow = rowObjectExpression("OLD", columns)
	return `
CREATE OR REPLACE FUNCTION ${quoteIdent(fn)}() RETURNS trigger AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		INSERT INTO ${quoteIdent(LOCAL_SYNC_TABLE)} (table_name, op, org_id, key, txid, old_json)
		VALUES (TG_TABLE_NAME, TG_OP, OLD."org_id"::text, ${oldKey}, pg_current_xact_id()::xid::text, ${oldRow});
		RETURN OLD;
	ELSIF TG_OP = 'UPDATE' THEN
		INSERT INTO ${quoteIdent(LOCAL_SYNC_TABLE)} (table_name, op, org_id, key, txid, row_json, old_json)
		VALUES (TG_TABLE_NAME, TG_OP, NEW."org_id"::text, ${newKey}, pg_current_xact_id()::xid::text, ${newRow}, ${oldRow});
		RETURN NEW;
	ELSE
		INSERT INTO ${quoteIdent(LOCAL_SYNC_TABLE)} (table_name, op, org_id, key, txid, row_json)
		VALUES (TG_TABLE_NAME, TG_OP, NEW."org_id"::text, ${newKey}, pg_current_xact_id()::xid::text, ${newRow});
		RETURN NEW;
	END IF;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ${quoteIdent(`maple_local_sync_${table}`)} ON ${quoteIdent(table)};
CREATE TRIGGER ${quoteIdent(`maple_local_sync_${table}`)}
AFTER INSERT OR UPDATE OR DELETE ON ${quoteIdent(table)}
FOR EACH ROW EXECUTE FUNCTION ${quoteIdent(fn)}();
`
}

const CAPTURED_SUBSCRIPTIONS = Schema.decodeSync(Schema.Array(SubscriptionNameSchema))([
	"dashboards",
	"alert_rules",
	"alert_rule_states",
	"alert_incidents",
	"api_keys",
	"alert_destinations_v2",
	"investigation_v2",
])

const tableColumns = async (pglite: PGlite, table: string): Promise<ReadonlyArray<string>> => {
	const rows = asRows<{ column_name: string }>(
		await pglite.query(
			`SELECT column_name FROM information_schema.columns
			 WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
			[table],
		),
	)
	return Arr.map(rows, (row) => row.column_name)
}

/** Installs exact-transaction capture triggers over the whitelisted shape tables. */
export const installLocalSyncCapture = (pglite: PGlite): Effect.Effect<void, LocalSyncError> =>
	Effect.tryPromise({
		try: async () => {
			await pglite.exec(`
CREATE TABLE IF NOT EXISTS ${quoteIdent(LOCAL_SYNC_TABLE)} (
	seq BIGSERIAL PRIMARY KEY,
	table_name text NOT NULL,
	op text NOT NULL,
	org_id text NOT NULL,
	key text NOT NULL,
	txid text NOT NULL,
	row_json jsonb,
	old_json jsonb,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS maple_local_sync_events_table_org_seq
	ON ${quoteIdent(LOCAL_SYNC_TABLE)} (table_name, org_id, seq);
`)
			for (const subscription of CAPTURED_SUBSCRIPTIONS) {
				const definition = lookupSubscription(subscription)
				const keys = syncPrimaryKeys(definition.table)
				const columns = await tableColumns(pglite, definition.table)
				await pglite.exec(captureFunctionSql(definition.table, keys, columns))
			}
		},
		catch: syncError("Local sync capture installation failed"),
	})

const upToDate = (offset: number) => ({
	headers: {
		control: "up-to-date",
		global_last_seen_lsn: String(offset),
	},
})

const parseOffset = (raw: string | null): number => {
	if (raw === null || raw === "" || raw === "-1") return -1
	const first = Arr.headNonEmpty(Str.split("_")(raw))
	const parsed = Number(first)
	return Number.isFinite(parsed) ? parsed : -1
}

type DecodeSelectionResult =
	| { readonly ok: true; readonly selection: SyncSelection }
	| { readonly ok: false; readonly message: string }

const decodeSelection = (params: URLSearchParams): DecodeSelectionResult => {
	const decodedSubscription = Schema.decodeUnknownResult(SubscriptionNameSchema)(params.get("shape"))
	if (Result.isFailure(decodedSubscription)) return { ok: false, message: "Unknown or missing shape" }
	const subscription = decodedSubscription.success
	const column = subscriptionScopeColumn(subscription)
	if (column === null) return { ok: true, selection: { subscription, scope: null } }
	const decodedScope = Schema.decodeUnknownResult(ScopeValue)(params.get("scope"))
	if (Result.isFailure(decodedScope))
		return { ok: false, message: `Shape ${subscription} requires a scope` }
	return { ok: true, selection: { subscription, scope: { column, value: decodedScope.success } } }
}

const liveClock = Context.get(Context.empty(), Clock.Clock)
const nowMillis = () => liveClock.currentTimeMillisUnsafe()
const sleep = (ms: number) => Effect.runPromise(Effect.sleep(Duration.millis(ms)))

const textResponse = (status: number, message: string) =>
	HttpServerResponse.text(message, { status, headers: { "cache-control": "no-store" } })

/** The local Electric-compatible shape endpoint, backed by the same control-plane database. */
export const makeLocalSyncRouter = (pglite: PGlite) => {
	const loadSchema = async (table: string): Promise<SchemaByColumn> => {
		const rows = asRows<{
			column_name: string
			data_type: string
			udt_name: string
			is_nullable: string
		}>(
			await pglite.query(
				`SELECT column_name, data_type, udt_name, is_nullable FROM information_schema.columns
				 WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
				[table],
			),
		)
		return Rec.fromEntries(
			Arr.map(rows, (row): [string, { readonly type: string }] => [
				row.column_name,
				{ type: row.udt_name, ...(row.is_nullable === "NO" ? { not_null: true } : undefined) },
			]),
		)
	}

	const loadEvents = async (selection: SyncSelection, orgId: string, offset: number) => {
		const definition = lookupSubscription(selection.subscription)
		const scope = selection.scope
		const rows = asRows<SyncEvent>(
			await pglite.query(
				`SELECT seq, op, key, txid, row_json, old_json FROM ${quoteIdent(LOCAL_SYNC_TABLE)}
				 WHERE table_name = $1 AND org_id = $2 AND seq > $3
				 ${scope === null ? "" : `AND coalesce(row_json, old_json)->>$4 = $5`}
				 ORDER BY seq ASC LIMIT ${EVENT_BATCH_LIMIT}`,
				scope === null
					? [definition.table, orgId, offset]
					: [definition.table, orgId, offset, scope.column, scope.value],
			),
		)
		const max = asRows<{ max_seq: number | string | null }>(
			await pglite.query(
				`SELECT max(seq) AS max_seq FROM ${quoteIdent(LOCAL_SYNC_TABLE)} WHERE table_name = $1`,
				[definition.table],
			),
		)[0]
		return { rows, maxSeq: numberOf(max?.max_seq ?? 0) }
	}

	const initialSnapshot = async (selection: SyncSelection, orgId: string) => {
		const definition = lookupSubscription(selection.subscription)
		const schema = await loadSchema(definition.table)
		const columns = definition.columns ?? Rec.keys(schema)
		const selected = Arr.join(
			Arr.map(columns, (column) => `${quoteIdent(column)}::text AS ${quoteIdent(column)}`),
			", ",
		)
		const params: Array<string> = [orgId]
		let scopeClause = ""
		if (selection.scope !== null) {
			params.push(selection.scope.value)
			scopeClause = `AND ${quoteIdent(selection.scope.column)} = $2`
		}
		// Bound the log first, then read rows: a concurrent write can make the snapshot newer
		// (a duplicate the later event corrects) but never older than the offset the client keeps.
		const events = await loadEvents(selection, orgId, -1)
		const rows = asRows<Row>(
			await pglite.query(
				`SELECT ${selected} FROM ${quoteIdent(definition.table)}
				 WHERE "org_id" = $1 ${scopeClause}`,
				params,
			),
		)
		return { rows, columns, schema, maxSeq: events.maxSeq }
	}

	const responseHeaders = (
		handle: string,
		offset: number,
		schema: SchemaByColumn,
		upToDateHeader: boolean,
		live: boolean,
	): Record<string, string> => ({
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
		vary: "authorization",
		"electric-handle": handle,
		"electric-offset": String(offset),
		// Electric only sends cursors on live responses; one on the initial snapshot
		// makes the client suppress the next fresh snapshot as a replay.
		...(live ? { "electric-cursor": randomUUID() } : undefined),
		"electric-schema": encodeJson(schema),
		...(upToDateHeader ? { "electric-up-to-date": "true" } : undefined),
	})

	const snapshotResponse = async (selection: SyncSelection, orgId: string, handle: string) => {
		const snapshot = await initialSnapshot(selection, orgId)
		const messages = [
			...Arr.map(snapshot.rows, (row) => ({
				key: keyForRow(selection.subscription, row),
				value: projectRow(row, snapshot.columns, snapshot.schema),
				headers: { operation: "insert", lsn: String(snapshot.maxSeq) },
			})),
			upToDate(snapshot.maxSeq),
		]
		return HttpServerResponse.raw(encodeJson(messages), {
			status: 200,
			headers: responseHeaders(handle, snapshot.maxSeq, snapshot.schema, true, false),
		})
	}

	const changesResponse = async (
		selection: SyncSelection,
		orgId: string,
		handle: string,
		offset: number,
		live: boolean,
	) => {
		const definition = lookupSubscription(selection.subscription)
		const schema = await loadSchema(definition.table)
		const columns = definition.columns ?? Rec.keys(schema)
		const deadline = Num.sum(nowMillis(), live ? LIVE_LONG_POLL_MS : 0)
		for (;;) {
			const { rows, maxSeq } = await loadEvents(selection, orgId, offset)
			if (rows.length > 0) {
				const last = Arr.last(rows)
				const nextOffset = Num.max(maxSeq, numberOf(last._tag === "Some" ? last.value.seq : 0))
				const messages = [
					...Arr.map(rows, (event) => {
						const raw = event.op === "DELETE" ? event.old_json : event.row_json
						const txid = Number(event.txid)
						return {
							key: event.key,
							value: projectRow(jsonObject(raw), columns, schema),
							headers: {
								operation: Str.toLowerCase(event.op),
								lsn: String(event.seq),
								...(Number.isFinite(txid) ? { txids: [txid] } : undefined),
							},
						}
					}),
					upToDate(nextOffset),
				]
				return HttpServerResponse.raw(encodeJson(messages), {
					status: 200,
					headers: responseHeaders(handle, nextOffset, schema, true, live),
				})
			}
			if (!live) {
				return HttpServerResponse.raw(encodeJson([upToDate(offset)]), {
					status: 200,
					headers: responseHeaders(handle, offset, schema, true, live),
				})
			}
			if (nowMillis() >= deadline) {
				return HttpServerResponse.empty({
					status: 204,
					headers: responseHeaders(handle, offset, schema, true, live),
				})
			}
			await sleep(LIVE_POLL_INTERVAL_MS)
		}
	}

	const keyForRow = (subscription: SubscriptionName, row: Row): string => {
		const definition = lookupSubscription(subscription)
		const keys = syncPrimaryKeys(definition.table)
		return encodeLocalSyncKey(
			Arr.map(keys, (key) => {
				const value = row[key]
				return typeof value === "string" || typeof value === "number" || typeof value === "bigint"
					? value
					: ""
			}),
		)
	}

	return HttpRouter.use((router) =>
		Effect.gen(function* () {
			const auth = yield* AuthService
			yield* router.add("GET", "/api/sync/shape", (req: HttpServerRequest.HttpServerRequest) =>
				Effect.gen(function* () {
					const params = new URL(req.url, "http://local").searchParams
					const decoded = decodeSelection(params)
					if (!decoded.ok) return textResponse(400, decoded.message)
					const { selection } = decoded
					const tenant = yield* auth.resolveTenant(req.headers)
					const needed = subscriptionPermissions(selection.subscription)
					if (
						Arr.isReadonlyArrayNonEmpty(needed) &&
						!Arr.some(needed, (permission) => Policy.can(tenant.permissions, permission))
					) {
						return textResponse(403, Policy.denialFor(needed[0]).message)
					}
					const handle = `${selection.subscription}:${tenant.orgId}${selection.scope === null ? "" : `:${selection.scope.value}`}`
					const offset = parseOffset(params.get("offset"))
					const live = params.get("live") === "true"
					if (offset < 0)
						return yield* Effect.tryPromise({
							try: () => snapshotResponse(selection, tenant.orgId, handle),
							catch: syncError("Local sync snapshot failed"),
						}).pipe(Effect.orElseSucceed(() => textResponse(500, "Local sync snapshot failed")))
					return yield* Effect.tryPromise({
						try: () => changesResponse(selection, tenant.orgId, handle, offset, live),
						catch: syncError("Local sync change read failed"),
					}).pipe(Effect.orElseSucceed(() => textResponse(500, "Local sync change read failed")))
				}).pipe(
					Effect.catchTags({
						"@maple/http/errors/UnauthorizedError": (error) =>
							Effect.succeed(textResponse(401, error.message)),
						"@maple/http/errors/OrganizationAccessDeniedError": (error) =>
							Effect.succeed(textResponse(403, error.message)),
						"@maple/http/errors/AuthorizationUnavailableError": (error) =>
							Effect.succeed(textResponse(503, error.message)),
					}),
				),
			)
		}),
	)
}
