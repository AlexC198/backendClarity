import { SubscriptionPlan } from '@/generated/prisma/client';

type PlanDefinition = {
	label: string;
	priceLabel: string;
	serviceLimit: number;
	teamSeatLimit: number;
	features: string[];
};

export const PLAN_DETAILS: Record<SubscriptionPlan, PlanDefinition> = {
	FREELANCER: {
		label: 'Freelancer',
		priceLabel: '$49/mo',
		serviceLimit: 3,
		teamSeatLimit: 1,
		features: [
			'Listed on Clarity',
			'Up to 3 service packages',
			'Basic lead inbox',
			'Email support',
		],
	},
	STUDIO: {
		label: 'Studio',
		priceLabel: '$149/mo',
		serviceLimit: 5,
		teamSeatLimit: 5,
		features: [
			'Everything in Freelancer',
			'Up to 5 service packages',
			'Up to 5 team seats',
			'Lead pipeline tools',
			'Profile customization',
		],
	},
	AGENCY: {
		label: 'Agency',
		priceLabel: '$299/mo',
		serviceLimit: 10,
		teamSeatLimit: 10,
		features: [
			'Everything in Studio',
			'Up to 10 service packages',
			'Up to 10 team seats',
			'Lead export (CSV)',
			'Advanced analytics access',
		],
	},
	ENTERPRISE: {
		label: 'Enterprise',
		priceLabel: 'Custom',
		serviceLimit: -1,
		teamSeatLimit: -1,
		features: [
			'Everything in Agency',
			'Unlimited services and seats',
			'Priority support',
			'Dedicated account manager',
		],
	},
};

export const PLAN_LIMITS: Record<
	SubscriptionPlan,
	{ serviceLimit: number; teamSeatLimit: number }
> = {
	FREELANCER: {
		serviceLimit: PLAN_DETAILS.FREELANCER.serviceLimit,
		teamSeatLimit: PLAN_DETAILS.FREELANCER.teamSeatLimit,
	},
	STUDIO: {
		serviceLimit: PLAN_DETAILS.STUDIO.serviceLimit,
		teamSeatLimit: PLAN_DETAILS.STUDIO.teamSeatLimit,
	},
	AGENCY: {
		serviceLimit: PLAN_DETAILS.AGENCY.serviceLimit,
		teamSeatLimit: PLAN_DETAILS.AGENCY.teamSeatLimit,
	},
	ENTERPRISE: {
		serviceLimit: PLAN_DETAILS.ENTERPRISE.serviceLimit,
		teamSeatLimit: PLAN_DETAILS.ENTERPRISE.teamSeatLimit,
	},
};

export const PLAN_ORDER: SubscriptionPlan[] = [
	SubscriptionPlan.FREELANCER,
	SubscriptionPlan.STUDIO,
	SubscriptionPlan.AGENCY,
	SubscriptionPlan.ENTERPRISE,
];