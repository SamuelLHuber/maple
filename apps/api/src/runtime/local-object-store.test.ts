import { expect, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makeLocalObjectStore } from "./local-object-store"

it.effect("persists, lists, reads and deletes objects without escaping its root", () =>
	Effect.gen(function* () {
		const root = mkdtempSync(join(tmpdir(), "maple-object-store-"))
		try {
			const store = makeLocalObjectStore(root)
			const bytes = new TextEncoder().encode("source map")
			yield* store.put("org/maps/app.js.map", bytes, "application/json")

			expect(yield* store.getBytes("org/maps/app.js.map")).toEqual(Option.some(bytes))
			expect(yield* store.list({ prefix: "org/", limit: 10 })).toMatchObject({
				objects: [{ key: "org/maps/app.js.map" }],
				truncated: false,
			})

			yield* store.delete(["org/maps/app.js.map"])
			expect(yield* store.getBytes("org/maps/app.js.map")).toEqual(Option.none())
			expect(
				yield* store.put("../escape", bytes, "application/json").pipe(Effect.result),
			).toMatchObject({
				_tag: "Failure",
			})
		} finally {
			rmSync(root, { recursive: true, force: true })
		}
	}),
)
