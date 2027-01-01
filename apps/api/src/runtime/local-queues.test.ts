import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { LocalQueueLanes, LocalQueueLanesLive, retryLocalMessage } from "./local-queues"

it.effect("follows Cloudflare maxRetries delivery semantics", () =>
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		yield* lanes.enqueue("test", { value: 1 })
		const first = yield* lanes.take("test")

		expect(yield* retryLocalMessage("test", { ...first, attempts: 3 }, 0, 3)).toBe(true)
		expect(yield* retryLocalMessage("test", { ...first, attempts: 4 }, 0, 3)).toBe(false)
		expect((yield* lanes.take("test")).attempts).toBe(4)
	}).pipe(Effect.provide(LocalQueueLanesLive)),
)
