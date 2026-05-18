import { Router } from 'express';
import { onboardingController } from '@/controllers/index';

const router = Router();

router.get('/me', onboardingController.getMe);
router.post('/firm', onboardingController.onboardFirm);
router.post('/buyer', onboardingController.onboardBuyer);

export default router;

