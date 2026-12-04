import { configuredEncryptionKey } from './secret-box';

/**
 * Web Bot Auth (IETF webbotauth; Cloudflare's profile of
 * draft-meunier-http-message-signatures-directory-03 and
 * draft-meunier-web-bot-auth-architecture-02).
 *
 * This server sends one kind of request to hosts it does not know: the fetch
 * of an OAuth client metadata document (oauth.ts). Those requests are signed
 * (RFC 9421, Ed25519) so the receiving site can tell they come from this host,
 * and the public key is published at DIRECTORY_PATH.
 *
 * The key is derived from ENCRYPTION_KEY, so there is no extra secret to manage,
 * and rotating ENCRYPTION_KEY rotates it.
 */

export const DIRECTORY_PATH = '/.well-known/http-message-signatures-directory';
export const DIRECTORY_CONTENT_TYPE = 'application/http-message-signatures-directory+json';

/** Cloudflare suggests about a minute for requests; the directory may sit in a cache for a while. */
const REQUEST_SIGNATURE_TTL_S = 60;
const DIRECTORY_SIGNATURE_TTL_S = 3600;

// PKCS #8 wrapping of a raw 32-byte Ed25519 private key (RFC 8410 §7).
const PKCS8_ED25519_PREFIX = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

export type PublicJwk = { kty: 'OKP'; crv: 'Ed25519'; x: string };
export type BotKey = { privateKey: CryptoKey; jwk: PublicJwk; keyid: string };

const encode = (text: string) => new TextEncoder().encode(text);

function base64(bytes: ArrayBuffer | Uint8Array): string {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function base64Url(bytes: ArrayBuffer | Uint8Array): string {
	return base64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** RFC 7638 thumbprint of an OKP key (RFC 8037 §2), used as the keyid. */
export async function jwkThumbprint(jwk: PublicJwk): Promise<string> {
	const canonical = `{"crv":"${jwk.crv}","kty":"${jwk.kty}","x":"${jwk.x}"}`;
	return base64Url(await crypto.subtle.digest('SHA-256', encode(canonical)));
}

export async function keyFromSeed(seed: Uint8Array): Promise<BotKey> {
	const pkcs8 = new Uint8Array(48);
	pkcs8.set(PKCS8_ED25519_PREFIX);
	pkcs8.set(seed, 16);
	// Imported once as extractable only to read the public half; the signing key is not.
	const exportable = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, true, ['sign']);
	const { x } = (await crypto.subtle.exportKey('jwk', exportable)) as JsonWebKey;
	const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
	const jwk: PublicJwk = { kty: 'OKP', crv: 'Ed25519', x: x! };
	return { privateKey, jwk, keyid: await jwkThumbprint(jwk) };
}

export async function botKey(env: { ENCRYPTION_KEY?: string } | undefined): Promise<BotKey | null> {
	const secret = configuredEncryptionKey(env?.ENCRYPTION_KEY);
	if (!secret) return null;
	const base = await crypto.subtle.importKey('raw', encode(secret), 'HKDF', false, ['deriveBits']);
	const seed = await crypto.subtle.deriveBits(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encode('quickinbox web bot auth ed25519 v1') },
		base,
		256
	);
	return keyFromSeed(new Uint8Array(seed));
}

type Param = [name: string, value: string | number];

/**
 * RFC 9421 §2.5: sign the given components. Each component is its serialized
 * identifier (such as `"@authority";req`) and its value.
 */
export async function signComponents(
	privateKey: CryptoKey,
	components: Array<[id: string, value: string]>,
	params: Param[],
	label = 'sig1'
): Promise<{ 'Signature-Input': string; Signature: string }> {
	const signatureParams =
		`(${components.map(([id]) => id).join(' ')})` +
		params.map(([name, value]) => `;${name}=${typeof value === 'number' ? value : `"${value}"`}`).join('');
	const base = [...components.map(([id, value]) => `${id}: ${value}`), `"@signature-params": ${signatureParams}`].join('\n');
	const signature = await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, encode(base));
	return { 'Signature-Input': `${label}=${signatureParams}`, Signature: `${label}=:${base64(signature)}:` };
}

function timing(ttl: number): { created: number; expires: number; nonce: string } {
	const created = Math.floor(Date.now() / 1000);
	return { created, expires: created + ttl, nonce: base64(crypto.getRandomValues(new Uint8Array(64))) };
}

/** Headers that sign an outgoing request to `url` as coming from `origin`. */
export async function requestSignatureHeaders(key: BotKey, origin: string, url: string): Promise<Record<string, string>> {
	const agent = `"${origin}"`;
	const { created, expires, nonce } = timing(REQUEST_SIGNATURE_TTL_S);
	const signed = await signComponents(
		key.privateKey,
		[
			['"@authority"', new URL(url).host],
			['"signature-agent"', agent]
		],
		[
			['created', created],
			['keyid', key.keyid],
			['alg', 'ed25519'],
			['expires', expires],
			['nonce', nonce],
			['tag', 'web-bot-auth']
		]
	);
	return { 'Signature-Agent': agent, ...signed };
}

/** A fetch that signs each request, unsigned when there is no ENCRYPTION_KEY. */
export function signedFetch(
	fetchImpl: typeof fetch,
	env: { ENCRYPTION_KEY?: string } | undefined,
	origin: string
): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const key = await botKey(env);
		if (!key) return fetchImpl(input, init);
		const url = input instanceof Request ? input.url : String(input);
		const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
		for (const [name, value] of Object.entries(await requestSignatureHeaders(key, origin, url))) headers.set(name, value);
		return fetchImpl(input, { ...init, headers });
	}) as typeof fetch;
}

/** The key directory, signed so a copy served from another host does not verify. */
export async function directoryResponse(key: BotKey, host: string): Promise<Response> {
	const { created, expires, nonce } = timing(DIRECTORY_SIGNATURE_TTL_S);
	const signed = await signComponents(
		key.privateKey,
		[['"@authority";req', host]],
		[
			['alg', 'ed25519'],
			['keyid', key.keyid],
			['nonce', nonce],
			['tag', 'http-message-signatures-directory'],
			['created', created],
			['expires', expires]
		]
	);
	return new Response(JSON.stringify({ keys: [key.jwk] }), {
		headers: {
			'Content-Type': DIRECTORY_CONTENT_TYPE,
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=300',
			...signed
		}
	});
}
