import type { APIRoute } from 'astro';
import { deleteComment } from '../../../../lib/comments';
import { bad } from '../../../../lib/http';

// DELETE removes a comment: the author's own, or any if admin.
export const DELETE: APIRoute = async ({ params, locals }) => {
  if (!locals.user) return bad('login required', 401);
  const postId = Number(params.postId);
  const commentId = Number(params.commentId);
  if (!Number.isInteger(postId) || !Number.isInteger(commentId)) return bad('not found', 404);
  const ok = await deleteComment(postId, commentId, { id: locals.user.id, isAdmin: locals.isAdmin });
  if (!ok) return bad('not found', 404);
  return new Response(null, { status: 204 });
};
