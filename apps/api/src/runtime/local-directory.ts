import {
	OrgMembersService,
	type OrgMember,
	type OrgMembersServiceApi,
} from "@maple/backend-core/org/OrgMembersService"
import { OrganizationService, type OrganizationServiceApi } from "@maple/backend-core/org/OrganizationService"
import {
	BuiltInRoleResponse,
	OrgMemberResponse,
	OrgMembersResponse,
	OrganizationProviderError,
	RoleListResponse,
	RoleMemberResponse,
	RoleMembersResponse,
	RolesUnavailableError,
} from "@maple/domain/http"
import * as Policy from "@maple/domain/policy"
import { UserId } from "@maple/primitives"
import { Array as Arr, Clock, Effect, Layer, Record as Rec, Schema } from "effect"
import { RolesService, type RolesServiceApi } from "../services/roles/RolesService"

const rootUserId = Schema.decodeSync(UserId)("root")

const rootMember: OrgMember = {
	userId: "root",
	email: "root@local",
	name: "Root",
	imageUrl: null,
	role: "root",
}

const rootResponse = new RoleMemberResponse({
	userId: rootUserId,
	name: "Root",
	identifier: "root@local",
	imageUrl: null,
})

const rootPermissions = Rec.keys(Policy.permissions)

const unavailable = (feature: string) =>
	Effect.fail(
		new RolesUnavailableError({
			message: `${feature} are not available in single-user local mode`,
		}),
	)

/** The single local user as the members/roles directory. Writes that need a multi-user directory are explicit residuals. */
export const LocalOrgMembersServiceLive = Layer.succeed(OrgMembersService, {
	listMembers: () => Effect.succeed([rootMember]),
	listOrganizationsOf: () =>
		Effect.succeed([{ orgId: "local", name: "Local", createdAtMs: 0, membersCount: 1 }]),
	listMemberActivity: () =>
		Effect.succeed([
			{
				name: "Root",
				role: "root",
				joinedAtMs: 0,
				lastSignInAtMs: null,
				lastActiveAtMs: null,
			},
		]),
	resolveMembers: (_orgId, userIds) =>
		Effect.succeed(
			Arr.map(
				Arr.filter(userIds, (userId) => userId === "root"),
				() => rootMember,
			),
		),
} satisfies OrgMembersServiceApi)

const builtInResponse = (role: (typeof Policy.builtInRoles)[number]) =>
	new BuiltInRoleResponse({
		clerkKey: role.clerkKey,
		label: role.label,
		summary: role.summary,
		permissions: [...role.permissions],
		memberCount: role.role === "admin" ? 1 : 0,
	})

export const LocalRolesServiceLive = Layer.succeed(RolesService, {
	list: () =>
		Effect.succeed(
			new RoleListResponse({
				builtIn: Arr.map(Policy.builtInRoles, builtInResponse),
				custom: [],
				customRoleLimit: 0,
				holders: { admin: [rootResponse] },
			}),
		),
	directory: () =>
		Effect.succeed(
			new OrgMembersResponse({
				members: [
					new OrgMemberResponse({
						userId: rootUserId,
						name: "Root",
						identifier: "root@local",
						imageUrl: null,
						permissions: [...rootPermissions],
					}),
				],
			}),
		),
	members: (_tenant, roleKey) =>
		Effect.succeed(
			new RoleMembersResponse({
				members: roleKey === "admin" || roleKey === "org:admin" ? [rootResponse] : [],
			}),
		),
	create: () => unavailable("Custom roles"),
	update: () => unavailable("Custom roles"),
	delete: () => unavailable("Custom roles"),
	setMemberRole: () => unavailable("Member role changes"),
	settleMembership: () => Effect.succeed({ permissions: rootPermissions }),
} satisfies RolesServiceApi)

/** The one local organization is real; multi-organization provisioning is a cloud directory operation. */
export const LocalOrganizationServiceLive = Layer.succeed(OrganizationService, {
	create: () =>
		Effect.fail(
			new OrganizationProviderError({
				message: "Local mode runs a single organization; organization creation is not available",
			}),
		),
	chooseRegion: () =>
		Effect.fail(
			new OrganizationProviderError({
				message: "Local mode has no region selection",
			}),
		),
	retrieve: (orgId) =>
		Effect.map(Clock.currentTimeMillis, (createdAtMs) => ({
			id: orgId,
			name: "Local",
			slug: "local",
			imageUrl: null,
			createdAtMs,
		})),
} satisfies OrganizationServiceApi)
