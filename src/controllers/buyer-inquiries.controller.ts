import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import { buyerInquiriesService } from '@/services/buyer-inquiries.service';

export const listMyInquiries = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const status =
			typeof req.query.status === 'string' ? req.query.status : undefined;
		const data = await buyerInquiriesService.listForBuyer(req, { status });
		res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		next(err);
	}
};

export const createInquiry = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await buyerInquiriesService.createInquiry(req, req.body);
		res.status(Constants.HTTP_STATUS.CREATED).json({ success: true, data });
	} catch (err) {
		next(err);
	}
};
