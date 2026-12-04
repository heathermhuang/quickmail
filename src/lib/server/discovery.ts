import { MCP_SERVER_INFO } from './mcp';
import { OAUTH_SCOPES } from './oauth';
import authWalkthrough from './auth.md?raw';
import quickinboxMailSkill from './skills/quickinbox-mail/SKILL.md?raw';

/**
 * Machine-readable discovery documents served under /.well-known and at
 * /sitemap.xml. Every URL is built from the request origin so the same code
 * serves researcher.me, a preview deployment and `wrangler dev`.
 */

/** Where the deployed source and its README live. */
const DOCS = 'https://github.com/heathermhuang/quickmail#readme';

export const PUBLIC_PAGES = ['/', '/privacy', '/terms'];

export function sitemapXml(origin: string): string {
	const urls = PUBLIC_PAGES.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** RFC 8288 Link header for the homepage. */
export function homepageLinkHeader(): string {
	return [
		'</.well-known/api-catalog>; rel="api-catalog"',
		'</.well-known/ai-catalog.json>; rel="describedby"; type="application/json"'
	].join(', ');
}

/** RFC 9727 API catalog, as an RFC 9264 linkset. */
export function apiCatalog(origin: string) {
	return {
		linkset: [
			{
				anchor: `${origin}/api/`,
				'service-doc': [{ href: `${DOCS}`, type: 'text/html' }]
			},
			{
				anchor: `${origin}/mcp`,
				'service-doc': [{ href: `${DOCS}`, type: 'text/html' }],
				describedby: [
					{ href: `${origin}/.well-known/mcp/server-card.json`, type: 'application/json' }
				]
			}
		]
	};
}

/** MCP Server Card (SEP-1649 draft). */
export function mcpServerCard(origin: string) {
	return {
		serverInfo: { name: MCP_SERVER_INFO.name, version: MCP_SERVER_INFO.version },
		description:
			'Hosted MCP server for a Quickinbox mailbox: list, read, search and send mail for the authenticated user.',
		url: `${origin}/mcp`,
		transport: { type: 'streamable-http', endpoint: `${origin}/mcp` },
		capabilities: { tools: true },
		authentication: {
			type: 'oauth2',
			resourceMetadata: `${origin}/.well-known/oauth-protected-resource/mcp`
		},
		documentation: DOCS
	};
}

export const SKILLS = [
	{
		name: 'quickinbox-mail',
		description:
			'Read, search and send email through a Quickinbox mailbox on this host, using the hosted MCP server or the REST API.',
		markdown: quickinboxMailSkill
	}
] as const;

export function skillMarkdown(name: string): string | null {
	return SKILLS.find((skill) => skill.name === name)?.markdown ?? null;
}

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Agent Skills Discovery RFC v0.2.0 index. Digests are computed from the served text. */
export async function agentSkillsIndex(origin: string) {
	const skills = await Promise.all(
		SKILLS.map(async (skill) => ({
			name: skill.name,
			type: 'skill-md',
			description: skill.description,
			url: `${origin}/.well-known/agent-skills/${skill.name}/SKILL.md`,
			digest: `sha256:${await sha256Hex(skill.markdown)}`
		}))
	);
	return { $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json', skills };
}

/** auth.md (workos.com/auth-md): the walkthrough with this origin filled in. */
export function authMarkdown(origin: string): string {
	return authWalkthrough.replaceAll('{origin}', origin);
}

/**
 * A2A Agent Card (protocol 1.0). The agent is reached over MCP at `/mcp`; the
 * card exists so A2A-aware clients can find the host, its skills and how to
 * authenticate.
 */
export function a2aAgentCard(origin: string) {
	const scopes = Object.fromEntries(
		OAUTH_SCOPES.map((scope) => [scope, scope === 'mail:read' ? 'Read and search mail' : 'Send mail'])
	);
	return {
		name: 'Quickinbox mail agent',
		description:
			'Reads, searches and sends email for one authenticated mailbox owner on this host. Served over MCP (Streamable HTTP, JSON-RPC) at the interface below.',
		supportedInterfaces: [{ url: `${origin}/mcp`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
		provider: { organization: 'Magic Crystal Limited', url: origin },
		version: MCP_SERVER_INFO.version,
		documentationUrl: `${origin}/auth.md`,
		capabilities: { streaming: false, pushNotifications: false },
		securitySchemes: {
			oauth2: {
				oauth2SecurityScheme: {
					description: 'OAuth 2.1 authorization code with PKCE; see /auth.md.',
					flows: {
						authorizationCode: {
							authorizationUrl: `${origin}/oauth/authorize`,
							tokenUrl: `${origin}/oauth/token`,
							scopes,
							pkceRequired: true
						}
					},
					oauth2MetadataUrl: `${origin}/.well-known/oauth-authorization-server`
				}
			}
		},
		securityRequirements: [{ schemes: { oauth2: { list: ['mail:read'] } } }],
		defaultInputModes: ['text/plain'],
		defaultOutputModes: ['application/json', 'text/plain'],
		skills: [
			{
				id: 'read-mail',
				name: 'Read and search mail',
				description: 'List conversations, search by participant, subject or body, and read a whole thread.',
				tags: ['email', 'inbox', 'search'],
				examples: ['Read the latest messages in my inbox', 'Find the thread about the study protocol']
			},
			{
				id: 'send-mail',
				name: 'Send mail',
				description: "Send a new message or reply from the owner's address. Needs the mail:send scope.",
				tags: ['email', 'send'],
				examples: ['Reply to the last message from the lab', 'Send a note to a colleague']
			}
		]
	};
}

/**
 * Personal Agent Protocol 1.0 discovery document (personalagentprotocol.org).
 * Poppy sign-in needs client assertions from a client metadata URL, which the
 * OAuth server does not take, so `auth.disabled` keeps Personal Agents from
 * starting it. The MCP server keeps its own OAuth sign-in (spec section 7).
 */
export function poppyManifest(origin: string) {
	return {
		protocol_version: '1.0',
		organization: {
			name: 'Researcher.Me',
			domain: new URL(origin).host,
			logo_uri: `${origin}/icons/icon-512.png`
		},
		auth: { disabled: true },
		apis: [
			{
				type: 'mcp',
				url: `${origin}/mcp`,
				description: "Read, search and send mail in the user's mailbox. Needs the mailbox owner's OAuth sign-in"
			}
		]
	};
}

/** ARD (Agentic Resource Discovery) capability manifest. */
export function aiCatalog(origin: string) {
	const host = new URL(origin).hostname;
	return {
		specVersion: '1.0',
		host: { displayName: 'Researcher.Me', identifier: `did:web:${host}` },
		entries: [
			{
				identifier: `urn:air:${host}:server:${MCP_SERVER_INFO.name}`,
				displayName: 'Quickinbox mail MCP server',
				type: 'application/mcp-server-card+json',
				url: `${origin}/.well-known/mcp/server-card.json`,
				representativeQueries: [
					'Read the latest messages in my inbox',
					'Search my mail for a thread about a study',
					'Send an email from my address',
					'Draft a reply to this message'
				]
			},
			{
				identifier: `urn:air:${host}:api:mail`,
				displayName: 'Quickinbox REST API',
				type: 'application/linkset+json',
				url: `${origin}/.well-known/api-catalog`,
				representativeQueries: [
					'List my conversations with an API key',
					'Send mail from a script'
				]
			},
			{
				identifier: `urn:air:${host}:skills:index`,
				displayName: 'Agent skills for this host',
				type: 'application/json',
				url: `${origin}/.well-known/agent-skills/index.json`,
				representativeQueries: [
					'How does an agent connect to a mailbox here',
					'Which scopes does the mail MCP server use'
				]
			}
		]
	};
}
