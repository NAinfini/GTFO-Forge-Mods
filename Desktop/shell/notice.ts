/** The text a feed's optional `NOTICE.json` puts in front of the user before the download, written by the owner. */
export type UpdateNotice = { message: string; detail?: string };

const ALLOWED_NEXT_PREFIX = 'https://github.com/NAinfini/';

/** The body of a feed's `NOTICE.json`; kept apart from updater.ts so it loads without electron. */
export function parseNotice(text: string): UpdateNotice & { next?: string } {
  const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown>;
  if (typeof raw.message !== 'string' || !raw.message.trim()) throw new Error('NOTICE.json: no message');
  if (raw.detail !== undefined && typeof raw.detail !== 'string') throw new Error('NOTICE.json: detail is not text');
  if (raw.next !== undefined) {
    if (typeof raw.next !== 'string') throw new Error('NOTICE.json: next is not text');
    let parsed: URL;
    try {
      parsed = new URL(raw.next);
    } catch {
      throw new Error('NOTICE.json: next is not a valid URL');
    }
    const clean = parsed.href;
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !clean.startsWith(ALLOWED_NEXT_PREFIX) || parsed.pathname.includes('..') || parsed.search || parsed.hash) {
      throw new Error('NOTICE.json: next must point to https://github.com/NAinfini/');
    }
  }
  return { message: raw.message, detail: raw.detail as string | undefined, next: raw.next as string | undefined };
}
