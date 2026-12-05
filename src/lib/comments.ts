import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { db, schema } from './db';

const { comments, users, posts } = schema;

export const MAX_COMMENT_LENGTH = 2000;
/** at most RATE_COUNT comments per user per RATE_WINDOW_SEC, across all posts */
const RATE_COUNT = 3;
const RATE_WINDOW_SEC = 60;

export interface CommentView {
  id: number;
  body: string;
  createdAt: string;
  author: {
    name: string;
    avatarUrl: string | null;
    provider: 'github' | 'hca';
    /** github login; null for hack club (slack ids aren't useful to show) */
    github: string | null;
  };
  /** viewer may delete it: their own comment, or they're an admin */
  canDelete: boolean;
}

export async function visiblePost(id: number) {
  const rows = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.id, id), inArray(posts.status, ['published', 'unlisted'])))
    .limit(1);
  return rows[0] ?? null;
}

export async function listComments(
  postId: number,
  viewer: { id: number; isAdmin: boolean } | null,
): Promise<CommentView[]> {
  const rows = await db
    .select({
      id: comments.id,
      body: comments.body,
      createdAt: comments.createdAt,
      userId: comments.userId,
      name: users.name,
      avatarUrl: users.avatarUrl,
      provider: users.provider,
      username: users.username,
    })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.userId))
    .where(eq(comments.postId, postId))
    .orderBy(asc(comments.createdAt), asc(comments.id));

  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    author: {
      name: r.name,
      avatarUrl: r.avatarUrl,
      provider: r.provider,
      github: r.provider === 'github' ? r.username : null,
    },
    canDelete: !!viewer && (viewer.isAdmin || viewer.id === r.userId),
  }));
}

/** Trim, normalize newlines, collapse 3+ blank lines. Returns '' if nothing left. */
export function cleanBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type AddResult = { ok: true } | { ok: false; error: 'rate' };

export async function addComment(postId: number, userId: number, body: string): Promise<AddResult> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(comments)
    .where(
      and(
        eq(comments.userId, userId),
        gt(comments.createdAt, sql`now() - make_interval(secs => ${RATE_WINDOW_SEC})`),
      ),
    );
  if (n >= RATE_COUNT) return { ok: false, error: 'rate' };
  await db.insert(comments).values({ postId, userId, body });
  return { ok: true };
}

/** Deletes if the viewer owns it or is admin. Returns false if nothing was deleted. */
export async function deleteComment(postId: number, commentId: number, viewer: { id: number; isAdmin: boolean }) {
  const where = viewer.isAdmin
    ? and(eq(comments.id, commentId), eq(comments.postId, postId))
    : and(eq(comments.id, commentId), eq(comments.postId, postId), eq(comments.userId, viewer.id));
  const removed = await db.delete(comments).where(where).returning({ id: comments.id });
  return removed.length > 0;
}
