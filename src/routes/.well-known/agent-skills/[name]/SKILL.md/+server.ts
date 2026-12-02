import { error, type RequestHandler } from '@sveltejs/kit';
import { skillMarkdown } from '$lib/server/discovery';

/** The SKILL.md files listed in /.well-known/agent-skills/index.json. */
export const GET: RequestHandler = ({ params }) => {
	const markdown = skillMarkdown(params.name);
	if (markdown === null) throw error(404, 'Unknown skill');
	return new Response(markdown, {
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
