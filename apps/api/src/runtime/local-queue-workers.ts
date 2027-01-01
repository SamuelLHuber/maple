import { Cause, Effect, Layer, Option } from "effect"
import { VcsSyncService } from "@maple/backend-vcs/VcsSyncService"
import { processPlanetScaleWebhookBatch } from "../planetscale-webhook-runtime"
import { LocalQueueLanes, localQueueRetryDelaySeconds, retryLocalMessage } from "./local-queues"

export const LocalVcsQueueWorkersLive = Layer.effectDiscard(
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		const sync = yield* VcsSyncService
		const processLane = (laneName: string) =>
			Effect.forever(
				Effect.gen(function* () {
					const message = yield* lanes.take(laneName)
					yield* sync.processMessage(message.body).pipe(
						Effect.tap(() =>
							Effect.logInfo("local VCS queue message processed").pipe(
								Effect.annotateLogs({ lane: laneName, attempts: message.attempts }),
							),
						),
						Effect.catchCause((cause) =>
							Effect.gen(function* () {
								if (Cause.hasInterruptsOnly(cause)) return yield* Effect.interrupt
								const failure = Option.getOrUndefined(Cause.findErrorOption(cause))
								const delaySeconds =
									failure?._tag === "@maple/http/errors/VcsRateLimitedError"
										? failure.retryAfterSeconds
										: localQueueRetryDelaySeconds(message.attempts)
								const retried = yield* retryLocalMessage(laneName, message, delaySeconds, 3)
								if (!retried) yield* sync.recordExhaustedFailure(message.body)
								yield* Effect.logWarning("local VCS queue message failed").pipe(
									Effect.annotateLogs({
										lane: laneName,
										attempts: message.attempts,
										error: Cause.pretty(cause),
									}),
								)
							}),
						),
					)
				}),
			)
		yield* Effect.forkScoped(processLane("vcs-sync"))
		yield* Effect.forkScoped(processLane("vcs-backfill"))
		yield* Effect.forkScoped(processLane("vcs-ci"))
		yield* Effect.forkScoped(processLane("repo-scan"))
	}),
)

export const LocalPlanetScaleWebhookWorkerLive = Layer.effectDiscard(
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		yield* Effect.forkScoped(
			Effect.forever(
				Effect.gen(function* () {
					const message = yield* lanes.take("planetscale-webhooks")
					let retry = false
					const delivery = {
						body: message.body,
						attempts: message.attempts,
						ack: () => {
							retry = false
						},
						retry: () => {
							retry = true
						},
					}
					yield* processPlanetScaleWebhookBatch({
						messages: [delivery],
					}).pipe(
						Effect.catchCause((cause) =>
							Cause.hasInterruptsOnly(cause)
								? Effect.interrupt
								: Effect.logWarning("local PlanetScale webhook processing failed").pipe(
										Effect.annotateLogs({ error: Cause.pretty(cause) }),
										Effect.andThen(
											Effect.sync(() => {
												retry = true
											}),
										),
									),
						),
					)
					if (retry) {
						const retried = yield* retryLocalMessage(
							"planetscale-webhooks",
							message,
							localQueueRetryDelaySeconds(message.attempts),
							3,
						)
						if (!retried) yield* Effect.logWarning("local PlanetScale webhook retries exhausted")
					}
				}),
			),
		)
	}),
)
