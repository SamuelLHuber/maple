import { Layer } from "effect"

import { HttpV2DashboardsLive } from "./dashboards.http"
import { HttpV2SessionReplaysLive } from "./session-replays.http"
import { HttpV2AlertRulesLive } from "./alert-rules.http"
import { HttpV2AlertDestinationsLive } from "./alert-destinations.http"
import { HttpV2AlertIncidentsLive } from "./alert-incidents.http"
import { HttpV2AlertSilencesLive } from "./alert-silences.http"
import { HttpV2AlertMaintenanceWindowsLive } from "./alert-maintenance-windows.http"
import { HttpV2AlertDeliveriesLive } from "./alert-deliveries.http"
import { HttpV2EscalationChainsLive } from "./escalation-chains.http"
import { HttpV2AlertFlowRunsLive, HttpV2AlertFlowsLive } from "./alert-flows.http"
import { HttpV2OnCallSchedulesLive } from "./oncall-schedules.http"
import { HttpV2OnCallOverviewLive, HttpV2WidgetOnCallLive } from "./oncall-overview.http"
import { HttpV2SlosLive } from "./slos.http"
import { HttpV2SmartAlertsLive } from "./smart-alerts.http"
import { HttpV2ErrorIssuesLive } from "./error-issues.http"
import { HttpV2InvestigationsLive } from "./investigations.http"
import { HttpV2TelemetrySignalsLive } from "./telemetry-signals.http"
import {
	HttpV2EnvironmentsLive,
	HttpV2LogsLive,
	HttpV2MetricsLive,
	HttpV2ServiceMapLive,
	HttpV2ServicesLive,
	HttpV2TracesLive,
} from "./telemetry.http"
import { HttpV2PrometheusLive } from "./prometheus.http"
import { HttpV2ApiKeysLive } from "./api-keys.http"
import { HttpV2AttributeMappingsLive } from "./attribute-mappings.http"
import { HttpV2AuditLogLive } from "./audit-log.http"
import { HttpV2DeploymentsLive } from "./deployments.http"
import { HttpV2IngestKeysLive } from "./ingest-keys.http"
import { HttpV2OrganizationLive } from "./organization.http"
import { HttpV2UsersLive } from "./users.http"
import { HttpV2WidgetPagesLive } from "./widget-pages.http"
import { HttpV2WidgetSummaryLive } from "./widget-summary.http"
import { HttpV2SourcesLive } from "./sources.http"
import { HttpV2IngestRulesLive } from "./ingest-rules.http"
import { HttpV2RetentionLive } from "./retention.http"
import { HttpV2ProbesLive, HttpV2ProbeReportsLive } from "./probes.http"
import { HttpV2InstrumentationRecommendationsLive } from "./recommendations.http"
import { HttpV2AgentFeedbackLive } from "./agent-feedback.http"
import { HttpV2McpConnectionsLive } from "./mcp-connections.http"
import { HttpV2MobileDevicesLive } from "./mobile-devices.http"
import { HttpV2WidgetCredentialsLive } from "./widget-credentials.http"
import { HttpV2DeviceCredentialsLive, HttpV2DeviceTokensLive } from "./device-credentials.http"
import { HttpV2SharePublicLive } from "./share.http"
import { HttpV2UptimeMonitorsLive } from "./uptime-monitors.http"
import { HttpV2DataSourcesLive } from "./data-sources.http"
import { HttpV2AwsIntegrationsLive } from "./integrations-aws.http"
import { HttpV2ChatIntegrationsLive } from "./integrations-chat.http"
import { HttpV2GcpIntegrationsLive } from "./integrations-gcp.http"
import { HttpV2PlanetScaleIntegrationsLive } from "./integrations.http"
import { HttpV2OnboardingAgentRunLive } from "./onboarding-agent-run.http"
import { HttpV2OnboardingChecklistLive } from "./onboarding-checklist.http"
import { HttpV2ScrapeTargetsLive } from "./scrape-targets.http"
import { HttpV2InstrumentationAuditLive } from "./setup-audit.http"
import { HttpV2SourceMapsLive } from "./source-maps.http"
import { HttpV2StatusPageIncidentsLive, HttpV2StatusPagesLive } from "./status-pages.http"
import { HttpV2SupportChannelLive } from "./support-channel.http"

export const HttpV2RouteImplementationsLive = Layer.mergeAll(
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
)
