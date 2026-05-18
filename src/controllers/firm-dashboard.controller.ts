import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import { firmDashboardService } from '@/services/firm-dashboard.service';

export const getMyDashboardSummary = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmDashboardService.getSummary(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

