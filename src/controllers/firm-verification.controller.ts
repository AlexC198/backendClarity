import { NextFunction, Request, Response } from 'express';
import { Constants } from '@/config/constants';
import { firmVerificationService } from '@/services/firm-verification.service';

export const getMyVerification = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmVerificationService.getStatus(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const requestMyVerification = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const domain =
			typeof req.body?.domain === 'string' ? req.body.domain : undefined;
		const data = await firmVerificationService.requestVerification(req, {
			domain,
		});
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const confirmVerification = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const token =
			typeof req.body?.token === 'string'
				? req.body.token
				: typeof req.query?.token === 'string'
					? req.query.token
					: undefined;
		const data = await firmVerificationService.confirmVerification({ token });
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};
