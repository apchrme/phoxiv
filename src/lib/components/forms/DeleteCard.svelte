<script lang="ts">
	import { enhance } from '$app/forms';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import type { Pending } from '#lib/forms.svelte.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import ConfirmSubmit from '#lib/components/forms/ConfirmSubmit.svelte';

	/**
	 * The destructive card at the foot of an editor: a `?/<action>` form whose
	 * one button asks before it submits. Used by the olympiad, badge and
	 * announcement editors.
	 *
	 * The action redirects once the thing has gone, and `onDeleted` runs then,
	 * so the page can switch off its unsaved-changes prompt. A refused delete
	 * stays on the page, where the prompt must keep working. Errors are not
	 * rendered here: the page's `formToasts` toasts them.
	 */
	let {
		pending,
		action,
		title,
		description,
		confirmTitle,
		confirmDescription,
		confirmLabel,
		trigger = confirmLabel,
		onDeleted
	}: {
		/** The page's single `Pending`, so the trigger can show its submission. */
		pending: Pending;
		/** The action's name, also the `Pending` key. */
		action: string;
		/** The card's heading, e.g. "Delete badge". */
		title: string;
		/** The card's text: what deleting removes. */
		description: string;
		/** The dialog's question, e.g. "Delete IPhO?" */
		confirmTitle: string;
		/** What confirming does, and that it can't be undone. */
		confirmDescription: string;
		/** The confirming button's label. */
		confirmLabel: string;
		/** The card's button label, if not `confirmLabel`. */
		trigger?: string;
		onDeleted: () => void;
	} = $props();

	// The page's one `Pending` and the action never change, and `use:enhance`
	// captures this at mount anyway, so reading them once is right.
	// svelte-ignore state_referenced_locally
	const submit = pending.track(action, {
		onDone: (result) => {
			if (result.type === 'redirect') onDeleted();
		}
	});
</script>

<form method="POST" action="?/{action}" use:enhance={submit}>
	<Card.Root class="border-destructive/40">
		<Card.Header>
			<Card.Title>{title}</Card.Title>
			<Card.Description>{description}</Card.Description>
		</Card.Header>
		<Card.Content>
			<ConfirmSubmit
				{pending}
				key={action}
				icon={Trash2Icon}
				title={confirmTitle}
				description={confirmDescription}
				{confirmLabel}
			>
				{trigger}
			</ConfirmSubmit>
		</Card.Content>
	</Card.Root>
</form>
