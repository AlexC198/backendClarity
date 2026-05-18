import {
	FirmRole,
	Role,
} from '@/generated/prisma/client';
import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';
import { invalidateFirmListCache } from '@/lib/firm-list-cache';
import { prisma } from '@/lib/prisma';

type Auth0Claims = {
	sub?: string;
	email?: string;
	name?: string;
	nickname?: string;
};

type TeamMemberInput = {
	fullName?: string;
	email?: string;
	title?: string;
	specialties?: string[] | string;
	role?: FirmRole;
};

function normalizeEmail(email: unknown): string | null {
	if (typeof email !== 'string') return null;
	const value = email.trim().toLowerCase();
	return value || null;
}

const slugify = (value: string): string => {
	const normalized = value
		.trim()
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '');

	const slug = normalized
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+/, '')
		.replace(/-+$/, '');

	return slug || 'firm';
};

function getClaimsFromReq(req: any): Promise<Auth0Claims> {
	const oidc = req?.oidc;
	const idTokenClaims = oidc?.idTokenClaims;

	if (oidc?.user && typeof oidc.user === 'object') {
		return Promise.resolve(oidc.user as Auth0Claims);
	}

	if (idTokenClaims && typeof idTokenClaims === 'object') {
		return Promise.resolve(idTokenClaims as Auth0Claims);
	}

	if (typeof oidc?.fetchUserInfo === 'function') {
		return oidc
			.fetchUserInfo()
			.then((u: any) => u as Auth0Claims)
			.catch(() => ({}));
	}

	return Promise.resolve({});
}

function assertAuthenticated(req: any) {
	if (!req?.oidc?.isAuthenticated || !req.oidc.isAuthenticated()) {
		throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
	}
}

export const onboardingService = {
	async getMe(req: any) {
		if (!req?.oidc?.isAuthenticated || !req.oidc.isAuthenticated()) {
			return {
				authenticated: false,
				user: null,
			};
		}

		const claims = await getClaimsFromReq(req);
		const auth0Id = claims.sub;
		if (!auth0Id) {
			return {
				authenticated: false,
				user: null,
			};
		}

		const email = normalizeEmail(claims.email);
		const name =
			claims.name ??
			claims.nickname ??
			(typeof email === 'string' ? email.split('@')[0] : undefined) ??
			'Auth0 User';

		const userId = await prisma.$transaction(async (tx) => {
			const existingByAuth0 = await tx.user.findUnique({
				where: { auth0Id },
				select: { id: true },
			});
			if (existingByAuth0) {
				if (email) {
					await tx.user.update({
						where: { id: existingByAuth0.id },
						data: { email, fullName: String(name) },
					});
				}
				return existingByAuth0.id;
			}

			if (email) {
				const existingByEmail = await tx.user.findUnique({
					where: { email },
					select: { id: true, auth0Id: true },
				});
				if (existingByEmail) {
					if (
						existingByEmail.auth0Id.startsWith('invited|') ||
						existingByEmail.auth0Id.trim() === ''
					) {
						await tx.user.update({
							where: { id: existingByEmail.id },
							data: { auth0Id, email, fullName: String(name) },
						});
					}
					return existingByEmail.id;
				}

				const created = await tx.user.create({
					data: {
						auth0Id,
						email,
						fullName: String(name),
						role: Role.GUEST,
					},
					select: { id: true },
				});
				return created.id;
			}

			const created = await tx.user.create({
				data: {
					auth0Id,
					email: `${auth0Id.replace(/[^a-zA-Z0-9]/g, '_')}@placeholder.local`,
					fullName: String(name),
					role: Role.GUEST,
				},
				select: { id: true },
			});
			return created.id;
		});

		const user = await prisma.user.findUnique({
			where: { id: userId },
			include: {
				buyer: true,
				firmMember: {
					include: {
						firm: true,
					},
				},
			},
		});

		return {
			authenticated: true,
			user: user
				? {
						id: user.id,
						auth0Id: user.auth0Id,
						email: user.email,
						fullName: user.fullName,
						role: user.role,
						buyer: user.buyer
							? {
									id: user.buyer.id,
									companyName: user.buyer.companyName,
									companySize: user.buyer.companySize,
								}
							: null,
						firmMember: user.firmMember
							? {
									id: user.firmMember.id,
									role: user.firmMember.role,
									title: user.firmMember.title,
									firm: {
										id: user.firmMember.firm.id,
										name: user.firmMember.firm.name,
										slug: user.firmMember.firm.slug,
									},
								}
							: null,
					}
				: null,
		};
	},

	async onboardFirm(req: any, body: any) {
		assertAuthenticated(req);

		const claims = await getClaimsFromReq(req);
		const auth0Id = claims.sub;
		const email = normalizeEmail(claims.email);
		const fallbackEmail = `${auth0Id?.replace(/[^a-zA-Z0-9]/g, '_')}@placeholder.local`;
		const name =
			claims.name ?? claims.nickname ?? (typeof email === 'string' ? email.split('@')[0] : undefined);

		if (!auth0Id) {
			throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
		}

		const user = await prisma.user.upsert({
			where: { auth0Id },
			update: {
				...(email ? { email } : {}),
				fullName: name ?? 'Auth0 User',
				role: Role.FIRM_USER,
			},
			create: {
				auth0Id,
				email: email ?? fallbackEmail,
				fullName: name ?? 'Auth0 User',
				role: Role.FIRM_USER,
			},
		});

		// If the user already has a firm member profile, consider onboarding complete.
		const existingFirmMember = await prisma.firmMember.findUnique({
			where: { userId: user.id },
			include: { firm: true },
		});

		if (existingFirmMember) {
			return { onboarding: 'firm', completed: true, firm: existingFirmMember.firm };
		}

		const {
			name: firmName,
			industries,
			contactEmail,
			location,
			description,
			websiteUrl,
			specialties,
			teamMembers,
		} = body ?? {};

		if (!firmName || !contactEmail || !industries) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Missing required fields: name, industries, contactEmail',
			);
		}

		const industriesArray: string[] = Array.isArray(industries)
			? industries
			: String(industries)
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean);

		const specialtiesArray: string[] =
			Array.isArray(specialties)
				? specialties
				: specialties
					? String(specialties)
							.split(',')
							.map((s: string) => s.trim())
							.filter(Boolean)
					: [];

		if (!industriesArray.length) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Missing required fields: industries',
			);
		}

		const parsedTeamMembers: Array<{
			fullName: string;
			email: string;
			title: string | null;
			specialties: string[];
			role: FirmRole;
		}> = Array.isArray(teamMembers)
			? (teamMembers as TeamMemberInput[])
					.map((member) => {
						const memberName = String(member.fullName ?? '').trim();
						const memberEmail = String(member.email ?? '')
							.trim()
							.toLowerCase();
						const memberTitle = String(member.title ?? '').trim();
						const memberSpecialties = Array.isArray(member.specialties)
							? member.specialties
							: member.specialties
								? String(member.specialties)
										.split(',')
										.map((s) => s.trim())
										.filter(Boolean)
								: [];
						const roleValue =
							member.role === FirmRole.ADMIN ? FirmRole.ADMIN : FirmRole.MEMBER;
						return {
							fullName: memberName,
							email: memberEmail,
							title: memberTitle || null,
							specialties: memberSpecialties,
							role: roleValue,
						};
					})
					.filter((m) => m.fullName && m.email)
			: [];

		const dedupedByEmail = new Map<string, (typeof parsedTeamMembers)[number]>();
		for (const member of parsedTeamMembers) dedupedByEmail.set(member.email, member);
		const uniqueTeamMembers = Array.from(dedupedByEmail.values());

		if (uniqueTeamMembers.length > 0) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Purchase a subscription plan before inviting additional team members',
			);
		}

		const result = await prisma.$transaction(async (tx) => {
			// Generate a unique slug for the firm.
			// Rule: if firm names match, add/increment a numeric suffix.
			const baseSlug = slugify(firmName);
			const sameNameCount = await tx.consultingFirm.count({
				where: {
					name: {
						equals: firmName,
						mode: 'insensitive',
					},
				},
			});

			let slugCandidate =
				sameNameCount > 0 ? `${baseSlug}-${sameNameCount + 1}` : baseSlug;
			let extraSuffix = 0;

			// Also guard against collisions with other firms that happen to share the same base slug.
			while (await tx.consultingFirm.findUnique({ where: { slug: slugCandidate } })) {
				extraSuffix += 1;
				slugCandidate =
					sameNameCount > 0
						? `${baseSlug}-${sameNameCount + 1 + extraSuffix}`
						: `${baseSlug}-${extraSuffix}`;
			}

			const firm = await tx.consultingFirm.create({
				data: {
					name: firmName,
					slug: slugCandidate,
					description,
					industries: industriesArray,
					location,
					contactEmail,
					websiteUrl,
					// Start inactive by default unless you decide to auto-verify in later steps.
					isVerified: false,
					isActive: true,
				},
			});

			const firmMember = await tx.firmMember.create({
				data: {
					firmId: firm.id,
					userId: user.id,
					role: FirmRole.ADMIN,
					title: 'Managing Director',
					specialties: specialtiesArray,
				},
			});

			await tx.user.update({
				where: { id: user.id },
				data: { role: Role.FIRM_USER },
			});

			for (const member of uniqueTeamMembers) {
				if (email && member.email === email) continue;

				const existingUserByEmail = await tx.user.findUnique({
					where: { email: member.email },
					include: { firmMember: true },
				});

				if (existingUserByEmail?.firmMember) {
					throw new ApiError(
						Constants.HTTP_STATUS.BAD_REQUEST,
						`User with email ${member.email} already belongs to a firm`,
					);
				}

				const memberUser =
					existingUserByEmail ??
					(await tx.user.create({
						data: {
							auth0Id: `invited|${firm.id}|${member.email}`,
							fullName: member.fullName,
							email: member.email,
							role: Role.FIRM_USER,
						},
					}));

				await tx.firmMember.create({
					data: {
						firmId: firm.id,
						userId: memberUser.id,
						role: member.role,
						title: member.title,
						specialties: member.specialties,
					},
				});

				if (existingUserByEmail && existingUserByEmail.role !== Role.FIRM_USER) {
					await tx.user.update({
						where: { id: existingUserByEmail.id },
						data: { role: Role.FIRM_USER },
					});
				}
			}

			return {
				onboarding: 'firm',
				completed: true,
				firm,
				firmMemberId: firmMember.id,
			};
		});

		invalidateFirmListCache();
		return result;
	},

	async onboardBuyer(req: any, body: any) {
		assertAuthenticated(req);

		const claims = await getClaimsFromReq(req);
		const auth0Id = claims.sub;
		const email = normalizeEmail(claims.email);
		const fallbackEmail = `${auth0Id?.replace(/[^a-zA-Z0-9]/g, '_')}@placeholder.local`;
		const name =
			claims.name ?? claims.nickname ?? (typeof email === 'string' ? email.split('@')[0] : undefined);

		if (!auth0Id) {
			throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
		}

		const user = await prisma.user.upsert({
			where: { auth0Id },
			update: {
				...(email ? { email } : {}),
				fullName: name ?? 'Auth0 User',
				role: Role.BUYER,
			},
			create: {
				auth0Id,
				email: email ?? fallbackEmail,
				fullName: name ?? 'Auth0 User',
				role: Role.BUYER,
			},
		});

		const existingBuyer = await prisma.buyer.findUnique({ where: { userId: user.id } });
		if (existingBuyer) {
			return { onboarding: 'buyer', completed: true, buyer: existingBuyer };
		}

		const { companyName, companySize } = body ?? {};

		const buyer = await prisma.buyer.create({
			data: {
				userId: user.id,
				companyName: companyName ?? null,
				companySize: companySize !== undefined && companySize !== null ? Number(companySize) : null,
			},
		});

		await prisma.user.update({
			where: { id: user.id },
			data: { role: Role.BUYER },
		});

		return { onboarding: 'buyer', completed: true, buyerId: buyer.id };
	},
};

