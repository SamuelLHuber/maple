import { PGlite } from "@electric-sql/pglite"
import { expect, it } from "@effect/vitest"
import { Effect, Layer, Record as Rec } from "effect"
import { VcsSyncQueueProducer } from "@maple/backend-platform/bindings"
import {
	ackLocalMessage,
	LocalQueueLanes,
	LocalQueueProducersLive,
	makeLocalQueueLanesLive,
	prepareLocalQueueStore,
	retryLocalMessage,
} from "./local-queues"

it.effect("follows Cloudflare maxRetries delivery semantics", () => {
	const pg = new PGlite()
	return Effect.gen(function* () {
		yield* prepareLocalQueueStore(pg)
		const lanes = yield* LocalQueueLanes
		yield* lanes.enqueue("test", { value: 1 })
		const first = yield* lanes.take("test")

		expect(yield* retryLocalMessage("test", { ...first, attempts: 3 }, 0, 3)).toBe(true)
		expect(yield* retryLocalMessage("test", { ...first, attempts: 4 }, 0, 3)).toBe(false)
		const redelivered = yield* lanes.take("test")
		expect(redelivered.attempts).toBe(4)
		yield* ackLocalMessage("test", redelivered)
	}).pipe(Effect.provide(makeLocalQueueLanesLive(pg)), Effect.ensuring(Effect.promise(() => pg.close())))
})

it.effect("redelivers an unacknowledged message after restart", () => {
	const pg = new PGlite()
	return Effect.gen(function* () {
		yield* prepareLocalQueueStore(pg)
		const first = yield* Effect.gen(function* () {
			const lanes = yield* LocalQueueLanes
			yield* lanes.enqueue("test", { value: 42 })
			return yield* lanes.take("test")
		}).pipe(Effect.provide(makeLocalQueueLanesLive(pg)))

		yield* prepareLocalQueueStore(pg)
		yield* Effect.gen(function* () {
			const lanes = yield* LocalQueueLanes
			const redelivered = yield* lanes.take("test")
			expect(redelivered.id).toBe(first.id)
			expect(redelivered.body).toEqual({ value: 42 })
			expect(redelivered.attempts).toBe(2)
			yield* ackLocalMessage("test", redelivered)
		}).pipe(Effect.provide(makeLocalQueueLanesLive(pg)))

		const remaining = yield* Effect.promise(() =>
			pg.query<{ count: number }>("SELECT count(*)::integer AS count FROM maple_local_queue_messages"),
		)
		expect(remaining.rows[0]?.count).toBe(0)
	}).pipe(Effect.ensuring(Effect.promise(() => pg.close())))
})

it.effect("stores a batch as one durable write", () => {
	const pg = new PGlite()
	return Effect.gen(function* () {
		yield* prepareLocalQueueStore(pg)
		const lanes = yield* LocalQueueLanes
		yield* lanes.enqueueBatch("test", [{ body: { value: 1 } }, { body: { value: 2 } }])
		const first = yield* lanes.take("test")
		const second = yield* lanes.take("test")
		expect([first.body, second.body]).toEqual(expect.arrayContaining([{ value: 1 }, { value: 2 }]))
		yield* ackLocalMessage("test", first)
		yield* ackLocalMessage("test", second)
	}).pipe(Effect.provide(makeLocalQueueLanesLive(pg)), Effect.ensuring(Effect.promise(() => pg.close())))
})

it.effect("normalizes optional undefined job fields before validating JSON", () => {
	const pg = new PGlite()
	const queueLive = LocalQueueProducersLive.pipe(Layer.provideMerge(makeLocalQueueLanesLive(pg)))
	return Effect.gen(function* () {
		yield* prepareLocalQueueStore(pg)
		const producer = yield* VcsSyncQueueProducer
		yield* producer.sendBatch([{ body: { kind: "proof", requestId: undefined } }])
		const lanes = yield* LocalQueueLanes
		const message = yield* lanes.take("vcs-sync")
		expect(message.body).toEqual({ kind: "proof" })
		expect(Rec.keys(message.body as Record<string, unknown>)).toEqual(["kind"])
		yield* ackLocalMessage("vcs-sync", message)
	}).pipe(Effect.provide(queueLive), Effect.ensuring(Effect.promise(() => pg.close())))
})
