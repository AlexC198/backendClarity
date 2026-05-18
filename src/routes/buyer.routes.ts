import { Router } from 'express';
import * as buyerInquiriesController from '@/controllers/buyer-inquiries.controller';

const router = Router();

router.get('/me/inquiries', buyerInquiriesController.listMyInquiries);
router.post('/me/inquiries', buyerInquiriesController.createInquiry);

export default router;
