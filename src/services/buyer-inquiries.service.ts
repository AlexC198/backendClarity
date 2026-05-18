import { InquiryStatus, Role } from '@/generated/prisma/client';
import {
	assertAuthenticated,
	getBuyerContext,
	getClaimsFromReq,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';

const STATUS_VALUES = Object.values(InquiryStatus);

type CreateInquiryBody = {
	firmId?: string;
	firmSlug?: string;
	servicePackageId?: string;
	companyName?: string;
	companySize?: number;
	contactName?: string;
	category?: string;
	problemDescription?: string;
	desiredOutcome?: string;
	problemDuration?: string;
	currentTools?: string;
	budgetMin?: number;
	budgetMax?: number;
	desiredTimeline?: string;
	preferredComms?: string;
};

function toCents(value: unknown): number | null {
	if (value === undefined || value === null || value === '') return null;
	const n = Number(value);
	if (!Number.isFinite(n) || n < 0) {
		throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'Invalid budget amount');
	}
	return Math.round(n * 100);
}

function formatProblemDescription(category: string | undefined, description: string) {
	const trimmedCategory = category?.trim();
	if (!trimmedCategory) return description;
	return `[${trimmedCategory}] ${description}`;
}

async function ensureBuyerForSubmit(req: any, body: CreateInquiryBody) {
	assertAuthenticated(req);

	const claims = await getClaimsFromReq(req);
	const auth0Id = claims.sub;
	const email = claims.email;
	const name =
		claims.name ??
		claims.nickname ??
		(typeof email === 'string' ? email.split('@')[0] : undefined);

	if (!auth0Id || !email) {
		throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
	}

	const contactName = body.contactName?.trim();
	const companyName = body.companyName?.trim();
	const companySize =
		body.companySize !== undefined && body.companySize !== null
			? Number(body.companySize)
			: undefined;

	const user = await prisma.user.upsert({
		where: { auth0Id },
		update: {
			email,
			...(contactName ? { fullName: contactName } : {}),
			role: Role.BUYER,
		},
		create: {
			auth0Id,
			email,
			fullName: contactName ?? name ?? 'Auth0 User',
			role: Role.BUYER,
		},
		include: { buyer: true, firmMember: true },
	});

	if (user.firmMember) {
		throw new ApiError(
			Constants.HTTP_STATUS.FORBIDDEN,
			'Firm accounts cannot submit buyer inquiries',
		);
	}

	let buyer = user.buyer;
	if (!buyer) {
		buyer = await prisma.buyer.create({
			data: {
				userId: user.id,
				companyName: companyName ?? null,
				companySize:
					companySize !== undefined && Number.isFinite(companySize)
						? companySize
						: null,
			},
		});
	} else if (companyName || companySize !== undefined) {
		buyer = await prisma.buyer.update({
			where: { id: buyer.id },
			data: {
				...(companyName ? { companyName } : {}),
				...(companySize !== undefined && Number.isFinite(companySize)
					? { companySize }
					: {}),
			},
		});
	}

	return { user, buyer };
}

export const buyerInquiriesService = {
	async createInquiry(req: any, body: CreateInquiryBody) {
		const firmSlug = body.firmSlug?.trim();
		const firmId = body.firmId?.trim();
		if (!firmSlug && !firmId) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'firmSlug or firmId is required',
			);
		}

		const problemDescription = body.problemDescription?.trim();
		const desiredOutcome = body.desiredOutcome?.trim();
		if (!problemDescription || !desiredOutcome) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'problemDescription and desiredOutcome are required',
			);
		}

		const desiredTimeline = body.desiredTimeline?.trim();
		if (!desiredTimeline) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'desiredTimeline is required',
			);
		}

		const budgetMin = toCents(body.budgetMin);
		if (budgetMin === null) {
			throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'budgetMin is required');
		}
		const budgetMax = toCents(body.budgetMax);

		const { buyer } = await ensureBuyerForSubmit(req, body);

		const firm = await prisma.consultingFirm.findFirst({
			where: {
				isActive: true,
				...(firmId ? { id: firmId } : { slug: firmSlug }),
			},
		});

		if (!firm) {
			throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Firm not found');
		}

		let servicePackageId: string | undefined;
		if (body.servicePackageId) {
			const servicePackage = await prisma.servicePackage.findFirst({
				where: {
					id: body.servicePackageId,
					firmId: firm.id,
					isActive: true,
				},
			});
			if (!servicePackage) {
				throw new ApiError(
					Constants.HTTP_STATUS.BAD_REQUEST,
					'Invalid service package for this firm',
				);
			}
			servicePackageId = servicePackage.id;
		}

		const inquiry = await prisma.$transaction(async (tx) => {
			const created = await tx.inquiry.create({
				data: {
					buyerId: buyer.id,
					firmId: firm.id,
					servicePackageId: servicePackageId ?? null,
					status: InquiryStatus.SUBMITTED,
				},
			});

			await tx.inquirySurvey.create({
				data: {
					inquiryId: created.id,
					problemDescription: formatProblemDescription(
						body.category,
						problemDescription,
					),
					desiredOutcome,
					problemDuration: body.problemDuration?.trim() || null,
					currentTools: body.currentTools?.trim() || null,
					budgetMin,
					budgetMax,
					desiredTimeline,
					preferredComms: body.preferredComms?.trim() || null,
				},
			});

			return created;
		});

		return {
			id: inquiry.id,
			status: inquiry.status,
			submittedAt: inquiry.createdAt.toISOString(),
			firm: {
				id: firm.id,
				name: firm.name,
				slug: firm.slug,
			},
		};
	},

	async listForBuyer(req: any, query: { status?: string }) {
		const { buyerId } = await getBuyerContext(req);

		const statusFilter =
			query.status && STATUS_VALUES.includes(query.status as InquiryStatus)
				? (query.status as InquiryStatus)
				: undefined;

		const inquiries = await prisma.inquiry.findMany({
			where: {
				buyerId,
				...(statusFilter ? { status: statusFilter } : {}),
			},
			include: {
				firm: true,
				survey: true,
				servicePackage: true,
			},
			orderBy: { createdAt: 'desc' },
		});

		const counts = STATUS_VALUES.reduce(
			(acc, status) => {
				acc[status] = 0;
				return acc;
			},
			{} as Record<InquiryStatus, number>,
		);

		for (const row of inquiries) {
			counts[row.status] += 1;
		}

		const activeStatuses: InquiryStatus[] = [
			InquiryStatus.SUBMITTED,
			InquiryStatus.REVIEWING,
			InquiryStatus.QUOTED,
		];
		const activeCount = inquiries.filter((i) =>
			activeStatuses.includes(i.status),
		).length;

		return {
			summary: {
				total: inquiries.length,
				active: activeCount,
				counts,
			},
			inquiries: inquiries.map((inquiry) => ({
				id: inquiry.id,
				status: inquiry.status,
				submittedAt: inquiry.createdAt.toISOString(),
				firm: {
					id: inquiry.firm.id,
					name: inquiry.firm.name,
					slug: inquiry.firm.slug,
				},
				serviceTitle: inquiry.servicePackage?.title ?? null,
				project:
					inquiry.survey?.problemDescription?.slice(0, 100) ??
					inquiry.servicePackage?.title ??
					'Quote request',
				budgetMin: inquiry.survey?.budgetMin ?? null,
				budgetMax: inquiry.survey?.budgetMax ?? null,
				desiredTimeline: inquiry.survey?.desiredTimeline ?? null,
			})),
		};
	},
};
