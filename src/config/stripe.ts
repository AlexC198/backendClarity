import { SubscriptionPlan } from '@/generated/prisma/client';

function readPriceIdsByPlan(): Record<SubscriptionPlan, string> {
	return {
		FREELANCER: process.env.STRIPE_PRICE_FREELANCER?.trim() ?? '',
		STUDIO: process.env.STRIPE_PRICE_STUDIO?.trim() ?? '',
		AGENCY: process.env.STRIPE_PRICE_AGENCY?.trim() ?? '',
		ENTERPRISE: process.env.STRIPE_PRICE_ENTERPRISE?.trim() ?? '',
	};
}

export const stripeConfig = {
	get secretKey(): string {
		return process.env.STRIPE_SECRET_KEY?.trim() ?? '';
	},
	get priceIdsByPlan(): Record<SubscriptionPlan, string> {
		return readPriceIdsByPlan();
	},
	get allowPromotionCodes(): boolean {
		return process.env.STRIPE_ALLOW_PROMO_CODES !== 'false';
	},
};

export function getPlanForStripePriceId(
	priceId: string | null | undefined,
): SubscriptionPlan | null {
	if (!priceId) return null;
	const match = Object.entries(readPriceIdsByPlan()).find(
		([, id]) => id && id === priceId,
	);
	return (match?.[0] as SubscriptionPlan | undefined) ?? null;
}
