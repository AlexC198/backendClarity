import { prisma } from '@/lib/prisma';
import {
	getFirmListFromCache,
	invalidateFirmListCache,
	setFirmListCache,
} from '@/lib/firm-list-cache';

export type PublicServiceListItem = {
	id: string;
	title: string;
	description: string | null;
	category: string | null;
	priceMin: number;
	priceMax: number;
	timeline: string | null;
	tags: string[];
};

export type PublicFirmListItem = {
	id: string;
	name: string;
	slug: string;
	description: string | null;
	industries: string[];
	location: string | null;
	websiteUrl: string | null;
	logoUrl: string | null;
	isVerified: boolean;
	serviceCount: number;
	services?: PublicServiceListItem[];
};

export type PublicFirmListResult = {
	firms: PublicFirmListItem[];
	cached: boolean;
	cachedAt: string | null;
};

async function loadFirmsFromDatabase(): Promise<PublicFirmListItem[]> {
	const rows = await prisma.consultingFirm.findMany({
		where: { isActive: true },
		orderBy: [{ isVerified: 'desc' }, { name: 'asc' }],
		select: {
			id: true,
			name: true,
			slug: true,
			description: true,
			industries: true,
			location: true,
			websiteUrl: true,
			logoUrl: true,
			isVerified: true,
			_count: {
				select: {
					servicePackages: {
						where: { isActive: true },
					},
				},
			},
		},
	});

	return rows.map((firm) => ({
		id: firm.id,
		name: firm.name,
		slug: firm.slug,
		description: firm.description,
		industries: firm.industries,
		location: firm.location,
		websiteUrl: firm.websiteUrl,
		logoUrl: firm.logoUrl,
		isVerified: firm.isVerified,
		serviceCount: firm._count.servicePackages,
	}));
}

async function loadActiveServicesForFirmIds(
	firmIds: string[],
): Promise<Map<string, PublicServiceListItem[]>> {
	if (firmIds.length === 0) return new Map();

	const rows = await prisma.servicePackage.findMany({
		where: { firmId: { in: firmIds }, isActive: true },
		orderBy: [{ category: 'asc' }, { title: 'asc' }],
		select: {
			id: true,
			firmId: true,
			title: true,
			description: true,
			category: true,
			priceMin: true,
			priceMax: true,
			timelineEstimate: true,
			tags: true,
		},
	});

	const byFirm = new Map<string, PublicServiceListItem[]>();
	for (const row of rows) {
		const item: PublicServiceListItem = {
			id: row.id,
			title: row.title,
			description: row.description,
			category: row.category,
			priceMin: row.priceMin,
			priceMax: row.priceMax,
			timeline: row.timelineEstimate,
			tags: row.tags,
		};
		const list = byFirm.get(row.firmId) ?? [];
		list.push(item);
		byFirm.set(row.firmId, list);
	}
	return byFirm;
}

export const firmsCatalogService = {
	invalidateCache: invalidateFirmListCache,

	async getPublicFirm(slugOrId: string): Promise<PublicFirmListItem | null> {
		const row = await prisma.consultingFirm.findFirst({
			where: {
				isActive: true,
				OR: [{ id: slugOrId }, { slug: slugOrId }],
			},
			select: {
				id: true,
				name: true,
				slug: true,
				description: true,
				industries: true,
				location: true,
				websiteUrl: true,
				logoUrl: true,
				isVerified: true,
				_count: {
					select: {
						servicePackages: {
							where: { isActive: true },
						},
					},
				},
			},
		});

		if (!row) return null;

		const base: PublicFirmListItem = {
			id: row.id,
			name: row.name,
			slug: row.slug,
			description: row.description,
			industries: row.industries,
			location: row.location,
			websiteUrl: row.websiteUrl,
			logoUrl: row.logoUrl,
			isVerified: row.isVerified,
			serviceCount: row._count.servicePackages,
		};

		const servicesByFirm = await loadActiveServicesForFirmIds([row.id]);
		return {
			...base,
			services: servicesByFirm.get(row.id) ?? [],
		};
	},

	async listPublicFirms(options?: {
		refresh?: boolean;
		includeServices?: boolean;
	}): Promise<PublicFirmListResult> {
		const includeServices = options?.includeServices ?? false;

		if (!options?.refresh && !includeServices) {
			const hit = getFirmListFromCache<PublicFirmListItem[]>();
			if (hit) {
				return {
					firms: hit.data,
					cached: true,
					cachedAt: hit.meta.cachedAt,
				};
			}
		}

		let firms = await loadFirmsFromDatabase();

		if (includeServices) {
			const servicesByFirm = await loadActiveServicesForFirmIds(
				firms.map((f) => f.id),
			);
			firms = firms.map((firm) => ({
				...firm,
				services: servicesByFirm.get(firm.id) ?? [],
			}));
		}

		const cachedAt = new Date().toISOString();

		if (!includeServices) {
			setFirmListCache(firms);
		}

		return {
			firms,
			cached: false,
			cachedAt,
		};
	},
};
