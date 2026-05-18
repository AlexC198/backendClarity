import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import ApiError from '@/utils/ApiError';
import { firmsCatalogService } from '@/services/firms-catalog.service';

export const getPublicFirm = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const raw = req.params.slugOrId;
		const slugOrId = (Array.isArray(raw) ? raw[0] : raw)?.trim();
		if (!slugOrId) {
			throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'Firm id required');
		}

		const firm = await firmsCatalogService.getPublicFirm(slugOrId);
		if (!firm) {
			throw new ApiError(Constants.HTTP_STATUS.NOT_FOUND, 'Firm not found');
		}

		const maxAgeSeconds = Math.floor(
			Number(process.env.FIRM_LIST_CACHE_TTL_MS ?? 5 * 60 * 1000) / 1000,
		);

		res.setHeader(
			'Cache-Control',
			`public, max-age=${Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0 ? maxAgeSeconds : 300}`,
		);

		res.status(Constants.HTTP_STATUS.OK).json({
			success: true,
			data: { firm },
		});
	} catch (err) {
		next(err);
	}
};

export const listPublicFirms = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
		const includeServices =
			req.query.include === 'services' || req.query.includeServices === 'true';
		const data = await firmsCatalogService.listPublicFirms({
			refresh,
			includeServices,
		});

		const maxAgeSeconds = Math.floor(
			Number(process.env.FIRM_LIST_CACHE_TTL_MS ?? 5 * 60 * 1000) / 1000,
		);

		res.setHeader(
			'Cache-Control',
			`public, max-age=${Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0 ? maxAgeSeconds : 300}`,
		);

		res.status(Constants.HTTP_STATUS.OK).json({
			success: true,
			data: {
				firms: data.firms,
				meta: {
					cached: data.cached,
					cachedAt: data.cachedAt,
					count: data.firms.length,
				},
			},
		});
	} catch (err) {
		next(err);
	}
};
