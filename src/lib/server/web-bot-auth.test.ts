import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	botKey,
	DIRECTORY_CONTENT_TYPE,
	directoryResponse,
	jwkThumbprint,
	keyFromSeed,
	signComponents,
	signedFetch,
	type BotKey
} from './web-bot-auth';

const fromBase64Url = (value: string) => Uint8Array.from(Buffer.from(value, 'base64url'));
// RFC 9421 Appendix B.1.4 test-key-ed25519.
const RFC_SEED = fromBase64Url('n4Ni-HpISpVObnQMW0wOhCKROaIKqKtW_2ZYb2p9KcU');
const RFC_X = 'JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs';
const env = { ENCRYPTION_KEY: 'a'.repeat(48) };

/** Rebuild the signature base from the headers alone and check it with the public key. */
async function verify(key: BotKey, signatureInput: string, signature: string, values: Record<string, string>) {
	const params = signatureInput.replace(/^sig1=/, '');
	const ids = [...params.slice(1, params.indexOf(')')).matchAll(/"[^"]+"(;req)?/g)].map((m) => m[0]);
	const base = [...ids.map((id) => `${id}: ${values[id]}`), `"@signature-params": ${params}`].join('\n');
	const publicKey = await crypto.subtle.importKey('jwk', key.jwk, { name: 'Ed25519' }, false, ['verify']);
	const bytes = Uint8Array.from(Buffer.from(signature.replace(/^sig1=:|:$/g, ''), 'base64'));
	return crypto.subtle.verify({ name: 'Ed25519' }, publicKey, bytes, new TextEncoder().encode(base));
}

describe('web bot auth', () => {
	test('keys and thumbprints match the RFC test vectors', async () => {
		assert.equal(
			await jwkThumbprint({ kty: 'OKP', crv: 'Ed25519', x: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo' }),
			'kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k' // RFC 8037 A.3
		);
		const key = await keyFromSeed(RFC_SEED);
		assert.deepEqual(key.jwk, { kty: 'OKP', crv: 'Ed25519', x: RFC_X });
		// The keyid in Cloudflare's Web Bot Auth example, which uses this key.
		assert.equal(key.keyid, 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U');
	});

	test('the signature base and signature match RFC 9421 B.2.6', async () => {
		const key = await keyFromSeed(RFC_SEED);
		const signed = await signComponents(
			key.privateKey,
			[
				['"date"', 'Tue, 20 Apr 2021 02:07:55 GMT'],
				['"@method"', 'POST'],
				['"@path"', '/foo'],
				['"@authority"', 'example.com'],
				['"content-type"', 'application/json'],
				['"content-length"', '18']
			],
			[
				['created', 1618884473],
				['keyid', 'test-key-ed25519']
			],
			'sig-b26'
		);
		assert.equal(
			signed['Signature-Input'],
			'sig-b26=("date" "@method" "@path" "@authority" "content-type" "content-length");created=1618884473;keyid="test-key-ed25519"'
		);
		assert.equal(
			signed.Signature,
			'sig-b26=:wqcAqbmYJ2ji2glfAMaRy4gruYYnx2nEFN2HN6jrnDnQCK1u02Gb04v9EDgwUPiu4A0w6vuQv5lIp5WPpBKRCw==:'
		);
	});

	test('the key comes from ENCRYPTION_KEY, and there is none without it', async () => {
		const a = await botKey(env);
		const b = await botKey(env);
		assert.ok(a && b);
		assert.equal(a.keyid, b.keyid);
		assert.notEqual(a.keyid, (await botKey({ ENCRYPTION_KEY: 'b'.repeat(48) }))?.keyid);
		assert.equal(await botKey({}), null);
	});

	test('the directory lists only the public key and is signed for the host that served it', async () => {
		const key = (await botKey(env))!;
		const res = await directoryResponse(key, 'researcher.me');
		assert.equal(res.headers.get('content-type'), DIRECTORY_CONTENT_TYPE);
		const body = await res.json();
		assert.deepEqual(body, { keys: [key.jwk] });
		assert.ok(!('d' in body.keys[0]));

		const input = res.headers.get('signature-input')!;
		assert.match(input, /^sig1=\("@authority";req\);alg="ed25519";keyid="[\w-]{43}";nonce="[^"]+";tag="http-message-signatures-directory";created=\d+;expires=\d+$/);
		const signature = res.headers.get('signature')!;
		assert.equal(await verify(key, input, signature, { '"@authority";req': 'researcher.me' }), true);
		assert.equal(await verify(key, input, signature, { '"@authority";req': 'mirror.example' }), false);
	});

	test('outgoing requests carry Signature-Agent and a web-bot-auth signature over it', async () => {
		const key = (await botKey(env))!;
		let sent: Headers | undefined;
		const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			sent = new Headers(init?.headers);
			return new Response('{}');
		}) as typeof fetch;

		await signedFetch(fetchImpl, env, 'https://researcher.me')('https://agent.example/client.json', {
			headers: { accept: 'application/json' }
		});
		assert.ok(sent);
		assert.equal(sent.get('accept'), 'application/json');
		assert.equal(sent.get('signature-agent'), '"https://researcher.me"');
		const input = sent.get('signature-input')!;
		assert.match(input, /^sig1=\("@authority" "signature-agent"\);created=(\d+);keyid="[\w-]{43}";alg="ed25519";expires=(\d+);nonce="[^"]+";tag="web-bot-auth"$/);
		const [, created, expires] = input.match(/created=(\d+).*expires=(\d+)/)!;
		assert.equal(Number(expires) - Number(created), 60);
		assert.equal(
			await verify(key, input, sent.get('signature')!, {
				'"@authority"': 'agent.example',
				'"signature-agent"': '"https://researcher.me"'
			}),
			true
		);

		// Without a key the request goes out unchanged.
		await signedFetch(fetchImpl, {}, 'https://researcher.me')('https://agent.example/client.json');
		assert.equal(sent.get('signature'), null);
	});
});
