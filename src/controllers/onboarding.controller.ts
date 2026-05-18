import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import { onboardingService } from '@/services/onboarding.service';

export const getMe = async (req: Request, res: Response, next: NextFunction) => {
	try {
		const data = await onboardingService.getMe(req);
		res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		next(err);
	}
};

export const onboardFirm = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await onboardingService.onboardFirm(req, req.body);
		res.status(Constants.HTTP_STATUS.CREATED).json({ success: true, data });
	} catch (err) {
		next(err);
	}
};

export const onboardBuyer = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await onboardingService.onboardBuyer(req, req.body);
		res.status(Constants.HTTP_STATUS.CREATED).json({ success: true, data });
	} catch (err) {
		next(err);
	}
};

