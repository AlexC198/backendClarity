import express, { Express, type Request, type Response, type Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import "dotenv/config";
import { auth } from "express-openid-connect";

import swaggerUi from 'swagger-ui-express';

import morganMiddleware from '@/middlewares/morgan.middleware';
import errorHandler from '@/middlewares/errorHandler';
import { notFoundHandler } from '@/middlewares/notFoundHandler';
import { swaggerSpec } from '@/config/swagger';
import router from '@/routes/index';
import logger from '@/utils/logger';
import { prisma } from '@/lib/prisma';

const app: Express = express();

const oidcSecret = process.env.AUTH0_SECRET ?? process.env.SECRET;
const oidcBaseURL = process.env.BASE_URL;
const oidcClientId = process.env.CLIENT_ID;
const rawOidcClientSecret = process.env.AUTH0_CLIENT_SECRET ?? process.env.CLIENT_SECRET;
const oidcClientSecret = rawOidcClientSecret?.trim() ? rawOidcClientSecret.trim() : undefined;
const rawOidcIssuerBaseURL = process.env.ISSUER_BASE_URL;

const normalizeUrl = (value?: string): string | undefined => {
	if (!value) return undefined;
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
		return trimmed;
	}
	return `https://${trimmed}`;
};

const isValidUrl = (value?: string): boolean => {
	if (!value) return false;
	try {
		new URL(value);
		return true;
	} catch {
		return false;
	}
};

const oidcIssuerBaseURL = normalizeUrl(rawOidcIssuerBaseURL);

const isOidcConfigured = Boolean(
	oidcSecret &&
		oidcClientId &&
		isValidUrl(oidcBaseURL) &&
		isValidUrl(oidcIssuerBaseURL),
);

const clientAppOrigin = (() => {
	const raw = process.env.CLIENT_URL ?? 'http://localhost:3000';
	try {
		return new URL(raw).origin;
	} catch {
		return 'http://localhost:3000';
	}
})();

function getAuthReturnTo(req: Request): string {
	const fallback = `${clientAppOrigin}/onboarding`;
	const raw = req.query.returnTo;
	if (typeof raw !== 'string' || !raw.trim()) return fallback;
	try {
		const url = new URL(raw);
		if (url.origin !== clientAppOrigin) return fallback;
		return url.toString();
	} catch {
		return fallback;
	}
}

// Logging
app.use(morganMiddleware);

// Security & Performance
app.use(helmet());
app.use(compression());
app.use(
	rateLimit({
		windowMs: 15 * 60 * 1000,
		max: 100,
		standardHeaders: true,
		skip: (req) => {
			const path = req.path;
			return (
				path === '/api/v1/onboarding/me' ||
				path === '/api/v1/health' ||
				path === '/login' ||
				path === '/signup' ||
				path.startsWith('/callback') ||
				path === '/api/v1/logout'
			);
		},
	}),
);

// CORS
app.use(
	cors({
		origin: process.env.CLIENT_URL || 'http://localhost:3000',
		credentials: true,
	}),
);

// Body Parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

if (isOidcConfigured) {
	const useCodeFlow = Boolean(oidcClientSecret);
	const oidcRouter = auth({
			authRequired: false,
			auth0Logout: true,
			secret: oidcSecret,
			baseURL: oidcBaseURL,
			clientID: oidcClientId,
			issuerBaseURL: oidcIssuerBaseURL,
			routes: {
				login: false,
			},
			...(useCodeFlow ? { clientSecret: oidcClientSecret } : {}),
			session: {
				cookie: {
					// Share session across localhost:3000 (Next) and localhost:4000 (API).
					sameSite: 'Lax',
					secure: false,
				},
			},
			authorizationParams: {
				// Code flow requires Auth0 `clientSecret` (confidential client).
				// When it's not provided, fall back to `id_token` so local dev can still login.
				response_type: useCodeFlow ? 'code' : 'id_token',
				scope: 'openid profile email',
				// form_post over plain http can break local login/session flows.
				...(useCodeFlow ? {} : { response_mode: 'form_post' }),
			},
			afterCallback: async (req, _res, session) => {
				try {
					// Create/update the app user immediately after Auth0 login.
					// This keeps downstream workflows (firms, members, pipeline) unblocked.
					let oidcUser =
						(req.oidc.user as Record<string, unknown> | undefined) ??
						(req.oidc.idTokenClaims as Record<string, unknown> | undefined) ??
						((session as unknown as { user?: Record<string, unknown> } | undefined)
							?.user as Record<string, unknown> | undefined);
					if (!oidcUser && typeof req.oidc.fetchUserInfo === 'function') {
						try {
							oidcUser = (await req.oidc.fetchUserInfo()) as Record<
								string,
								unknown
							>;
						} catch {
							// Some local Auth0 setups (id_token + HS256) cannot use userinfo.
							oidcUser = undefined;
						}
					}

					const auth0Id = oidcUser?.sub;
					const emailClaim = oidcUser?.email;
					const email =
						typeof emailClaim === 'string'
							? emailClaim.trim().toLowerCase()
							: emailClaim;
					const name =
						(oidcUser?.name as unknown) ??
						(oidcUser?.nickname as unknown) ??
						(typeof email === 'string' ? email.split('@')[0] : undefined) ??
						'Auth0 User';

					if (typeof auth0Id === 'string') {
						await prisma.$transaction(async (tx) => {
							const existingByAuth0 = await tx.user.findUnique({
								where: { auth0Id },
							});
							if (existingByAuth0) {
								await tx.user.update({
									where: { id: existingByAuth0.id },
									data: {
										...(typeof email === 'string' ? { email } : {}),
										fullName: name as string,
									},
								});
								return;
							}

							if (typeof email === 'string') {
								const existingByEmail = await tx.user.findUnique({
									where: { email },
								});

								if (existingByEmail) {
									if (
										existingByEmail.auth0Id.startsWith('invited|') ||
										existingByEmail.auth0Id.trim() === ''
									) {
										await tx.user.update({
											where: { id: existingByEmail.id },
											data: {
												auth0Id,
												email,
												fullName: name as string,
											},
										});
										return;
									}

									logger.warn(
										{ email },
										'Auth0 login email matched existing non-invite user; keeping existing link.',
									);
									return;
								}

								await tx.user.create({
									data: {
										auth0Id,
										email,
										fullName: name as string,
									},
								});
								return;
							}

							await tx.user.create({
								data: {
									auth0Id,
									email: `${auth0Id.replace(/[^a-zA-Z0-9]/g, '_')}@placeholder.local`,
									fullName: name as string,
								},
							});
						});
					} else {
						logger.warn(
							'Auth0 user sync skipped: missing required claim (sub).',
						);
					}
				} catch (e) {
					// Don't block login if sync fails; user can retry later via /users/me (future).
					logger.warn({ err: e }, 'Auth0 user sync failed. Login can proceed.');
				}

				return session;
			},
		}) as unknown as Router;

	// Routes must be registered on the OIDC router (not the parent app) so they run
	// after session/context middleware and are actually reachable.
	oidcRouter.get('/login', (req: Request, res: Response) => {
		res.oidc.login({ returnTo: getAuthReturnTo(req) });
	});

	oidcRouter.get('/signup', (req: Request, res: Response) => {
		res.oidc.login({
			returnTo: getAuthReturnTo(req),
			authorizationParams: { screen_hint: 'signup' },
		});
	});

	app.use(oidcRouter);
} else {
	logger.warn(
		'Auth0 (express-openid-connect) disabled: set valid AUTH0_SECRET (or SECRET), BASE_URL, CLIENT_ID, and ISSUER_BASE_URL to enable.',
	);
}

// Routes
app.use('/api/v1', router);

// OpenAPI docs (must be before 404 handler)
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Convenience redirect so Auth0 returnTo=/ doesn't produce a 404 on the API server.
app.get('/', (_req, res) => {
	res.redirect(process.env.CLIENT_URL ?? 'http://localhost:3000/');
});

// Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
