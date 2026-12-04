<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	import { t } from '$lib/i18n';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const result = $derived(form?.result ?? null);
	const done = $derived(result === 'approved' || result === 'declined' || result === 'gone' || result === 'locked');
</script>

<svelte:head>
	<title>{t('agentClaim.title')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="auth-shell">
	<div class="auth-card claim">
		<div class="mark" aria-hidden="true"><Icon name="robot-2-line" size={30} /></div>

		{#if result === 'approved'}
			<h1>{t('agentClaim.approvedTitle')}</h1>
			<p class="sub">{t('agentClaim.approvedHint')}</p>
		{:else if result === 'declined'}
			<h1>{t('agentClaim.declinedTitle')}</h1>
			<p class="sub">{t('agentClaim.declinedHint')}</p>
		{:else if data.state === 'gone' || result === 'gone' || result === 'locked'}
			<h1>{t('agentClaim.goneTitle')}</h1>
			<p class="sub">{t('agentClaim.goneHint')}</p>
		{:else if data.state === 'wrong_account'}
			<h1>{t('agentClaim.title')}</h1>
			<p class="sub">{t('agentClaim.wrongAccount', { email: data.email ?? '', current: data.signedInAs })}</p>
		{:else}
			<h1>{t('agentClaim.title')}</h1>
			<p class="sub">{t('agentClaim.subtitle', { email: data.email ?? '' })}</p>

			<form method="POST">
				<input type="hidden" name="attempt" value={data.attemptId} />

				<label class="field">
					<span>{t('agentClaim.codeLabel')}</span>
					<input
						name="user_code"
						inputmode="numeric"
						autocomplete="one-time-code"
						pattern="[0-9 ]{'{6,7}'}"
						maxlength="7"
						required
					/>
				</label>
				{#if result === 'wrong_code'}
					<p class="error">{t('agentClaim.wrongCode')}</p>
				{/if}

				<fieldset>
					<legend>{t('agentClaim.scopesLabel')}</legend>
					<label class="scope">
						<input type="checkbox" name="scope" value="mail:read" checked />
						<span><strong>{t('oauth.scopeReadTitle')}</strong><small>{t('oauth.scopeReadDetail')}</small></span>
					</label>
					<label class="scope">
						<input type="checkbox" name="scope" value="mail:send" />
						<span><strong>{t('oauth.scopeSendTitle')}</strong><small>{t('oauth.scopeSendDetail')}</small></span>
					</label>
				</fieldset>
				{#if result === 'no_scope'}
					<p class="error">{t('agentClaim.noScope')}</p>
				{/if}

				<p class="fine">{t('oauth.cannot')}</p>

				<div class="actions">
					<button type="submit" name="decision" value="deny" class="btn-ghost" formnovalidate>
						{t('agentClaim.deny')}
					</button>
					<button type="submit" name="decision" value="allow" class="btn-primary">
						{t('agentClaim.allow')}
					</button>
				</div>
			</form>
		{/if}

		{#if done || data.state !== 'ready'}
			<p class="fine"><a href="/settings/connections">{t('oauth.manageHint')}</a></p>
		{/if}
	</div>
</div>

<style>
	.claim {
		max-width: 26rem;
	}
	.mark {
		display: grid;
		place-items: center;
		width: 3.5rem;
		height: 3.5rem;
		margin: 0 auto 1.25rem;
		border-radius: 26%;
		background: var(--color-surface-muted);
		box-shadow: inset 0 0 0 1px var(--color-line);
	}
	h1,
	.sub {
		text-align: center;
	}
	.sub {
		color: var(--color-text-muted);
		margin-bottom: 1.25rem;
	}
	form {
		display: grid;
		gap: 1rem;
	}
	.field {
		display: grid;
		gap: 0.375rem;
	}
	.field input {
		font-size: 1.5rem;
		letter-spacing: 0.3em;
		text-align: center;
	}
	fieldset {
		display: grid;
		gap: 0.5rem;
		border: 0;
		padding: 0;
		margin: 0;
	}
	legend {
		margin-bottom: 0.375rem;
		font-weight: 600;
	}
	.scope {
		display: flex;
		gap: 0.625rem;
		align-items: flex-start;
	}
	.scope span {
		display: grid;
	}
	.scope small,
	.fine {
		color: var(--color-text-muted);
	}
	.fine {
		font-size: 0.8125rem;
		text-align: center;
	}
	.error {
		color: var(--color-danger, #c0392b);
		margin: -0.5rem 0 0;
	}
	.actions {
		display: flex;
		gap: 0.625rem;
		justify-content: flex-end;
	}
</style>
