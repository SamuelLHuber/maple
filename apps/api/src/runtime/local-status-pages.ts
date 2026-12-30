import { Clock, Effect, Number as Num, Option, String as Str } from "effect"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { StatusPageStore } from "@maple/backend-alerting/status-pages/StatusPageStore"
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

	const kv = {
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
			const keys = listed.objects.map((object) => object.key)
			const end = Num.sum(offset, limit)
			return {
				keys: keys.slice(offset, end).map((name) => ({ name })),
				list_complete: end >= keys.length,
				cursor: end >= keys.length ? undefined : String(end),
			}
		},
		// SAFETY: `StatusPageStore.fromBindings` only calls get/put/delete/list on the KV binding; the
		// rest of the Cloudflare interface is irrelevant to this adapter.
	} as Parameters<typeof StatusPageStore.fromBindings>[0]

	const bucket = {
		put: (key: string, value: string) => Effect.runPromise(putText(objectStore, key, value)),
		delete: (key: string) => Effect.runPromise(objectStore.delete([key])),
		// SAFETY: `StatusPageStore.fromBindings` only calls put/delete on the R2 binding; the rest of
		// the Cloudflare interface is irrelevant to this adapter.
	} as Parameters<typeof StatusPageStore.fromBindings>[1]

	const storage: StatusStorage = {
		kvGet: (key) => getText(kvStore, key).pipe(Effect.mapError(storageError("kv", key))),
		kvPut: (key, value) => putText(kvStore, key, value).pipe(Effect.mapError(storageError("kv", key))),
		kvList: (prefix, limit) =>
			kvStore.list({ prefix, limit }).pipe(
				Effect.map((listed) => listed.objects.map((object) => object.key)),
				Effect.mapError(storageError("kv", prefix)),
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
