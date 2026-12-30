// SAFETY-FILE: the UI pack is a versioned internal archive written and read only by this module.
import { gunzipSync, gzipSync } from "node:zlib"
import { Array as Arr, Record as Rec, Schema } from "effect"

export interface UiPackInputEntry {
	readonly path: string
	readonly body: Uint8Array
	readonly contentType: string
}

const UiPackFileJson = Schema.Struct({
	body: Schema.String,
	contentType: Schema.String,
})
const UiPackJson = Schema.Struct({
	version: Schema.Literal(1),
	files: Schema.Record(Schema.String, UiPackFileJson),
})
const UiPackJsonString = Schema.fromJsonString(UiPackJson)
const encodeUiPackJson = Schema.encodeSync(UiPackJsonString)
const decodeUiPackJson = Schema.decodeUnknownSync(UiPackJsonString)

/** Compressed JSON pack for the full dashboard. One binary string compiles far
 * better than hundreds of individual asset literals, while gzip keeps the minified
 * app near its transfer size inside the executable. */
export const encodeUiPack = (entries: ReadonlyArray<UiPackInputEntry>): Buffer => {
	const files: Record<string, typeof UiPackFileJson.Type> = {}
	for (const entry of entries) {
		files[entry.path] = {
			body: Buffer.from(entry.body).toString("base64"),
			contentType: entry.contentType,
		}
	}
	return gzipSync(encodeUiPackJson({ version: 1, files }), { level: 9 })
}

export const decodeUiPack = (
	packed: Uint8Array,
): ReadonlyMap<string, { readonly body: Uint8Array; readonly contentType: string }> => {
	const decoded = decodeUiPackJson(gunzipSync(packed).toString("utf8"))
	return new Map(
		Arr.map(
			Rec.toEntries(decoded.files),
			([path, file]): [string, { readonly body: Uint8Array; readonly contentType: string }] => [
				path,
				{ body: Uint8Array.from(Buffer.from(file.body, "base64")), contentType: file.contentType },
			],
		),
	)
}
