import type { Locator, Page } from '@playwright/test';
import { CORPUS } from '../../../../src/routes/corpus';
import { expect, test } from '../../support/test';
import { gotoReady } from '../../support/ui';

/*
 * The animated paths, which every other project skips by reducing motion: the
 * landing page's GSAP reveals and corpus band, the ⌘K dialog's animations, and
 * the Christmas palette's snow on `/`, signed out and in, and its twinkling nav
 * lights.
 *
 * Reads the frozen delta olympiad's 2020 problem (Delta Lens) for the ⌘K test.
 * The corpus tiles link olympiads the seed doesn't have. Writes nothing.
 */

/**
 * A tile from the middle of the band's first row, which drifts left at 26px/s.
 * At 1280px its centre starts near x=856, so it stays on screen for about half a
 * minute; the row's first tile left the screen about three seconds in, which a
 * slow run could outlast.
 */
const TILE = CORPUS[4];

/** Where `locator` is right now, wherever its drift has taken it. */
async function centreOf(locator: Locator): Promise<{ x: number; y: number }> {
	const box = await locator.boundingBox();
	if (!box) throw new Error('the element has no box');
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe('with animations on', () => {
	test('the landing page reveals its sections, and a drifting tile can be clicked', async ({
		page
	}) => {
		await gotoReady(page, '/');

		// "Hide synchronously so nothing flashes before the reveal" (+page.svelte):
		// the hero starts hidden and the timeline brings it back.
		await expect(page.getByRole('heading', { name: 'Every olympiad, one place.' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Browse olympiads' })).toBeVisible();

		// The band is hidden until scrolled to ("Scroll reveals", +page.svelte). A
		// hidden element can't be scrolled to by a click, so scroll as a reader would.
		// The pointer stays at the top, over the sticky nav, clear of the band.
		const lede = page.getByRole('heading', { name: 'Pick any problem.' });
		await expect(lede).toBeHidden();
		await page.mouse.move(640, 30);
		await page.mouse.wheel(0, 600);
		await expect(lede).toBeVisible();

		// Clones are `aria-hidden`, so the role query finds only the original tile.
		const tile = page.getByRole('link', { name: new RegExp(`${TILE.label}.*${TILE.year}`) });
		await expect(tile).toBeVisible();
		const left = async () => (await tile.boundingBox())?.x;
		const before = await left();
		await expect.poll(left, { message: 'the band drifts' }).not.toBe(before);

		// "Hover pauses the drift" (CorpusBand.svelte). A raw pointer move, because a
		// locator's hover would wait for the tile to stand still first. Then the
		// click's own wait for a stable tile passes only if the drift has stopped.
		const { x, y } = await centreOf(tile);
		await page.mouse.move(x, y);
		await tile.click();
		await expect(page).toHaveURL(`/olympiads/${TILE.olympiad}#${TILE.year}`);
	});

	test('the ⌘K dialog opens, closes and reopens through its animations', async ({ page }) => {
		await gotoReady(page, '/');
		const open = page.getByRole('button', { name: 'Search problems' });
		const dialog = page.getByRole('dialog', { name: 'Search problems' });
		const box = dialog.getByRole('searchbox');

		await open.click();
		await expect(dialog).toBeVisible();
		await expect(box).toBeFocused();
		await box.fill('delta lens');
		await expect(dialog.locator('[data-result-index]').first()).toContainText('Delta Lens');

		// bits-ui keeps the content mounted until its exit animation ends; it must
		// still end and unmount.
		await dialog.getByRole('button', { name: 'Close search' }).click();
		await expect(dialog).toBeHidden();

		// Reopened, it is reset and usable again; Escape closes it the same way.
		await open.click();
		await expect(dialog).toBeVisible();
		await expect(box).toHaveValue('');
		await box.press('Escape');
		await expect(dialog).toBeHidden();

		// A result opened by Enter closes the dialog and navigates.
		await open.click();
		await box.fill('delta lens');
		await expect(dialog.locator('[data-result-index]').first()).toContainText('Delta Lens');
		await box.press('Enter');
		await expect(page).toHaveURL('/olympiads/delta#2020');
		await expect(dialog).toBeHidden();
	});
});

test.describe('the Christmas snow', () => {
	/** src/routes/Snowfall.svelte, on `/` alone. */
	const SNOW = '[data-slot="snowfall"]';

	async function choosePalette(page: Page, name: 'Default' | 'Christmas'): Promise<void> {
		await page.getByRole('button', { name: 'Toggle theme' }).click();
		await page.getByRole('menuitemradio', { name }).click();
	}

	test('falls on the landing page only on the Christmas palette', async ({ page }) => {
		const snow = page.locator(SNOW);
		await gotoReady(page, '/');
		await expect(snow).toBeHidden();

		await choosePalette(page, 'Christmas');
		await expect(snow).toBeVisible();
		// Decorative: out of the accessibility tree, and clicks go through it.
		await expect(snow).toHaveAttribute('aria-hidden', 'true');
		await expect(snow).toHaveCSS('pointer-events', 'none');
		await page.getByRole('link', { name: 'Browse olympiads' }).click();
		await expect(page).toHaveURL('/olympiads');
		await expect(snow).toHaveCount(0);

		await gotoReady(page, '/');
		await choosePalette(page, 'Default');
		await expect(snow).toBeHidden();
	});

	test('twinkles the nav lights on every page', async ({ page }) => {
		const bulb = page.locator('nav:visible > [data-slot="festive-trim"] .bulb').first();
		await gotoReady(page, '/privacy');
		await choosePalette(page, 'Christmas');
		await expect(bulb).toBeVisible();
		await expect(bulb).not.toHaveCSS('animation-name', 'none');
	});

	test.describe('signed in', () => {
		test.use({ role: 'badgeReader' });

		test('falls on the dashboard too', async ({ page }) => {
			await gotoReady(page, '/');
			await expect(page.locator(SNOW)).toBeHidden();
			await choosePalette(page, 'Christmas');
			await expect(page.locator(SNOW)).toBeVisible();
		});
	});
});
