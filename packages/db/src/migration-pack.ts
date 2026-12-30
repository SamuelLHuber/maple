import { gunzipSync } from "node:zlib"
import { Schema } from "effect"
import { embeddedMigrationPack } from "./migration-pack.gen"

const MigrationPackJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))
const decodeMigrationPackJson = Schema.decodeUnknownSync(MigrationPackJson)

/** Migration folder name → SQL, embedded as compressed JSON for a compiled binary. */
export const readEmbeddedMigrationSql = (): Readonly<Record<string, string>> | undefined =>
	embeddedMigrationPack === undefined
		? undefined
		: decodeMigrationPackJson(gunzipSync(Buffer.from(embeddedMigrationPack, "base64")).toString("utf8"))
