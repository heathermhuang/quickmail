import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { load } from './+layout.server';

describe('root layout load', () => {
	test('registers the counts dependency so pages can refresh the sidebar', async () => {
		const keys: string[] = [];
		await load({
			locals: { user: null, domains: [], addresses: [], activeDomainId: null },
			platform: undefined,
			depends: (...next: string[]) => keys.push(...next)
		} as never);

		// The thread page marks mail read in its own load, after which the
		// layout's counts are stale until something invalidates this key.
		assert.deepEqual(keys, ['app:counts']);
	});
});
