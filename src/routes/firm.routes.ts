import { Router } from 'express';
import * as firmInquiriesController from '@/controllers/firm-inquiries.controller';
import * as firmServicesController from '@/controllers/firm-services.controller';
import * as firmProfileController from '@/controllers/firm-profile.controller';
import * as firmDashboardController from '@/controllers/firm-dashboard.controller';
import * as firmSubscriptionController from '@/controllers/firm-subscription.controller';
import * as firmVerificationController from '@/controllers/firm-verification.controller';

const router = Router();

router.get('/me/inquiries', firmInquiriesController.listMyInquiries);
router.get('/me/dashboard', firmDashboardController.getMyDashboardSummary);
router.get('/me/tasks', firmInquiriesController.listMyAssignedInquiries);
router.patch(
	'/me/inquiries/:inquiryId/status',
	firmInquiriesController.updateMyInquiryStatus,
);
router.patch(
	'/me/inquiries/:inquiryId/assign',
	firmInquiriesController.assignMyInquiry,
);
router.patch(
	'/me/tasks/:inquiryId/status',
	firmInquiriesController.updateMyAssignedInquiryStatus,
);
router.get('/me/profile', firmProfileController.getMyFirmProfile);
router.patch('/me/profile', firmProfileController.updateMyFirmProfile);
router.get('/me/verification', firmVerificationController.getMyVerification);
router.post(
	'/me/verification/request',
	firmVerificationController.requestMyVerification,
);
router.get('/me/subscription', firmSubscriptionController.getMySubscription);
router.patch(
	'/me/subscription/plan',
	firmSubscriptionController.updateMySubscriptionPlan,
);
router.post(
	'/me/subscription/checkout',
	firmSubscriptionController.createMySubscriptionCheckout,
);
router.post(
	'/me/subscription/sync',
	firmSubscriptionController.syncMySubscriptionFromStripe,
);
router.post(
	'/me/subscription/billing-portal',
	firmSubscriptionController.createMyBillingPortalSession,
);
router.post(
	'/me/subscription/cancel',
	firmSubscriptionController.cancelMySubscription,
);
router.post('/me/team', firmProfileController.addMyFirmTeamMember);
router.delete('/me/team/:memberId', firmProfileController.removeMyFirmTeamMember);
router.get('/me/services', firmServicesController.listMyServices);
router.post('/me/services', firmServicesController.createMyService);
router.patch('/me/services/:serviceId', firmServicesController.updateMyService);
router.patch(
	'/me/services/:serviceId/deactivate',
	firmServicesController.deactivateMyService,
);

export default router;
