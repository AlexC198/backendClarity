import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import { firmServicesService } from '@/services/firm-services.service';

export const listMyServices = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmServicesService.listForFirm(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const createMyService = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmServicesService.createForFirm(req, req.body);
		return res.status(Constants.HTTP_STATUS.CREATED).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const updateMyService = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const serviceId = req.params.serviceId;
		if (typeof serviceId !== 'string') {
			return res
				.status(Constants.HTTP_STATUS.BAD_REQUEST)
				.json({ success: false, message: 'Invalid serviceId' });
		}
		const data = await firmServicesService.updateForFirm(req, serviceId, req.body);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const deactivateMyService = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const serviceId = req.params.serviceId;
		if (typeof serviceId !== 'string') {
			return res
				.status(Constants.HTTP_STATUS.BAD_REQUEST)
				.json({ success: false, message: 'Invalid serviceId' });
		}
		const data = await firmServicesService.deactivateForFirm(req, serviceId);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

