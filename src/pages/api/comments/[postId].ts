import type { APIRoute } from 'astro';
import { addComment, cleanBody, listComments, visiblePost, MAX_COMMENT_LENGTH } from '../../../lib/comments';
import { bad, readJson } from '../../../lib/http';

const viewerOf = (locals: App.Locals) => (locals.user ? { id: locals.user.id, isAdmin: locals.isAdmin } : null);

export const GET: APIRoute = async ({ params, locals }) => {
  const id = Number(params.postId);
  if (!Number.isInteger(id) || !(await visiblePost(id))) return bad('not found', 404);
  return Response.json(await listComments(id, viewerOf(locals)), { headers: { 'Cache-Control': 'private, no-store' } });
};

// POST { body } adds a comment as the current user; returns the fresh list.
export const POST: APIRoute = async ({ params, locals, request }) => {
  if (!locals.user) return bad('login required', 401);
  const id = Number(params.postId);
  if (!Number.isInteger(id) || !(await visiblePost(id))) return bad('not found', 404);

  const json = await readJson<{ body?: unknown }>(request);
  const body = typeof json?.body === 'string' ? cleanBody(json.body) : '';
  if (!body) return bad('comment is empty');
  if (body.length > MAX_COMMENT_LENGTH) return bad(`max ${MAX_COMMENT_LENGTH} characters`);

  const res = await addComment(id, locals.user.id, body);
  if (!res.ok) return bad('slow down a little, try again in a minute', 429);
  return Response.json(await listComments(id, viewerOf(locals)), { status: 201 });
};
