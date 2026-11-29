<script lang="ts">
	import '../app.css';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';
	let { children, data }: LayoutProps = $props();

	import { ModeWatcher } from 'mode-watcher';
	import * as NavigationMenu from '#lib/components/ui/navigation-menu/index.js';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import AppSidebar from './AppSidebar.svelte';
	import FestiveTrim from './FestiveTrim.svelte';
	import ScrollToTop from '#lib/components/ScrollToTop.svelte';
	import GlobalSearch from '#lib/components/search/GlobalSearch.svelte';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import { Search } from '@lucide/svelte';
	import LogIn from '#lib/components/buttons/LogIn.svelte';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import brand from '#lib/assets/branding/brand.svg';
	import ogImage from '#lib/assets/branding/og.png';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import DarkModeButton from '#lib/components/buttons/DarkModeButton.svelte';
	import NotificationsButton from '#lib/components/buttons/NotificationsButton.svelte';
	import { Notifications, setNotifications } from '#lib/notifications.svelte.js';
	import GitHubButton from '#lib/components/buttons/GitHubButton.svelte';
	import DiscordButton from '#lib/components/buttons/DiscordButton.svelte';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { PRIMARY_NAV, secondaryNavFor } from '#lib/nav.js';
	import { onMount } from 'svelte';

	const secondaryNav = $derived(secondaryNavFor(data.user));
	const ogImageUrl = $derived(new URL(ogImage, page.url.origin).href);

	let searchOpen = $state(false);

	// Shared by both bells and /announcements. Fetched after hydration, never in
	// the load: this shell renders on `(reg)` pages, whose HTML is cached for 4h.
	const notifications = setNotifications(new Notifications());

	// Marks the page interactive. The e2e specs wait for it (`gotoReady()` in
	// tests/e2e/support/ui.ts): before hydration a click on an enhanced form
	// submits it natively and a bits-ui trigger does nothing.
	onMount(() => {
		document.documentElement.dataset.hydrated = '';
		void notifications.load();
	});
</script>

<!-- Link previews (Discord, Slack, X…). Title and description come from each
     page's SvelteSeo, which unfurlers fall back to without og:title. The image
     URL must be absolute; it is hashed, so a new card busts unfurl caches. -->
<svelte:head>
	<link rel="icon" href="/favicon.ico" />
	<meta name="theme-color" content="#a9cdff" />
	<meta property="og:site_name" content="phoXiv" />
	<meta property="og:type" content="website" />
	<meta property="og:url" content={page.url.origin + page.url.pathname} />
	<meta property="og:image" content={ogImageUrl} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="phoXiv: every olympiad, one place." />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:image" content={ogImageUrl} />
</svelte:head>

<ModeWatcher />
<!-- Page context is passed in from the layout rather than read inside `#lib`.
     `currentOlympiad` is `undefined` off an olympiad route. -->
<GlobalSearch
	bind:open={searchOpen}
	userId={data.user?.id}
	currentOlympiad={page.params.olympiad}
/>
<Toaster richColors closeButton position="top-center" />

<Sidebar.Provider>
	<AppSidebar navLinks={[...PRIMARY_NAV, ...secondaryNav]} user={data.user} />
	<!-- CorpusBand's full-bleed margins undo this column's `px-4` and widths. -->
	<div class="flex min-h-screen w-full flex-col items-center bg-background px-4 pt-6 pb-3">
		<!-- A flex column so the footer's `mt-auto` pins it to the bottom of short pages. -->
		<div class="flex w-full flex-1 flex-col lg:w-5/6 xl:w-2/3">
			<!-- Mobile nav pill -->
			<nav
				class="sticky top-3 z-40 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-full bg-card p-1.5 shadow-sm ring-1 ring-foreground/10 md:hidden"
			>
				<FestiveTrim />
				<Sidebar.Trigger />
				<a href={resolve('/')}>
					<img src={brand} alt="phoXiv" class="h-6 brightness-85 dark:brightness-100" />
				</a>
				<div class="flex items-center justify-end">
					<NotificationsButton variant="ghost" />
					<button
						onclick={() => (searchOpen = true)}
						class={buttonVariants({ variant: 'ghost', size: 'icon' })}
						aria-label="Search problems"
					>
						<Search class="size-4" />
					</button>
				</div>
			</nav>

			<!-- Desktop nav pill -->
			<nav
				class="sticky top-3 z-40 hidden flex-row flex-wrap items-center justify-between gap-2 rounded-full bg-card p-1.5 shadow-sm ring-1 ring-foreground/10 md:flex"
			>
				<FestiveTrim />
				<NavigationMenu.Root viewport={false}>
					<NavigationMenu.List class="gap-1 sm:gap-2">
						{#each PRIMARY_NAV as navLink (navLink.href)}
							<NavigationMenu.Item>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- already resolved in #lib/nav.ts -->
								<NavigationMenu.Link
									href={navLink.href}
									aria-current={page.url.pathname == navLink.href}
									data-active={page.url.pathname == navLink.href}
									class="rounded-full py-2 text-base font-medium text-foreground transition-colors duration-250 hover:text-primary"
								>
									{navLink.label}
								</NavigationMenu.Link>
							</NavigationMenu.Item>
						{/each}
						<NavigationMenu.Item openOnHover={false}>
							<NavigationMenu.Trigger class="text-base transition-colors duration-250">
								more
							</NavigationMenu.Trigger>
							<NavigationMenu.Content>
								<ul class="flex flex-col gap-1">
									{#each secondaryNav as navLink (navLink.href)}
										<li>
											<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- already resolved in #lib/nav.ts -->
											<NavigationMenu.Link
												href={navLink.href}
												aria-current={page.url.pathname == navLink.href}
												data-active={page.url.pathname == navLink.href}
												class="rounded-full py-2 text-base font-medium text-foreground transition-colors duration-250 hover:text-primary"
											>
												{navLink.label}
											</NavigationMenu.Link>
										</li>
									{/each}
								</ul>
							</NavigationMenu.Content>
						</NavigationMenu.Item>
					</NavigationMenu.List>
				</NavigationMenu.Root>
				<div class="flex items-center gap-2">
					<button
						onclick={() => (searchOpen = true)}
						class="{buttonVariants({
							variant: 'outline'
						})} items-center gap-2 text-sm text-muted-foreground"
						aria-label="Search problems"
					>
						<Search class="size-4" />
						<span class="block">search…</span>
						<Kbd.Root class="inline-flex">⌘</Kbd.Root>
						<Kbd.Root class="inline-flex">K</Kbd.Root>
					</button>
					<NotificationsButton />
					<DarkModeButton />
					<LogIn user={data?.user} />
				</div>
			</nav>

			<main>
				{@render children?.()}
			</main>

			<footer class="mt-auto px-2 pt-5 pb-5">
				<Separator class="mb-3" />
				<!-- ScrollToTop is fixed over the bottom-right corner (right-6, size-10), so
				     below `lg`, where this column runs to the edge, `pr-14` keeps the buttons
				     clear of it. From `lg` the column's own margin is wide enough. -->
				<div class="flex flex-col items-baseline justify-between gap-2 lg:flex-row lg:items-center">
					<!-- Placeholder until the quote is chosen. -->
					<p class="m-0 text-sm text-muted-foreground italic">
						"All of physics is either impossible or trivial. It is impossible until you understand
						it, and then it becomes trivial." - Ernest Rutherford
					</p>
					<div class="flex shrink-0 flex-row gap-1">
						<GitHubButton /><DiscordButton />
					</div>
				</div>
			</footer>
		</div>
	</div>
</Sidebar.Provider>

<ScrollToTop />
