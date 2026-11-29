import { createContext } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { Resource } from '#lib/resource.svelte.js';
import { MARK_READ_MAX, type NotificationsPayload } from '#lib/announcements.js';

/**
 * Which announcements this visitor has seen, for the navbar bell and
 * /announcements. See docs/architecture.md, "Announcements and the bell".
 *
 * Signed in, the seen set lives on the account (`announcement_reads`, via
 * `/notifications`). Signed out, it lives in localStorage under {@link KEY}.
 * Not in a cookie: `(reg)` pages sit in the browser cache for 4h and couldn't
 * follow it. Whether someone is signed in comes from the endpoint's answer, not
 * from `data.user`, which a cached page can carry across a sign-in.
 *
 * At sign-in, the browser's set is merged into the account and then removed
 * from storage, so after signing out this browser starts afresh.
 *
 * One instance per page load, created by the root layout and shared through
 * context, rather than a module singleton whose state would be shared between
 * requests during SSR.
 */
export class Notifications {
	#resource = new Resource<NotificationsPayload>('/notifications');
	/**
	 * Seen on the account. Only ever grows; seeded from the endpoint's answer and
	 * from any `read` a page passes to {@link markViewed}.
	 */
	#server = new SvelteSet<number>();
	/** Seen in this browser while signed out, mirrored to localStorage. */
	#local = new SvelteSet<number>();
	#hydrated = false;
	/** The sign-in merge, run at most once per page load; see {@link load}. */
	#merge: Promise<void> | null = null;

	/** The newest announcements, for the bell. Empty until the fetch lands. */
	readonly announcements = $derived(this.#resource.value?.announcements ?? []);

	/** `null` until the endpoint has answered. */
	readonly signedIn = $derived(
		this.#resource.value === null ? null : this.#resource.value.read !== null
	);

	readonly loading = $derived(this.#resource.loading);
	readonly failed = $derived(this.#resource.failed);

	/** Unread among the bell's announcements, the count on its chip. */
	readonly unreadCount = $derived(
		this.signedIn === null ? 0 : this.announcements.filter((a) => !this.isRead(a.id)).length
	);

	/**
	 * Whether `id` has been seen, by whichever store applies. Signed in, this
	 * only knows the bell's announcements, anything marked since, and whatever
	 * /announcements passed to {@link markViewed}.
	 */
	isRead(id: number): boolean {
		return this.signedIn ? this.#server.has(id) : this.#local.has(id);
	}

	/**
	 * Fetches the bell's announcements once per page load (the layout survives
	 * client-side navigation), then, if signed in, merges in anything this
	 * browser saw while signed out. Safe to call again: a failed fetch is
	 * retried, but the merge runs once, so a failed merge POST is retried on
	 * the next full page load rather than mistaken for done.
	 */
	async load(): Promise<void> {
		this.#hydrate();
		await this.#resource.loadOnce();
		const read = this.#resource.value?.read;
		if (!read) return;
		for (const id of read) this.#server.add(id);
		this.#merge ??= this.#mergeLocal();
		await this.#merge;
	}

	/**
	 * Records `ids` as seen and returns those that weren't, for the caller to
	 * mark "New".
	 *
	 * `read` means what the payload's `read` means. The bell omits it, and the
	 * endpoint's answer decides. A page with its own `no-store` load passes that
	 * load's `read`, since it knows better and may run before the bell's fetch
	 * has landed: `null` for signed out, or the account's whole seen set.
	 *
	 * Best effort when signed in: if the POST fails, the announcements show as
	 * unread again on the next page load. Nothing happens, and nothing is
	 * returned, while it isn't yet known whether the visitor is signed in.
	 */
	markViewed(ids: number[], read?: number[] | null): readonly number[] {
		const signedIn = read === undefined ? this.signedIn : read !== null;
		if (signedIn === null) return [];
		const seen = signedIn ? this.#server : this.#local;
		if (signedIn) {
			for (const id of read ?? []) this.#server.add(id);
		} else {
			this.#hydrate();
		}

		const fresh = ids.filter((id) => !seen.has(id));
		if (fresh.length === 0) return fresh;
		for (const id of fresh) seen.add(id);
		if (signedIn) void postRead(fresh);
		else writeStored([...this.#local]);
		return fresh;
	}

	/** Reads the browser's set from storage. Idempotent, and browser-only. */
	#hydrate(): void {
		if (this.#hydrated) return;
		this.#hydrated = true;
		for (const id of readStored()) this.#local.add(id);
	}

	/**
	 * Moves the browser's seen set onto the account. The local copy is cleared
	 * only once the account has every id; until then it stays in storage.
	 */
	async #mergeLocal(): Promise<void> {
		const pending = [...this.#local].filter((id) => !this.#server.has(id));
		for (const id of pending) this.#server.add(id);
		if (pending.length === 0 || (await postRead(pending))) this.#clearLocal();
	}

	#clearLocal(): void {
		this.#local.clear();
		try {
			localStorage.removeItem(KEY);
		} catch {
			// Blocked storage: nothing was stored either.
		}
	}
}

export const [getNotifications, setNotifications] = createContext<Notifications>();

const KEY = 'phoxiv:announcements-read';

/**
 * Most ids kept in storage. Ids only grow, so the newest are the largest; old
 * ones have long since left the bell.
 */
const STORED_MAX = 200;

/** The stored set, or `[]` when there is none, it's corrupt, or storage is blocked. */
function readStored(): number[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(parsed)
			? parsed.filter((id): id is number => Number.isInteger(id) && id > 0)
			: [];
	} catch {
		return [];
	}
}

/** Stores the newest {@link STORED_MAX} ids. With storage blocked they last until the page is left. */
function writeStored(ids: number[]): void {
	try {
		const newest = ids.sort((a, b) => b - a).slice(0, STORED_MAX);
		localStorage.setItem(KEY, JSON.stringify(newest));
	} catch {
		// Private mode or blocked site data: nothing to do.
	}
}

/** POSTs `ids` in batches the endpoint accepts. `true` only if every batch succeeded. */
async function postRead(ids: number[]): Promise<boolean> {
	let allOk = true;
	for (let i = 0; i < ids.length; i += MARK_READ_MAX) {
		try {
			const res = await fetch('/notifications', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ ids: ids.slice(i, i + MARK_READ_MAX) })
			});
			if (!res.ok) allOk = false;
		} catch {
			allOk = false;
		}
	}
	return allOk;
}
