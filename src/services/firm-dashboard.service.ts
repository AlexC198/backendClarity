import { InquiryStatus } from '@/generated/prisma/client';
import { getFirmMemberContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const OPEN_STATUSES: InquiryStatus[] = [
	InquiryStatus.SUBMITTED,
	InquiryStatus.REVIEWING,
	InquiryStatus.QUOTED,
];

export const firmDashboardService = {
	async getSummary(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);

		const [openInquiries, quotesSent, activeServices, teamMembers] =
			await Promise.all([
				prisma.inquiry.count({
					where: {
						firmId,
						status: { in: OPEN_STATUSES },
					},
				}),
				prisma.quote.count({
					where: {
						inquiry: { firmId },
					},
				}),
				prisma.servicePackage.count({
					where: { firmId, isActive: true },
				}),
				prisma.firmMember.count({
					where: { firmId, isActive: true },
				}),
			]);

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			summary: {
				openInquiries,
				quotesSent,
				activeServices,
				teamMembers,
			},
		};
	},
};

