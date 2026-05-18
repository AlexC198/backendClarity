import { InquiryStatus } from '@/generated/prisma/client';
import { getFirmMemberContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';

const PERIOD_DAYS = 30;
const MONTHS_TO_INCLUDE = 6;
const QUOTED_PIPELINE_STATUSES: InquiryStatus[] = [
	InquiryStatus.QUOTED,
	InquiryStatus.ACCEPTED,
	InquiryStatus.CLOSED,
];

function buildPeriodRange(days: number, endAt = new Date()) {
	const startAt = new Date(endAt.getTime() - days * 24 * 60 * 60 * 1000);
	return { startAt, endAt };
}

function calculatePercentChange(current: number, previous: number): number {
	if (previous <= 0) {
		return current > 0 ? 100 : 0;
	}
	return Number((((current - previous) / previous) * 100).toFixed(1));
}

function average(values: number[]): number {
	if (values.length === 0) return 0;
	const total = values.reduce((sum, value) => sum + value, 0);
	return total / values.length;
}

function startOfMonth(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, amount: number): Date {
	return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function monthLabel(date: Date): string {
	return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

async function countLeadsInRange(firmId: string, startAt: Date, endAt: Date) {
	return prisma.inquiry.count({
		where: {
			firmId,
			createdAt: {
				gte: startAt,
				lt: endAt,
			},
		},
	});
}

async function countViewsInRange(firmId: string, startAt: Date, endAt: Date) {
	return prisma.analyticsViewEvent.count({
		where: {
			firmId,
			viewedAt: {
				gte: startAt,
				lt: endAt,
			},
		},
	});
}

async function getAverageResponseTimeHours(
	firmId: string,
	startAt: Date,
	endAt: Date,
): Promise<number> {
	const inquiries = await prisma.inquiry.findMany({
		where: {
			firmId,
			createdAt: {
				gte: startAt,
				lt: endAt,
			},
		},
		select: {
			createdAt: true,
			quote: {
				orderBy: { createdAt: 'asc' },
				take: 1,
				select: { createdAt: true },
			},
		},
	});

	const responseTimesHours = inquiries
		.filter((inquiry) => inquiry.quote[0])
		.map((inquiry) => {
			const firstQuoteCreatedAt = inquiry.quote[0]!.createdAt.getTime();
			const inquiryCreatedAt = inquiry.createdAt.getTime();
			return (firstQuoteCreatedAt - inquiryCreatedAt) / (1000 * 60 * 60);
		})
		.filter((hours) => Number.isFinite(hours) && hours >= 0);

	return Number(average(responseTimesHours).toFixed(1));
}

async function getQuoteConversionRate(
	firmId: string,
	startAt: Date,
	endAt: Date,
): Promise<number> {
	const [totalLeads, quotedLeads] = await Promise.all([
		countLeadsInRange(firmId, startAt, endAt),
		prisma.inquiry.count({
			where: {
				firmId,
				createdAt: {
					gte: startAt,
					lt: endAt,
				},
				status: {
					in: QUOTED_PIPELINE_STATUSES,
				},
			},
		}),
	]);

	if (totalLeads === 0) return 0;
	return Number(((quotedLeads / totalLeads) * 100).toFixed(1));
}

export const firmAnalyticsService = {
	async trackView(body: {
		firmId?: string;
		firmSlug?: string;
		servicePackageId?: string;
	}) {
		const firmId = body.firmId?.trim();
		const firmSlug = body.firmSlug?.trim();
		const servicePackageId = body.servicePackageId?.trim();

		if (!firmId && !firmSlug) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'firmId or firmSlug is required',
			);
		}

		const firm = await prisma.consultingFirm.findFirst({
			where: {
				...(firmId ? { id: firmId } : { slug: firmSlug }),
				isActive: true,
			},
			select: { id: true, slug: true },
		});

		if (!firm) {
			throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Firm not found');
		}

		if (servicePackageId) {
			const servicePackage = await prisma.servicePackage.findFirst({
				where: {
					id: servicePackageId,
					firmId: firm.id,
					isActive: true,
				},
				select: { id: true },
			});

			if (!servicePackage) {
				throw new ApiError(
					Constants.HTTP_STATUS.BAD_REQUEST,
					'Invalid servicePackageId for this firm',
				);
			}
		}

		const event = await prisma.$transaction(async (tx) => {
			if (servicePackageId) {
				await tx.servicePackage.update({
					where: { id: servicePackageId },
					data: {
						viewCount: {
							increment: 1,
						},
					},
				});
			}

			return tx.analyticsViewEvent.create({
				data: {
					firmId: firm.id,
					servicePackageId: servicePackageId ?? null,
				},
				select: {
					viewedAt: true,
				},
			});
		});

		return {
			tracked: true,
			firmId: firm.id,
			firmSlug: firm.slug,
			servicePackageId: servicePackageId ?? null,
			viewedAt: event.viewedAt.toISOString(),
		};
	},

	async getSummary(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);
		const currentPeriod = buildPeriodRange(PERIOD_DAYS);
		const previousPeriod = {
			startAt: new Date(
				currentPeriod.startAt.getTime() - PERIOD_DAYS * 24 * 60 * 60 * 1000,
			),
			endAt: currentPeriod.startAt,
		};

		const [
			currentViews,
			previousViews,
			currentLeads,
			previousLeads,
			currentResponseHours,
			previousResponseHours,
			currentQuoteConversionRate,
			previousQuoteConversionRate,
		] = await Promise.all([
			countViewsInRange(firmId, currentPeriod.startAt, currentPeriod.endAt),
			countViewsInRange(firmId, previousPeriod.startAt, previousPeriod.endAt),
			countLeadsInRange(firmId, currentPeriod.startAt, currentPeriod.endAt),
			countLeadsInRange(firmId, previousPeriod.startAt, previousPeriod.endAt),
			getAverageResponseTimeHours(firmId, currentPeriod.startAt, currentPeriod.endAt),
			getAverageResponseTimeHours(
				firmId,
				previousPeriod.startAt,
				previousPeriod.endAt,
			),
			getQuoteConversionRate(firmId, currentPeriod.startAt, currentPeriod.endAt),
			getQuoteConversionRate(firmId, previousPeriod.startAt, previousPeriod.endAt),
		]);

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			period: {
				currentStart: currentPeriod.startAt.toISOString(),
				currentEnd: currentPeriod.endAt.toISOString(),
				previousStart: previousPeriod.startAt.toISOString(),
				previousEnd: previousPeriod.endAt.toISOString(),
			},
			summary: {
				totalViews: {
					value: currentViews,
					changePct: calculatePercentChange(currentViews, previousViews),
				},
				totalLeads: {
					value: currentLeads,
					changePct: calculatePercentChange(currentLeads, previousLeads),
				},
				avgResponseTimeHours: {
					value: currentResponseHours,
					changePct: calculatePercentChange(
						previousResponseHours,
						currentResponseHours,
					),
				},
				quoteConversionRate: {
					value: currentQuoteConversionRate,
					changePct: calculatePercentChange(
						currentQuoteConversionRate,
						previousQuoteConversionRate,
					),
				},
			},
		};
	},

	async getTrends(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);
		const currentMonthStart = startOfMonth(new Date());
		const firstMonthStart = addMonths(currentMonthStart, -(MONTHS_TO_INCLUDE - 1));

		const months = Array.from({ length: MONTHS_TO_INCLUDE }).map((_, index) =>
			addMonths(firstMonthStart, index),
		);

		const trends = await Promise.all(
			months.map(async (monthStart) => {
				const monthEnd = addMonths(monthStart, 1);
				const [leads, views] = await Promise.all([
					countLeadsInRange(firmId, monthStart, monthEnd),
					countViewsInRange(firmId, monthStart, monthEnd),
				]);

				return {
					month: monthLabel(monthStart),
					leads,
					views,
				};
			}),
		);

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			trends,
		};
	},

	async getServices(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);
		const services = await prisma.servicePackage.findMany({
			where: { firmId, isActive: true },
			select: {
				id: true,
				title: true,
				category: true,
				viewCount: true,
			},
			orderBy: { title: 'asc' },
		});

		const serviceViewCounts = await prisma.analyticsViewEvent.groupBy({
			by: ['servicePackageId'],
			where: {
				firmId,
				servicePackageId: { not: null },
			},
			_count: { servicePackageId: true },
		});

		const servicesWithLeads = await Promise.all(
			services.map(async (service) => {
				const leads = await prisma.inquiry.count({
					where: {
						firmId,
						servicePackageId: service.id,
					},
				});

				return {
					id: service.id,
					title: service.title,
					category: service.category,
					views:
						serviceViewCounts.find(
							(row) => row.servicePackageId === service.id,
						)?._count.servicePackageId ?? service.viewCount,
					leads,
				};
			}),
		);

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			services: servicesWithLeads,
		};
	},

	async getPipeline(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);
		const statusCounts = await prisma.inquiry.groupBy({
			by: ['status'],
			where: { firmId },
			_count: { status: true },
		});

		const pipeline = Object.values(InquiryStatus).map((status) => {
			const match = statusCounts.find((item) => item.status === status);
			return {
				stage: status,
				count: match?._count.status ?? 0,
			};
		});

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			pipeline,
		};
	},
};
