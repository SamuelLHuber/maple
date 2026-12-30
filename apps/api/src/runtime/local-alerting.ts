import {
	AlertDeliveryAuthError,
	IntegrationsNotConnectedError,
	IntegrationsValidationError,
	LinearFeatureSwitches,
} from "@maple/domain/http"
import { Effect, Layer } from "effect"
import { HttpClient } from "effect/http"
import { Env } from "@maple/backend-platform/Env"
import { EmailService } from "@maple/backend-platform/EmailService"
import type { OrgProductServiceApi } from "@maple/backend-core/org/OrgProductService"
import { MAPLE_PRODUCT_ID } from "@maple/domain/product"
import {
	LinearOAuthService,
	type LinearOAuthServiceApi,
} from "@maple/backend-integrations/oauth/LinearOAuthService"
import {
	AlertDestinationDelivery,
	alertDestinationKeyringFromEnv,
	makeAlertDestinationDelivery,
} from "@maple/backend-notifications/AlertDestinationDelivery"
import { AlertRuntime } from "@maple/backend-notifications/AlertRuntime"
import { LinearIssueTracker } from "@maple/backend-notifications/LinearIssueTracker"
import {
	MobilePushService,
	type MobilePushServiceApi,
} from "@maple/backend-notifications/push/MobilePushService"
import type { LinearDeliveryPort } from "@maple/backend-notifications/delivery/Transport"

const linearNotConnected = new IntegrationsNotConnectedError({
	message: "Linear is not connected in local mode",
})

const linearFeatures = new LinearFeatureSwitches({
	openIssuesEnabled: true,
	updateCommentsEnabled: true,
	reopenIssuesEnabled: true,
	resolveCommentsEnabled: true,
})

/** Local mode keeps the integration surface honest: Linear reads as disconnected rather than calling a cloud provider. */
export const LocalLinearOAuthServiceLive = Layer.succeed(LinearOAuthService, {
	startConnect: () =>
		Effect.fail(
			new IntegrationsValidationError({
				message: "Linear connection requires the hosted integration service",
			}),
		),
	completeConnect: () =>
		Effect.fail(
			new IntegrationsValidationError({
				message: "Linear connection requires the hosted integration service",
			}),
		),
	getStatus: () => Effect.succeed({ connected: false }),
	getFeatures: () => Effect.succeed(linearFeatures),
	setFeatures: () => Effect.succeed(linearFeatures),
	withAccessToken: () => Effect.fail(linearNotConnected),
	listTeams: () => Effect.fail(linearNotConnected),
	getTeam: () => Effect.fail(linearNotConnected),
	disconnect: () => Effect.succeed({ disconnected: false, grantRevoked: false }),
} satisfies LinearOAuthServiceApi)

const linearDeliveryFailure = new AlertDeliveryAuthError({
	message: "Linear is not connected in local mode",
	destinationType: "linear",
})

const localLinearDelivery: LinearDeliveryPort = {
	request: () => Effect.fail(linearDeliveryFailure),
	findThread: () => Effect.succeed(null),
	saveThread: () => Effect.void,
	features: () => Effect.succeed(linearFeatures),
}

export const LocalLinearIssueTrackerLive = Layer.succeed(LinearIssueTracker, localLinearDelivery)

const noPush = { sent: 0, failed: 0, unregistered: 0, skipped: 0 }

/** Phones are a cloud delivery adapter; local mode records no devices and sends nothing. */
export const LocalMobilePushServiceLive = Layer.succeed(MobilePushService, {
	notifyIncident: () => Effect.succeed(noPush),
	notifyIncidentDigest: () => Effect.succeed(noPush),
	pageMember: () => Effect.succeed({ ...noPush, configured: false }),
	testPage: () => Effect.succeed({ ...noPush, configured: false }),
	refreshWidgets: () => Effect.succeed(noPush),
} satisfies MobilePushServiceApi)

const localOrgProduct = (appBaseUrl: string): OrgProductServiceApi => ({
	links: () =>
		Effect.succeed({
			productId: MAPLE_PRODUCT_ID,
			name: "Maple",
			baseUrl: appBaseUrl,
			fromName: undefined as string | undefined,
			emailMarkUrl: undefined as string | undefined,
		}),
	deliveryLinks: (_orgId) =>
		Effect.succeed({
			productId: MAPLE_PRODUCT_ID,
			name: "Maple",
			baseUrl: appBaseUrl,
			fromName: undefined as string | undefined,
			emailMarkUrl: undefined as string | undefined,
			rebase: (url: string) => url,
		}),
})

const postChatUnavailable = () =>
	Effect.fail(
		new AlertDeliveryAuthError({
			message: "Chat delivery requires a hosted workspace connector",
			destinationType: "chat",
		}),
	)

/** Real destination delivery composition with local/no-op providers behind it. */
export const LocalAlertDestinationDeliveryLive = Layer.effect(
	AlertDestinationDelivery,
	Effect.gen(function* () {
		const env = yield* Env
		const runtime = yield* AlertRuntime
		const httpClient = yield* HttpClient.HttpClient
		const email = yield* EmailService
		const keyring = yield* alertDestinationKeyringFromEnv(env)
		return makeAlertDestinationDelivery({
			keyring,
			appBaseUrl: env.MAPLE_APP_BASE_URL,
			runtime,
			httpClient,
			email,
			postChatAlert: postChatUnavailable,
			linear: localLinearDelivery,
			orgProduct: localOrgProduct(env.MAPLE_APP_BASE_URL),
		})
	}),
)
