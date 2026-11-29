import type { PageServerLoad } from './$types';
import { setNoStore } from '#lib/server/cache.js';
import { evaluateUserBadges } from '#lib/server/db/queries/badges.js';
import { getOlympiadNames } from '#lib/server/db/queries/olympiads.js';
import { toVisibleBadge, visibleCount } from '#lib/badges.js';
import { hourIn, pickDescription, pickGreeting } from '#lib/greetings.js';

/**
 * `/` is the landing page signed out and the dashboard signed in. It sets its
 * own `no-store` header either way: a cached dashboard would lag every tracked
 * problem, and a cached landing page would outlive signing in, since the
 * browser cache doesn't key on the cookie. See docs/architecture.md.
 */
export const load: PageServerLoad = async ({ locals, request, setHeaders }) => {
	setNoStore(setHeaders);
	if (!locals.user) return { dashboard: null };

	// Evaluating also syncs the user's awards, so the dashboard and the holder
	// counts agree after any content edit since the last visit. The names are
	// read alongside it: waiting to see whether a badge needs them would cost
	// another round trip.
	const [{ rows, standings }, olympiadNames] = await Promise.all([
		evaluateUserBadges(locals.db, locals.user.id),
		getOlympiadNames(locals.db)
	]);

	// The greeting is chosen here, per request, so the header is right on first
	// paint. Cloudflare puts the visitor's IANA zone on `request.cf`; without it
	// the hour is UTC.
	const timeZone = (request as Request & { cf?: { timezone?: string } }).cf?.timezone;
	return {
		dashboard: {
			greeting: pickGreeting(hourIn(timeZone)),
			description: pickDescription(),
			rows,
			// Page data is readable in the page source, so a hidden requirement and
			// the progress towards it are nulled here, not just left unrendered,
			// until the user earns the badge.
			badges: standings.map(({ badge, count, earnedAt }) => ({
				...toVisibleBadge(badge, olympiadNames, earnedAt !== null),
				count: visibleCount(badge, count, earnedAt !== null),
				earnedAt
			}))
		}
	};
};
