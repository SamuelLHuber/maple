// SAFETY-FILE: warehouse JSON values cross a schema-less SQL boundary and are guarded by the warehouse service contract.
import { Array as Arr, Effect, Option, Result, Schema, String as Str } from "effect"
import { WarehouseDriverError, type WarehouseSqlClient } from "@maple/query-engine/execution"
import type { Chdb } from "./chdb"
import { prepareLocalQuery } from "./query-guard"

const errorIdentity = (detail: string) => {
	const code = Str.match(/\bCode:\s*(\d+)/)(detail)
	const type = Str.match(/\(([A-Z][A-Z0-9_]{2,})\)\s*$/)(detail)
	return {
		...(Option.isSome(code) && code.value[1] !== undefined ? { code: code.value[1] } : undefined),
		...(Option.isSome(type) && type.value[1] !== undefined ? { type: type.value[1] } : undefined),
	}
}

const JsonRows = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)))
const decodeJsonRows = Schema.decodeUnknownSync(JsonRows)
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

const driverError = (cause: unknown): WarehouseDriverError => {
	const detail = cause instanceof Error ? cause.message : String(cause)
	return new WarehouseDriverError({
		reason: "server",
		message: detail,
		...errorIdentity(detail),
	})
}

/**
 * The `/local/query` execution path without the loopback HTTP hop. It keeps the same parser,
 * read-only guard, canonical statement and engine error shape, for the in-process API composition.
 */
export const makeDirectChdbWarehouseClient = (db: Chdb): WarehouseSqlClient => ({
	sql: (statement) =>
		Effect.gen(function* () {
			const prepared = prepareLocalQuery(db, statement.text, { allowWrites: false })
			if (Result.isFailure(prepared)) {
				return yield* new WarehouseDriverError({
					reason: "server",
					message: prepared.failure.message,
				})
			}
			const bytes = yield* Effect.try({
				try: () => db.queryBytes(prepared.success.sql, "JSONEachRow"),
				catch: driverError,
			})
			const text = new TextDecoder().decode(bytes)
			const data = yield* Effect.try({
				try: () => decodeJsonRows(text.length === 0 ? "[]" : text),
				catch: (cause) => new WarehouseDriverError({ reason: "protocol", message: String(cause) }),
			})
			return { data, responseBytes: bytes.length }
		}),
	insert: (datasource, rows) =>
		Effect.gen(function* () {
			if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(datasource)) {
				return yield* new WarehouseDriverError({
					reason: "config",
					message: `invalid local warehouse datasource '${datasource}'`,
				})
			}
			if (rows.length === 0) return
			const ndjson = Arr.join(
				Arr.map(rows, (row) => encodeJson(row)),
				"\n",
			)
			yield* Effect.try({
				try: () => db.exec(`INSERT INTO ${datasource} FORMAT JSONEachRow\n${ndjson}`),
				catch: (cause) => {
					const message = cause instanceof Error ? cause.message : String(cause)
					return new WarehouseDriverError({
						reason: "server",
						status: 400,
						message,
						...errorIdentity(message),
						cause,
					})
				},
			})
		}),
})
