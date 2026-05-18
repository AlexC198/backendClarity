import { FirmRole, Role, SubscriptionStatus } from '@/generated/prisma/client';
import { Constants } from '@/config/constants';
import { getFirmMemberContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';

type UpdateFirmProfileBody = {
	name?: string;
	description?: string;
	industries?: string[] | string;
	location?: string;
	contactEmail?: string;
	websiteUrl?: string;
};

type AddTeamMemberBody = {
	fullName?: string;
	email?: string;
	title?: string;
	specialties?: string[] | string;
	role?: FirmRole;
};

function parseList(input: string[] | string | undefined): string[] {
	if (!input) return [];
	const arr = Array.isArray(input) ? input : String(input).split(',');
	return arr.map((v) => v.trim()).filter(Boolean);
}

export const firmProfileService = {
	async getMyProfile(req: any) {
		const { firmId } = await getFirmMemberContext(req);

		const [firm, members, subscription] = await Promise.all([
			prisma.consultingFirm.findUnique({
				where: { id: firmId },
			}),
			prisma.firmMember.findMany({
				where: { firmId, isActive: true },
				include: { user: true },
				orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
			}),
			prisma.subscription.findUnique({ where: { firmId } }),
		]);

		if (!firm) {
			throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Firm not found');
		}

		const accountManager =
			members.find((m) => m.role === FirmRole.ADMIN) ?? members[0] ?? null;

		return {
			firm: {
				id: firm.id,
				name: firm.name,
				slug: firm.slug,
				description: firm.description,
				industries: firm.industries,
				location: firm.location,
				contactEmail: firm.contactEmail,
				websiteUrl: firm.websiteUrl,
			},
			accountManager: accountManager
				? {
						id: accountManager.id,
						fullName: accountManager.user.fullName,
						email: accountManager.user.email,
						title: accountManager.title,
					}
				: null,
			team: members.map((m) => ({
				id: m.id,
				fullName: m.user.fullName,
				email: m.user.email,
				role: m.role,
				title: m.title,
				specialties: m.specialties,
			})),
			subscription: subscription
				? {
						plan: subscription.plan,
						teamSeatLimit: subscription.teamSeatLimit,
						seatsUsed: members.length,
					}
				: null,
		};
	},

	async updateMyProfile(req: any, body: UpdateFirmProfileBody) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can update firm profile',
			);
		}

		const updated = await prisma.consultingFirm.update({
			where: { id: firmId },
			data: {
				...(body.name !== undefined ? { name: body.name.trim() } : {}),
				...(body.description !== undefined
					? { description: body.description?.trim() || null }
					: {}),
				...(body.industries !== undefined
					? { industries: parseList(body.industries) }
					: {}),
				...(body.location !== undefined
					? { location: body.location?.trim() || null }
					: {}),
				...(body.contactEmail !== undefined
					? { contactEmail: body.contactEmail.trim() }
					: {}),
				...(body.websiteUrl !== undefined
					? { websiteUrl: body.websiteUrl?.trim() || null }
					: {}),
			},
		});

		return {
			firm: {
				id: updated.id,
				name: updated.name,
				slug: updated.slug,
				description: updated.description,
				industries: updated.industries,
				location: updated.location,
				contactEmail: updated.contactEmail,
				websiteUrl: updated.websiteUrl,
			},
		};
	},

	async addTeamMember(req: any, body: AddTeamMemberBody) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can add team members',
			);
		}

		const fullName = String(body.fullName ?? '').trim();
		const email = String(body.email ?? '').trim().toLowerCase();
		if (!fullName || !email) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'fullName and email are required',
			);
		}

		const [subscription, activeMemberCount] = await Promise.all([
			prisma.subscription.findUnique({ where: { firmId } }),
			prisma.firmMember.count({ where: { firmId, isActive: true } }),
		]);

		if (!subscription) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'No active subscription found for this firm',
			);
		}

		const usableStatuses: SubscriptionStatus[] = [
			SubscriptionStatus.ACTIVE,
			SubscriptionStatus.TRIALING,
			SubscriptionStatus.PAST_DUE,
		];
		if (!usableStatuses.includes(subscription.status)) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'No active subscription found for this firm',
			);
		}

		if (
			subscription.teamSeatLimit >= 0 &&
			activeMemberCount >= subscription.teamSeatLimit
		) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Team seat limit reached for current plan',
			);
		}

		const existingUser = await prisma.user.findUnique({
			where: { email },
			include: { firmMember: true },
		});

		if (existingUser?.firmMember && existingUser.firmMember.firmId !== firmId) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'User already belongs to another firm',
			);
		}

		let userId = existingUser?.id;
		if (!userId) {
			const createdUser = await prisma.user.create({
				data: {
					auth0Id: `invited|${firmId}|${email}`,
					fullName,
					email,
					role: Role.FIRM_USER,
				},
			});
			userId = createdUser.id;
		} else if (existingUser && existingUser.role !== Role.FIRM_USER) {
			await prisma.user.update({
				where: { id: userId },
				data: { role: Role.FIRM_USER, fullName },
			});
		}

		const existingMember = await prisma.firmMember.findUnique({
			where: { userId },
		});
		if (existingMember?.firmId === firmId && existingMember.isActive) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'User is already on this team',
			);
		}
		if (existingMember?.firmId === firmId && !existingMember.isActive) {
			const reactivated = await prisma.firmMember.update({
				where: { id: existingMember.id },
				data: {
					isActive: true,
					role: body.role === FirmRole.ADMIN ? FirmRole.ADMIN : FirmRole.MEMBER,
					title: body.title?.trim() || null,
					specialties: parseList(body.specialties),
				},
				include: { user: true },
			});

			return {
				member: {
					id: reactivated.id,
					fullName: reactivated.user.fullName,
					email: reactivated.user.email,
					role: reactivated.role,
					title: reactivated.title,
					specialties: reactivated.specialties,
				},
			};
		}

		const member = await prisma.firmMember.create({
			data: {
				firmId,
				userId,
				role: body.role === FirmRole.ADMIN ? FirmRole.ADMIN : FirmRole.MEMBER,
				title: body.title?.trim() || null,
				specialties: parseList(body.specialties),
				isActive: true,
			},
			include: { user: true },
		});

		return {
			member: {
				id: member.id,
				fullName: member.user.fullName,
				email: member.user.email,
				role: member.role,
				title: member.title,
				specialties: member.specialties,
			},
		};
	},

	async removeTeamMember(req: any, memberId: string) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can remove team members',
			);
		}

		const target = await prisma.firmMember.findFirst({
			where: { id: memberId, firmId, isActive: true },
			include: { user: true },
		});
		if (!target) {
			throw new ApiError(
				Constants.HTTP_STATUS.NOT_FOUND,
				'Team member not found',
			);
		}

		if (target.id === firmMember.id) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'You cannot remove your own account',
			);
		}

		if (target.role === FirmRole.ADMIN) {
			const activeAdminCount = await prisma.firmMember.count({
				where: { firmId, isActive: true, role: FirmRole.ADMIN },
			});
			if (activeAdminCount <= 1) {
				throw new ApiError(
					Constants.HTTP_STATUS.BAD_REQUEST,
					'At least one active admin must remain on the team',
				);
			}
		}

		const removed = await prisma.firmMember.update({
			where: { id: target.id },
			data: { isActive: false },
			include: { user: true },
		});

		return {
			member: {
				id: removed.id,
				fullName: removed.user.fullName,
				email: removed.user.email,
				role: removed.role,
			},
		};
	},
};

