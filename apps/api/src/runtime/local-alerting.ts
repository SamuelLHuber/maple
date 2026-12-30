import { AlertDeliveryAuthError } from "@maple/domain/http"
import { Effect, Layer } from "effect"
import { HttpClient } from "effect/http"
import { Env } from "@maple/backend-platform/Env"
import { EmailService } from "@maple/backend-platform/EmailService"
import { OrgProductService } from "@maple/backend-core/org/OrgProductService"
import {
	AlertDestinationDelivery,
	alertDestinationKeyringFromEnv,
	makeAlertDestinationDelivery,
} from "@maple/backend-notifications/AlertDestinationDelivery"
import { AlertRuntime } from "@maple/backend-notifications/AlertRuntime"
import { LinearIssueTracker } from "@maple/backend-notifications/LinearIssueTracker"

const postChatUnavailable = () =>
	Effect.fail(
		new AlertDeliveryAuthError({
			message: "Chat delivery requires a hosted workspace connector",
			destinationType: "chat",
		}),
	)

/** Real destination delivery composition; only hosted chat posting has no local transport. */
export const LocalAlertDestinationDeliveryLive = Layer.effect(
	AlertDestinationDelivery,
	Effect.gen(function* () {
		const env = yield* Env
		const runtime = yield* AlertRuntime
		const httpClient = yield* HttpClient.HttpClient
		const email = yield* EmailService
		const orgProduct = yield* OrgProductService
		const linear = yield* LinearIssueTracker
		const keyring = yield* alertDestinationKeyringFromEnv(env)
		return makeAlertDestinationDelivery({
			keyring,
			appBaseUrl: env.MAPLE_APP_BASE_URL,
			runtime,
			httpClient,
			email,
			postChatAlert: postChatUnavailable,
			linear,
			orgProduct,
		})
	}),
)
