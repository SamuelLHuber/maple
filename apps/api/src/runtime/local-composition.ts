import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { randomBytes, randomUUID } from "node:crypto"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { MemoryCacheBackendLive, EdgeCacheService } from "@maple/cache"
import { loadEmbeddedPgliteAssets } from "@maple/db/pglite-assets"
import { runMigrations } from "@maple/db/migrate"
import {
	ApiSchemaErrors,
	ApiUnexpectedErrors,
	AuthApiGroup,
	AuthPublicApiGroup,
	AuthSessionApiGroup,
	BillingCustomer,
	CloudflareIntegrationStatus,
	CloudflareStartConnectRequest,
	CloudflareStartConnectResponse,
	CurrentTenant,
	FleetConnectRequest,
	FleetIntegrationStatus,
	EndpointAccess,
	GithubIntegrationStatus,
	GithubStartConnectRequest,
	GithubStartConnectResponse,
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
	handlerChecks,
	requires,
	SourcePersistenceError,
} from "@maple/domain/http"
import {
	makeWarehouseExecutor,
	type WarehouseQueryServiceApi,
	type WarehouseSqlClient,
} from "@maple/query-engine/execution"
import { BucketCacheService } from "@maple/query-engine/caching"
import { Queries } from "@maple/backend-core/queries/registry"
import { makeDashboardReads } from "@maple/backend-core/queries/dashboard-reads"
import { githubAuditCategoryStates } from "@maple/domain/github-audit"
import {
	Array as Arr,
	Cause,
	Clock,
	ConfigProvider,
	Context,
	Duration,
	Effect,
	Layer,
	Result,
	Schedule,
	Schema,
	String as Str,
} from "effect"
import { FetchHttpClient, HttpRouter, HttpServer } from "effect/http"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { Database } from "@maple/backend-platform/DatabaseLive"
import { makeDatabaseFromInstance } from "@maple/backend-testing/DatabasePgliteLive"
import {
	PlanetScaleOAuthClientSecret,
	PreviewSigninKey,
	StatusDomainsApiToken,
	SupabaseOAuthClientSecret,
	SupportSlackBotToken,
} from "@maple/infra/secrets"
import { OrganizationFeatureFlagsService } from "@maple/backend-core/org/OrganizationFeatureFlagsService"
import { AlertRuntime } from "@maple/backend-notifications/AlertRuntime"
import { AlertDestinationsService } from "@maple/backend-notifications/AlertDestinationsService"
import { AlertDeliveryService } from "@maple/backend-alerting/AlertDeliveryService"
import { AlertMemberNotifier } from "@maple/backend-alerting/AlertMemberNotifier"
import { AlertIncidentLifecycle } from "@maple/backend-alerting/AlertIncidentLifecycle"
import { AlertIncidentResolver } from "@maple/backend-alerting/AlertIncidentResolver"
import { AlertIncidentAckService } from "@maple/backend-alerting/AlertIncidentAckService"
import { AlertIncidentPagesService } from "@maple/backend-alerting/AlertIncidentPagesService"
import { AlertReadModelsService } from "@maple/backend-alerting/AlertReadModelsService"
import { AlertRulesService } from "@maple/backend-alerting/AlertRulesService"
import { AlertSilencesService } from "@maple/backend-alerting/AlertSilencesService"
import { EscalationChainsService } from "@maple/backend-alerting/EscalationChainsService"
import { AlertFlowsService } from "@maple/backend-alerting/AlertFlowsService"
import { AlertFlowBacktestService } from "@maple/backend-alerting/AlertFlowBacktestService"
import { OnCallSchedulesService } from "@maple/backend-alerting/OnCallSchedulesService"
import { SmartAlertsShadowService } from "@maple/backend-alerting/SmartAlertsShadowService"
import { ErrorActorsService } from "@maple/backend-errors/ErrorActorsService"
import { ErrorPolicyService } from "@maple/backend-errors/ErrorPolicyService"
import { ErrorIssueReadModelsService } from "@maple/backend-errors/ErrorIssueReadModelsService"
import { ErrorIssueMergeService } from "@maple/backend-errors/ErrorIssueMergeService"
import { ErrorIssueWorkflowService } from "@maple/backend-errors/ErrorIssueWorkflowService"
import { ErrorsService } from "@maple/backend-errors/ErrorsService"
import { InvestigationService } from "@maple/backend-errors/InvestigationService"
import { IssueFixVerificationService } from "@maple/backend-errors/IssueFixVerificationService"
import { PullRequestLookup } from "@maple/backend-errors/PullRequestLookup"
import { InvestigationAlertHooks } from "@maple/backend-errors/investigation-alert-hooks"
import { NotificationDispatcher } from "@maple/backend-notifications/NotificationDispatcher"
import { SignalPresenceService } from "@maple/backend-core/org/SignalPresenceService"
import { TelemetryReadService } from "@maple/backend-core/warehouse/TelemetryReadService"
import { UsersReadService } from "@maple/backend-observability/users/UsersReadService"
import { DeploymentsService } from "@maple/backend-observability/deployments/DeploymentsService"
import { IngestAttributeMappingService } from "@maple/backend-core/org/IngestAttributeMappingService"
import { OrgIngestKeysService } from "@maple/backend-core/org/OrgIngestKeysService"
import { SourcesService } from "@maple/backend-core/org/SourcesService"
import { SourceUsageService } from "@maple/backend-core/org/SourceUsageService"
import { SourceRemovalService } from "@maple/backend-integrations/SourceRemovalService"
import { IngestRuleService } from "@maple/backend-core/org/IngestRuleService"
import { IngestRulePreviewService } from "@maple/backend-core/org/IngestRulePreviewService"
import { RetentionService } from "@maple/backend-core/retention/RetentionService"
import { ProbeService } from "@maple/backend-core/org/ProbeService"
import { RecommendationIssueService } from "@maple/backend-errors/RecommendationIssueService"
import { AgentFeedbackService } from "@maple/backend-observability/feedback/AgentFeedbackService"
import { McpConnectionsService } from "@maple/backend-core/auth/McpConnectionsService"
import { MobileDevicesService } from "@maple/backend-notifications/push/MobileDevicesService"
import { LiveActivitiesService } from "@maple/backend-notifications/push/LiveActivitiesService"
import { DeviceCredentialsService } from "@maple/backend-core/auth/DeviceCredentialsService"
import { AiTriageService } from "@maple/backend-errors/AiTriageService"
import { UptimeMonitorsService } from "@maple/backend-alerting/uptime/UptimeMonitorsService"
import { UptimeMonitorAllowance } from "@maple/backend-alerting/uptime/UptimeMonitorAllowance"
import { OrgOpenRouterKeyService } from "@maple/backend-core/org/OrgOpenRouterKeyService"
import { OPENROUTER_BYOK_FEATURE_ID, STARTUP_PLAN_ID } from "@maple/domain/billing"
import { STORAGE_FEATURE_IDS } from "@maple/domain/storage-pricing"
import { WarehouseConfig } from "@maple/backend-platform/WarehouseConfig"
import { SlosService } from "@maple/backend-alerting/slos/SlosService"
import { AlertMaintenanceWindowsService } from "@maple/backend-alerting/AlertMaintenanceWindowsService"
import { AlertsService } from "@maple/backend-alerting/AlertsService"
import { UptimeAlertSource } from "@maple/backend-alerting/uptime/UptimeAlertSource"
import { SloAlertSource } from "@maple/backend-alerting/slos/SloAlertSource"
import { SloReadService } from "@maple/backend-alerting/slos/SloReadService"
import { CostBudgetSource, makeCostBudgetSource } from "@maple/backend-cost/CostBudgetSource"
import { AuditTrailService } from "@maple/backend-core/audit-trail/AuditTrailService"
import { ChatAlertPoster } from "@maple/backend-notifications/ChatAlertPoster"
import { InvestigationStarter } from "@maple/backend-errors/InvestigationStarter"
import { ApiKeysService } from "@maple/backend-core/org/ApiKeysService"
import { AuthService } from "@maple/backend-core/auth/AuthService"
import { CliDeviceAuthService } from "@maple/backend-core/auth/CliDeviceAuthService"
import { McpOAuthService } from "@maple/backend-core/auth/McpOAuthService"
import { OrgMembershipService } from "@maple/backend-core/auth/OrgMembershipService"
import { OrganizationRegionService } from "@maple/backend-core/org/OrganizationRegionService"
import { PreviewSignInService } from "@maple/backend-core/auth/PreviewSignInService"
import { SelfHostedLoginRateLimiter } from "@maple/backend-core/auth/SelfHostedLoginRateLimiter"
import { AuditLogService } from "@maple/backend-core/audit/AuditLogService"
import { WarehouseQueryService } from "@maple/backend-core/warehouse/WarehouseQueryService"
import { QueryEngineService } from "@maple/backend-core/warehouse/QueryEngineService"
import { PromqlQueryService } from "@maple/backend-core/promql/PromqlQueryService"
import { CostReads } from "@maple/backend-cost/cost-reads"
import { ServiceMapCloudflareReads } from "@maple/backend-core/queries/service-map-cloudflare-reads"
import { RuntimeReleaseCatalog } from "@maple/backend-security/security/RuntimeReleaseCatalog"
import { RuntimeAdvisoryCatalog } from "@maple/backend-security/security/RuntimeAdvisoryCatalog"
import { SessionAuthorizationLive } from "@maple/backend-core/auth/SessionAuthorizationLive"
import { ApiAuthorizationLive } from "@maple/backend-core/auth/ApiAuthorizationLive"
import { ApiAuthorizationV2Live } from "@maple/backend-core/auth/ApiAuthorizationV2Live"
import { ApiV2RateLimiter } from "@maple/backend-core/auth/ApiV2RateLimiter"
import { ShareRateLimiter } from "@maple/backend-core/auth/ShareRateLimiter"
import { EmailService } from "@maple/backend-platform/EmailService"
import { EmailSender, sourceMapBucketLayer } from "@maple/backend-platform/bindings"
import { OrgClickHouseRuntimeConfig } from "@maple/backend-core/org/OrgClickHouseRuntimeConfig"
import { OrgProductService } from "@maple/backend-core/org/OrgProductService"
import { ReplayBlobStore } from "@maple/backend-observability/session-replays/ReplayBlobStore"
import { ConfigLive } from "./config"
import { API_CORS_OPTIONS } from "@maple/backend-platform/http/api-cors"
import { ApiErrorBoundaryLive } from "@maple/backend-platform/http/error-boundary"
import { HttpAuthLive, HttpAuthPublicLive, HttpAuthSessionLive } from "../routes/auth.http"
import { HttpQueryEngineLive } from "../routes/internal/query-engine.http"
import { HttpSavedViewsLive } from "../routes/internal/saved-views.http"
import { HttpUsersInternalLive } from "../routes/internal/users.http"
import { HttpSessionReplaysInternalLive } from "../routes/internal/session-replays.http"
import { HttpAiTriageLive } from "../routes/internal/ai-triage.http"
import { HttpOpenRouterKeyLive } from "../routes/internal/openrouter-key.http"
import { HttpRolesLive } from "../routes/internal/roles.http"
import { SavedViewsService } from "../services/saved-views/SavedViewsService"
import { NotFoundRouter } from "../routes/not-found.http"
import { HttpV2DashboardsLive } from "../routes/v2/dashboards.http"
import { HttpV2SessionReplaysLive } from "../routes/v2/session-replays.http"
import { HttpV2AlertRulesLive } from "../routes/v2/alert-rules.http"
import { HttpV2AlertDestinationsLive } from "../routes/v2/alert-destinations.http"
import { HttpV2AlertIncidentsLive } from "../routes/v2/alert-incidents.http"
import { HttpV2AlertSilencesLive } from "../routes/v2/alert-silences.http"
import { HttpV2AlertMaintenanceWindowsLive } from "../routes/v2/alert-maintenance-windows.http"
import { HttpV2AlertDeliveriesLive } from "../routes/v2/alert-deliveries.http"
import { HttpV2EscalationChainsLive } from "../routes/v2/escalation-chains.http"
import { HttpV2AlertFlowRunsLive, HttpV2AlertFlowsLive } from "../routes/v2/alert-flows.http"
import { HttpV2OnCallSchedulesLive } from "../routes/v2/oncall-schedules.http"
import { HttpV2OnCallOverviewLive, HttpV2WidgetOnCallLive } from "../routes/v2/oncall-overview.http"
import { HttpV2SlosLive } from "../routes/v2/slos.http"
import { HttpV2SmartAlertsLive } from "../routes/v2/smart-alerts.http"
import { HttpV2ErrorIssuesLive } from "../routes/v2/error-issues.http"
import { HttpV2InvestigationsLive } from "../routes/v2/investigations.http"
import { HttpV2TelemetrySignalsLive } from "../routes/v2/telemetry-signals.http"
import {
	HttpV2EnvironmentsLive,
	HttpV2LogsLive,
	HttpV2MetricsLive,
	HttpV2ServiceMapLive,
	HttpV2ServicesLive,
	HttpV2TracesLive,
} from "../routes/v2/telemetry.http"
import { HttpV2PrometheusLive } from "../routes/v2/prometheus.http"
import { HttpV2ApiKeysLive } from "../routes/v2/api-keys.http"
import { HttpV2AttributeMappingsLive } from "../routes/v2/attribute-mappings.http"
import { HttpV2AuditLogLive } from "../routes/v2/audit-log.http"
import { HttpV2DeploymentsLive } from "../routes/v2/deployments.http"
import { HttpV2IngestKeysLive } from "../routes/v2/ingest-keys.http"
import { HttpV2OrganizationLive } from "../routes/v2/organization.http"
import { HttpV2UsersLive } from "../routes/v2/users.http"
import { HttpV2WidgetPagesLive } from "../routes/v2/widget-pages.http"
import { HttpV2WidgetSummaryLive } from "../routes/v2/widget-summary.http"
import { HttpV2SourcesLive } from "../routes/v2/sources.http"
import { HttpV2IngestRulesLive } from "../routes/v2/ingest-rules.http"
import { HttpV2RetentionLive } from "../routes/v2/retention.http"
import { HttpV2ProbesLive, HttpV2ProbeReportsLive } from "../routes/v2/probes.http"
import { HttpV2InstrumentationRecommendationsLive } from "../routes/v2/recommendations.http"
import { HttpV2AgentFeedbackLive } from "../routes/v2/agent-feedback.http"
import { HttpV2McpConnectionsLive } from "../routes/v2/mcp-connections.http"
import { HttpV2MobileDevicesLive } from "../routes/v2/mobile-devices.http"
import { HttpV2WidgetCredentialsLive } from "../routes/v2/widget-credentials.http"
import { HttpV2DeviceCredentialsLive, HttpV2DeviceTokensLive } from "../routes/v2/device-credentials.http"
import { HttpV2SharePublicLive } from "../routes/v2/share.http"
import { HttpV2UptimeMonitorsLive } from "../routes/v2/uptime-monitors.http"
import { HttpV2DataSourcesLive } from "../routes/v2/data-sources.http"
import { HttpV2AwsIntegrationsLive } from "../routes/v2/integrations-aws.http"
import { HttpV2ChatIntegrationsLive } from "../routes/v2/integrations-chat.http"
import { HttpV2GcpIntegrationsLive } from "../routes/v2/integrations-gcp.http"
import { HttpV2PlanetScaleIntegrationsLive } from "../routes/v2/integrations.http"
import { HttpV2OnboardingAgentRunLive } from "../routes/v2/onboarding-agent-run.http"
import { HttpV2OnboardingChecklistLive } from "../routes/v2/onboarding-checklist.http"
import { HttpV2ScrapeTargetsLive } from "../routes/v2/scrape-targets.http"
import { HttpV2InstrumentationAuditLive } from "../routes/v2/setup-audit.http"
import { HttpV2SourceMapsLive } from "../routes/v2/source-maps.http"
import { HttpV2StatusPageIncidentsLive, HttpV2StatusPagesLive } from "../routes/v2/status-pages.http"
import { HttpV2SupportChannelLive } from "../routes/v2/support-channel.http"
import { V2TransportErrorBoundaryLive } from "../routes/v2/error-envelope"
import { DashboardPersistenceService } from "@maple/backend-observability/dashboards/DashboardPersistenceService"
import { SharedDashboardService } from "@maple/backend-observability/dashboards/SharedDashboardService"
import { DashboardWidgetDataService } from "@maple/backend-observability/dashboards/DashboardWidgetDataService"
import { SessionReplayReadService } from "@maple/backend-observability/session-replays/SessionReplayReadService"
import { installLocalSyncCapture, makeLocalSyncRouter } from "./local-sync"
import { AwsConnectionService } from "@maple/backend-integrations/AwsConnectionService"
import { AwsIngestService } from "@maple/backend-integrations/AwsIngestService"
import { ChatWorkspaceService } from "@maple/backend-integrations/ChatWorkspaceService"
import { ExternalDataSourceServiceLive } from "@maple/backend-integrations/data-sources/ExternalDataSourceService"
import { GcpConnectorService } from "@maple/backend-integrations/GcpConnectorService"
import { PlanetScaleOAuthService } from "@maple/backend-integrations/oauth/PlanetScaleOAuthService"
import { PlanetScaleConnectionService } from "@maple/backend-integrations/PlanetScaleConnectionService"
import { PlanetScaleService } from "@maple/backend-integrations/PlanetScaleService"
import { ScrapeTargetRuntimeService } from "@maple/backend-integrations/ScrapeTargetRuntimeService"
import { ScrapeTargetsService } from "@maple/backend-integrations/ScrapeTargetsService"
import { OnboardingAgentRunService } from "@maple/backend-core/onboarding/OnboardingAgentRunService"
import { OnboardingService } from "@maple/backend-core/org/OnboardingService"
import { ApiKeysService as OrgApiKeysService } from "@maple/backend-core/org/ApiKeysService"
import { AutumnClient } from "@maple/backend-core/billing/autumn-http"
import { AlertSetupReads } from "@maple/backend-alerting/AlertSetupReads"
import { VcsRepository } from "@maple/backend-vcs/VcsRepository"
import { SupportChannelReads } from "@maple/backend-lifecycle/SupportChannelReads"
import { IntegrationInventoryService } from "@maple/backend-integrations/IntegrationInventoryService"
import { OnboardingChecklistService } from "@maple/backend-lifecycle/OnboardingChecklistService"
import { SetupAuditService } from "@maple/backend-lifecycle/SetupAuditService"
import { SourceMapService } from "@maple/backend-errors/sourcemaps/SourceMapService"
import { StatusPageCustomDomainsService } from "@maple/backend-alerting/status-pages/StatusPageCustomDomainsService"
import { StatusPagePublisher } from "@maple/backend-alerting/status-pages/StatusPagePublisher"
import { StatusPageSnapshotBuilder } from "@maple/backend-alerting/status-pages/StatusPageSnapshotBuilder"
import { StatusPagesService } from "@maple/backend-alerting/status-pages/StatusPagesService"
import { SupportChannelService } from "../services/support/SupportChannelService"
import { DetectedIssueWriterLive } from "@maple/backend-errors/DetectedIssueWriterLive"
import {
	IntegrationCostLifecycle,
	IntegrationSecurityLifecycle,
} from "@maple/backend-integrations/integration-lifecycle-hooks"
import { ProductEventsService } from "@maple/backend-core/product-events/ProductEventsService"
import { makeLocalObjectStore } from "./local-object-store"
import { isLocalStatusPagePath, makeLocalStatusPages } from "./local-status-pages"
import { LocalV2Api } from "./local-v2-api"
import {
	LocalOrganizationServiceLive,
	LocalOrgMembersServiceLive,
	LocalRolesServiceLive,
} from "./local-directory"
import {
	LocalAlertDestinationDeliveryLive,
	LocalLinearOAuthServiceLive,
	LocalLinearIssueTrackerLive,
	LocalMobilePushServiceLive,
} from "./local-alerting"

export interface LocalApiCompositionOptions {
	readonly dataDir: string
	readonly warehouseClient: WarehouseSqlClient
	/** The password the full dashboard's self-hosted login accepts. */
	readonly rootPassword: string
	readonly apiBaseUrl: string
}

export interface LocalApiComposition {
	readonly handle: (request: Request) => Promise<Response>
	readonly close: () => Promise<void>
}

const ensureLocalSecret = (dataDir: string, name: string): string => {
	mkdirSync(dataDir, { recursive: true })
	const path = join(dataDir, name)
	const existing = Result.try(() => Str.trim(readFileSync(path, "utf8")))
	if (Result.isSuccess(existing) && existing.success.length >= 32) return existing.success
	const secret = randomBytes(32).toString("base64")
	writeFileSync(path, secret, { mode: 0o600 })
	return secret
}

/** `WarehouseQueryService` over the embedded chDB engine, with the production executor machinery intact. */
export const localWarehouseService = (warehouseClient: WarehouseSqlClient): WarehouseQueryServiceApi =>
	makeWarehouseExecutor({
		createClient: () => Effect.succeed(warehouseClient),
		resolveRoute: () =>
			Effect.succeed({
				source: "managed" as const,
				clientCacheKey: "local-chdb",
				config: {
					kind: "chdb" as const,
					url: "embedded://chdb",
					username: "local",
					password: "",
					database: "default",
				},
			}),
	})

const LocalAuthApi = HttpApi.make("MapleApi")
	.add(AuthPublicApiGroup)
	.add(AuthApiGroup)
	.add(AuthSessionApiGroup)
	.middleware(ApiSchemaErrors)
	.middleware(ApiUnexpectedErrors)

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

const QueryApi = HttpApi.make("MapleInternalApi")
	.add(MapleInternalApi.groups.queryEngine)
	.add(MapleInternalApi.groups.savedViews)
	.add(MapleInternalApi.groups.roles)
	.add(MapleInternalApi.groups.usersInternal)
	.add(MapleInternalApi.groups.sessionReplaysInternal)
	.add(MapleInternalApi.groups.aiTriage)
	.add(MapleInternalApi.groups.openRouterKey)
	.add(LocalBillingApiGroup)
	.add(LocalIntegrationsApiGroup)

/** Compose the real Maple API services against the embedded control plane and warehouse. */
export const makeLocalApiComposition = async (
	options: LocalApiCompositionOptions,
): Promise<LocalApiComposition> => {
	const ingestEncryptionKey = ensureLocalSecret(options.dataDir, "control-plane-secret")
	const sessionSigningSecret = ensureLocalSecret(options.dataDir, "session-signing-secret")
	const config = ConfigProvider.layer(
		ConfigProvider.fromUnknown({
			PORT: "0",
			TINYBIRD_HOST: "http://127.0.0.1:1",
			TINYBIRD_TOKEN: "local-unused",
			MAPLE_AUTH_MODE: "self_hosted",
			MAPLE_ROOT_PASSWORD: options.rootPassword,
			MAPLE_SESSION_SIGNING_SECRET: sessionSigningSecret,
			MAPLE_DEFAULT_ORG_ID: "local",
			MAPLE_INGEST_KEY_ENCRYPTION_KEY: ingestEncryptionKey,
			MAPLE_INGEST_KEY_LOOKUP_HMAC_KEY: ensureLocalSecret(options.dataDir, "credential-lookup-secret"),
			MAPLE_SHARE_TOKEN_HMAC_KEY: ensureLocalSecret(options.dataDir, "share-token-hmac-secret"),
			INTERNAL_SERVICE_TOKEN: ensureLocalSecret(options.dataDir, "internal-service-token"),
			MAPLE_API_BASE_URL: options.apiBaseUrl,
			MAPLE_APP_BASE_URL: options.apiBaseUrl,
			MAPLE_INGEST_PUBLIC_URL: options.apiBaseUrl,
		}),
	)

	const assets = loadEmbeddedPgliteAssets()
	const pglite = new PGlite(join(options.dataDir, "control-plane"), {
		pgliteWasmModule: assets.wasmModule,
		initdbWasmModule: assets.initdbWasmModule,
		fsBundle: assets.fsBundle,
	})
	await runMigrations(pglite)
	await Effect.runPromise(installLocalSyncCapture(pglite))
	const databaseLayer = Layer.effect(
		Database,
		// oxlint-disable-next-line maple/no-effect-or-die -- opening the just-created embedded control plane is a boot-time invariant
		Effect.orDie(makeDatabaseFromInstance(pglite)),
	)

	const localStatusPages = makeLocalStatusPages(options.dataDir)
	const edgeCacheLive = EdgeCacheService.layer.pipe(Layer.provide(MemoryCacheBackendLive))
	const platformLive = Layer.mergeAll(
		ConfigLive.pipe(Layer.provide(config)),
		edgeCacheLive,
		FetchHttpClient.layer,
	)
	const warehouseLive = Layer.succeed(WarehouseQueryService, localWarehouseService(options.warehouseClient))
	const promqlLive = Layer.effect(PromqlQueryService, PromqlQueryService.make).pipe(
		Layer.provide(warehouseLive),
	)
	const bucketCacheLive = BucketCacheService.layer.pipe(Layer.provide(edgeCacheLive))
	const queryServicesLive = Layer.effect(QueryEngineService, QueryEngineService.make).pipe(
		Layer.provide(Layer.effect(PromqlQueryService, PromqlQueryService.make)),
		Layer.provide(warehouseLive),
		Layer.provide(edgeCacheLive),
		Layer.provide(bucketCacheLive),
		Layer.provide(config),
	)
	const telemetryReadsLive = Layer.mergeAll(CostReads.layer, ServiceMapCloudflareReads.layer).pipe(
		Layer.provide(queryServicesLive),
		Layer.provide(warehouseLive),
		Layer.provide(databaseLayer),
	)
	const auditLogLive = AuditLogService.layerMemory
	const emailLive = EmailService.layer.pipe(Layer.provide(EmailSender.none), Layer.provide(platformLive))
	const alertRuntimeLive = Layer.succeed(AlertRuntime, {
		now: Clock.currentTimeMillis,
		makeUuid: () => randomUUID(),
		deliveryTimeoutMs: () => 15_000,
		schedulerTickBudgetMs: () => 25_000,
		schedulerEvalTimeoutMs: () => 15_000,
		schedulerSpreadMs: () => 0,
	})
	const orgProductLive = OrgProductService.layer.pipe(Layer.provide(platformLive))
	const orgClickHouseLive = OrgClickHouseRuntimeConfig.layer.pipe(
		Layer.provide(Layer.mergeAll(platformLive, databaseLayer)),
	)
	const chatAlertPosterLive = ChatAlertPoster.layer.pipe(
		Layer.provide(Layer.mergeAll(platformLive, databaseLayer, alertRuntimeLive)),
	)
	const alertSupportLive = Layer.mergeAll(
		platformLive,
		alertRuntimeLive,
		emailLive,
		LocalLinearOAuthServiceLive,
		LocalLinearIssueTrackerLive,
		LocalMobilePushServiceLive,
		LocalOrgMembersServiceLive,
		orgProductLive,
		orgClickHouseLive,
		warehouseLive,
	)
	const destinationDeliveryLive = LocalAlertDestinationDeliveryLive.pipe(Layer.provide(alertSupportLive))
	const alertReadModelsLive = Layer.effect(AlertReadModelsService, AlertReadModelsService.make).pipe(
		Layer.provide(Layer.mergeAll(databaseLayer, warehouseLive)),
	)
	const alertDestinationsLive = Layer.effect(AlertDestinationsService, AlertDestinationsService.make).pipe(
		Layer.provide(FetchHttpClient.layer),
		Layer.provide(chatAlertPosterLive),
		Layer.provide(Layer.mergeAll(alertSupportLive, destinationDeliveryLive, chatAlertPosterLive)),
	)
	const alertIncidentLifecycleLive = Layer.effect(AlertIncidentLifecycle, AlertIncidentLifecycle.make).pipe(
		Layer.provide(LocalMobilePushServiceLive),
		Layer.provide(Layer.mergeAll(alertSupportLive, alertReadModelsLive, destinationDeliveryLive)),
	)
	const sloReadLive = Layer.effect(SloReadService, SloReadService.make).pipe(
		Layer.provide(Layer.mergeAll(databaseLayer, warehouseLive)),
	)
	const investigationsLive = InvestigationService.layer.pipe(
		Layer.provide(Layer.mergeAll(platformLive, databaseLayer, InvestigationAlertHooks.noop)),
	)
	const alertDeliveryLive = Layer.effect(AlertDeliveryService, AlertDeliveryService.make).pipe(
		Layer.provide(chatAlertPosterLive),
		Layer.provide(
			Layer.mergeAll(
				alertSupportLive,
				destinationDeliveryLive,
				chatAlertPosterLive,
				Layer.effect(AlertMemberNotifier, AlertMemberNotifier.make).pipe(
					Layer.provide(Layer.mergeAll(alertSupportLive, chatAlertPosterLive)),
				),
			),
		),
	)
	const alertRulesLive = AlertRulesService.layer.pipe(
		Layer.provide(Layer.mergeAll(databaseLayer, alertRuntimeLive)),
	)
	const alertsLive = Layer.effect(AlertsService, AlertsService.make).pipe(
		Layer.provide(Layer.mergeAll(InvestigationStarter.layer, investigationsLive)),
		Layer.provide(FetchHttpClient.layer),
		Layer.provide(chatAlertPosterLive),
		Layer.provide(
			Layer.mergeAll(
				alertSupportLive,
				destinationDeliveryLive,
				chatAlertPosterLive,
				queryServicesLive,
				warehouseLive,
				OrganizationFeatureFlagsService.allEnabled,
				investigationsLive,
				alertDestinationsLive,
				alertReadModelsLive,
				alertRulesLive,
				alertDeliveryLive,
				UptimeAlertSource.layer.pipe(Layer.provide(databaseLayer)),
				Layer.effect(SloAlertSource, SloAlertSource.make).pipe(Layer.provide(sloReadLive)),
				Layer.effect(AuditTrailService, AuditTrailService.make).pipe(Layer.provide(warehouseLive)),
				Layer.effect(CostBudgetSource, makeCostBudgetSource).pipe(
					Layer.provide(Layer.mergeAll(databaseLayer, warehouseLive, queryServicesLive)),
				),
			),
		),
	)
	const alertIncidentPagesLive = Layer.effect(
		AlertIncidentPagesService,
		AlertIncidentPagesService.make,
	).pipe(Layer.provide(LocalOrgMembersServiceLive))
	const alertIncidentResolverLive = Layer.effect(AlertIncidentResolver, AlertIncidentResolver.make).pipe(
		Layer.provide(alertIncidentLifecycleLive),
	)
	const escalationChainsLive = Layer.effect(EscalationChainsService, EscalationChainsService.make).pipe(
		Layer.provide(LocalOrgMembersServiceLive),
	)
	const alertFlowsLive = Layer.effect(AlertFlowsService, AlertFlowsService.make).pipe(
		Layer.provide(alertIncidentLifecycleLive),
	)
	const alertFlowBacktestLive = Layer.effect(AlertFlowBacktestService, AlertFlowBacktestService.make).pipe(
		Layer.provide(warehouseLive),
	)
	const onCallSchedulesLive = Layer.effect(OnCallSchedulesService, OnCallSchedulesService.make).pipe(
		Layer.provide(LocalOrgMembersServiceLive),
	)
	const slosLive = Layer.effect(SlosService, SlosService.make).pipe(Layer.provide(sloReadLive))
	const errorActorsLive = ErrorActorsService.layer
	const errorWorkflowLive = Layer.effect(ErrorIssueWorkflowService, ErrorIssueWorkflowService.make).pipe(
		Layer.provide(Layer.mergeAll(errorActorsLive, auditLogLive)),
	)
	const errorReadModelsLive = Layer.effect(
		ErrorIssueReadModelsService,
		ErrorIssueReadModelsService.make,
	).pipe(Layer.provide(Layer.mergeAll(warehouseLive, errorWorkflowLive)))
	const errorMergeLive = Layer.effect(ErrorIssueMergeService, ErrorIssueMergeService.make).pipe(
		Layer.provide(errorWorkflowLive),
	)
	const issueFixVerificationLive = Layer.effect(
		IssueFixVerificationService,
		IssueFixVerificationService.make,
	).pipe(Layer.provide(Layer.mergeAll(errorActorsLive, errorWorkflowLive, PullRequestLookup.none)))
	const notificationDispatcherLive = Layer.effect(NotificationDispatcher, NotificationDispatcher.make).pipe(
		Layer.provide(destinationDeliveryLive),
	)
	const errorsLive = Layer.effect(ErrorsService, ErrorsService.make).pipe(
		Layer.provide(
			Layer.mergeAll(
				warehouseLive,
				OrgClickHouseRuntimeConfig.layer,
				errorActorsLive,
				errorWorkflowLive,
				ErrorPolicyService.layer,
				notificationDispatcherLive,
				InvestigationStarter.layer,
				InvestigationAlertHooks.noop,
				issueFixVerificationLive,
			),
		),
	)
	const signalPresenceLive = Layer.effect(SignalPresenceService, SignalPresenceService.make).pipe(
		Layer.provide(warehouseLive),
	)
	const onboardingChecklistLive = Layer.effect(
		OnboardingChecklistService,
		OnboardingChecklistService.make,
	).pipe(
		Layer.provide(
			Layer.mergeAll(
				LocalOrganizationServiceLive,
				OnboardingService.layer,
				signalPresenceLive,
				VcsRepository.layer,
				AlertSetupReads.layer,
				LocalOrgMembersServiceLive,
				OrgApiKeysService.layer,
				AutumnClient.layer,
				SupportChannelReads.layer,
				edgeCacheLive,
			),
		),
	)
	const setupAuditLive = Layer.effect(SetupAuditService, SetupAuditService.make).pipe(
		Layer.provide(
			Layer.mergeAll(
				warehouseLive,
				IntegrationInventoryService.layer,
				OnboardingService.layer,
				LocalOrganizationServiceLive,
				signalPresenceLive,
			),
		),
	)
	const telemetryReadLive = Layer.effect(TelemetryReadService, TelemetryReadService.make).pipe(
		Layer.provide(Layer.mergeAll(warehouseLive, queryServicesLive)),
	)
	const deploymentsLive = DeploymentsService.layer.pipe(
		Layer.provide(OrganizationFeatureFlagsService.allEnabled),
	)
	const sourceUsageLive = Layer.effect(SourceUsageService, SourceUsageService.make).pipe(
		Layer.provide(warehouseLive),
	)
	const localSourceRemovalLive = Layer.effect(
		SourceRemovalService,
		Effect.gen(function* () {
			const sources = yield* SourcesService
			return {
				remove: (orgId, sourceId) =>
					Effect.gen(function* () {
						const source = yield* sources.get(orgId, sourceId)
						if (source.kind === "integration") {
							return yield* new SourcePersistenceError({
								message:
									"Integration sources cannot be removed in local mode because their provider connection is not configured",
							})
						}
						return { source: yield* sources.delete(orgId, sourceId), cleanupScript: null }
					}),
			}
		}),
	).pipe(Layer.provide(SourcesService.layer))
	const ingestRulePreviewLive = Layer.effect(IngestRulePreviewService, IngestRulePreviewService.make).pipe(
		Layer.provide(warehouseLive),
	)
	const recommendationsLive = Layer.effect(
		RecommendationIssueService,
		RecommendationIssueService.make,
	).pipe(Layer.provide(warehouseLive))
	const localUptimeMonitorAllowanceLive = Layer.succeed(UptimeMonitorAllowance, {
		limit: () => Effect.succeedNone,
		track: () => Effect.void,
	})
	const uptimeMonitorsLive = Layer.effect(UptimeMonitorsService, UptimeMonitorsService.make).pipe(
		Layer.provide(localUptimeMonitorAllowanceLive),
	)
	const usersReadLive = Layer.effect(UsersReadService, UsersReadService.make).pipe(
		Layer.provide(warehouseLive),
	)
	const alertingLive = Layer.mergeAll(
		alertsLive,
		alertIncidentLifecycleLive,
		alertDestinationsLive,
		alertReadModelsLive,
		alertRulesLive,
		AlertIncidentAckService.layer,
		alertIncidentPagesLive,
		alertIncidentResolverLive,
		AlertSilencesService.layer,
		AlertMaintenanceWindowsService.layer,
		escalationChainsLive,
		alertFlowsLive,
		alertFlowBacktestLive,
		onCallSchedulesLive,
		slosLive,
		SmartAlertsShadowService.layer,
		errorActorsLive,
		errorWorkflowLive,
		errorReadModelsLive,
		errorMergeLive,
		errorsLive,
		investigationsLive,
		signalPresenceLive,
		telemetryReadLive,
		usersReadLive,
		deploymentsLive,
		SourcesService.layer,
		sourceUsageLive,
		localSourceRemovalLive,
		IngestRuleService.layer,
		ingestRulePreviewLive,
		RetentionService.layer,
		ProbeService.layer,
		recommendationsLive,
		uptimeMonitorsLive,
		AiTriageService.layer,
		OrgOpenRouterKeyService.layer,
		AgentFeedbackService.layer,
		McpConnectionsService.layer,
		MobileDevicesService.layer,
		LiveActivitiesService.layer,
		DeviceCredentialsService.layer,
		IngestAttributeMappingService.layer,
		OrgIngestKeysService.layer,
		LocalOrganizationServiceLive,
		promqlLive,
	)
	const alertSchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const alerts = yield* AlertsService
			const tick = (lane: "standard" | "long_query") =>
				alerts
					.runSchedulerTick(lane)
					.pipe(
						Effect.catchCause((cause) =>
							Cause.hasInterruptsOnly(cause)
								? Effect.interrupt
								: Effect.logWarning("local alert scheduler tick failed").pipe(
										Effect.annotateLogs({ error: Cause.pretty(cause) }),
									),
						),
					)
			const cycle = Effect.all([tick("standard"), tick("long_query")], { concurrency: 2 })
			yield* Effect.forkScoped(cycle.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(1)))))
		}),
	).pipe(Layer.provide(alertsLive))
	const dashboardWidgetDataLive = Layer.effect(
		DashboardWidgetDataService,
		DashboardWidgetDataService.make,
	).pipe(Layer.provide(Layer.mergeAll(queryServicesLive, warehouseLive, promqlLive)))
	const sessionReplayReadsLive = Layer.effect(SessionReplayReadService, SessionReplayReadService.make).pipe(
		Layer.provide(Layer.mergeAll(warehouseLive, queryServicesLive, ReplayBlobStore.layer)),
	)
	const optionalIntegrationSecretsLive = Layer.mergeAll(
		PlanetScaleOAuthClientSecret.layer,
		SupabaseOAuthClientSecret.layer,
		StatusDomainsApiToken.layer,
		SupportSlackBotToken.layer,
	).pipe(Layer.provide(config))
	const localObjectStoresLive = sourceMapBucketLayer(
		makeLocalObjectStore(join(options.dataDir, "object-store", "source-maps")),
	)
	const localFeaturePortsLive = Layer.mergeAll(
		DetectedIssueWriterLive,
		IntegrationCostLifecycle.noop,
		IntegrationSecurityLifecycle.noop,
		ProductEventsService.noop,
		optionalIntegrationSecretsLive,
		localStatusPages.storeLayer,
		localObjectStoresLive,
	)

	const servicesLive = Layer.mergeAll(
		warehouseLive,
		queryServicesLive,
		ApiKeysService.layer,
		AuthService.layer,
		CliDeviceAuthService.layer,
		McpOAuthService.layer,
		OrgMembershipService.layer,
		OrganizationRegionService.layer,
		PreviewSignInService.layer,
		SelfHostedLoginRateLimiter.layer,
		auditLogLive,
		telemetryReadsLive,
		sessionReplayReadsLive,
		dashboardWidgetDataLive,
		DashboardPersistenceService.layer,
		SharedDashboardService.layer,
		SavedViewsService.layer,
		LocalOrgMembersServiceLive,
		LocalRolesServiceLive,
		LocalMobilePushServiceLive,
		ShareRateLimiter.layer,
		alertingLive,
		chatAlertPosterLive,
		emailLive,
		orgProductLive,
		orgClickHouseLive,
		ReplayBlobStore.layer,
		alertSchedulerLive,
		AwsConnectionService.layer,
		AwsIngestService.layer,
		ChatWorkspaceService.layer,
		ExternalDataSourceServiceLive,
		GcpConnectorService.layer,
		PlanetScaleOAuthService.layer,
		PlanetScaleConnectionService.layer,
		PlanetScaleService.layer,
		ScrapeTargetRuntimeService.layer,
		ScrapeTargetsService.layer,
		OnboardingAgentRunService.layer,
		onboardingChecklistLive,
		setupAuditLive,
		SourceMapService.layer,
		StatusPageCustomDomainsService.layer,
		StatusPageSnapshotBuilder.layer,
		StatusPagesService.layer,
		StatusPagePublisher.layer,
		SupportChannelService.layer,
		RuntimeReleaseCatalog.layer,
		RuntimeAdvisoryCatalog.layer,
	).pipe(
		Layer.provideMerge(
			Layer.mergeAll(
				localFeaturePortsLive,
				platformLive,
				databaseLayer,
				alertRuntimeLive,
				OrganizationFeatureFlagsService.allEnabled,
				WarehouseConfig.layer,
				PreviewSigninKey.layer,
			),
		),
	)

	const integrationUnavailable = (provider: string) =>
		new IntegrationsValidationError({
			message: `${provider} connections are external-provider backed and are not available in this self-contained local build`,
		})
	const integrationUnconfigured = (provider: string) =>
		new IntegrationsConfigurationError({
			message: `${provider} OAuth is not configured in this self-contained local build`,
		})

	const HttpLocalIntegrationsLive = HttpApiBuilder.group(QueryApi, "integrations", (handlers) =>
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
				.handle("searchConsoleStart", () =>
					Effect.fail(integrationUnconfigured("Google Search Console")),
				)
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

	const HttpLocalBillingLive = HttpApiBuilder.group(QueryApi, "billing", (handlers) =>
		Effect.succeed(handlers.handle("getCustomer", () => Effect.succeed(localBillingCustomer))),
	)

	const authRoutes = HttpApiBuilder.layer(LocalAuthApi).pipe(
		Layer.provide(HttpAuthPublicLive),
		Layer.provide(HttpAuthLive),
		Layer.provide(HttpAuthSessionLive),
		Layer.provide(ApiErrorBoundaryLive),
	)
	const queryRoutes = HttpApiBuilder.layer(QueryApi).pipe(
		Layer.provide(HttpQueryEngineLive),
		Layer.provide(HttpSavedViewsLive),
		Layer.provide(HttpRolesLive),
		Layer.provide(HttpUsersInternalLive),
		Layer.provide(HttpSessionReplaysInternalLive),
		Layer.provide(HttpAiTriageLive),
		Layer.provide(HttpOpenRouterKeyLive),
		Layer.provide(HttpLocalBillingLive),
		Layer.provide(HttpLocalIntegrationsLive),
		Layer.provide(ApiErrorBoundaryLive),
	)
	const v2Routes = HttpApiBuilder.layer(LocalV2Api).pipe(
		Layer.provide(
			Layer.mergeAll(
				HttpV2DashboardsLive,
				HttpV2SessionReplaysLive,
				HttpV2AlertRulesLive,
				HttpV2AlertDestinationsLive,
				HttpV2AlertIncidentsLive,
				HttpV2AlertSilencesLive,
				HttpV2AlertMaintenanceWindowsLive,
				HttpV2AlertDeliveriesLive,
				HttpV2EscalationChainsLive,
				HttpV2AlertFlowsLive,
				HttpV2AlertFlowRunsLive,
				HttpV2OnCallSchedulesLive,
				HttpV2OnCallOverviewLive,
				HttpV2WidgetOnCallLive,
				HttpV2SlosLive,
				HttpV2SmartAlertsLive,
				HttpV2ErrorIssuesLive,
				HttpV2InvestigationsLive,
				HttpV2TelemetrySignalsLive,
				HttpV2TracesLive,
				HttpV2LogsLive,
				HttpV2MetricsLive,
				HttpV2ServicesLive,
				HttpV2ServiceMapLive,
				HttpV2EnvironmentsLive,
				HttpV2PrometheusLive,
				HttpV2ApiKeysLive,
				HttpV2AttributeMappingsLive,
				HttpV2AuditLogLive,
				HttpV2DeploymentsLive,
				HttpV2IngestKeysLive,
				HttpV2OrganizationLive,
				HttpV2UsersLive,
				HttpV2WidgetPagesLive,
				HttpV2WidgetSummaryLive,
				HttpV2SourcesLive,
				HttpV2IngestRulesLive,
				HttpV2RetentionLive,
				HttpV2ProbesLive,
				HttpV2ProbeReportsLive,
				HttpV2InstrumentationRecommendationsLive,
				HttpV2AgentFeedbackLive,
				HttpV2McpConnectionsLive,
				HttpV2MobileDevicesLive,
				HttpV2WidgetCredentialsLive,
				HttpV2DeviceCredentialsLive,
				HttpV2DeviceTokensLive,
				HttpV2SharePublicLive,
				HttpV2UptimeMonitorsLive,
				HttpV2DataSourcesLive,
				HttpV2AwsIntegrationsLive,
				HttpV2ChatIntegrationsLive,
				HttpV2GcpIntegrationsLive,
				HttpV2PlanetScaleIntegrationsLive,
				HttpV2OnboardingAgentRunLive,
				HttpV2OnboardingChecklistLive,
				HttpV2ScrapeTargetsLive,
				HttpV2InstrumentationAuditLive,
				HttpV2SourceMapsLive,
				HttpV2StatusPagesLive,
				HttpV2StatusPageIncidentsLive,
				HttpV2SupportChannelLive,
			),
		),
		Layer.provide(V2TransportErrorBoundaryLive),
		Layer.provideMerge(ApiAuthorizationV2Live),
		Layer.provideMerge(AuditLogService.layerMemory),
		Layer.provideMerge(ApiV2RateLimiter.layer),
	)
	const routes = Layer.mergeAll(
		authRoutes,
		queryRoutes,
		v2Routes,
		makeLocalSyncRouter(pglite),
		Layer.fresh(NotFoundRouter),
	).pipe(
		Layer.provideMerge(HttpRouter.cors(API_CORS_OPTIONS)),
		Layer.provideMerge(Layer.mergeAll(ApiAuthorizationLive, SessionAuthorizationLive)),
		Layer.provideMerge(servicesLive),
	)
	const { handler, dispose } = HttpRouter.toWebHandler(
		routes.pipe(Layer.provide(HttpServer.layerServices)),
		{
			disableLogger: true,
		},
	)
	return {
		handle: (request) => {
			const pathname = new URL(request.url).pathname
			return isLocalStatusPagePath(pathname)
				? localStatusPages.handle(request)
				: handler(request, Context.empty())
		},
		close: async () => {
			await dispose()
			await pglite.close()
		},
	}
}
