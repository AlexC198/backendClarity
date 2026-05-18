import { NextFunction, Request, Response } from 'express';
import { Constants } from '@/config/constants';
import { firmAnalyticsService } from '@/services/firm-analytics.service';

export const trackAnalyticsView = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const firmId =
			typeof req.body?.firmId === 'string' ? req.body.firmId : undefined;
		const firmSlug =
			typeof req.body?.firmSlug === 'string' ? req.body.firmSlug : undefined;
		const servicePackageId =
			typeof req.body?.servicePackageId === 'string'
				? req.body.servicePackageId
				: undefined;
		const data = await firmAnalyticsService.trackView({
			firmId,
			firmSlug,
			servicePackageId,
		});
		return res.status(Constants.HTTP_STATUS.CREATED).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const getMyAnalyticsSummary = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmAnalyticsService.getSummary(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const getMyAnalyticsTrends = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmAnalyticsService.getTrends(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const getMyAnalyticsServices = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmAnalyticsService.getServices(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const getMyAnalyticsPipeline = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmAnalyticsService.getPipeline(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};
