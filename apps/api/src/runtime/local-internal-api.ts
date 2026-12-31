import { githubAuditCategoryStates } from "@maple/domain/github-audit"
import {
	BillingCustomer,
	CloudflareIntegrationStatus,
	CloudflareStartConnectRequest,
	CloudflareStartConnectResponse,
	CurrentTenant,
	EndpointAccess,
	FleetConnectRequest,
	FleetDisconnectResponse,
	FleetIntegrationStatus,
	GithubIntegrationStatus,
	GithubStartConnectRequest,
	GithubStartConnectResponse,
	handlerChecks,
	InfraPresenceRequest,
	InfraSurfaceLiteral,
	InfraSurfacesResponse,
	IntegrationsConfigurationError,
	IntegrationsConnectionChangedError,
	IntegrationsForbiddenError,
	IntegrationsNotConnectedError,
	IntegrationsPersistenceError,
	IntegrationsRevokedError,
	IntegrationsUpstreamError,
	IntegrationsValidationError,
	LinearDisconnectResponse,
	LinearFeatureSettingsRequest,
	LinearIntegrationStatus,
	LinearStartConnectRequest,
	LinearStartConnectResponse,
	LinearTeamsListResponse,
	MapleInternalApi,
	OAuthCompleteRequest,
	OAuthCompleteResponse,
	RailwayConnectRequest,
	RailwayDisconnectResponse,
	RailwayIntegrationStatus,
	requires,
	SearchConsoleAvailableSitesResponse,
	SearchConsoleDisconnectResponse,
	SearchConsoleIntegrationStatus,
	SearchConsolePrimeResponse,
	SearchConsoleSaveSitesRequest,
	SearchConsoleSiteStatus,
	SearchConsoleStartConnectRequest,
	SearchConsoleStartConnectResponse,
	SupabaseConnectRequest,
	SupabaseConnectResponse,
	SupabaseIntegrationStatus,
	VercelConnectRequest,
	VercelDiscoverRequest,
	VercelDiscoverResponse,
	VercelIntegrationStatus,
} from "@maple/domain/http"
import { OPENROUTER_BYOK_FEATURE_ID, STARTUP_PLAN_ID } from "@maple/domain/billing"
import { STORAGE_FEATURE_IDS } from "@maple/domain/storage-pricing"
import { Array as Arr, Effect, Option, Schema, String as Str } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Queries } from "@maple/backend-core/queries/registry"
import { makeDashboardReads } from "@maple/backend-core/queries/dashboard-reads"
import { WarehouseQueryService } from "@maple/backend-core/warehouse/WarehouseQueryService"
import { QueryEngineService } from "@maple/backend-core/warehouse/QueryEngineService"
import { LinearOAuthService } from "@maple/backend-integrations/oauth/LinearOAuthService"
import {
	GOOGLE_CALLBACK_PATH,
	GoogleOAuthService,
} from "@maple/backend-integrations/oauth/GoogleOAuthService"
import {
	SearchConsoleService,
	type SearchConsoleStatus,
} from "@maple/backend-integrations/SearchConsoleService"
import { SearchConsoleImportService } from "@maple/backend-integrations/SearchConsoleImportService"
import { RailwayMetricsService } from "@maple/backend-integrations/RailwayMetricsService"
import { FleetConnectionService } from "@maple/backend-security/device-security/FleetConnectionService"
import { PlanetScaleConnectionService } from "@maple/backend-integrations/PlanetScaleConnectionService"
import { GcpConnectorService } from "@maple/backend-integrations/GcpConnectorService"
import { AwsConnectionService } from "@maple/backend-integrations/AwsConnectionService"
import { Env } from "@maple/backend-platform/Env"
import * as Policy from "@maple/domain/policy"
import { HttpServerRequest } from "effect/http"
import { LINEAR_CALLBACK_PATH } from "../routes/integrations-callback.http"
import {
	isTrustedCallbackOrigin,
	resolveRequestOrigin,
	startedFromDashboard,
} from "../routes/v2/integrations.http"

const LocalIntegrationsApiGroup = HttpApiGroup.make("integrations")
	.add(
		HttpApiEndpoint.post("oauthComplete", "/oauth/complete", {
			payload: OAuthCompleteRequest,
			success: OAuthCompleteResponse,
			error: IntegrationsForbiddenError,
		}).annotate(EndpointAccess, handlerChecks("integrations:manage", "devices:connect")),
	)
	.add(
		HttpApiEndpoint.post("infraSurfaces", "/infra-surfaces", {
			payload: InfraPresenceRequest,
			success: InfraSurfacesResponse,
		}).annotate(EndpointAccess, requires("telemetry:read")),
	)
	.add(
		HttpApiEndpoint.get("linearStatus", "/linear/status", {
			success: LinearIntegrationStatus,
			error: IntegrationsPersistenceError,
		}),
	)
	.add(
		HttpApiEndpoint.get("searchConsoleStatus", "/google-search-console/status", {
			success: SearchConsoleIntegrationStatus,
			error: IntegrationsPersistenceError,
		}),
	)
	.add(
		HttpApiEndpoint.get("cloudflareStatus", "/cloudflare/status", {
			success: CloudflareIntegrationStatus,
		}),
	)
	.add(
		HttpApiEndpoint.get("railwayStatus", "/railway/status", {
			success: RailwayIntegrationStatus,
			error: IntegrationsPersistenceError,
		}),
	)
	.add(
		HttpApiEndpoint.get("fleetStatus", "/fleet/status", {
			success: FleetIntegrationStatus,
			error: IntegrationsPersistenceError,
		}),
	)
	.add(
		HttpApiEndpoint.get("supabaseStatus", "/supabase/status", {
			success: SupabaseIntegrationStatus,
		}),
	)
	.add(
		HttpApiEndpoint.get("vercelStatus", "/vercel/status", {
			success: VercelIntegrationStatus,
		}),
	)
	.add(
		HttpApiEndpoint.get("githubStatus", "/github/status", {
			success: GithubIntegrationStatus,
		}),
	)
	.add(
		HttpApiEndpoint.post("linearStart", "/linear/start", {
			payload: LinearStartConnectRequest,
			success: LinearStartConnectResponse,
			error: [
				IntegrationsForbiddenError,
				IntegrationsValidationError,
				IntegrationsUpstreamError,
				IntegrationsPersistenceError,
			],
		}),
	)
	.add(
		HttpApiEndpoint.get("linearTeams", "/linear/teams", {
			success: LinearTeamsListResponse,
			error: [
				IntegrationsForbiddenError,
				IntegrationsValidationError,
				IntegrationsNotConnectedError,
				IntegrationsRevokedError,
				IntegrationsUpstreamError,
				IntegrationsPersistenceError,
			],
		}).annotate(EndpointAccess, handlerChecks("alerts:manage", "integrations:manage")),
	)
	.add(
		HttpApiEndpoint.patch("linearFeatures", "/linear/features", {
			payload: LinearFeatureSettingsRequest,
			success: LinearIntegrationStatus,
			error: [IntegrationsForbiddenError, IntegrationsNotConnectedError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.delete("linearDisconnect", "/linear", {
			success: LinearDisconnectResponse,
			error: [IntegrationsForbiddenError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.post("searchConsoleStart", "/google-search-console/start", {
			payload: SearchConsoleStartConnectRequest,
			success: SearchConsoleStartConnectResponse,
			error: [IntegrationsForbiddenError, IntegrationsConfigurationError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.get("searchConsoleSites", "/google-search-console/sites", {
			success: SearchConsoleAvailableSitesResponse,
			error: [
				IntegrationsForbiddenError,
				IntegrationsNotConnectedError,
				IntegrationsRevokedError,
				IntegrationsValidationError,
				IntegrationsConfigurationError,
				IntegrationsUpstreamError,
				IntegrationsPersistenceError,
			],
		}).annotate(EndpointAccess, handlerChecks("integrations:manage")),
	)
	.add(
		HttpApiEndpoint.put("searchConsoleSaveSites", "/google-search-console/sites", {
			payload: SearchConsoleSaveSitesRequest,
			success: SearchConsoleIntegrationStatus,
			error: [
				IntegrationsForbiddenError,
				IntegrationsNotConnectedError,
				IntegrationsConnectionChangedError,
				IntegrationsRevokedError,
				IntegrationsValidationError,
				IntegrationsConfigurationError,
				IntegrationsUpstreamError,
				IntegrationsPersistenceError,
			],
		}),
	)
	.add(
		HttpApiEndpoint.delete("searchConsoleDisconnect", "/google-search-console", {
			success: SearchConsoleDisconnectResponse,
			error: [IntegrationsForbiddenError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.post("searchConsolePrime", "/google-search-console/prime", {
			success: SearchConsolePrimeResponse,
			error: [IntegrationsForbiddenError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.post("cloudflareStart", "/cloudflare/start", {
			payload: CloudflareStartConnectRequest,
			success: CloudflareStartConnectResponse,
			error: [IntegrationsValidationError],
		}),
	)
	.add(
		HttpApiEndpoint.put("railwayConnect", "/railway", {
			payload: RailwayConnectRequest,
			success: RailwayIntegrationStatus,
			error: [
				IntegrationsForbiddenError,
				IntegrationsValidationError,
				IntegrationsUpstreamError,
				IntegrationsPersistenceError,
			],
		}),
	)
	.add(
		HttpApiEndpoint.post("railwaySync", "/railway/sync", {
			success: RailwayIntegrationStatus,
			error: [IntegrationsForbiddenError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.delete("railwayDisconnect", "/railway", {
			success: RailwayDisconnectResponse,
			error: [IntegrationsForbiddenError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.put("fleetConnect", "/fleet", {
			payload: FleetConnectRequest,
			success: FleetIntegrationStatus,
			error: [IntegrationsForbiddenError, IntegrationsValidationError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.delete("fleetDisconnect", "/fleet", {
			success: FleetDisconnectResponse,
			error: [IntegrationsForbiddenError, IntegrationsPersistenceError],
		}),
	)
	.add(
		HttpApiEndpoint.post("supabaseConnect", "/supabase/connect", {
			payload: SupabaseConnectRequest,
			success: SupabaseConnectResponse,
			error: [IntegrationsConfigurationError],
		}),
	)
	.add(
		HttpApiEndpoint.post("vercelDiscover", "/vercel/discover", {
			payload: VercelDiscoverRequest,
			success: VercelDiscoverResponse,
			error: [IntegrationsValidationError],
		}),
	)
	.add(
		HttpApiEndpoint.put("vercelConnect", "/vercel", {
			payload: VercelConnectRequest,
			success: VercelIntegrationStatus,
			error: [IntegrationsValidationError],
		}),
	)
	.add(
		HttpApiEndpoint.post("githubStart", "/github/start", {
			payload: GithubStartConnectRequest,
			success: GithubStartConnectResponse,
			error: [IntegrationsValidationError],
		}),
	)
	.prefix("/internal/integrations")
	.middleware(CurrentTenant.SessionAuthorization)
	.annotate(EndpointAccess, handlerChecks("integrations:manage"))

const LOCAL_UNLIMITED_BALANCE = {
	unlimited: true,
	granted: null,
	usage: 0,
	remaining: null,
	nextResetAt: null,
}

const localBillingCustomer = new BillingCustomer({
	id: "local",
	subscriptions: [
		{
			planId: STARTUP_PLAN_ID,
			status: "active",
		},
	],
	trialsUsed: [],
	balances: {
		logs: LOCAL_UNLIMITED_BALANCE,
		traces: LOCAL_UNLIMITED_BALANCE,
		metrics: LOCAL_UNLIMITED_BALANCE,
		profiles: LOCAL_UNLIMITED_BALANCE,
		browser_sessions: LOCAL_UNLIMITED_BALANCE,
		product_events: LOCAL_UNLIMITED_BALANCE,
		ai_credits: LOCAL_UNLIMITED_BALANCE,
		uptime_monitors: LOCAL_UNLIMITED_BALANCE,
		[STORAGE_FEATURE_IDS.traces]: LOCAL_UNLIMITED_BALANCE,
		[STORAGE_FEATURE_IDS.logs]: LOCAL_UNLIMITED_BALANCE,
		[STORAGE_FEATURE_IDS.metrics]: LOCAL_UNLIMITED_BALANCE,
		[STORAGE_FEATURE_IDS.profiles]: LOCAL_UNLIMITED_BALANCE,
	},
	flags: {
		[OPENROUTER_BYOK_FEATURE_ID]: {},
	},
	billingControls: null,
})

/** Self-hosted mode has no Autumn deployment, but the shell still reads one unlimited customer. */
const LocalBillingApiGroup = HttpApiGroup.make("billing")
	.add(
		HttpApiEndpoint.get("getCustomer", "/customer", {
			success: BillingCustomer,
		}).annotate(EndpointAccess, "personal"),
	)
	.prefix("/internal/billing")
	.middleware(CurrentTenant.SessionAuthorization)

export const QueryApi = HttpApi.make("MapleInternalApi")
	.add(MapleInternalApi.groups.queryEngine)
	.add(MapleInternalApi.groups.savedViews)
	.add(MapleInternalApi.groups.roles)
	.add(MapleInternalApi.groups.usersInternal)
	.add(MapleInternalApi.groups.sessionReplaysInternal)
	.add(MapleInternalApi.groups.aiTriage)
	.add(MapleInternalApi.groups.openRouterKey)
	.add(LocalBillingApiGroup)
	.add(LocalIntegrationsApiGroup)

const integrationUnavailable = (provider: string) =>
	new IntegrationsValidationError({
		message: `${provider} connections are external-provider backed and are not available in this self-contained local build`,
	})
const integrationUnconfigured = (provider: string) =>
	new IntegrationsConfigurationError({
		message: `${provider} OAuth is not configured in this self-contained local build`,
	})

export const HttpLocalIntegrationsLive = HttpApiBuilder.group(QueryApi, "integrations", (handlers) =>
	Effect.gen(function* () {
		const warehouse = yield* WarehouseQueryService
		const queryEngine = yield* QueryEngineService
		const linear = yield* LinearOAuthService
		const google = yield* GoogleOAuthService
		const searchConsole = yield* SearchConsoleService
		const searchConsoleImport = yield* SearchConsoleImportService
		const railway = yield* RailwayMetricsService
		const fleet = yield* FleetConnectionService
		const planetscale = yield* PlanetScaleConnectionService
		const gcp = yield* GcpConnectorService
		const aws = yield* AwsConnectionService
		const env = yield* Env
		const { runQuery } = makeDashboardReads({ warehouse, queryEngine })
		const linearStatus = Effect.fn("HttpLocalIntegrations.linearStatus")(function* () {
			const tenant = yield* CurrentTenant.Context
			const status = yield* linear.getStatus(tenant.orgId)
			return status.connected
				? new LinearIntegrationStatus({
						connected: true,
						workspaceName: status.workspaceName,
						connectedByUserId: status.connectedByUserId,
						revoked: status.revoked,
						features: status.features,
					})
				: new LinearIntegrationStatus({
						connected: false,
						workspaceName: null,
						connectedByUserId: null,
						revoked: false,
						features: yield* linear.getFeatures(tenant.orgId),
					})
		})
		const requireIntegrationManager = (permissions: Policy.Grants) =>
			Policy.check(
				permissions,
				"integrations:manage",
				(denial) => new IntegrationsForbiddenError({ message: denial.message }),
			)
		const toSearchConsoleStatus = (status: SearchConsoleStatus) =>
			new SearchConsoleIntegrationStatus({
				configured: status.configured,
				connected: status.connection !== null,
				accountEmail: status.connection?.accountEmail ?? null,
				connectedByUserId: status.connection?.connectedByUserId ?? null,
				revoked: status.connection?.revoked ?? false,
				sites: Arr.map(
					status.sites,
					(site) =>
						new SearchConsoleSiteStatus({
							id: site.id,
							siteUrl: site.siteUrl,
							permissionLevel: site.permissionLevel,
							enabled: site.enabled,
							watermarkDate: site.watermarkDate,
							backfillDate: site.backfillDate,
							lastSyncedAt: site.lastSyncedAt,
							lastError: site.lastError,
						}),
				),
			})
		const trustedCallbackUrl = (path: string) =>
			Effect.gen(function* () {
				const request = yield* HttpServerRequest.HttpServerRequest
				const origin = resolveRequestOrigin(request)
				if (!isTrustedCallbackOrigin(origin, env)) {
					return yield* new IntegrationsForbiddenError({
						message: "Integrations cannot be connected from this host",
					})
				}
				return `${Str.replace(/\/+$/, "")(origin)}${path}`
			})
		const oauthResponse = (status: "success" | "error", message: string) =>
			new OAuthCompleteResponse({ status, message, chat: null })
		return handlers
			.handle("infraSurfaces", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					const surfaces = yield* runQuery(Queries.infraPresence, tenant, payload).pipe(
						Effect.map((rows) =>
							Arr.flatMap(rows, (row) =>
								Schema.is(InfraSurfaceLiteral)(row.surface) ? [row.surface] : [],
							),
						),
						Effect.orElseSucceed(() => null),
					)
					return new InfraSurfacesResponse({
						surfaces,
						integrations: {
							cloudflare: false,
							railway: yield* railway.getStatus(tenant.orgId).pipe(
								Effect.map((status) => status.connected),
								Effect.orElseSucceed(() => false),
							),
							vercel: false,
							planetscale: yield* planetscale.getStatus(tenant.orgId).pipe(
								Effect.map((status) => status.connected),
								Effect.orElseSucceed(() => false),
							),
							gcp: yield* gcp.status(tenant.orgId).pipe(
								Effect.map((status) =>
									Arr.some(status.connectors, (connector) => connector.metricsEnabled),
								),
								Effect.orElseSucceed(() => false),
							),
							supabase: false,
							aws: yield* aws.status(tenant.orgId).pipe(
								Effect.map((status) => status.connections.length > 0),
								Effect.orElseSucceed(() => false),
							),
						},
					})
				}),
			)
			.handle("oauthComplete", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					if (payload.flow !== "linear" && payload.flow !== "google") {
						return oauthResponse(
							"error",
							`${payload.flow} connection completion is not enabled in this local build yet`,
						)
					}
					yield* Policy.check(
						tenant.permissions,
						"integrations:manage",
						(denial) => new IntegrationsForbiddenError({ message: denial.message }),
					)
					const params = new URLSearchParams(payload.query)
					const providerError = params.get("error")
					if (providerError !== null) {
						return oauthResponse(
							"error",
							params.get("error_description") ||
								providerError ||
								`${payload.flow} returned an error`,
						)
					}
					const code = params.get("code")
					const state = params.get("state")
					if (code === null || state === null || code === "" || state === "") {
						return oauthResponse("error", "Missing code or state in callback")
					}
					const initiator = { orgId: tenant.orgId, userId: tenant.userId }
					const completion =
						payload.flow === "linear"
							? linear
									.completeConnect(code, state, initiator)
									.pipe(
										Effect.as(
											oauthResponse(
												"success",
												"You can close this window and return to Maple.",
											),
										),
									)
							: google
									.completeConnect(code, state, initiator)
									.pipe(
										Effect.as(
											oauthResponse(
												"success",
												"Authorization complete. Choose which Search Console properties to import back in Maple.",
											),
										),
									)
					const label = payload.flow === "linear" ? "Linear" : "Google Search Console"
					return yield* completion.pipe(
						Effect.catch((error) =>
							Effect.succeed(
								oauthResponse(
									"error",
									error._tag === "@maple/http/errors/IntegrationsValidationError" ||
										error._tag === "@maple/http/errors/IntegrationsUpstreamError" ||
										error._tag === "@maple/http/errors/IntegrationsConfigurationError"
										? error.message
										: `Failed to complete the ${label} connection`,
								),
							),
						),
					)
				}),
			)
			.handle("linearStatus", () => linearStatus())
			.handle("searchConsoleStatus", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					return toSearchConsoleStatus(yield* searchConsole.getStatus(tenant.orgId))
				}),
			)
			.handle("cloudflareStatus", () =>
				Effect.succeed(
					new CloudflareIntegrationStatus({
						connected: false,
						accountId: null,
						accountName: null,
						connectedByUserId: null,
						scope: null,
						analyticsCapable: false,
						zones: [],
						workers: null,
					}),
				),
			)
			.handle("railwayStatus", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					return yield* railway.getStatus(tenant.orgId)
				}),
			)
			.handle("fleetStatus", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					return yield* fleet.getStatus(tenant.orgId)
				}),
			)
			.handle("supabaseStatus", () =>
				Effect.succeed(
					new SupabaseIntegrationStatus({
						configured: false,
						connected: false,
						organization: null,
						connectedByUserId: null,
						connectedAt: null,
						revoked: false,
						lastDiscoveryAt: null,
						lastDiscoveryError: null,
						projects: [],
					}),
				),
			)
			.handle("vercelStatus", () =>
				Effect.succeed(
					new VercelIntegrationStatus({
						connected: false,
						team: null,
						projectScope: "all",
						projectIds: [],
						samplingRate: 1,
						logsEnabled: false,
						tracesEnabled: false,
						aiGatewayEnabled: false,
						speedInsightsEnabled: false,
						webAnalyticsEnabled: false,
						auditLogEnabled: false,
						drains: {
							logs: null,
							traces: null,
							aiGateway: null,
							speedInsights: null,
							webAnalytics: null,
							auditLog: null,
						},
						projects: [],
						authFailed: false,
						connectedAt: null,
						lastSuccessAt: null,
						lastError: null,
					}),
				),
			)
			.handle("linearStart", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* Policy.check(
						tenant.permissions,
						"integrations:manage",
						(denial) => new IntegrationsForbiddenError({ message: denial.message }),
					)
					const callbackUrl = yield* trustedCallbackUrl(LINEAR_CALLBACK_PATH)
					const result = yield* startedFromDashboard(env)(
						linear.startConnect(tenant.orgId, tenant.userId, {
							callbackUrl,
							...Option.match(Option.fromUndefinedOr(payload.returnTo), {
								onNone: () => undefined,
								onSome: (returnTo) => ({ returnTo }),
							}),
						}),
					)
					return new LinearStartConnectResponse(result)
				}),
			)
			.handle("linearTeams", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					if (!Policy.can(tenant.permissions, "alerts:manage")) {
						yield* Policy.check(
							tenant.permissions,
							"integrations:manage",
							(denial) => new IntegrationsForbiddenError({ message: denial.message }),
						)
					}
					return new LinearTeamsListResponse({ teams: yield* linear.listTeams(tenant.orgId) })
				}),
			)
			.handle("linearFeatures", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* Policy.check(
						tenant.permissions,
						"integrations:manage",
						(denial) => new IntegrationsForbiddenError({ message: denial.message }),
					)
					const current = yield* linear.getStatus(tenant.orgId)
					if (!current.connected) {
						return yield* new IntegrationsNotConnectedError({
							message: "Linear is not connected",
						})
					}
					yield* linear.setFeatures(tenant.orgId, tenant.userId, payload)
					return yield* linearStatus()
				}),
			)
			.handle("linearDisconnect", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* Policy.check(
						tenant.permissions,
						"integrations:manage",
						(denial) => new IntegrationsForbiddenError({ message: denial.message }),
					)
					const disconnected = yield* linear.disconnect(tenant.orgId)
					return new LinearDisconnectResponse(disconnected)
				}),
			)
			.handle("searchConsoleStart", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					const callbackUrl = yield* trustedCallbackUrl(GOOGLE_CALLBACK_PATH)
					const result = yield* startedFromDashboard(env)(
						google.startConnect(tenant.orgId, tenant.userId, {
							callbackUrl,
							...Option.match(Option.fromUndefinedOr(payload.returnTo), {
								onNone: () => undefined,
								onSome: (returnTo) => ({ returnTo }),
							}),
						}),
					)
					return new SearchConsoleStartConnectResponse(result)
				}),
			)
			.handle("searchConsoleSites", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return new SearchConsoleAvailableSitesResponse({
						sites: yield* searchConsole.listAvailableSites(tenant.orgId),
					})
				}),
			)
			.handle("searchConsoleSaveSites", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					yield* searchConsole.saveSites(tenant.orgId, payload.siteUrls)
					return toSearchConsoleStatus(yield* searchConsole.getStatus(tenant.orgId))
				}),
			)
			.handle("searchConsoleDisconnect", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return new SearchConsoleDisconnectResponse(yield* google.disconnect(tenant.orgId))
				}),
			)
			.handle("searchConsolePrime", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					const summary = yield* Effect.timeoutOption(
						searchConsoleImport.importOrg(tenant.orgId),
						"20 seconds",
					)
					return new SearchConsolePrimeResponse({
						connected: Option.match(summary, {
							onNone: () => true,
							onSome: (value) => value.connected,
						}),
						complete: Option.isSome(summary),
					})
				}),
			)
			.handle("cloudflareStart", () => Effect.fail(integrationUnavailable("Cloudflare")))
			.handle("railwayConnect", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return yield* railway.connect(tenant.orgId, tenant.userId, payload.token)
				}),
			)
			.handle("railwaySync", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return yield* railway.sync(tenant.orgId)
				}),
			)
			.handle("railwayDisconnect", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return new RailwayDisconnectResponse(yield* railway.disconnect(tenant.orgId))
				}),
			)
			.handle("fleetConnect", ({ payload }) =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return yield* fleet.connect(tenant.orgId, tenant.userId, payload)
				}),
			)
			.handle("fleetDisconnect", () =>
				Effect.gen(function* () {
					const tenant = yield* CurrentTenant.Context
					yield* requireIntegrationManager(tenant.permissions)
					return new FleetDisconnectResponse({
						disconnected: yield* fleet.disconnect(tenant.orgId),
					})
				}),
			)
			.handle("supabaseConnect", () => Effect.fail(integrationUnconfigured("Supabase")))
			.handle("vercelDiscover", () => Effect.fail(integrationUnavailable("Vercel")))
			.handle("vercelConnect", () => Effect.fail(integrationUnavailable("Vercel")))
			.handle("githubStart", () => Effect.fail(integrationUnavailable("GitHub")))
			.handle("githubStatus", () =>
				Effect.succeed(
					new GithubIntegrationStatus({
						connected: false,
						state: "not_connected",
						accountLogin: null,
						accountType: null,
						repositorySelection: null,
						ciTracesEnabled: true,
						auditLogEnabled: true,
						auditCategories: githubAuditCategoryStates({}),
						repositoryDiscovery: null,
						repositories: [],
					}),
				),
			)
	}),
)

export const HttpLocalBillingLive = HttpApiBuilder.group(QueryApi, "billing", (handlers) =>
	Effect.succeed(handlers.handle("getCustomer", () => Effect.succeed(localBillingCustomer))),
)
