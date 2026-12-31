import { BillingCustomer, CurrentTenant, EndpointAccess, MapleInternalApi } from "@maple/domain/http"
import { OPENROUTER_BYOK_FEATURE_ID, STARTUP_PLAN_ID } from "@maple/domain/billing"
import { STORAGE_FEATURE_IDS } from "@maple/domain/storage-pricing"
import { Effect } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"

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
	.add(MapleInternalApi.groups.integrations)

export const HttpLocalBillingLive = HttpApiBuilder.group(QueryApi, "billing", (handlers) =>
	Effect.succeed(handlers.handle("getCustomer", () => Effect.succeed(localBillingCustomer))),
)
