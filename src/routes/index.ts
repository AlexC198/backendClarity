import { Router } from 'express';
import userRoutes from './user.routes';
import onboardingRoutes from './onboarding.routes';
import firmRoutes from './firm.routes';
import buyerRoutes from './buyer.routes';
import * as firmsCatalogController from '@/controllers/firms-catalog.controller';
import * as firmAnalyticsController from '@/controllers/firm-analytics.controller';
import * as firmVerificationController from '@/controllers/firm-verification.controller';

const router = Router();

/**
 * @openapi
 * /api/v1/health:
 *   get:
 *     tags: [Health]
 *     summary: Health check
 *     responses:
 *       200:
 *         description: Service is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: OK
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 */
// Health check
router.get('/health', (_req, res) =>
	res.status(200).json({
		status: 'OK',
		timestamp: new Date().toISOString(),
	}),
);

// Logout route that triggers Auth0 logout (if configured) and redirects to frontend.
router.get('/logout', (_req, res) => {
	// express-openid-connect injects `res.oidc` when the auth middleware is mounted.
	const oidc = (res as any).oidc;
	const clientUrl = process.env.CLIENT_URL ?? 'http://localhost:3000';

	if (oidc?.logout) {
		return oidc.logout({ returnTo: clientUrl });
	}

	return res.redirect(clientUrl);
});

// All other route groups
router.get('/firms', firmsCatalogController.listPublicFirms);
router.get('/firms/:slugOrId', firmsCatalogController.getPublicFirm);
router.post('/analytics/view', firmAnalyticsController.trackAnalyticsView);
router.get('/analytics/summary', firmAnalyticsController.getMyAnalyticsSummary);
router.get('/analytics/trends', firmAnalyticsController.getMyAnalyticsTrends);
router.get('/analytics/services', firmAnalyticsController.getMyAnalyticsServices);
router.get('/analytics/pipeline', firmAnalyticsController.getMyAnalyticsPipeline);
router.post(
	'/firms/verification/confirm',
	firmVerificationController.confirmVerification,
);
router.use('/users', userRoutes);
router.use('/onboarding', onboardingRoutes);
router.use('/firms', firmRoutes);
router.use('/buyers', buyerRoutes);

export default router;
