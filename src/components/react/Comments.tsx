import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { emojiDataSync, loadEmojiData, resolveShortcode, type EmojiData } from '@/lib/emoji/client';
import { u } from '@/lib/url';
import { EmojiGlyph } from './EmojiGlyph';

export interface CommentView {
  id: number;
  body: string;
  createdAt: string;
  author: { name: string; avatarUrl: string | null; provider: 'github' | 'hca'; github: string | null };
  canDelete: boolean;
}

interface Props {
  postId: number;
  initial: CommentView[];
  me: { name: string; avatarUrl: string | null } | null;
  maxLength: number;
}

const TOKEN = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])|:([a-z0-9_+'-]+):/gi;

/** Plain text -> nodes: http(s) links and :shortcode: emoji. Everything else stays text. */
function renderBody(text: string, data: EmojiData | null): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index!;
    if (m[1]) {
      out.push(text.slice(last, i));
      out.push(
        <a key={i} href={m[1]} rel="nofollow ugc noopener noreferrer" target="_blank">
          {m[1]}
        </a>,
      );
      last = i + m[0].length;
    } else if (data) {
      const item = resolveShortcode(data, m[2]);
      if (!item) continue;
      out.push(text.slice(last, i));
      out.push(<EmojiGlyph key={i} item={item} />);
      last = i + m[0].length;
    }
  }
  out.push(text.slice(last));
  return out;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 7) return rtf.format(-Math.round(s / 86400), 'day');
  return dayFmt.format(new Date(iso)).toLowerCase();
}

function Avatar({ name, src }: { name: string; src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken)
    return (
      <img
        className="c-avatar"
        src={src}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    );
  return (
    <span className="c-avatar" aria-hidden="true">
      {(name.trim().charAt(0) || '?').toLowerCase()}
    </span>
  );
}

function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <button
      type="button"
      className={`c-del${armed ? ' armed' : ''}`}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
    >
      {armed ? 'really delete?' : 'delete'}
    </button>
  );
}

export default function Comments({ postId, initial, me, maxLength }: Props) {
  const [list, setList] = useState(initial);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [, force] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);

  // emoji list is big; only fetch it once there's something to resolve
  useEffect(() => {
    if (!list.some((c) => c.body.includes(':'))) return;
    const id = setTimeout(() => loadEmojiData().then(() => force((n) => n + 1), () => {}), 300);
    return () => clearTimeout(id);
  }, [list]);
  const data = emojiDataSync();

  // relative times drift; refresh them every minute
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const requireLogin = () =>
    window.dispatchEvent(new CustomEvent('blog:login', { detail: { next: `${location.pathname}#comments` } }));

  async function submit() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      const res = await fetch(u(`/api/comments/${postId}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ body }),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 401) return requireLogin();
      if (!res.ok) return void toast.error(json?.error ?? 'could not post comment');
      setList(json as CommentView[]);
      setText('');
    } catch {
      toast.error('network error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    const before = list;
    setList((cur) => cur.filter((c) => c.id !== id));
    try {
      const res = await fetch(u(`/api/comments/${postId}/${id}`), { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error();
    } catch {
      setList(before);
      toast.error('could not delete');
    }
  }

  const over = text.length > maxLength;
  const near = text.length > maxLength * 0.8;

  return (
    <>
      <h2 className="c-title">
        comments{list.length > 0 && <span className="c-count">{list.length}</span>}
      </h2>

      {list.length === 0 ? (
        <p className="c-empty">no comments yet. say something nice?</p>
      ) : (
        <ol className="c-list">
          {list.map((c) => (
            <li key={c.id} className="c-item" id={`comment-${c.id}`}>
              <Avatar name={c.author.name} src={c.author.avatarUrl} />
              <div className="c-main">
                <p className="c-meta">
                  {c.author.github ? (
                    <a className="c-name" href={`https://github.com/${c.author.github}`} rel="nofollow noopener">
                      {c.author.name}
                    </a>
                  ) : (
                    <span className="c-name">{c.author.name}</span>
                  )}
                  {c.author.provider === 'hca' && <span className="c-badge">hack clubber</span>}
                  <a className="c-time" href={`#comment-${c.id}`}>
                    <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                      {ago(c.createdAt)}
                    </time>
                  </a>
                  {c.canDelete && <DeleteButton onConfirm={() => remove(c.id)} />}
                </p>
                <div className="c-body">
                  {renderBody(c.body, data).map((n, i) => (
                    <Fragment key={i}>{n}</Fragment>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {me ? (
        <form
          className="c-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Avatar name={me.name} src={me.avatarUrl} />
          <div className="c-main">
            <textarea
              ref={ta}
              className="input"
              rows={3}
              placeholder="leave a comment… (:emoji: works)"
              aria-label="comment"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <div className="c-actions">
              <span className={`c-hint${over ? ' over' : ''}`}>
                {near ? `${text.length}/${maxLength}` : `commenting as ${me.name} · ⌘↵ to post`}
              </span>
              <button type="submit" className="btn" disabled={busy || over || !text.trim()}>
                {busy ? 'posting…' : 'post'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="c-login">
          <button type="button" className="btn" onClick={requireLogin}>
            log in to comment
          </button>
        </div>
      )}
    </>
  );
}
