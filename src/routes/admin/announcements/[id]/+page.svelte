<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import SvelteSeo from 'svelte-seo';
	import BackLink from '#lib/components/BackLink.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import DeleteCard from '#lib/components/forms/DeleteCard.svelte';
	import { formToasts, Pending } from '#lib/forms.svelte.js';
	import AnnouncementForm from './AnnouncementForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The single `Pending` for the page, shared by the save and delete forms. */
	const pending = new Pending();

	let announcementForm: ReturnType<typeof AnnouncementForm> | undefined = $state();

	// The one `formToasts` call, on the component that owns `form`.
	formToasts(() => form, {
		save: (result) => {
			// A new announcement moves to its own URL, so a second save edits it
			// rather than posting another.
			if (result.created && typeof result.id === 'number') {
				announcementForm?.allowLeave();
				void goto(resolve(`admin/announcements/${result.id}`), { replaceState: true });
				return 'Announcement posted.';
			}
			return 'Announcement saved.';
		}
	});
</script>

<SvelteSeo
	title="{data.announcement ? `Edit ${data.announcement.title}` : 'New announcement'} — phoXiv"
/>

<BackLink href={resolve('admin/announcements')}>Announcements</BackLink>

<PageHeader
	title={data.announcement ? data.announcement.title : 'New announcement'}
	size="sm"
	description={data.announcement
		? 'Edits show straight away, without making it unread again for anyone who has seen it.'
		: "Posting puts it in everyone's notifications bell, unread."}
/>

<!-- Keyed by announcement: moving from `new` to the saved one's URL reuses this
     route, so without a remount the form would keep `allowLeave()`'s flag, and
     every later edit would leave without the unsaved-changes prompt. -->
{#key data.announcement?.id}
	<div class="mx-auto flex max-w-2xl flex-col gap-5 pb-16">
		<AnnouncementForm bind:this={announcementForm} {data} {pending} />

		{#if data.announcement}
			<DeleteCard
				{pending}
				action="delete"
				title="Delete announcement"
				description="Removes it from the bell and the announcements page. This can't be undone."
				confirmTitle="Delete {data.announcement.title}?"
				confirmDescription="It disappears for everyone. This can't be undone."
				confirmLabel="Delete announcement"
				onDeleted={() => announcementForm?.allowLeave()}
			/>
		{/if}
	</div>
{/key}
