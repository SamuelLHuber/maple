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
	SourcePersistenceError,
} from "@maple/domain/http"
import {
	makeWarehouseExecutor,
	type WarehouseQueryServiceApi,
	type WarehouseSqlClient,
} from "@maple/query-engine/execution"
import { BucketCacheService } from "@maple/query-engine/caching"
import {
	Cause,
	Clock,
	ConfigProvider,
	Context,
	Duration,
	Effect,
	Layer,
	Option,
	Result,
	Schedule,
	String as Str,
} from "effect"
import { FetchHttpClient, HttpRouter, HttpServer } from "effect/http"
import { HttpApi, HttpApiBuilder } from "effect/http-api"
import { Database } from "@maple/backend-platform/DatabaseLive"
import { makeDatabaseFromInstance } from "@maple/backend-testing/DatabasePgliteLive"
import {
	ApnsPrivateKey,
	CloudflareOAuthClientSecret,
	GithubAppClientSecret,
	GithubAppPrivateKey,
	GithubAppWebhookSecret,
	LinearOAuthClientSecret,
	PlanetScaleOAuthClientSecret,
	PreviewSigninKey,
	SandboxInternalServiceToken,
	SearchConsoleClientSecret,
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
import { InvestigationAlertHooks } from "@maple/backend-errors/investigation-alert-hooks"
import { NotificationDispatcher } from "@maple/backend-notifications/NotificationDispatcher"
import { LinearIssueTracker } from "@maple/backend-notifications/LinearIssueTracker"
import { LinearOAuthService } from "@maple/backend-integrations/oauth/LinearOAuthService"
import { GoogleOAuthService } from "@maple/backend-integrations/oauth/GoogleOAuthService"
import { SearchConsoleService } from "@maple/backend-integrations/SearchConsoleService"
import { SearchConsoleImportService } from "@maple/backend-integrations/SearchConsoleImportService"
import { RailwayMetricsService } from "@maple/backend-integrations/RailwayMetricsService"
import { CloudflareAnalyticsService } from "@maple/backend-integrations/CloudflareAnalyticsService"
import { CloudflareOAuthService } from "@maple/backend-integrations/oauth/CloudflareOAuthService"
import { SupabaseConnectionService } from "@maple/backend-integrations/SupabaseConnectionService"
import { SupabaseInsightsService } from "@maple/backend-integrations/SupabaseInsightsService"
import { SupabaseLogsService } from "@maple/backend-integrations/SupabaseLogsService"
import { SupabaseOAuthService } from "@maple/backend-integrations/oauth/SupabaseOAuthService"
import { VercelIntegrationService } from "@maple/backend-integrations/VercelIntegrationService"
import { VcsSyncService } from "@maple/backend-vcs/VcsSyncService"
import { VcsScheduledSyncService } from "@maple/backend-vcs/VcsScheduledSyncService"
import { VcsServicesLive } from "@maple/backend-vcs/layers"
import { pullRequestEventSinkFanout } from "@maple/backend-vcs/PullRequestEventSink"
import { CiTraceSinkLive } from "@maple/backend-vcs/ci-traces/CiTraceService"
import { DependencyScanSinkLive } from "@maple/backend-security/dependency-scan/DependencyScanner"
import { RepoScanSinkFromSandbox } from "@maple/backend-security/repo-scan/live"
import { PrReviewService } from "@maple/backend-pr-review/PrReviewService"
import { PrReviewTelemetryService } from "@maple/backend-pr-review/telemetry/PrReviewTelemetryService"
import { FindingEmbedder } from "@maple/backend-pr-review/FindingEmbedder"
import { prReviewPullRequestHandler } from "@maple/backend-pr-review/pull-request-review-handler"
import {
	PullRequestChecklistSinkLive,
	PullRequestCiApprovalSinkLive,
	PullRequestCommentSinkLive,
} from "@maple/backend-pr-review/pull-request-comment-handler"
import { SandboxFetcher } from "@maple/backend-platform/bindings"
import { AuditTrailEventSinkLive, AuditTrailService } from "@maple/backend-core/audit-trail/AuditTrailService"
import { fixVerificationPullRequestHandler } from "@maple/backend-errors/pull-request-sink-live"
import { PullRequestLookupLive } from "@maple/backend-errors/pull-request-lookup-live"
import {
	LocalQueueLanes,
	LocalQueueProducersLive,
	localQueueRetryDelaySeconds,
	retryLocalMessage,
} from "./local-queues"
import { FleetConnectionService } from "@maple/backend-security/device-security/FleetConnectionService"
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
import { MobilePushService } from "@maple/backend-notifications/push/MobilePushService"
import { LiveActivitiesService } from "@maple/backend-notifications/push/LiveActivitiesService"
import { DeviceCredentialsService } from "@maple/backend-core/auth/DeviceCredentialsService"
import { AiTriageService } from "@maple/backend-errors/AiTriageService"
import { UptimeMonitorsService } from "@maple/backend-alerting/uptime/UptimeMonitorsService"
import { UptimeMonitorAllowance } from "@maple/backend-alerting/uptime/UptimeMonitorAllowance"
import { OrgOpenRouterKeyService } from "@maple/backend-core/org/OrgOpenRouterKeyService"
import { WarehouseConfig } from "@maple/backend-platform/WarehouseConfig"
import { SlosService } from "@maple/backend-alerting/slos/SlosService"
import { AlertMaintenanceWindowsService } from "@maple/backend-alerting/AlertMaintenanceWindowsService"
import { AlertsService } from "@maple/backend-alerting/AlertsService"
import { UptimeAlertSource } from "@maple/backend-alerting/uptime/UptimeAlertSource"
import { SloAlertSource } from "@maple/backend-alerting/slos/SloAlertSource"
import { SloReadService } from "@maple/backend-alerting/slos/SloReadService"
import { CostBudgetSource, makeCostBudgetSource } from "@maple/backend-cost/CostBudgetSource"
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
import { HttpIntegrationsLive } from "../routes/internal/integrations.http"
import { VcsWebhookRouter } from "../routes/webhooks/vcs.http"
import { PlanetScaleWebhookRouter } from "../routes/webhooks/planetscale.http"
import { processPlanetScaleWebhookBatch } from "../planetscale-webhook-runtime"
import { SavedViewsService } from "../services/saved-views/SavedViewsService"
import { NotFoundRouter } from "../routes/not-found.http"
import { IntegrationsCallbackRouter } from "../routes/integrations-callback.http"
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
import { PlanetScaleConnectionService } from "@maple/backend-integrations/PlanetScaleConnectionService"
import { PlanetScaleOAuthService } from "@maple/backend-integrations/oauth/PlanetScaleOAuthService"
import { PlanetScaleWebhookService } from "@maple/backend-integrations/PlanetScaleWebhookService"
import { PlanetScaleWebhookQueue } from "@maple/backend-integrations/planetscale/PlanetScaleWebhookQueue"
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
import { HttpV2RouteImplementationsLive } from "./local-v2-routes"
import { HttpLocalBillingLive, QueryApi } from "./local-internal-api"
import {
	LocalOrganizationServiceLive,
	LocalOrgMembersServiceLive,
	LocalRolesServiceLive,
} from "./local-directory"
import { LocalAlertDestinationDeliveryLive } from "./local-alerting"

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

/** Compose the real Maple API services against the embedded control plane and warehouse. */
export const makeLocalApiComposition = async (
	options: LocalApiCompositionOptions,
): Promise<LocalApiComposition> => {
	const ingestEncryptionKey = ensureLocalSecret(options.dataDir, "control-plane-secret")
	const sessionSigningSecret = ensureLocalSecret(options.dataDir, "session-signing-secret")
	const config = ConfigProvider.layer(
		ConfigProvider.fromUnknown({
			...process.env,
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
	const auditTrailLive = Layer.effect(AuditTrailService, AuditTrailService.make).pipe(
		Layer.provide(warehouseLive),
	)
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
	const optionalIntegrationSecretsLive = Layer.mergeAll(
		ApnsPrivateKey.layer,
		CloudflareOAuthClientSecret.layer,
		GithubAppClientSecret.layer,
		GithubAppPrivateKey.layer,
		GithubAppWebhookSecret.layer,
		LinearOAuthClientSecret.layer,
		SandboxInternalServiceToken.layer,
		SearchConsoleClientSecret.layer,
		PlanetScaleOAuthClientSecret.layer,
		SupabaseOAuthClientSecret.layer,
		StatusDomainsApiToken.layer,
		SupportSlackBotToken.layer,
	).pipe(Layer.provide(config))

	const orgProductLive = OrgProductService.layer.pipe(Layer.provide(platformLive))
	const integrationDependencyLive = Layer.mergeAll(
		platformLive,
		databaseLayer,
		optionalIntegrationSecretsLive,
	)
	const vcsDependencyLive = Layer.mergeAll(
		integrationDependencyLive,
		warehouseLive,
		LocalQueueProducersLive,
		Layer.succeed(SandboxFetcher, Option.none()),
	)
	const vcsServicesLive = VcsServicesLive.pipe(Layer.provide(vcsDependencyLive))
	const pullRequestLookupLive = PullRequestLookupLive.pipe(Layer.provide(vcsDependencyLive))
	const deliveryProvidersLive = Layer.mergeAll(
		LinearOAuthService.layer,
		LinearIssueTracker.layer,
		MobilePushService.layer,
	).pipe(Layer.provide(integrationDependencyLive))
	const googleOAuthLive = GoogleOAuthService.layer.pipe(Layer.provide(integrationDependencyLive))
	const searchConsoleProvidersLive = Layer.mergeAll(
		googleOAuthLive,
		SearchConsoleService.layer,
		Layer.effect(SearchConsoleImportService, SearchConsoleImportService.make).pipe(
			Layer.provide(Layer.mergeAll(platformLive, databaseLayer, warehouseLive, googleOAuthLive)),
		),
	).pipe(Layer.provide(integrationDependencyLive))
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
		deliveryProvidersLive,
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
		Layer.provide(deliveryProvidersLive),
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
				auditTrailLive,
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
	).pipe(Layer.provide(Layer.mergeAll(errorActorsLive, errorWorkflowLive, pullRequestLookupLive)))
	const auditEventSinkLive = AuditTrailEventSinkLive.pipe(Layer.provide(auditTrailLive))
	const prReviewTelemetryLive = Layer.effect(PrReviewTelemetryService, PrReviewTelemetryService.make).pipe(
		Layer.provide(Layer.mergeAll(databaseLayer, warehouseLive)),
	)
	const prReviewLive = Layer.effect(PrReviewService, PrReviewService.make).pipe(
		Layer.provide(prReviewTelemetryLive),
		Layer.provide(VcsRepository.layer),
		Layer.provide(vcsServicesLive),
		Layer.provide(vcsDependencyLive),
		Layer.provide(FindingEmbedder.none),
	)
	const pullRequestEventSinkLive = pullRequestEventSinkFanout<
		IssueFixVerificationService | PrReviewService
	>([
		{ name: "fix-verification", handler: fixVerificationPullRequestHandler },
		{ name: "pr-review", handler: prReviewPullRequestHandler },
	]).pipe(Layer.provide(issueFixVerificationLive), Layer.provide(prReviewLive))
	const vcsSyncLive = VcsSyncService.layer.pipe(
		Layer.provide(pullRequestEventSinkLive),
		Layer.provide(PullRequestCommentSinkLive),
		Layer.provide(PullRequestCiApprovalSinkLive),
		Layer.provide(PullRequestChecklistSinkLive.pipe(Layer.provide(prReviewLive))),
		Layer.provide(auditEventSinkLive),
		Layer.provide(CiTraceSinkLive),
		Layer.provide(DependencyScanSinkLive),
		Layer.provide(RepoScanSinkFromSandbox),
		Layer.provide(vcsServicesLive),
		Layer.provide(vcsDependencyLive),
		Layer.provide(FindingEmbedder.none),
	)
	const vcsQueueWorkersLive = Layer.effectDiscard(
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
									const retried = yield* retryLocalMessage(
										laneName,
										message,
										delaySeconds,
										3,
									)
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
	).pipe(Layer.provide(Layer.mergeAll(vcsSyncLive, vcsDependencyLive)))
	const planetScaleWebhookWorkerLive = Layer.effectDiscard(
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
							messages: [delivery as never],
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
							if (!retried)
								yield* Effect.logWarning("local PlanetScale webhook retries exhausted")
						}
					}),
				),
			)
		}),
	).pipe(Layer.provide(Layer.mergeAll(databaseLayer, vcsDependencyLive)))
	const vcsScheduledSyncLive = VcsScheduledSyncService.layer.pipe(Layer.provide(vcsDependencyLive))
	const vcsSchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const scheduled = yield* VcsScheduledSyncService
			const syncTick = scheduled.runScheduledSync.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local scheduled VCS sync failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			const auditTick = scheduled.runRuleSuiteScan.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local VCS audit scan failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			yield* Effect.forkScoped(syncTick.pipe(Effect.schedule(Schedule.spaced(Duration.hours(12)))))
			yield* Effect.forkScoped(auditTick.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(15)))))
		}),
	).pipe(Layer.provide(vcsScheduledSyncLive))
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
	const awsIngestLive = Layer.effect(AwsIngestService, AwsIngestService.make).pipe(
		Layer.provide(Layer.mergeAll(databaseLayer, warehouseLive)),
	)
	const tokenIntegrationProvidersLive = Layer.mergeAll(
		RailwayMetricsService.layer,
		FleetConnectionService.layer,
	).pipe(Layer.provide(integrationDependencyLive))
	const cloudflareOAuthLive = CloudflareOAuthService.layer.pipe(Layer.provide(integrationDependencyLive))
	const cloudflareAnalyticsLive = Layer.effect(
		CloudflareAnalyticsService,
		CloudflareAnalyticsService.make,
	).pipe(
		Layer.provide(OrgIngestKeysService.layer),
		Layer.provide(
			Layer.mergeAll(integrationDependencyLive, warehouseLive, orgClickHouseLive, cloudflareOAuthLive),
		),
	)
	const cloudflareProvidersLive = Layer.mergeAll(cloudflareOAuthLive, cloudflareAnalyticsLive)
	const supabaseProvidersLive = Layer.mergeAll(
		SupabaseOAuthService.layer,
		SupabaseConnectionService.layer,
		SupabaseLogsService.layer,
		SupabaseInsightsService.layer,
	).pipe(Layer.provide(integrationDependencyLive))
	const vercelProvidersLive = VercelIntegrationService.layer.pipe(
		Layer.provide(Layer.mergeAll(integrationDependencyLive, IntegrationCostLifecycle.noop)),
	)
	const railwaySchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const railway = yield* RailwayMetricsService
			const tick = railway.pollAllOrgs.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local Railway metrics poll failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			yield* Effect.forkScoped(tick.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(1)))))
		}),
	).pipe(Layer.provide(tokenIntegrationProvidersLive))
	const cloudflareSchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const cloudflare = yield* CloudflareAnalyticsService
			const tick = cloudflare.pollAllOrgs.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local Cloudflare analytics poll failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			yield* Effect.forkScoped(tick.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(1)))))
		}),
	).pipe(Layer.provide(cloudflareProvidersLive))
	const vercelSchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const vercel = yield* VercelIntegrationService
			const tick = vercel.pollAllOrgs.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local Vercel poll failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			yield* Effect.forkScoped(tick.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(1)))))
		}),
	).pipe(Layer.provide(vercelProvidersLive))
	const supabaseSchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const connections = yield* SupabaseConnectionService
			const logs = yield* SupabaseLogsService
			const insights = yield* SupabaseInsightsService
			const tick = Effect.all([connections.discoverAllOrgs, logs.pollAllOrgs, insights.pollAllOrgs], {
				concurrency: 3,
			}).pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local Supabase poll failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			yield* Effect.forkScoped(tick.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(1)))))
		}),
	).pipe(Layer.provide(supabaseProvidersLive))
	const searchConsoleSchedulerLive = Layer.effectDiscard(
		Effect.gen(function* () {
			const importer = yield* SearchConsoleImportService
			const tick = importer.pollAllSites.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("local Search Console import tick failed").pipe(
								Effect.annotateLogs({ error: Cause.pretty(cause) }),
							),
				),
			)
			yield* Effect.forkScoped(tick.pipe(Effect.schedule(Schedule.spaced(Duration.minutes(1)))))
		}),
	).pipe(Layer.provide(searchConsoleProvidersLive))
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
		deliveryProvidersLive,
		ShareRateLimiter.layer,
		alertingLive,
		chatAlertPosterLive,
		emailLive,
		orgProductLive,
		orgClickHouseLive,
		ReplayBlobStore.layer,
		alertSchedulerLive,
		searchConsoleSchedulerLive,
		railwaySchedulerLive,
		cloudflareSchedulerLive,
		vercelSchedulerLive,
		supabaseSchedulerLive,
		AwsConnectionService.layer,
		awsIngestLive,
		ChatWorkspaceService.layer,
		ExternalDataSourceServiceLive,
		GcpConnectorService.layer,
		searchConsoleProvidersLive,
		tokenIntegrationProvidersLive,
		cloudflareProvidersLive,
		supabaseProvidersLive,
		vercelProvidersLive,
		vcsServicesLive,
		vcsSyncLive,
		vcsQueueWorkersLive,
		vcsSchedulerLive,
		auditTrailLive,
		PlanetScaleOAuthService.layer,
		PlanetScaleWebhookService.layer,
		PlanetScaleWebhookQueue.layer,
		planetScaleWebhookWorkerLive,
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
				LocalQueueProducersLive,
				platformLive,
				databaseLayer,
				alertRuntimeLive,
				OrganizationFeatureFlagsService.allEnabled,
				WarehouseConfig.layer,
				PreviewSigninKey.layer,
			),
		),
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
		Layer.provide(HttpIntegrationsLive),
		Layer.provide(ApiErrorBoundaryLive),
	)
	const v2Routes = HttpApiBuilder.layer(LocalV2Api).pipe(
		Layer.provide(HttpV2RouteImplementationsLive),
		Layer.provide(V2TransportErrorBoundaryLive),
		Layer.provideMerge(ApiAuthorizationV2Live),
		Layer.provideMerge(AuditLogService.layerMemory),
		Layer.provideMerge(ApiV2RateLimiter.layer),
	)
	const routes = Layer.mergeAll(
		authRoutes,
		queryRoutes,
		v2Routes,
		IntegrationsCallbackRouter,
		VcsWebhookRouter,
		PlanetScaleWebhookRouter,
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
