import type { LayoutServerLoad } from './$types';
import { getMailboxCounts } from '$lib/server/mail-store';
import { DEFAULT_UI_THEME } from '$lib/ui-theme/ids';
import { DEFAULT_LOCALE } from '$lib/i18n/locales';
import type { MailboxCounts } from '$lib/types';

const EMPTY_COUNTS: MailboxCounts = {
	inbox: 0,
	inbox_unread: 0,
	archive: 0,
	starred: 0,
	drafts: 0,
	sent: 0,
	trash: 0
};

export const load: LayoutServerLoad = async ({ locals, platform, depends }) => {
	const db = platform?.env.DB;

	// The sidebar shows these on every page, so they load with the shell.
	// SvelteKit only reruns this load when something invalidates it, so pages
	// that change read state refresh the badges with invalidate('app:counts').
	depends('app:counts');
	const counts =
		db && locals.user && !locals.user.must_change_password
			? await getMailboxCounts(db, locals.user.id, locals.activeDomainId)
			: EMPTY_COUNTS;

	return {
		user: locals.user,
		domains: locals.domains,
		addresses: locals.addresses,
		activeDomainId: locals.activeDomainId,
		accounts: locals.accounts,
		counts,
		uiTheme: locals.uiTheme ?? DEFAULT_UI_THEME,
		locale: locals.locale ?? DEFAULT_LOCALE
	};
};
