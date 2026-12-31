import { randomUUID } from "node:crypto"
import { Context, Duration, Effect, Layer, Number as Num, Queue } from "effect"
import {
	AuditEventsQueueProducer,
	CancellationReviewQueueProducer,
	PlanetScaleWebhookQueueProducer,
	RepoScanQueueProducer,
	VcsBackfillQueueProducer,
	VcsCiQueueProducer,
	VcsSyncQueueProducer,
	type QueueProducer,
} from "@maple/backend-platform/bindings"

export interface LocalQueueMessage {
	readonly id: string
	readonly body: unknown
	readonly attempts: number
}

export interface LocalQueueLanesApi {
	// oxlint-disable-next-line anti-slop/no-unknown-parameters -- queue bodies are opaque by the production port contract.
	readonly enqueue: (name: string, body: unknown) => Effect.Effect<void>
	readonly requeue: (name: string, message: LocalQueueMessage, delaySeconds: number) => Effect.Effect<void>
	readonly take: (name: string) => Effect.Effect<LocalQueueMessage>
}

/** In-process queue lanes behind the production `QueueProducer` ports. */
export class LocalQueueLanes extends Context.Service<LocalQueueLanes, LocalQueueLanesApi>()(
	"@maple/api/runtime/LocalQueueLanes",
) {}

export const LocalQueueLanesLive = Layer.effect(
	LocalQueueLanes,
	Effect.gen(function* () {
		const lanes = new Map<string, Queue.Queue<LocalQueueMessage>>()
		const lane = (name: string) =>
			Effect.gen(function* () {
				const existing = lanes.get(name)
				if (existing !== undefined) return existing
				const created = yield* Queue.unbounded<LocalQueueMessage>()
				lanes.set(name, created)
				return created
			})
		const enqueue = (name: string, body: unknown) =>
			Effect.gen(function* () {
				const queue = yield* lane(name)
				yield* Queue.offer(queue, { id: randomUUID(), body, attempts: 1 })
			})
		const requeue = (name: string, message: LocalQueueMessage, delaySeconds: number) =>
			Effect.gen(function* () {
				const queue = yield* lane(name)
				const write = Queue.offer(queue, {
					...message,
					id: randomUUID(),
					attempts: Num.increment(message.attempts),
				}).pipe(Effect.asVoid)
				if (delaySeconds <= 0) return yield* write
				return yield* Effect.forkDetach(
					write.pipe(Effect.delay(Duration.seconds(delaySeconds))),
				).pipe(Effect.asVoid)
			})
		const take = (name: string) => Effect.flatMap(lane(name), (queue) => Queue.take(queue))
		return { enqueue, requeue, take }
	}),
)

const makeProducer = (laneName: string): Effect.Effect<QueueProducer, never, LocalQueueLanes> =>
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		const enqueueOne = (message: { readonly body: unknown; readonly delaySeconds?: number }) => {
			const delaySeconds = message.delaySeconds ?? 0
			const write = lanes.enqueue(laneName, message.body)
			return delaySeconds > 0
				? Effect.forkDetach(write.pipe(Effect.delay(Duration.seconds(delaySeconds)))).pipe(
						Effect.asVoid,
					)
				: write
		}
		return {
			sendBatch: (messages) => Effect.forEach(messages, enqueueOne, { discard: true }),
		}
	})

/** Local producer bindings for every queue port the embedded composition can write to. */
export const LocalQueueProducersLive = Layer.mergeAll(
	Layer.effect(VcsSyncQueueProducer, makeProducer("vcs-sync")),
	Layer.effect(VcsBackfillQueueProducer, makeProducer("vcs-backfill")),
	Layer.effect(VcsCiQueueProducer, makeProducer("vcs-ci")),
	Layer.effect(RepoScanQueueProducer, makeProducer("repo-scan")),
	Layer.effect(PlanetScaleWebhookQueueProducer, makeProducer("planetscale-webhooks")),
	Layer.effect(CancellationReviewQueueProducer, makeProducer("cancellation-review")),
	Layer.effect(AuditEventsQueueProducer, makeProducer("audit-events")),
).pipe(Layer.provideMerge(LocalQueueLanesLive))

export const retryLocalMessage = (
	laneName: string,
	message: LocalQueueMessage,
	delaySeconds: number,
	maxAttempts: number,
) =>
	Effect.gen(function* () {
		if (message.attempts >= maxAttempts) return false
		const lanes = yield* LocalQueueLanes
		yield* lanes.requeue(laneName, message, delaySeconds)
		return true
	})

const LOCAL_QUEUE_RETRY_DELAYS = [0, 1, 2, 4, 8, 16, 32, 60] as const

export const localQueueRetryDelaySeconds = (attempts: number) => LOCAL_QUEUE_RETRY_DELAYS[attempts] ?? 60
