import { randomUUID } from "node:crypto"
import type { PGlite } from "@electric-sql/pglite"
import {
	Array as Arr,
	Context,
	Duration,
	Effect,
	Layer,
	Number as Num,
	Option,
	Predicate,
	Queue,
	Schedule,
	Schema,
} from "effect"
import {
	PlanetScaleWebhookQueueProducer,
	QueueSendError,
	RepoScanQueueProducer,
	VcsBackfillQueueProducer,
	VcsCiQueueProducer,
	VcsSyncQueueProducer,
	type QueueProducer,
} from "@maple/backend-platform/bindings"

export class LocalQueueError extends Schema.TaggedError<LocalQueueError>()(
	"@maple/api/runtime/LocalQueueError",
	{
		operation: Schema.String,
		lane: Schema.String,
		message: Schema.String,
		cause: Schema.Defect(),
	},
) {}

export interface LocalQueueMessage {
	readonly id: string
	readonly body: Schema.Json
	readonly attempts: number
}

export interface LocalQueueLanesApi {
	readonly enqueue: (
		name: string,
		body: Schema.Json,
		delaySeconds?: number,
	) => Effect.Effect<void, LocalQueueError>
	readonly enqueueBatch: (
		name: string,
		messages: ReadonlyArray<{ readonly body: Schema.Json; readonly delaySeconds?: number }>,
	) => Effect.Effect<void, LocalQueueError>
	readonly requeue: (
		name: string,
		message: LocalQueueMessage,
		delaySeconds: number,
	) => Effect.Effect<void, LocalQueueError>
	readonly take: (name: string) => Effect.Effect<LocalQueueMessage, LocalQueueError>
	readonly ack: (name: string, message: LocalQueueMessage) => Effect.Effect<void, LocalQueueError>
}

/** Durable in-process queue lanes behind the production `QueueProducer` ports. */
export class LocalQueueLanes extends Context.Service<LocalQueueLanes, LocalQueueLanesApi>()(
	"@maple/api/runtime/LocalQueueLanes",
) {}

const QUEUE_TABLE = "maple_local_queue_messages"
const POLL_INTERVAL = Duration.millis(250)
const STORE_RETRY = Schedule.spaced(Duration.seconds(1))
const JsonString = Schema.fromJsonString(Schema.Json)
const encodeJson = Schema.encodeEffect(JsonString)
const decodeJson = Schema.decodeUnknownEffect(JsonString)
const encodeUnknownJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

interface StoredMessageRow {
	readonly id: string
	readonly body: string
	readonly attempts: number
}

const prepareFailure = (cause: unknown) =>
	new LocalQueueError({
		operation: "initialize",
		lane: "*",
		message: "local queue store initialization failed",
		cause,
	})

/** Create the durable queue store and release leases left by an interrupted process.
 * The composition root calls this once at boot; constructing a consumer layer again must
 * not release leases owned by active workers. */
export const prepareLocalQueueStore = (pglite: PGlite) =>
	Effect.tryPromise({
		try: () =>
			pglite.exec(`
CREATE TABLE IF NOT EXISTS ${QUEUE_TABLE} (
	lane text NOT NULL,
	id text NOT NULL,
	body text NOT NULL,
	attempts integer NOT NULL,
	available_at timestamptz NOT NULL,
	leased_at timestamptz,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (lane, id)
);
CREATE INDEX IF NOT EXISTS maple_local_queue_messages_available
	ON ${QUEUE_TABLE} (lane, available_at, created_at)
	WHERE leased_at IS NULL;
UPDATE ${QUEUE_TABLE}
SET leased_at = NULL, attempts = attempts + 1
WHERE leased_at IS NOT NULL;
`),
		catch: prepareFailure,
	}).pipe(Effect.asVoid)

/** PGlite-backed at-least-once lanes. A row is leased while in flight and deleted only
 * after successful processing; `prepareLocalQueueStore` re-leases interrupted work at boot. */
export const makeLocalQueueLanesLive = (pglite: PGlite) =>
	Layer.effect(
		LocalQueueLanes,
		Effect.gen(function* () {
			const failure = (operation: string, lane: string) => (cause: unknown) =>
				new LocalQueueError({
					operation,
					lane,
					message: `local queue ${operation} failed for lane ${lane}`,
					cause,
				})
			const query = <T>(
				operation: string,
				lane: string,
				sql: string,
				params?: ReadonlyArray<unknown>,
			) =>
				Effect.tryPromise({
					try: async () => (await pglite.query<T>(sql, params as Array<unknown> | undefined)).rows,
					catch: failure(operation, lane),
				})
			const notifiers = new Map<string, Queue.Queue<void>>()
			const notifier = (name: string) =>
				Effect.gen(function* () {
					const existing = notifiers.get(name)
					if (existing !== undefined) return existing
					const created = yield* Queue.unbounded<void>()
					notifiers.set(name, created)
					return created
				})
			const notify = (name: string) =>
				Effect.flatMap(notifier(name), (queue) => Queue.offer(queue, undefined)).pipe(Effect.asVoid)

			const insertRows = (
				name: string,
				rows: ReadonlyArray<LocalQueueMessage & { readonly delaySeconds: number }>,
			) =>
				Effect.gen(function* () {
					const payload = yield* encodeJson(
						Arr.map(rows, (row) => ({
							id: row.id,
							body: row.body,
							attempts: row.attempts,
							delay: row.delaySeconds,
						})),
					).pipe(Effect.mapError(failure("serialize", name)))
					yield* query(
						"write",
						name,
						`INSERT INTO ${QUEUE_TABLE} (lane, id, body, attempts, available_at)
						 SELECT
						  $1,
						  value->>'id',
						  (value->'body')::text,
						  (value->>'attempts')::integer,
						  now() + (greatest(0, (value->>'delay')::double precision) * interval '1 second')
						 FROM jsonb_array_elements($2::jsonb) AS value
						 ON CONFLICT (lane, id) DO UPDATE SET
						  body = EXCLUDED.body,
						  attempts = EXCLUDED.attempts,
						  available_at = EXCLUDED.available_at,
						  leased_at = NULL`,
						[name, payload],
					)
					yield* notify(name)
				})

			const claim = (name: string) =>
				Effect.gen(function* () {
					const rows = yield* query<StoredMessageRow>(
						"claim",
						name,
						`UPDATE ${QUEUE_TABLE} SET leased_at = now()
						 WHERE lane = $1 AND id = (
						  SELECT id FROM ${QUEUE_TABLE}
						  WHERE lane = $1 AND leased_at IS NULL AND available_at <= now()
						  ORDER BY available_at, created_at, id
						  LIMIT 1
						  FOR UPDATE SKIP LOCKED
						 )
						 RETURNING id, body, attempts`,
						[name],
					)
					const row = rows[0]
					if (row === undefined) return undefined
					return {
						id: row.id,
						body: yield* decodeJson(row.body).pipe(Effect.mapError(failure("parse", name))),
						attempts: row.attempts,
					} satisfies LocalQueueMessage
				})

			const enqueueBatch = (
				name: string,
				messages: ReadonlyArray<{ readonly body: Schema.Json; readonly delaySeconds?: number }>,
			) =>
				messages.length === 0
					? Effect.void
					: insertRows(
							name,
							Arr.map(messages, (message) => ({
								id: randomUUID(),
								body: message.body,
								attempts: 1,
								delaySeconds: message.delaySeconds ?? 0,
							})),
						)
			const enqueue = (name: string, body: Schema.Json, delaySeconds = 0) =>
				enqueueBatch(name, [{ body, delaySeconds }])
			const requeue = (name: string, message: LocalQueueMessage, delaySeconds: number) =>
				insertRows(name, [
					{
						...message,
						attempts: Num.increment(message.attempts),
						delaySeconds,
					},
				])
			const take = (name: string): Effect.Effect<LocalQueueMessage, LocalQueueError> =>
				Effect.gen(function* () {
					const wakeups = yield* notifier(name)
					const poll: Effect.Effect<LocalQueueMessage, LocalQueueError> = Effect.suspend(() =>
						claim(name).pipe(
							Effect.filterOrElse(Predicate.isNotUndefined, () =>
								Effect.race(Queue.take(wakeups), Effect.sleep(POLL_INTERVAL)).pipe(
									Effect.andThen(poll),
								),
							),
						),
					)
					return yield* poll
				})
			const ack = (name: string, message: LocalQueueMessage) =>
				query("ack", name, `DELETE FROM ${QUEUE_TABLE} WHERE lane = $1 AND id = $2`, [
					name,
					message.id,
				]).pipe(Effect.asVoid)
			return { enqueue, enqueueBatch, requeue, take, ack }
		}),
	)

const makeProducer = (laneName: string): Effect.Effect<QueueProducer, never, LocalQueueLanes> =>
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		const enqueueOne = (message: { readonly body: unknown; readonly delaySeconds?: number }) =>
			encodeUnknownJson(message.body).pipe(
				Effect.flatMap(decodeJson),
				Effect.map((body) => ({
					body,
					...Option.match(Option.fromUndefinedOr(message.delaySeconds), {
						onNone: () => undefined,
						onSome: (delaySeconds) => ({ delaySeconds }),
					}),
				})),
			)
		return {
			sendBatch: (messages) =>
				Effect.forEach(messages, enqueueOne).pipe(
					Effect.flatMap((entries) => lanes.enqueueBatch(laneName, entries)),
					Effect.mapError((error) => new QueueSendError({ message: error.message, cause: error })),
				),
		}
	})

/** Local producer bindings for every queue port the embedded composition can write to.
 * The composition provides one shared `LocalQueueLanes` layer to producers and consumers. */
export const LocalQueueProducersLive = Layer.mergeAll(
	Layer.effect(VcsSyncQueueProducer, makeProducer("vcs-sync")),
	Layer.effect(VcsBackfillQueueProducer, makeProducer("vcs-backfill")),
	Layer.effect(VcsCiQueueProducer, makeProducer("vcs-ci")),
	Layer.effect(RepoScanQueueProducer, makeProducer("repo-scan")),
	Layer.effect(PlanetScaleWebhookQueueProducer, makeProducer("planetscale-webhooks")),
)

const retryStoreOperation = <A>(
	operation: string,
	laneName: string,
	effect: Effect.Effect<A, LocalQueueError>,
) =>
	effect.pipe(
		Effect.tapError((error) =>
			Effect.logWarning("local queue store operation failed; retrying").pipe(
				Effect.annotateLogs({ operation, lane: laneName, error: error.message }),
			),
		),
		Effect.retry(STORE_RETRY),
	)

export const retryLocalMessage = (
	laneName: string,
	message: LocalQueueMessage,
	delaySeconds: number,
	maxRetries: number,
) =>
	Effect.gen(function* () {
		if (message.attempts > maxRetries) return false
		const lanes = yield* LocalQueueLanes
		yield* retryStoreOperation("requeue", laneName, lanes.requeue(laneName, message, delaySeconds))
		return true
	})

export const ackLocalMessage = (laneName: string, message: LocalQueueMessage) =>
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		yield* retryStoreOperation("ack", laneName, lanes.ack(laneName, message))
	})

export const takeLocalMessage = (laneName: string) =>
	Effect.gen(function* () {
		const lanes = yield* LocalQueueLanes
		return yield* retryStoreOperation("take", laneName, lanes.take(laneName))
	})

const LOCAL_QUEUE_RETRY_DELAYS = [0, 1, 2, 4, 8, 16, 32, 60] as const

export const localQueueRetryDelaySeconds = (attempts: number) => LOCAL_QUEUE_RETRY_DELAYS[attempts] ?? 60
