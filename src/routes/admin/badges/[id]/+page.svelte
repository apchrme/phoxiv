<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import SvelteSeo from 'svelte-seo';
	import BackLink from '#lib/components/BackLink.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import DeleteCard from '#lib/components/forms/DeleteCard.svelte';
	import { formToasts, Pending } from '#lib/forms.svelte.js';
	import { plural } from '#lib/utils/plural.js';
	import BadgeForm from './BadgeForm.svelte';
	import HoldersList from './HoldersList.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The single `Pending` for the page, shared by the save and delete forms. */
	const pending = new Pending();

	let badgeForm: ReturnType<typeof BadgeForm> | undefined = $state();

	// The one `formToasts` call, on the component that owns `form`.
	formToasts(() => form, {
		save: (result) => {
			// A new badge moves to its own URL, so a second save edits it rather
			// than creating another.
			if (result.created && typeof result.id === 'number') {
				badgeForm?.allowLeave();
				void goto(resolve(`admin/badges/${result.id}`), { replaceState: true });
			}
			const holders = typeof result.holders === 'number' ? result.holders : 0;
			return `Badge saved. ${plural(holders, 'person holds', 'people hold')} it.`;
		}
	});
</script>

<SvelteSeo title="{data.badge ? `Edit ${data.badge.name}` : 'New badge'} — phoXiv" />

<BackLink href={resolve('admin/badges')}>Badges</BackLink>

<PageHeader
	title={data.badge ? data.badge.name : 'New badge'}
	size="sm"
	description={data.badge
		? `${plural(data.holderList.length, 'person holds', 'people hold')} this badge. Saving re-checks everyone's progress against the new criteria.`
		: 'Saving awards the badge to everyone whose progress already qualifies.'}
/>

<!-- Keyed by badge: moving from `new` to the saved badge's URL reuses this route,
     so without a remount the form would keep `allowLeave()`'s flag, and every
     later edit would leave without the unsaved-changes prompt. -->
{#key data.badge?.id}
	<div class="mx-auto flex max-w-2xl flex-col gap-5 pb-16">
		<BadgeForm bind:this={badgeForm} {data} {pending} />

		{#if data.badge}
			<HoldersList holders={data.holderList} />

			<DeleteCard
				{pending}
				action="delete"
				title="Delete badge"
				description="Removes it from everyone who holds it. This can't be undone."
				confirmTitle="Delete {data.badge.name}?"
				confirmDescription="{plural(
					data.holderList.length,
					'person',
					'people'
				)} will lose it. This can't be undone."
				confirmLabel="Delete badge"
				onDeleted={() => badgeForm?.allowLeave()}
			/>
		{/if}
	</div>
{/key}
