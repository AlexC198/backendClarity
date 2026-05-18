import Stripe from 'stripe';
import ApiError from '@/utils/ApiError';
import { Constants } from '@/config/constants';
import { stripeConfig } from '@/config/stripe';

let cachedClient: Stripe | null = null;

export function getStripeClient(): Stripe {
	if (!stripeConfig.secretKey) {
		throw new ApiError(
			Constants.HTTP_STATUS.INTERNAL_ERROR,
			'Stripe is not configured. Missing STRIPE_SECRET_KEY.',
		);
	}
	if (!cachedClient) {
		cachedClient = new Stripe(stripeConfig.secretKey, {
			typescript: true,
		});
	}
	return cachedClient;
}

export function isStripeConfigured(): boolean {
	return Boolean(stripeConfig.secretKey);
}
