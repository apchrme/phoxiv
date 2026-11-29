<script lang="ts">
	import type { PageProps } from './$types';
	import { resolve } from '$app/paths';
	import SvelteSeo from 'svelte-seo';
	import BackLink from '#lib/components/BackLink.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import OlympiadIcon from '#lib/components/OlympiadIcon.svelte';
	import { formToasts, Pending } from '#lib/forms.svelte.js';
	import YearsCard from './YearsCard.svelte';
	import IconCard from './IconCard.svelte';
	import OlympiadMetadataForm from './OlympiadMetadataForm.svelte';
	import ImportTitlesCard from './ImportTitlesCard.svelte';
	import DeleteCard from '#lib/components/forms/DeleteCard.svelte';

	let { data, form }: PageProps = $props();

	/**
	 * The icon as stored. Overwritten by the toast handlers below, since the icon
	 * forms don't reload the page, which leaves `data.olympiad.icon` stale. The
	 * metadata form's unsaved-changes check compares the emoji field against this.
	 */
	let savedIcon = $derived(data.olympiad.icon);

	/**
	 * The icon as shown: `savedIcon` plus any unsaved emoji edit, and reset
	 * whenever `savedIcon` changes. Lives here because the header, icon card and
	 * emoji field all read it; don't re-derive it in any of them.
	 */
	let icon = $derived(savedIcon);

	/** The single `Pending` for the page, passed down to every card. */
	const pending = new Pending();

	// Both cards have inputs the page resets after a successful action.
	let iconCard: ReturnType<typeof IconCard> | undefined = $state();
	let importCard: ReturnType<typeof ImportTitlesCard> | undefined = $state();
	let metadataForm: ReturnType<typeof OlympiadMetadataForm> | undefined = $state();

	/** Summary line for a finished CSV import. */
	type ImportStats = {
		created: number;
		titlesUpdated: number;
		topicsUpdated: number;
		maxScoresUpdated: number;
		unchanged: number;
		yearsCreated: number;
		/** Rows with no valid year or number (or a `/` in it), which were skipped. */
		skippedInvalid: number;
		/** Unreadable `max_score` cells, which were ignored. */
		badMaxScores: number;
	};
	function importSummary(s: ImportStats) {
		return (
			`Import complete — ${s.created} created, ${s.titlesUpdated} titles updated, ` +
			`${s.topicsUpdated} topics updated, ${s.maxScoresUpdated} max scores updated, ` +
			`${s.unchanged} unchanged` +
			`${s.yearsCreated ? `, ${s.yearsCreated} years added` : ''}` +
			`${s.skippedInvalid ? `, ${s.skippedInvalid} invalid rows skipped` : ''}` +
			`${s.badMaxScores ? `, ${s.badMaxScores} max scores ignored` : ''}.`
		);
	}

	// The one `formToasts` call for this page.
	formToasts(() => form, {
		updateOlympiad: 'Olympiad updated',
		uploadIcon: (result) => {
			if (typeof result.iconUrl === 'string') savedIcon = result.iconUrl;
			iconCard?.clear();
			return 'Icon uploaded';
		},
		removeIcon: () => {
			savedIcon = '';
			iconCard?.clear();
			return 'Icon removed';
		},
		importTitles: (result) => {
			importCard?.clear();
			return importSummary(result.stats as ImportStats);
		}
	});
</script>

<SvelteSeo
	title="Edit {data.olympiad.name} — phoXiv"
	description="Edit olympiad metadata for {data.olympiad.name}"
/>

<BackLink href={resolve('contribute')}>Back to contribute</BackLink>

<PageHeader title={data.olympiad.name} size="sm">
	{#snippet leading()}
		<OlympiadIcon {icon} id={data.olympiad.id} size="lg" />
	{/snippet}
	<p class="m-0 font-mono text-sm text-muted-foreground">{data.olympiad.id}</p>
	<p class="m-0 text-sm text-muted-foreground">
		Edit metadata for this olympiad. Changes will be reflected on the olympiad listing page.
	</p>
</PageHeader>

<div class="mx-auto flex max-w-xl flex-col gap-5">
	<YearsCard olympiadId={data.olympiad.id} years={data.years} {pending} />

	<IconCard bind:this={iconCard} olympiadId={data.olympiad.id} {icon} {pending} />

	<OlympiadMetadataForm
		bind:this={metadataForm}
		olympiad={data.olympiad}
		bind:icon
		{savedIcon}
		{pending}
	/>

	<ImportTitlesCard bind:this={importCard} olympiad={data.olympiad} {pending} />

	{#if data.canDelete}
		<!-- Only the superadmin gets `canDelete`; the action checks for itself. -->
		<DeleteCard
			{pending}
			action="deleteOlympiad"
			title="Delete olympiad"
			description="Only the superadmin sees this. It permanently removes the olympiad and everything under it."
			confirmTitle="Delete {data.olympiad.name}?"
			confirmDescription="The olympiad, all of its years and problems, every uploaded file and its icon are permanently removed — along with every user's tracked progress on those problems. This cannot be undone."
			confirmLabel="Delete olympiad"
			trigger="Delete this olympiad"
			onDeleted={() => metadataForm?.allowLeave()}
		/>
	{/if}
</div>
