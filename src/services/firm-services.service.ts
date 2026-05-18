import { FirmRole, SubscriptionStatus } from '@/generated/prisma/client';
import { getFirmMemberContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';

type CreateFirmServiceBody = {
	title?: string;
	description?: string;
	category?: string;
	priceMin?: number | string;
	priceMax?: number | string;
	timeline?: string;
	tags?: string[] | string;
};

type UpdateFirmServiceBody = {
	title?: string;
	description?: string | null;
	category?: string | null;
	priceMin?: number | string;
	priceMax?: number | string;
	timeline?: string | null;
	tags?: string[] | string;
};

function toCents(value: unknown, field: string): number {
	const n = Number(value);
	if (!Number.isFinite(n) || n < 0) {
		throw new ApiError(
			Constants.HTTP_STATUS.BAD_REQUEST,
			`${field} must be a non-negative number`,
		);
	}
	return Math.round(n * 100);
}

function normalizeTags(tags: CreateFirmServiceBody['tags']): string[] {
	if (!tags) return [];
	const values = Array.isArray(tags) ? tags : String(tags).split(',');
	return values
		.map((t) => String(t).trim())
		.filter(Boolean)
		.slice(0, 20);
}

function mapServiceRow(row: {
	id: string;
	title: string;
	description: string | null;
	category: string | null;
	priceMin: number;
	priceMax: number;
	timelineEstimate: string | null;
	tags: string[];
	isActive: boolean;
	createdAt: Date;
	updatedAt: Date;
}) {
	return {
		id: row.id,
		title: row.title,
		description: row.description,
		category: row.category,
		priceMin: row.priceMin,
		priceMax: row.priceMax,
		timeline: row.timelineEstimate,
		tags: row.tags,
		isActive: row.isActive,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}

async function getServiceForFirmOrThrow(firmId: string, serviceId: string) {
	const service = await prisma.servicePackage.findFirst({
		where: { id: serviceId, firmId },
	});

	if (!service) {
		throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Service not found');
	}

	return service;
}

function assertFirmAdmin(role: FirmRole) {
	if (role !== FirmRole.ADMIN) {
		throw new ApiError(
			Constants.HTTP_STATUS.FORBIDDEN,
			'Only account managers can manage services',
		);
	}
}

export const firmServicesService = {
	async listForFirm(req: any) {
		const { firmId, firm, firmMember } = await getFirmMemberContext(req);
		assertFirmAdmin(firmMember.role);

		const [subscription, services, activeServicesCount] = await Promise.all([
			prisma.subscription.findUnique({ where: { firmId } }),
			prisma.servicePackage.findMany({
				where: { firmId },
				orderBy: { createdAt: 'desc' },
			}),
			prisma.servicePackage.count({
				where: { firmId, isActive: true },
			}),
		]);

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			subscription: subscription
				? {
						plan: subscription.plan,
						serviceLimit: subscription.serviceLimit,
						servicesUsed: activeServicesCount,
					}
				: null,
			services: services.map(mapServiceRow),
		};
	},

	async createForFirm(req: any, body: CreateFirmServiceBody) {
		const { firmId, firm, firmMember } = await getFirmMemberContext(req);
		assertFirmAdmin(firmMember.role);

		const title = body.title?.trim();
		const timeline = body.timeline?.trim();
		if (!title) {
			throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'title is required');
		}
		if (!timeline) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'timeline is required',
			);
		}

		const priceMin = toCents(body.priceMin, 'priceMin');
		const priceMax = toCents(body.priceMax, 'priceMax');
		if (priceMax < priceMin) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'priceMax must be greater than or equal to priceMin',
			);
		}

		const [subscription, activeServicesCount] = await Promise.all([
			prisma.subscription.findUnique({ where: { firmId } }),
			prisma.servicePackage.count({
				where: { firmId, isActive: true },
			}),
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
			subscription.serviceLimit >= 0 &&
			activeServicesCount >= subscription.serviceLimit
		) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Service limit reached for ${subscription.plan} plan`,
			);
		}

		const created = await prisma.servicePackage.create({
			data: {
				firmId,
				title,
				description: body.description?.trim() || null,
				category: body.category?.trim() || null,
				timelineEstimate: timeline,
				priceMin,
				priceMax,
				tags: normalizeTags(body.tags),
				isActive: true,
			},
		});

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			subscription: {
				plan: subscription.plan,
				serviceLimit: subscription.serviceLimit,
				servicesUsed: activeServicesCount + 1,
			},
			service: mapServiceRow(created),
		};
	},

	async updateForFirm(req: any, serviceId: string, body: UpdateFirmServiceBody) {
		const { firmId, firm, firmMember } = await getFirmMemberContext(req);
		assertFirmAdmin(firmMember.role);
		const existing = await getServiceForFirmOrThrow(firmId, serviceId);

		const nextPriceMin =
			body.priceMin !== undefined
				? toCents(body.priceMin, 'priceMin')
				: existing.priceMin;
		const nextPriceMax =
			body.priceMax !== undefined
				? toCents(body.priceMax, 'priceMax')
				: existing.priceMax;

		if (nextPriceMax < nextPriceMin) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'priceMax must be greater than or equal to priceMin',
			);
		}

		const updated = await prisma.servicePackage.update({
			where: { id: existing.id },
			data: {
				...(body.title !== undefined ? { title: body.title.trim() } : {}),
				...(body.description !== undefined
					? { description: body.description?.trim() || null }
					: {}),
				...(body.category !== undefined
					? { category: body.category?.trim() || null }
					: {}),
				...(body.timeline !== undefined
					? { timelineEstimate: body.timeline?.trim() || null }
					: {}),
				...(body.tags !== undefined ? { tags: normalizeTags(body.tags) } : {}),
				...(body.priceMin !== undefined ? { priceMin: nextPriceMin } : {}),
				...(body.priceMax !== undefined ? { priceMax: nextPriceMax } : {}),
			},
		});

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			service: mapServiceRow(updated),
		};
	},

	async deactivateForFirm(req: any, serviceId: string) {
		const { firmId, firm, firmMember } = await getFirmMemberContext(req);
		assertFirmAdmin(firmMember.role);
		const existing = await getServiceForFirmOrThrow(firmId, serviceId);

		const deactivated = await prisma.servicePackage.update({
			where: { id: existing.id },
			data: { isActive: false },
		});

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			service: mapServiceRow(deactivated),
		};
	},
};

