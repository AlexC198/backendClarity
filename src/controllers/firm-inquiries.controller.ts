import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import { firmInquiriesService } from '@/services/firm-inquiries.service';

export const listMyInquiries = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const status =
			typeof req.query.status === 'string' ? req.query.status : undefined;
		const data = await firmInquiriesService.listForFirm(req, { status });
		res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		next(err);
	}
};

export const listMyAssignedInquiries = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const status =
			typeof req.query.status === 'string' ? req.query.status : undefined;
		const data = await firmInquiriesService.listAssignedForMember(req, { status });
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const updateMyInquiryStatus = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const inquiryId = req.params.inquiryId;
		if (typeof inquiryId !== 'string') {
			return res
				.status(Constants.HTTP_STATUS.BAD_REQUEST)
				.json({ success: false, message: 'Invalid inquiryId' });
		}
		const status = typeof req.body?.status === 'string' ? req.body.status : '';
		const data = await firmInquiriesService.updateStatusForFirm(
			req,
			inquiryId,
			status,
		);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const updateMyAssignedInquiryStatus = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const inquiryId = req.params.inquiryId;
		if (typeof inquiryId !== 'string') {
			return res
				.status(Constants.HTTP_STATUS.BAD_REQUEST)
				.json({ success: false, message: 'Invalid inquiryId' });
		}
		const status = typeof req.body?.status === 'string' ? req.body.status : '';
		const data = await firmInquiriesService.updateStatusForFirm(
			req,
			inquiryId,
			status,
			{ assignedOnly: true },
		);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const assignMyInquiry = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const inquiryId = req.params.inquiryId;
		if (typeof inquiryId !== 'string') {
			return res
				.status(Constants.HTTP_STATUS.BAD_REQUEST)
				.json({ success: false, message: 'Invalid inquiryId' });
		}
		const assigneeMemberId =
			typeof req.body?.assigneeMemberId === 'string'
				? req.body.assigneeMemberId
				: '';
		const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
		const data = await firmInquiriesService.assignInquiryForFirm(
			req,
			inquiryId,
			assigneeMemberId,
			note,
		);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};
