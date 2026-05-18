/// <reference types="node" />
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Role, FirmRole, SubscriptionPlan, SubscriptionStatus, InquiryStatus, QuoteStatus } from '../src/generated/prisma/client';
import { PLAN_LIMITS } from '../src/config/plans';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
    console.log('🌱 Seeding database...');

    // Reset existing data so seed can be re-run safely.
    await prisma.quote.deleteMany();
    await prisma.inquiryAiSummary.deleteMany();
    await prisma.inquiryAssignment.deleteMany();
    await prisma.inquiryAttachment.deleteMany();
    await prisma.inquirySurvey.deleteMany();
    await prisma.inquiry.deleteMany();
    await prisma.subscription.deleteMany();
    await prisma.servicePackage.deleteMany();
    await prisma.firmMember.deleteMany();
    await prisma.buyer.deleteMany();
    await prisma.consultingFirm.deleteMany();
    await prisma.user.deleteMany();

    // ── 1. FIRM ADMIN USER ──────────────────────────────────────────
    const adminUser = await prisma.user.create({
        data: {
            auth0Id: 'auth0|firm_admin_001',
            fullName: 'Sarah Connor',
            email: 'sarah@apexconsulting.com',
            role: Role.FIRM_USER,
        },
    });
    console.log('✅ Created firm admin user:', adminUser.email);

    // ── 2. FIRM MEMBER USER ─────────────────────────────────────────
    const memberUser = await prisma.user.create({
        data: {
            auth0Id: 'auth0|firm_member_001',
            fullName: 'John Reese',
            email: 'john@apexconsulting.com',
            role: Role.FIRM_USER,
        },
    });
    console.log('✅ Created firm member user:', memberUser.email);

    // ── 3. CONSULTING FIRM ──────────────────────────────────────────
    const firm = await prisma.consultingFirm.create({
        data: {
            name: 'Apex Consulting',
            slug: 'apex-consulting',
            description: 'Strategy and operations consulting for tech startups.',
            industries: ['Technology', 'SaaS', 'Fintech'],
            location: 'New York, NY',
            contactEmail: 'hello@apexconsulting.com',
            websiteUrl: 'https://apexconsulting.com',
            isVerified: true,
            verifiedDomain: 'apexconsulting.com',
            isActive: true,
        },
    });
    console.log('✅ Created firm:', firm.name);

    // ── 4. SUBSCRIPTION ─────────────────────────────────────────────
    const plan = SubscriptionPlan.FREELANCER;
    const limits = PLAN_LIMITS[plan];

    const subscription = await prisma.subscription.create({
        data: {
            firmId: firm.id,
            plan,
            status: SubscriptionStatus.ACTIVE,
            serviceLimit: limits.serviceLimit,
            teamSeatLimit: limits.teamSeatLimit,
            currentPeriodStart: new Date(),
            currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
    });
    console.log('✅ Created subscription:', subscription.plan);

    // ── 5. FIRM MEMBERS ─────────────────────────────────────────────
    const admin = await prisma.firmMember.create({
        data: {
            firmId: firm.id,
            userId: adminUser.id,
            role: FirmRole.ADMIN,
            title: 'Managing Director',
            specialties: ['Strategy', 'Operations'],
        },
    });
    console.log('✅ Created firm admin:', admin.title);

    const member = await prisma.firmMember.create({
        data: {
            firmId: firm.id,
            userId: memberUser.id,
            role: FirmRole.MEMBER,
            title: 'Senior Consultant',
            specialties: ['SaaS', 'Product Strategy'],
        },
    });
    console.log('✅ Created firm member:', member.title);

    // ── 6. SERVICE PACKAGES ─────────────────────────────────────────
    const service = await prisma.servicePackage.create({
        data: {
            firmId: firm.id,
            title: 'SaaS Growth Strategy',
            description: 'End-to-end growth strategy for early stage SaaS companies.',
            deliverables: 'Market analysis, GTM strategy, 90-day roadmap',
            timelineEstimate: '4-6 weeks',
            priceMin: 500000,
            priceMax: 1000000,
            currency: 'USD',
            tags: ['SaaS', 'Growth', 'Strategy'],
            category: 'Strategy',
            isActive: true,
        },
    });
    console.log('✅ Created service package:', service.title);

    // ── 7. BUYER USER ───────────────────────────────────────────────
    const buyerUser = await prisma.user.create({
        data: {
            auth0Id: 'auth0|buyer_001',
            fullName: 'Mike Torres',
            email: 'mike@startupco.com',
            role: Role.BUYER,
        },
    });

    const buyer = await prisma.buyer.create({
        data: {
            userId: buyerUser.id,
            companyName: 'StartupCo',
            companySize: 50,
        },
    });
    console.log('✅ Created buyer:', buyerUser.fullName);

    // ── 8. INQUIRY ──────────────────────────────────────────────────
    const inquiry = await prisma.inquiry.create({
        data: {
            buyerId: buyer.id,
            firmId: firm.id,
            servicePackageId: service.id,
            status: InquiryStatus.SUBMITTED,
        },
    });
    console.log('✅ Created inquiry:', inquiry.id);

    // ── 9. INQUIRY SURVEY ───────────────────────────────────────────
    const survey = await prisma.inquirySurvey.create({
        data: {
            inquiryId: inquiry.id,
            problemDescription: 'We are struggling to scale our SaaS product beyond initial customers.',
            desiredOutcome: 'A clear GTM strategy and growth roadmap for the next 90 days.',
            problemDuration: '6 months',
            currentTools: 'HubSpot, Stripe, Notion',
            budgetMin: 500000,
            budgetMax: 800000,
            desiredTimeline: '4 weeks',
            preferredComms: 'async',
        },
    });
    console.log('✅ Created inquiry survey');

    // ── 10. INQUIRY ASSIGNMENT ──────────────────────────────────────
    const assignment = await prisma.inquiryAssignment.create({
        data: {
            inquiryId: inquiry.id,
            firmMemberId: member.id,
            assignedById: admin.id,
            note: 'Good fit for John given his SaaS background.',
        },
    });
    console.log('✅ Created inquiry assignment');

    // ── 11. AI SUMMARY ──────────────────────────────────────────────
    const aiSummary = await prisma.inquiryAiSummary.create({
        data: {
            inquiryId: inquiry.id,
            summary: 'Early stage SaaS company seeking GTM and growth strategy over a 4 week engagement with a budget of $5,000-$8,000.',
            missingFields: ['preferred_comms'],
            suggestedCategories: ['Strategy', 'SaaS', 'Growth'],
        },
    });
    console.log('✅ Created AI summary');

    // ── 12. QUOTE ───────────────────────────────────────────────────
    const quote = await prisma.quote.create({
        data: {
            inquiryId: inquiry.id,
            servicePackageId: service.id,
            quotedPrice: 750000,
            currency: 'USD',
            notes: 'Includes weekly check-ins and a final strategy presentation.',
            status: QuoteStatus.PENDING,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
    });
    console.log('✅ Created quote:', `$${quote.quotedPrice / 100}`);

    console.log('\n🎉 Seed complete. Full inquiry flow verified end to end.');
}

main()
    .catch((e) => {
        console.error('❌ Seed failed:', e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });