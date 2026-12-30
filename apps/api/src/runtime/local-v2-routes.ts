import { Layer } from "effect"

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
