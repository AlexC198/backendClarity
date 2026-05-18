import { InquiryStatus } from '@/generated/prisma/client';
import { getFirmMemberContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';

const STATUS_VALUES = Object.values(InquiryStatus);
const ALLOWED_TRANSITIONS: Record<InquiryStatus, InquiryStatus[]> = {
	SUBMITTED: [InquiryStatus.REVIEWING],
	REVIEWING: [InquiryStatus.QUOTED],
	QUOTED: [InquiryStatus.ACCEPTED, InquiryStatus.CLOSED],
	ACCEPTED: [InquiryStatus.CLOSED],
	CLOSED: [],
};

function categoryFromSurvey(problemDescription: string | undefined): string | null {
	if (!problemDescription) return null;
	const match = problemDescription.match(/^\[([^\]]+)\]/);
	return match?.[1] ?? null;
}

function formatInquiry(inquiry: {
	id: string;
	status: InquiryStatus;
	createdAt: Date;
	buyer: {
		companyName: string | null;
		user: { fullName: string; email: string };
	};
	survey: {
		problemDescription: string;
		desiredOutcome: string;
		budgetMin: number | null;
		budgetMax: number | null;
		desiredTimeline: string | null;
	} | null;
	servicePackage: { title: string; category: string | null } | null;
	assignments: Array<{
		firmMember: { id: string; user: { fullName: string } };
	}>;
}) {
	const latestAssignment = inquiry.assignments[0];
	const survey = inquiry.survey;

	return {
		id: inquiry.id,
		status: inquiry.status,
		submittedAt: inquiry.createdAt.toISOString(),
		company: inquiry.buyer.companyName ?? 'Unknown company',
		contactName: inquiry.buyer.user.fullName,
		contactEmail: inquiry.buyer.user.email,
		project:
			survey?.problemDescription?.slice(0, 80) ??
			inquiry.servicePackage?.title ??
			'Inquiry',
		category:
			inquiry.servicePackage?.category ??
			categoryFromSurvey(survey?.problemDescription) ??
			null,
		budgetMin: survey?.budgetMin ?? null,
		budgetMax: survey?.budgetMax ?? null,
		desiredTimeline: survey?.desiredTimeline ?? null,
		assigneeId: latestAssignment?.firmMember.id ?? null,
		assignee: latestAssignment?.firmMember.user.fullName ?? null,
	};
}

export const firmInquiriesService = {
	async listForFirm(req: any, query: { status?: string }) {
		const { firmId, firm } = await getFirmMemberContext(req);

		const statusFilter =
			query.status && STATUS_VALUES.includes(query.status as InquiryStatus)
				? (query.status as InquiryStatus)
				: undefined;

		const inquiries = await prisma.inquiry.findMany({
			where: {
				firmId,
				...(statusFilter ? { status: statusFilter } : {}),
			},
			include: {
				buyer: {
					include: { user: true },
				},
				survey: true,
				servicePackage: true,
				assignments: {
					orderBy: { assignedAt: 'desc' },
					take: 1,
					include: {
						firmMember: {
							include: { user: true },
						},
					},
				},
			},
			orderBy: { createdAt: 'desc' },
		});
		const teamMembers = await prisma.firmMember.findMany({
			where: { firmId, isActive: true },
			include: { user: true },
			orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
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

		const openStatuses: InquiryStatus[] = [
			InquiryStatus.SUBMITTED,
			InquiryStatus.REVIEWING,
			InquiryStatus.QUOTED,
		];
		const openCount = inquiries.filter((i) =>
			openStatuses.includes(i.status),
		).length;

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			summary: {
				total: inquiries.length,
				open: openCount,
				counts,
			},
			teamMembers: teamMembers.map((m) => ({
				id: m.id,
				fullName: m.user.fullName,
				role: m.role,
			})),
			inquiries: inquiries.map(formatInquiry),
		};
	},

	async listAssignedForMember(req: any, query: { status?: string }) {
		const { firmId, firmMember, firm } = await getFirmMemberContext(req);

		const statusFilter =
			query.status && STATUS_VALUES.includes(query.status as InquiryStatus)
				? (query.status as InquiryStatus)
				: undefined;

		const inquiries = await prisma.inquiry.findMany({
			where: {
				firmId,
				...(statusFilter ? { status: statusFilter } : {}),
			},
			include: {
				buyer: {
					include: { user: true },
				},
				survey: true,
				servicePackage: true,
				assignments: {
					orderBy: { assignedAt: 'desc' },
					take: 1,
					include: {
						firmMember: {
							include: { user: true },
						},
					},
				},
			},
			orderBy: { createdAt: 'desc' },
		});
		const currentlyAssigned = inquiries.filter(
			(i) => i.assignments[0]?.firmMember.id === firmMember.id,
		);

		const counts = STATUS_VALUES.reduce(
			(acc, status) => {
				acc[status] = 0;
				return acc;
			},
			{} as Record<InquiryStatus, number>,
		);
		for (const row of currentlyAssigned) counts[row.status] += 1;
		const openStatuses: InquiryStatus[] = [
			InquiryStatus.SUBMITTED,
			InquiryStatus.REVIEWING,
			InquiryStatus.QUOTED,
		];
		const openCount = currentlyAssigned.filter((i) =>
			openStatuses.includes(i.status),
		).length;

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			member: {
				id: firmMember.id,
				role: firmMember.role,
			},
			summary: {
				total: currentlyAssigned.length,
				open: openCount,
				counts,
			},
			inquiries: currentlyAssigned.map(formatInquiry),
		};
	},

	async assignInquiryForFirm(
		req: any,
		inquiryId: string,
		assigneeMemberId: string,
		note?: string,
	) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== 'ADMIN') {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can assign inquiries',
			);
		}

		const [inquiry, targetMember] = await Promise.all([
			prisma.inquiry.findFirst({
				where: { id: inquiryId, firmId },
			}),
			prisma.firmMember.findFirst({
				where: { id: assigneeMemberId, firmId, isActive: true },
				include: { user: true },
			}),
		]);
		if (!inquiry) {
			throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Inquiry not found');
		}
		if (!targetMember) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Assignee must be an active member of your firm',
			);
		}

		const assignment = await prisma.inquiryAssignment.create({
			data: {
				inquiryId: inquiry.id,
				firmMemberId: targetMember.id,
				assignedById: firmMember.id,
				note: typeof note === 'string' ? note.trim() || null : null,
			},
		});

		return {
			id: inquiry.id,
			assigneeId: targetMember.id,
			assignee: targetMember.user.fullName,
			assignmentId: assignment.id,
		};
	},

	async updateStatusForFirm(
		req: any,
		inquiryId: string,
		nextStatusRaw: string,
		options?: { assignedOnly?: boolean },
	) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		const nextStatus = nextStatusRaw as InquiryStatus;

		if (!STATUS_VALUES.includes(nextStatus)) {
			throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'Invalid status');
		}

		const inquiry = await prisma.inquiry.findFirst({
			where: { id: inquiryId, firmId },
			include: {
				assignments: {
					orderBy: { assignedAt: 'desc' },
					take: 1,
				},
			},
		});

		if (!inquiry) {
			throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Inquiry not found');
		}

		if (options?.assignedOnly) {
			const latestAssignment = inquiry.assignments[0];
			if (
				firmMember.role !== 'ADMIN' &&
				latestAssignment?.firmMemberId !== firmMember.id
			) {
				throw new ApiError(
					Constants.HTTP_STATUS.FORBIDDEN,
					'Only assigned members can update this inquiry',
				);
			}
		}

		if (inquiry.status === nextStatus) {
			return {
				id: inquiry.id,
				status: inquiry.status,
			};
		}

		const allowed = ALLOWED_TRANSITIONS[inquiry.status] ?? [];
		if (!allowed.includes(nextStatus)) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Invalid status transition from ${inquiry.status} to ${nextStatus}`,
			);
		}

		const updated = await prisma.inquiry.update({
			where: { id: inquiry.id },
			data: { status: nextStatus },
		});

		return {
			id: updated.id,
			status: updated.status,
		};
	},
};
