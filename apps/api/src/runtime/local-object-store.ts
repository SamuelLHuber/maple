import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { Array as Arr, Effect, Option, Order, String as Str } from "effect"
import { ObjectStoreError, type WritableObjectStore } from "@maple/backend-platform/bindings"

const encodeSegment = (segment: string) => encodeURIComponent(segment)
const decodeSegment = (segment: string) => decodeURIComponent(segment)

const keyPath = (root: string, key: string): string | undefined => {
	const segments = Str.split("/")(key)
	if (
		key.length === 0 ||
		Str.includes("\\")(key) ||
		Str.includes("\0")(key) ||
		Arr.some(segments, (segment) => segment.length === 0 || segment === "." || segment === "..")
	) {
		return undefined
	}
	const encodedSegments: ReadonlyArray<string> = Arr.map(segments, encodeSegment)
	return join(root, ...encodedSegments)
}

const objectStoreError = (operation: string, key: string) => (cause: unknown) =>
	new ObjectStoreError({
		message: `local object store ${operation} failed for ${key}`,
		cause,
		transient: true,
	})

const listFiles = (directory: string): ReadonlyArray<string> =>
	Arr.flatMap(readdirSync(directory, { withFileTypes: true }), (entry) => {
		const path = join(directory, entry.name)
		return entry.isDirectory() ? listFiles(path) : entry.isFile() ? [path] : []
	})

const keyFromPath = (root: string, path: string) =>
	Arr.join(Arr.map(Str.split("/")(relative(root, path)), decodeSegment), "/")

/** A small persistent object store for artifacts the full local product writes in-process. */
export const makeLocalObjectStore = (root: string): WritableObjectStore => {
	mkdirSync(root, { recursive: true })
	return {
		getBytes: (key) =>
			Effect.try({
				try: () => {
					const path = keyPath(root, key)
					if (path === undefined) return Option.none()
					return existsSync(path) ? Option.some(new Uint8Array(readFileSync(path))) : Option.none()
				},
				catch: objectStoreError("get", key),
			}),
		put: (key, bytes) =>
			Effect.try({
				try: () => {
					const path = keyPath(root, key)
					if (path === undefined) throw new Error("invalid object key")
					mkdirSync(dirname(path), { recursive: true })
					writeFileSync(path, bytes)
				},
				catch: objectStoreError("put", key),
			}),
		delete: (keys) =>
			Effect.try({
				try: () => {
					for (const key of keys) {
						const path = keyPath(root, key)
						if (path !== undefined) rmSync(path, { force: true })
					}
				},
				catch: objectStoreError("delete", Arr.join(keys, ",")),
			}),
		list: ({ prefix, startAfter, limit }) =>
			Effect.try({
				try: () => {
					const keys = Arr.sort(
						Arr.filter(
							Arr.map(listFiles(root), (path) => keyFromPath(root, path)),
							(key) =>
								Str.startsWith(prefix)(key) && (startAfter === undefined || key > startAfter),
						),
						Order.String,
					)
					return {
						objects: Arr.map(Arr.take(keys, limit), (key) => ({
							key,
							uploadedAt: statSync(join(root, ...Arr.map(Str.split(key, "/"), encodeSegment)))
								.mtimeMs,
						})),
						truncated: keys.length > limit,
					}
				},
				catch: objectStoreError("list", prefix),
			}),
	}
}
