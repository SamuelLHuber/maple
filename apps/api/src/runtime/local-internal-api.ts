import { githubAuditCategoryStates } from "@maple/domain/github-audit"
import {
	BillingCustomer,
	CloudflareIntegrationStatus,
	CloudflareStartConnectRequest,
	CloudflareStartConnectResponse,
	CurrentTenant,
	EndpointAccess,
	FleetConnectRequest,
	FleetIntegrationStatus,
	GithubIntegrationStatus,
	GithubStartConnectRequest,
	GithubStartConnectResponse,
	handlerChecks,
	InfraPresenceRequest,
	InfraSurfaceLiteral,
	InfraSurfacesResponse,
	IntegrationsConfigurationError,
	IntegrationsValidationError,
	LinearIntegrationStatus,
	LinearStartConnectRequest,
	LinearStartConnectResponse,
	MapleInternalApi,
	RailwayConnectRequest,
	RailwayIntegrationStatus,
	requires,
	SearchConsoleIntegrationStatus,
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
import { Array as Arr, Effect, Schema } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Queries } from "@maple/backend-core/queries/registry"
import { makeDashboardReads } from "@maple/backend-core/queries/dashboard-reads"
import { WarehouseQueryService } from "@maple/backend-core/warehouse/WarehouseQueryService"
import { QueryEngineService } from "@maple/backend-core/warehouse/QueryEngineService"

const LocalIntegrationsApiGroup = HttpApiGroup.make("integrations")
	.add(
		HttpApiEndpoint.post("infraSurfaces", "/infra-surfaces", {
			payload: InfraPresenceRequest,
			success: InfraSurfacesResponse,
		}).annotate(EndpointAccess, requires("telemetry:read")),
	)
	.add(
		HttpApiEndpoint.get("linearStatus", "/linear/status", {
			success: LinearIntegrationStatus,
		}),
	)
	.add(
		HttpApiEndpoint.get("searchConsoleStatus", "/google-search-console/status", {
			success: SearchConsoleIntegrationStatus,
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
		}),
	)
	.add(
		HttpApiEndpoint.get("fleetStatus", "/fleet/status", {
			success: FleetIntegrationStatus,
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
			error: [IntegrationsValidationError],
		}),
	)
	.add(
		HttpApiEndpoint.post("searchConsoleStart", "/google-search-console/start", {
			payload: SearchConsoleStartConnectRequest,
			success: SearchConsoleStartConnectResponse,
			error: [IntegrationsConfigurationError],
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
			error: [IntegrationsValidationError],
		}),
	)
	.add(
		HttpApiEndpoint.put("fleetConnect", "/fleet", {
			payload: FleetConnectRequest,
			success: FleetIntegrationStatus,
			error: [IntegrationsValidationError],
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
		const { runQuery } = makeDashboardReads({ warehouse, queryEngine })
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
							railway: false,
							vercel: false,
							planetscale: false,
							gcp: false,
							supabase: false,
							aws: false,
						},
					})
				}),
			)
			.handle("linearStatus", () =>
				Effect.succeed(
					new LinearIntegrationStatus({
						connected: false,
						workspaceName: null,
						connectedByUserId: null,
						revoked: false,
					}),
				),
			)
			.handle("searchConsoleStatus", () =>
				Effect.succeed(
					new SearchConsoleIntegrationStatus({
						configured: false,
						connected: false,
						accountEmail: null,
						connectedByUserId: null,
						revoked: false,
						sites: [],
					}),
				),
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
				Effect.succeed(
					new RailwayIntegrationStatus({
						connected: false,
						workspaceNames: null,
						connectedByUserId: null,
						connectedAt: null,
						authFailed: false,
						lastSyncedAt: null,
						lastError: null,
						environments: [],
					}),
				),
			)
			.handle("fleetStatus", () =>
				Effect.succeed(
					new FleetIntegrationStatus({
						connected: false,
						baseUrl: null,
						organizationName: null,
						apiUserName: null,
						apiUserRole: null,
						serverVersion: null,
						licenseTier: null,
						connectedByUserId: null,
						connectedAt: null,
						authFailed: false,
						lastSyncedAt: null,
						lastError: null,
					}),
				),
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
			.handle("linearStart", () => Effect.fail(integrationUnavailable("Linear")))
			.handle("searchConsoleStart", () => Effect.fail(integrationUnconfigured("Google Search Console")))
			.handle("cloudflareStart", () => Effect.fail(integrationUnavailable("Cloudflare")))
			.handle("railwayConnect", () => Effect.fail(integrationUnavailable("Railway")))
			.handle("fleetConnect", () => Effect.fail(integrationUnavailable("Fleet")))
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
