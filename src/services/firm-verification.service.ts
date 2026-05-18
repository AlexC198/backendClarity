import crypto from 'node:crypto';
import { FirmRole } from '@/generated/prisma/client';
import { Constants } from '@/config/constants';
import { getFirmMemberContext } from '@/lib/auth';
import { invalidateFirmListCache } from '@/lib/firm-list-cache';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';
import config from '@/config/environment';
import logger from '@/utils/logger';

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const DOMAIN_REGEX = /^(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.[A-Za-z0-9-]{1,63})+$/;

function normalizeDomain(input: unknown): string | null {
	if (typeof input !== 'string') return null;
	const trimmed = input.trim().toLowerCase();
	if (!trimmed) return null;
	if (!DOMAIN_REGEX.test(trimmed)) return null;
	return trimmed;
}

function getDomainFromEmail(email: string | null | undefined): string | null {
	if (!email) return null;
	const at = email.lastIndexOf('@');
	if (at === -1) return null;
	const domain = email.slice(at + 1).trim().toLowerCase();
	return domain || null;
}

function buildVerificationLink(token: string): string {
	const base = config.clientUrl.replace(/\/$/, '');
	return `${base}/verify-firm?token=${encodeURIComponent(token)}`;
}

type VerificationStatus = {
	isVerified: boolean;
	verifiedDomain: string | null;
	pendingVerifiedDomain: string | null;
	hasActiveRequest: boolean;
	tokenExpiresAt: string | null;
};

function buildStatusFromFirm(firm: {
	isVerified: boolean;
	verifiedDomain: string | null;
	pendingVerifiedDomain: string | null;
	verificationToken: string | null;
	verificationTokenExpiresAt: Date | null;
}): VerificationStatus {
	const now = Date.now();
	const expiresAt = firm.verificationTokenExpiresAt?.getTime() ?? null;
	const hasActiveRequest =
		Boolean(firm.verificationToken) &&
		expiresAt !== null &&
		expiresAt > now;
	return {
		isVerified: firm.isVerified,
		verifiedDomain: firm.verifiedDomain,
		pendingVerifiedDomain: firm.pendingVerifiedDomain,
		hasActiveRequest,
		tokenExpiresAt: hasActiveRequest
			? firm.verificationTokenExpiresAt!.toISOString()
			: null,
	};
}

export const firmVerificationService = {
	async getStatus(req: any): Promise<{
		firm: { id: string; name: string; slug: string };
		verification: VerificationStatus;
	}> {
		const { firmId, firm } = await getFirmMemberContext(req);
		const fresh = await prisma.consultingFirm.findUniqueOrThrow({
			where: { id: firmId },
			select: {
				isVerified: true,
				verifiedDomain: true,
				pendingVerifiedDomain: true,
				verificationToken: true,
				verificationTokenExpiresAt: true,
			},
		});
		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			verification: buildStatusFromFirm(fresh),
		};
	},

	async requestVerification(
		req: any,
		body: { domain?: string },
	): Promise<{
		verification: VerificationStatus;
		verificationLink: string;
		verifyAddress: string;
	}> {
		const { firmId, firmMember, user } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can request firm verification',
			);
		}

		const domain = normalizeDomain(body.domain);
		if (!domain) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'A valid domain (e.g. acme.com) is required',
			);
		}

		const adminDomain = getDomainFromEmail(user.email);
		if (adminDomain !== domain) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Your account email (${user.email ?? 'unknown'}) does not match the domain ${domain}. Sign in with an email at that domain to request verification.`,
			);
		}

		const token = crypto.randomUUID();
		const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS);

		const updated = await prisma.consultingFirm.update({
			where: { id: firmId },
			data: {
				pendingVerifiedDomain: domain,
				verificationToken: token,
				verificationTokenExpiresAt: expiresAt,
			},
			select: {
				isVerified: true,
				verifiedDomain: true,
				pendingVerifiedDomain: true,
				verificationToken: true,
				verificationTokenExpiresAt: true,
			},
		});

		const verificationLink = buildVerificationLink(token);

		logger.info(
			{ firmId, domain, verifyAddress: user.email, verificationLink },
			'[firm-verification] verification link generated (would be emailed in production)',
		);

		return {
			verification: buildStatusFromFirm(updated),
			verificationLink,
			verifyAddress: user.email ?? '',
		};
	},

	async confirmVerification({ token }: { token?: string }): Promise<{
		firm: { id: string; name: string; slug: string };
		verification: VerificationStatus;
	}> {
		const trimmed = typeof token === 'string' ? token.trim() : '';
		if (!trimmed) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'A verification token is required',
			);
		}

		const firm = await prisma.consultingFirm.findUnique({
			where: { verificationToken: trimmed },
		});

		if (!firm) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Verification token is invalid or has already been used',
			);
		}

		if (
			!firm.verificationTokenExpiresAt ||
			firm.verificationTokenExpiresAt.getTime() < Date.now()
		) {
			await prisma.consultingFirm.update({
				where: { id: firm.id },
				data: {
					verificationToken: null,
					verificationTokenExpiresAt: null,
					pendingVerifiedDomain: null,
				},
			});
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Verification token has expired. Please request a new one.',
			);
		}

		if (!firm.pendingVerifiedDomain) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Verification token has no associated pending domain',
			);
		}

		const updated = await prisma.consultingFirm.update({
			where: { id: firm.id },
			data: {
				isVerified: true,
				verifiedDomain: firm.pendingVerifiedDomain,
				pendingVerifiedDomain: null,
				verificationToken: null,
				verificationTokenExpiresAt: null,
			},
			select: {
				id: true,
				name: true,
				slug: true,
				isVerified: true,
				verifiedDomain: true,
				pendingVerifiedDomain: true,
				verificationToken: true,
				verificationTokenExpiresAt: true,
			},
		});

		invalidateFirmListCache();

		return {
			firm: { id: updated.id, name: updated.name, slug: updated.slug },
			verification: buildStatusFromFirm(updated),
		};
	},
};
