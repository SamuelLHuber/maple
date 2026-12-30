/**
 * The transport and bearer for calling maple-ai's internal endpoints over the `AI_WORKER` service
 * binding, plus the best-effort call shape every such caller shares: a second opinion that never
 * fails the caller and never makes it wait past its own deadline.
 */
import { internalServiceBearer } from "@maple/domain/http"
import {
	Array as Arr,
	Cause,
	type Duration,
	Effect,
	Number as Num,
	Option,
	pipe,
	Record as Rec,
	Redacted,
	Result,
	Schedule,
	String as Str,
} from "effect"
import { HttpBody, HttpClient, HttpClientResponse, HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpClientError, TransportError } from "effect/http/HttpClientError"
import { HttpServerError, InternalError } from "effect/http/HttpServerError"
import { AiWorkerFetcher } from "./bindings"
import { summarizeCause } from "./describe-cause"
import { Env } from "./Env"

class HandlerNotReady {
	readonly _tag = "HandlerNotReady"
	constructor(readonly cause: unknown) {}
}

class FetcherFailure {
	readonly _tag = "FetcherFailure"
	constructor(readonly cause: unknown) {}
}

/** A freshly deployed service binding can briefly route to a version without a fetch handler. */
const isHandlerNotReady = (error: unknown): boolean => {
	const message =
		error instanceof Error
			? error.message
			: typeof error === "string"
				? error
				: typeof (error as { message?: unknown } | null)?.message === "string"
					? (error as { message: string }).message
					: ""
	return Str.includes("does not export a fetch")(message)
}

const sameHeaders = (web: Headers, effectHeaders: Readonly<Record<string, string>>): boolean => {
	const keys = Rec.keys(effectHeaders)
	let webCount = 0
	for (const _ of web.keys()) {
		webCount = Num.increment(webCount)
		if (webCount > keys.length) return false
	}
	return webCount === keys.length && Arr.every(keys, (key) => web.get(key) === effectHeaders[key])
}

/**
 * Service-binding transport without depending on Alchemy's deployment framework at runtime.
 * This is the HTTP portion of `@alchemy.run/cloudflare/Fetcher`: forwarding an unmodified
 * platform request stays on the original native object, streamed bodies are not cloned,
 * WebSocket upgrades keep their raw response body, and a freshly deployed binding's
 * handler-not-ready window is retried with a cloned request.
 */
const serviceBindingHttpClient = (fetcher: Fetcher): HttpClient.HttpClient => {
	const send = (request: Request) =>
		Effect.tryPromise({
			try: (signal) => fetcher.fetch(request, { signal }),
			catch: (cause) =>
				isHandlerNotReady(cause) ? new HandlerNotReady(cause) : new FetcherFailure(cause),
		})
	const fetchNative = (request: Request) =>
		Effect.suspend(() => send(request.clone() as Request)).pipe(
			Effect.retry({
				while: (error) => error instanceof HandlerNotReady,
				schedule: Schedule.exponential("100 millis"),
				times: 8,
			}),
		)

	const serverFetch = (request: HttpServerRequest.HttpServerRequest, streamedBody: boolean) =>
		pipe(
			HttpServerRequest.toWeb(request),
			Effect.map((webRequest) =>
				sameHeaders(webRequest.headers, request.headers)
					? webRequest
					: new Request(webRequest, { headers: request.headers as Record<string, string> }),
			),
			Effect.flatMap((webRequest) =>
				// A streamed body is sent once: cloning it tees the stream and buffers
				// the retry copy in memory, while a consumed stream cannot be replayed.
				(streamedBody ? send : fetchNative)(webRequest),
			),
			Effect.catchTag(["HandlerNotReady", "FetcherFailure"], (error) =>
				Effect.fail(
					new HttpServerError({
						reason: new InternalError({
							request,
							cause: error.cause,
							description: "Cloudflare service-binding request failed",
						}),
					}),
				),
			),
			Effect.map((response) =>
				(response as { readonly status?: number }).status === 101
					? HttpServerResponse.setBody(
							HttpServerResponse.empty({ status: 101 }),
							HttpBody.raw(response),
						)
					: HttpServerResponse.fromWeb(response),
			),
		)

	return HttpClient.make((request) =>
		Effect.suspend(() =>
			serverFetch(HttpServerRequest.fromClientRequest(request), request.body._tag === "Stream").pipe(
				Effect.map((response) =>
					HttpClientResponse.fromWeb(request, HttpServerResponse.toWeb(response)),
				),
			),
		).pipe(
			Effect.catchCause((cause) =>
				Effect.fail(
					new HttpClientError({
						reason: new TransportError({
							request,
							cause: Cause.squash(cause),
							description: "Service-binding HttpClient request failed",
						}),
					}),
				),
			),
		),
	)
}

/** The binding routes by name, not host; `Request` only insists on some origin. */
export const MAPLE_AI_BASE_URL = "https://maple-ai.internal"

export interface AiWorkerConnection {
	readonly httpClient: HttpClient.HttpClient
	/** `Authorization` header value for maple-ai's internal endpoints. */
	readonly authorization: string
}

/** The connection, or why this deployment has none (no binding, or no service token). */
export const aiWorkerConnection: Effect.Effect<
	Result.Result<AiWorkerConnection, string>,
	never,
	Env | AiWorkerFetcher
> = Effect.gen(function* () {
	const binding = yield* AiWorkerFetcher
	const env = yield* Env
	const token = Option.map(env.INTERNAL_SERVICE_TOKEN, Redacted.value)
	if (Option.isNone(binding)) return Result.fail("no AI_WORKER service binding on this deployment")
	if (Option.isNone(token)) return Result.fail("INTERNAL_SERVICE_TOKEN is not configured")
	return Result.succeed({
		httpClient: serviceBindingHttpClient(binding.value),
		authorization: internalServiceBearer(token.value),
	})
})

/** Runs a maple-ai call whose failure or slowness logs and yields `null`; interrupts still propagate. */
export const bestEffortAiCall = <A, E, R>(
	call: Effect.Effect<A, E, R>,
	options: { readonly timeout: Duration.Input; readonly failed: string; readonly timedOut: string },
): Effect.Effect<A | null, never, R> =>
	call.pipe(
		Effect.map((answer): A | null => answer),
		Effect.catchCause((cause) =>
			Cause.hasInterruptsOnly(cause)
				? Effect.interrupt
				: Effect.logWarning(options.failed).pipe(
						Effect.annotateLogs({ error: summarizeCause(cause) }),
						Effect.as(null),
					),
		),
		Effect.timeoutOrElse({
			duration: options.timeout,
			orElse: () => Effect.logWarning(options.timedOut).pipe(Effect.as(null)),
		}),
	)
