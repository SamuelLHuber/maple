import { Array as Arr, Clock, Effect, Number as Num, Option, String as Str } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import {
	type StatusPageBucket,
	type StatusPageKvNamespace,
	StatusPageStore,
} from "@maple/backend-alerting/status-pages/StatusPageStore"
import { handleRequest } from "@maple/status/handler"
import { type StatusStorage, StatusStorageError, StatusOgImageError } from "@maple/status/ports"
import { makeLocalObjectStore } from "./local-object-store"

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

const storageError = (store: StatusStorageError["store"], key: string) => (cause: unknown) =>
	new StatusStorageError({ message: `local status page ${store} read/write failed`, store, key, cause })

/** Persistent KV/R2 stand-ins plus the status Worker's storage port, both over the same local files. */
export const makeLocalStatusPages = (dataDir: string) => {
	const kvStore = makeLocalObjectStore(join(dataDir, "status-pages", "kv"))
	const objectStore = makeLocalObjectStore(join(dataDir, "status-pages", "objects"))

	const getText = (store: typeof kvStore, key: string) =>
		Effect.map(store.getBytes(key), (bytes) =>
			Option.isNone(bytes) ? null : textDecoder.decode(bytes.value),
		)
	const putText = (store: typeof kvStore, key: string, value: string) =>
		store.put(key, textEncoder.encode(value), "text/plain; charset=utf-8")

	const kv: StatusPageKvNamespace = {
		get: (key: string, _type: "text") => Effect.runPromise(getText(kvStore, key)),
		put: (key: string, value: string) => Effect.runPromise(putText(kvStore, key, value)),
		delete: (key: string) => Effect.runPromise(kvStore.delete([key])),
		list: async (options: {
			readonly prefix?: string
			readonly limit?: number
			readonly cursor?: string
		}) => {
			const prefix = options.prefix ?? ""
			const limit = options.limit ?? 1000
			const offset = options.cursor === undefined || options.cursor === "" ? 0 : Number(options.cursor)
			const listed = await Effect.runPromise(kvStore.list({ prefix, limit: 100_000 }))
			const keys = Arr.map(listed.objects, (object) => object.key)
			const end = Num.sum(offset, limit)
			return {
				keys: Arr.map(keys.slice(offset, end), (name) => ({ name })),
				list_complete: end >= keys.length,
				...(end >= keys.length ? undefined : { cursor: String(end) }),
			}
		},
	}

	const bucket: StatusPageBucket = {
		put: async (key: string, value: string) => {
			await Effect.runPromise(putText(objectStore, key, value))
			return null
		},
		delete: (key: string) => Effect.runPromise(objectStore.delete([key])),
	}

	const storage: StatusStorage = {
		kvGet: (key) => getText(kvStore, key).pipe(Effect.mapError(storageError("kv", key))),
		kvPut: (key, value) => putText(kvStore, key, value).pipe(Effect.mapError(storageError("kv", key))),
		kvList: (prefix, limit) =>
			kvStore.list({ prefix, limit }).pipe(
				Effect.mapBoth({
					onFailure: storageError("kv", prefix),
					onSuccess: (listed) => Arr.map(listed.objects, (object) => object.key),
				}),
			),
		r2Get: (key) => getText(objectStore, key).pipe(Effect.mapError(storageError("r2", key))),
		cacheGet: () => Effect.succeed(null),
		cachePut: () => Effect.void,
		rateLimit: () => Effect.succeed(true),
		pageRateLimit: () => Effect.succeed(true),
	}

	const handle = (request: Request): Promise<Response> =>
		Effect.runPromise(
			Effect.flatMap(Clock.currentTimeMillis, (nowMs) =>
				handleRequest(request, {
					storage,
					nowMs,
					randomId: () => randomUUID(),
					// Loopback is the shared host here: /s/<org key>/<slug> is the public address form.
					isSharedHost: () => true,
					ogImage: () =>
						Effect.fail(
							new StatusOgImageError({
								message:
									"status page preview images are not rendered by the embedded local server",
							}),
						),
				}),
			),
		)

	return {
		storeLayer: StatusPageStore.fromBindings(kv, bucket),
		handle,
	}
}

export const isLocalStatusPagePath = (pathname: string): boolean =>
	pathname === "/s" || Str.startsWith("/s/")(pathname)
