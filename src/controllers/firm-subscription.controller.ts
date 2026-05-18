import { NextFunction, Request, Response } from 'express';
import { Constants } from '@/config/constants';
import { firmSubscriptionService } from '@/services/firm-subscription.service';

export const getMySubscription = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmSubscriptionService.getMySubscription(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const updateMySubscriptionPlan = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const plan = typeof req.body?.plan === 'string' ? req.body.plan : undefined;
		const data = await firmSubscriptionService.updateMyPlan(req, { plan });
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const createMySubscriptionCheckout = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const plan = typeof req.body?.plan === 'string' ? req.body.plan : undefined;
		const data = await firmSubscriptionService.createCheckoutSession(req, { plan });
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const syncMySubscriptionFromStripe = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmSubscriptionService.syncFromStripe(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const createMyBillingPortalSession = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmSubscriptionService.createBillingPortalSession(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const cancelMySubscription = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmSubscriptionService.cancelMySubscription(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};
