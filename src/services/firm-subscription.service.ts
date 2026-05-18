import type Stripe from 'stripe';
import {
	FirmRole,
	SubscriptionPlan,
	SubscriptionStatus,
} from '@/generated/prisma/client';
import { Constants } from '@/config/constants';
import { PLAN_DETAILS, PLAN_LIMITS, PLAN_ORDER } from '@/config/plans';
import { stripeConfig, getPlanForStripePriceId } from '@/config/stripe';
import { getStripeClient, isStripeConfigured } from '@/lib/stripe';
import { getFirmMemberContext } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import ApiError from '@/utils/ApiError';
import config from '@/config/environment';

function planUsageMeta(limit: number | null, used: number) {
	if (limit === null) {
		return { limit: null, used, remaining: null, ratio: null };
	}
	const remaining = limit < 0 ? null : Math.max(limit - used, 0);
	const ratio = limit < 0 ? null : Number((used / Math.max(limit, 1)).toFixed(3));
	return { limit, used, remaining, ratio };
}

function monthStart(date = new Date()) {
	return new Date(date.getFullYear(), date.getMonth(), 1);
}

function nextMonthStart(date = new Date()) {
	return new Date(date.getFullYear(), date.getMonth() + 1, 1);
}

function epochSecondsToDate(value: unknown): Date | null {
	if (typeof value !== 'number' || !Number.isFinite(value)) return null;
	return new Date(value * 1000);
}

function normalizeStripeStatus(rawStatus: Stripe.Subscription.Status): SubscriptionStatus {
	switch (rawStatus) {
		case 'active':
		case 'incomplete':
			return SubscriptionStatus.ACTIVE;
		case 'trialing':
			return SubscriptionStatus.TRIALING;
		case 'past_due':
		case 'unpaid':
		case 'incomplete_expired':
			return SubscriptionStatus.PAST_DUE;
		case 'canceled':
		case 'paused':
			return SubscriptionStatus.CANCELLED;
		default:
			return SubscriptionStatus.ACTIVE;
	}
}

function extractStripePriceId(subscription: Stripe.Subscription): string | null {
	const item = subscription.items?.data?.[0];
	const price = item?.price;
	if (!price) return null;
	return typeof price === 'string' ? price : price.id;
}

const ACTIVE_STRIPE_STATUSES = new Set<Stripe.Subscription.Status>([
	'active',
	'trialing',
	'past_due',
	'incomplete',
]);

const CHANGEABLE_STRIPE_STATUSES = ACTIVE_STRIPE_STATUSES;

function getSubscriptionPeriodDates(stripeSubscription: Stripe.Subscription) {
	const firstItem = stripeSubscription.items?.data?.[0] as
		| (Stripe.SubscriptionItem & {
				current_period_start?: number | null;
				current_period_end?: number | null;
		  })
		| undefined;
	return {
		currentPeriodStart:
			epochSecondsToDate(firstItem?.current_period_start) ?? new Date(),
		currentPeriodEnd: epochSecondsToDate(firstItem?.current_period_end),
	};
}

async function listStripeSubscriptionsForCustomer(
	customerId: string,
): Promise<Stripe.Subscription[]> {
	const stripe = getStripeClient();
	const subs: Stripe.Subscription[] = [];
	let startingAfter: string | undefined;
	do {
		const page = await stripe.subscriptions.list({
			customer: customerId,
			status: 'all',
			limit: 100,
			...(startingAfter ? { starting_after: startingAfter } : {}),
		});
		subs.push(...page.data);
		if (!page.has_more || page.data.length === 0) break;
		startingAfter = page.data[page.data.length - 1]?.id;
	} while (startingAfter);
	return subs;
}

/** Keep one active Stripe subscription per customer; cancel any duplicates. */
async function ensureSingleStripeSubscription(
	customerId: string,
	preferredSubscriptionId?: string | null,
): Promise<Stripe.Subscription | null> {
	const stripe = getStripeClient();
	const subs = await listStripeSubscriptionsForCustomer(customerId);
	const activeSubs = subs.filter((sub) => ACTIVE_STRIPE_STATUSES.has(sub.status));

	let keep: Stripe.Subscription | null = null;
	if (preferredSubscriptionId) {
		keep = activeSubs.find((sub) => sub.id === preferredSubscriptionId) ?? null;
	}
	if (!keep && activeSubs.length > 0) {
		keep = [...activeSubs].sort((a, b) => b.created - a.created)[0] ?? null;
	}

	for (const sub of activeSubs) {
		if (sub.id !== keep?.id) {
			await stripe.subscriptions.cancel(sub.id);
		}
	}

	if (keep) return keep;

	if (preferredSubscriptionId) {
		return subs.find((sub) => sub.id === preferredSubscriptionId) ?? null;
	}

	return subs.sort((a, b) => b.created - a.created)[0] ?? null;
}

async function findOrCreateStripeCustomer(input: {
	firmId: string;
	firmName: string;
	email: string;
	existingCustomerId: string | null;
}): Promise<string> {
	const stripe = getStripeClient();
	if (input.existingCustomerId) {
		try {
			const retrieved = await stripe.customers.retrieve(input.existingCustomerId);
			if (!(retrieved as Stripe.DeletedCustomer).deleted) {
				return input.existingCustomerId;
			}
		} catch {
			// Fall through and create a fresh customer below.
		}
	}

	const search = await stripe.customers.search({
		query: `metadata['firmId']:'${input.firmId}'`,
		limit: 1,
	});
	if (search.data[0]) {
		return search.data[0].id;
	}

	const created = await stripe.customers.create({
		email: input.email,
		name: input.firmName,
		metadata: { firmId: input.firmId },
	});
	return created.id;
}

async function persistStripeSubscription(input: {
	firmId: string;
	stripeCustomerId: string;
	stripeSubscription: Stripe.Subscription;
}) {
	const priceId = extractStripePriceId(input.stripeSubscription);
	const plan = getPlanForStripePriceId(priceId);
	if (!plan) return;

	const limits = PLAN_LIMITS[plan];
	const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriodDates(
		input.stripeSubscription,
	);
	const isFullyCanceled = input.stripeSubscription.status === 'canceled';
	const cancelAtPeriodEnd = isFullyCanceled
		? false
		: Boolean(input.stripeSubscription.cancel_at_period_end);
	const status = isFullyCanceled
		? SubscriptionStatus.CANCELLED
		: normalizeStripeStatus(input.stripeSubscription.status);

	const commonData = {
		plan,
		status,
		serviceLimit: limits.serviceLimit,
		teamSeatLimit: limits.teamSeatLimit,
		stripeCustomerId: input.stripeCustomerId,
		stripeSubscriptionId: input.stripeSubscription.id,
		cancelAtPeriodEnd,
		currentPeriodStart,
		currentPeriodEnd,
	};

	await prisma.subscription.upsert({
		where: { firmId: input.firmId },
		create: { firmId: input.firmId, ...commonData },
		update: commonData,
	});
}

async function markSubscriptionCancelledInDb(firmId: string) {
	const existing = await prisma.subscription.findUnique({ where: { firmId } });
	if (!existing) return;

	await prisma.subscription.update({
		where: { firmId },
		data: {
			status: SubscriptionStatus.CANCELLED,
			cancelAtPeriodEnd: false,
		},
	});
}

async function getBillingContactEmail(firmId: string): Promise<string | null> {
	const accountManager = await prisma.firmMember.findFirst({
		where: { firmId, role: FirmRole.ADMIN, isActive: true },
		include: { user: true },
	});
	return accountManager?.user?.email ?? null;
}

export const firmSubscriptionService = {
	async getMySubscription(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);

		const [subscription, servicesUsed, seatsUsed, leadsThisMonth] =
			await Promise.all([
				prisma.subscription.findUnique({ where: { firmId } }),
				prisma.servicePackage.count({
					where: { firmId, isActive: true },
				}),
				prisma.firmMember.count({
					where: { firmId, isActive: true },
				}),
				prisma.inquiry.count({
					where: {
						firmId,
						createdAt: {
							gte: monthStart(),
							lt: nextMonthStart(),
						},
					},
				}),
			]);

		const plans = PLAN_ORDER.map((name) => {
			const details = PLAN_DETAILS[name];
			return {
				name,
				label: details.label,
				priceLabel: details.priceLabel,
				serviceLimit: details.serviceLimit,
				teamSeatLimit: details.teamSeatLimit,
				features: details.features,
				isCurrent: subscription ? subscription.plan === name : false,
			};
		});

		const billingPortalUrl =
			typeof req?.stripeBillingPortalUrl === 'string'
				? req.stripeBillingPortalUrl
				: null;

		return {
			firm: { id: firm.id, name: firm.name, slug: firm.slug },
			subscription: subscription
				? {
						plan: subscription.plan,
						status: subscription.status,
						serviceLimit: subscription.serviceLimit,
						teamSeatLimit: subscription.teamSeatLimit,
						currentPeriodStart:
							subscription.currentPeriodStart?.toISOString() ?? null,
						currentPeriodEnd:
							subscription.currentPeriodEnd?.toISOString() ?? null,
						stripeCustomerId: subscription.stripeCustomerId,
						stripeSubscriptionId: subscription.stripeSubscriptionId,
						cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
				  }
				: null,
			provider: {
				stripeConfigured: isStripeConfigured(),
				billingPortalUrl,
			},
			usage: {
				services: planUsageMeta(
					subscription?.serviceLimit ?? null,
					servicesUsed,
				),
				seats: planUsageMeta(subscription?.teamSeatLimit ?? null, seatsUsed),
				leadsThisMonth,
			},
			plans,
		};
	},

	async updateMyPlan(req: any, body: { plan?: string }) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can change plans',
			);
		}

		const nextPlanRaw = body.plan?.trim() as SubscriptionPlan | undefined;
		if (!nextPlanRaw || !Object.values(SubscriptionPlan).includes(nextPlanRaw)) {
			throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'Invalid plan');
		}

		const [subscription, servicesUsed, seatsUsed] = await Promise.all([
			prisma.subscription.findUnique({ where: { firmId } }),
			prisma.servicePackage.count({ where: { firmId, isActive: true } }),
			prisma.firmMember.count({ where: { firmId, isActive: true } }),
		]);

		if (!subscription) {
			throw new ApiError(
				Constants.HTTP_STATUS.NOT_FOUND,
				'Subscription not found for this firm',
			);
		}

		const nextLimits = PLAN_LIMITS[nextPlanRaw];
		if (nextLimits.serviceLimit >= 0 && servicesUsed > nextLimits.serviceLimit) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Cannot switch to ${nextPlanRaw}: ${servicesUsed} active services exceed limit of ${nextLimits.serviceLimit}`,
			);
		}
		if (nextLimits.teamSeatLimit >= 0 && seatsUsed > nextLimits.teamSeatLimit) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Cannot switch to ${nextPlanRaw}: ${seatsUsed} active seats exceed limit of ${nextLimits.teamSeatLimit}`,
			);
		}

		await prisma.subscription.update({
			where: { id: subscription.id },
			data: {
				plan: nextPlanRaw,
				serviceLimit: nextLimits.serviceLimit,
				teamSeatLimit: nextLimits.teamSeatLimit,
			},
		});

		return this.getMySubscription(req);
	},

	async createCheckoutSession(req: any, body: { plan?: string }) {
		const { firmId, firm, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can change plans',
			);
		}

		const nextPlanRaw = body.plan?.trim() as SubscriptionPlan | undefined;
		if (!nextPlanRaw || !Object.values(SubscriptionPlan).includes(nextPlanRaw)) {
			throw new ApiError(Constants.HTTP_STATUS.BAD_REQUEST, 'Invalid plan');
		}

		const priceId = stripeConfig.priceIdsByPlan[nextPlanRaw];
		if (!priceId) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`No Stripe price ID configured for ${nextPlanRaw} (set STRIPE_PRICE_${nextPlanRaw}).`,
			);
		}

		const [existingSubscription, servicesUsed, seatsUsed] = await Promise.all([
			prisma.subscription.findUnique({ where: { firmId } }),
			prisma.servicePackage.count({ where: { firmId, isActive: true } }),
			prisma.firmMember.count({ where: { firmId, isActive: true } }),
		]);

		const nextLimits = PLAN_LIMITS[nextPlanRaw];
		if (nextLimits.serviceLimit >= 0 && servicesUsed > nextLimits.serviceLimit) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Cannot switch to ${nextPlanRaw}: ${servicesUsed} active services exceed limit of ${nextLimits.serviceLimit}`,
			);
		}
		if (nextLimits.teamSeatLimit >= 0 && seatsUsed > nextLimits.teamSeatLimit) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				`Cannot switch to ${nextPlanRaw}: ${seatsUsed} active seats exceed limit of ${nextLimits.teamSeatLimit}`,
			);
		}

		const billingEmail = await getBillingContactEmail(firmId);
		if (!billingEmail) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Could not determine billing contact for this firm',
			);
		}

		const stripe = getStripeClient();
		const customerId = await findOrCreateStripeCustomer({
			firmId,
			firmName: firm.name,
			email: billingEmail,
			existingCustomerId: existingSubscription?.stripeCustomerId ?? null,
		});

		const canonicalSub = await ensureSingleStripeSubscription(
			customerId,
			existingSubscription?.stripeSubscriptionId,
		);

		if (canonicalSub && CHANGEABLE_STRIPE_STATUSES.has(canonicalSub.status)) {
			const subscriptionItemId = canonicalSub.items.data[0]?.id;
			if (!subscriptionItemId) {
				throw new ApiError(
					Constants.HTTP_STATUS.INTERNAL_ERROR,
					'Stripe subscription has no billable items',
				);
			}

			const updateParams: Stripe.SubscriptionUpdateParams = {
				items: [{ id: subscriptionItemId, price: priceId }],
				proration_behavior: 'create_prorations',
				metadata: { firmId, requestedPlan: nextPlanRaw },
				cancel_at_period_end: false,
			};

			const updatedStripeSub = await stripe.subscriptions.update(
				canonicalSub.id,
				updateParams,
			);
			await persistStripeSubscription({
				firmId,
				stripeCustomerId: customerId,
				stripeSubscription: updatedStripeSub,
			});

			return {
				plan: nextPlanRaw,
				priceId,
				updated: true as const,
			};
		}

		// No active Stripe subscription — cancel any stray active subs, then start Checkout.
		await ensureSingleStripeSubscription(customerId, null);

		const successUrl = `${config.clientUrl}/dashboard/subscription?stripe=success&session_id={CHECKOUT_SESSION_ID}`;
		const cancelUrl = `${config.clientUrl}/dashboard/subscription?stripe=cancel`;

		const session = await stripe.checkout.sessions.create({
			mode: 'subscription',
			customer: customerId,
			line_items: [{ price: priceId, quantity: 1 }],
			success_url: successUrl,
			cancel_url: cancelUrl,
			allow_promotion_codes: stripeConfig.allowPromotionCodes,
			client_reference_id: firmId,
			subscription_data: {
				metadata: { firmId, requestedPlan: nextPlanRaw },
			},
			metadata: { firmId, requestedPlan: nextPlanRaw },
		});

		if (!session.url) {
			throw new ApiError(
				Constants.HTTP_STATUS.INTERNAL_ERROR,
				'Stripe did not return a checkout URL',
			);
		}

		return {
			plan: nextPlanRaw,
			priceId,
			checkoutUrl: session.url,
			updated: false as const,
		};
	},

	async cancelMySubscription(req: any) {
		const { firmId, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can cancel subscriptions',
			);
		}

		const existing = await prisma.subscription.findUnique({ where: { firmId } });
		if (!existing) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'No subscription found for this firm',
			);
		}

		if (
			existing.status === SubscriptionStatus.CANCELLED &&
			!existing.cancelAtPeriodEnd
		) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Subscription is already cancelled',
			);
		}

		const billingEmail = await getBillingContactEmail(firmId);
		if (!billingEmail) {
			throw new ApiError(
				Constants.HTTP_STATUS.BAD_REQUEST,
				'Could not determine billing contact for this firm',
			);
		}

		const firm = await prisma.consultingFirm.findUniqueOrThrow({
			where: { id: firmId },
			select: { name: true },
		});
		const customerId = await findOrCreateStripeCustomer({
			firmId,
			firmName: firm.name,
			email: billingEmail,
			existingCustomerId: existing.stripeCustomerId ?? null,
		});

		const stripe = getStripeClient();

		const stripeSub = await ensureSingleStripeSubscription(
			customerId,
			existing.stripeSubscriptionId,
		);

		if (!stripeSub || stripeSub.status === 'canceled') {
			await markSubscriptionCancelledInDb(firmId);
			return this.getMySubscription(req);
		}

		if (stripeSub.cancel_at_period_end || existing.cancelAtPeriodEnd) {
			const { currentPeriodEnd } = getSubscriptionPeriodDates(stripeSub);
			await prisma.subscription.update({
				where: { firmId },
				data: {
					cancelAtPeriodEnd: true,
					currentPeriodEnd,
					stripeCustomerId: customerId,
					stripeSubscriptionId: stripeSub.id,
				},
			});
			return this.getMySubscription(req);
		}

		const updatedStripeSub = await stripe.subscriptions.update(stripeSub.id, {
			cancel_at_period_end: true,
		});

		await persistStripeSubscription({
			firmId,
			stripeCustomerId: customerId,
			stripeSubscription: updatedStripeSub,
		});

		return this.getMySubscription(req);
	},

	async syncFromStripe(req: any) {
		const { firmId, firm } = await getFirmMemberContext(req);

		if (!isStripeConfigured()) {
			return this.getMySubscription(req);
		}

		const billingEmail = await getBillingContactEmail(firmId);
		const existingSubscription = await prisma.subscription.findUnique({
			where: { firmId },
		});

		let customerId = existingSubscription?.stripeCustomerId ?? null;

		if (!customerId && billingEmail) {
			customerId = await findOrCreateStripeCustomer({
				firmId,
				firmName: firm.name,
				email: billingEmail,
				existingCustomerId: null,
			});
		}

		if (!customerId) {
			return this.getMySubscription(req);
		}

		const stripeSubscription = await ensureSingleStripeSubscription(
			customerId,
			existingSubscription?.stripeSubscriptionId,
		);

		if (
			stripeSubscription &&
			stripeSubscription.status !== 'canceled' &&
			getPlanForStripePriceId(extractStripePriceId(stripeSubscription))
		) {
			await persistStripeSubscription({
				firmId,
				stripeCustomerId: customerId,
				stripeSubscription,
			});
		} else if (stripeSubscription?.status === 'canceled') {
			await persistStripeSubscription({
				firmId,
				stripeCustomerId: customerId,
				stripeSubscription,
			});
		} else if (existingSubscription) {
			await markSubscriptionCancelledInDb(firmId);
			if (!existingSubscription.stripeCustomerId) {
				await prisma.subscription.update({
					where: { id: existingSubscription.id },
					data: { stripeCustomerId: customerId },
				});
			}
		}

		return this.getMySubscription(req);
	},

	async createBillingPortalSession(req: any) {
		const { firmId, firm, firmMember } = await getFirmMemberContext(req);
		if (firmMember.role !== FirmRole.ADMIN) {
			throw new ApiError(
				Constants.HTTP_STATUS.FORBIDDEN,
				'Only account managers can manage billing',
			);
		}

		const existing = await prisma.subscription.findUnique({ where: { firmId } });
		let customerId = existing?.stripeCustomerId ?? null;
		if (!customerId) {
			const billingEmail = await getBillingContactEmail(firmId);
			if (!billingEmail) {
				throw new ApiError(
					Constants.HTTP_STATUS.BAD_REQUEST,
					'Could not determine billing contact for this firm',
				);
			}
			customerId = await findOrCreateStripeCustomer({
				firmId,
				firmName: firm.name,
				email: billingEmail,
				existingCustomerId: null,
			});
		}

		const stripe = getStripeClient();
		const session = await stripe.billingPortal.sessions.create({
			customer: customerId,
			return_url: `${config.clientUrl}/dashboard/subscription?stripe=portal_return`,
		});

		return { url: session.url };
	},
};
