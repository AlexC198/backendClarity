import { Request, Response, NextFunction } from 'express';
import { Constants } from '@/config/constants';
import { firmProfileService } from '@/services/firm-profile.service';

export const getMyFirmProfile = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmProfileService.getMyProfile(req);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const updateMyFirmProfile = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmProfileService.updateMyProfile(req, req.body);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const addMyFirmTeamMember = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const data = await firmProfileService.addTeamMember(req, req.body);
		return res.status(Constants.HTTP_STATUS.CREATED).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

export const removeMyFirmTeamMember = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const memberId = req.params.memberId;
		if (typeof memberId !== 'string') {
			return res
				.status(Constants.HTTP_STATUS.BAD_REQUEST)
				.json({ success: false, message: 'Invalid memberId' });
		}

		const data = await firmProfileService.removeTeamMember(req, memberId);
		return res.status(Constants.HTTP_STATUS.OK).json({ success: true, data });
	} catch (err) {
		return next(err);
	}
};

