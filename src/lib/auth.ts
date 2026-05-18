import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';
import { prisma } from '@/lib/prisma';

export type Auth0Claims = {
	sub?: string;
	email?: string;
	name?: string;
	nickname?: string;
};

export function assertAuthenticated(req: any) {
	if (!req?.oidc?.isAuthenticated || !req.oidc.isAuthenticated()) {
		throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
	}
}

export function getClaimsFromReq(req: any): Promise<Auth0Claims> {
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

export async function getFirmMemberContext(req: any) {
	assertAuthenticated(req);

	const claims = await getClaimsFromReq(req);
	const auth0Id = claims.sub;

	if (!auth0Id) {
		throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
	}

	const user = await prisma.user.findUnique({
		where: { auth0Id },
		include: {
			firmMember: {
				include: { firm: true },
			},
		},
	});

	if (!user?.firmMember) {
		throw new ApiError(
			Constants.HTTP_STATUS.UNAUTHORIZED,
			'Firm membership required',
		);
	}

	return {
		user,
		firmMember: user.firmMember,
		firm: user.firmMember.firm,
		firmId: user.firmMember.firmId,
	};
}

export async function getBuyerContext(req: any) {
	assertAuthenticated(req);

	const claims = await getClaimsFromReq(req);
	const auth0Id = claims.sub;

	if (!auth0Id) {
		throw new ApiError(Constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized');
	}

	const user = await prisma.user.findUnique({
		where: { auth0Id },
		include: { buyer: true },
	});

	if (!user?.buyer) {
		throw new ApiError(
			Constants.HTTP_STATUS.UNAUTHORIZED,
			'Buyer profile required',
		);
	}

	return {
		user,
		buyer: user.buyer,
		buyerId: user.buyer.id,
	};
}
