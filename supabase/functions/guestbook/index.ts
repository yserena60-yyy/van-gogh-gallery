import { detectAll } from 'npm:tinyld@1.3.4/light';
import { detectGuestbookLanguage } from '../_shared/guestbook-language.js';
import { canPublishReflection } from './moderation.ts';
import { translatePublicPage, type ReflectionTranslation } from './translation.ts';

const origins = new Set((Deno.env.get('GUESTBOOK_ORIGINS') ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY');
const moderationKey = Deno.env.get('OPENAI_API_KEY')?.trim();
const table = `${supabaseUrl}/rest/v1/guestbook_reflections`;
const pageSize = 20;

type PublicReflection = ReflectionTranslation & { created_at: string; nickname: string };

function parseCursor(cursor: string) {
  const [time, id, extra] = cursor.split('|');
  if (extra !== undefined
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(time)
    || !Number.isFinite(Date.parse(time))
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id ?? '')) return null;
  return { time, id };
}

async function readSubmission(request: Request) {
  const reader = request.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) return null;
  let body = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      body += value;
      if (body.length > 8192) {
        await reader.cancel();
        return null;
      }
    }
    return JSON.parse(body);
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? '';
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Vary': 'Origin' });
  function reply(status: number, payload: object) {
    return Response.json(payload, { status, headers });
  }

  if (!origins.has(origin)) return reply(403, { error: 'origin_not_allowed' });
  headers.set('Access-Control-Allow-Origin', origin);
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    return new Response(null, { status: 204, headers });
  }
  if (!supabaseUrl || !serviceKey) return reply(503, { error: 'guestbook_unavailable' });
  const dbHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

  try {
    if (request.method === 'GET') {
      const params = new URL(request.url).searchParams;
      const requestCursor = params.get('before');
      const query = new URLSearchParams({
        select: 'id,created_at,nickname,body,language,translated_body,translation_attempts,translation_attempted_at',
        approved: 'eq.true',
        order: 'created_at.desc,id.desc',
        limit: String(pageSize + 1),
      });
      if (requestCursor !== null) {
        const cursor = parseCursor(requestCursor);
        if (!cursor) return reply(400, { error: 'invalid_cursor' });
        const { time, id } = cursor;
        query.set('or', `(created_at.lt."${time}",and(created_at.eq."${time}",id.lt.${id}))`);
      }
      const response = await fetch(`${table}?${query}`, {
        headers: dbHeaders,
        signal: AbortSignal.timeout(4500),
      });
      if (!response.ok) return reply(502, { error: 'read_failed' });
      const rows: PublicReflection[] = await response.json();
      const page = rows.slice(0, pageSize);
      const last = page.at(-1);
      const translationsPending = params.get('translations') === '1'
        && await translatePublicPage(page, table, dbHeaders, moderationKey);
      return reply(200, {
        entries: page.map(({ id, nickname, body, language, translated_body }) => ({
          id, nickname, body, language, translation: translated_body,
        })),
        translationsPending,
        nextCursor: rows.length > pageSize && last ? `${last.created_at}|${last.id}` : null,
      });
    }
    if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
    if (!turnstileSecret) return reply(503, { error: 'submissions_not_configured' });
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      return reply(415, { error: 'unsupported_content_type' });
    }

    const submission = await readSubmission(request);
    const nickname = submission?.anonymous !== true && typeof submission?.nickname === 'string' ? submission.nickname.trim() : '';
    const body = typeof submission?.body === 'string' ? submission.body.trim() : '';
    const token = submission?.token;
    if (!body || body.length > 400 || nickname.length > 32
      || typeof token !== 'string' || !token || token.length > 2048) {
      return reply(400, { error: 'invalid_reflection' });
    }

    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: turnstileSecret, response: token }),
      signal: AbortSignal.timeout(4500),
    });
    if (!verification.ok) return reply(502, { error: 'verification_unavailable' });
    const result = await verification.json();
    if (!result.success || result.action !== 'guestbook' || result.hostname !== new URL(origin).hostname) {
      return reply(403, { error: 'verification_failed' });
    }

    const approved = await canPublishReflection(nickname, body, moderationKey);
    const saved = await fetch(`${table}?select=id`, {
      method: 'POST',
      headers: { ...dbHeaders, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ nickname, body, language: detectGuestbookLanguage(body, detectAll), approved }),
      signal: AbortSignal.timeout(4500),
    });
    if (!saved.ok) return reply(502, { error: 'write_failed' });
    const rows = await saved.json().catch(() => []);
    return reply(201, { id: rows?.[0]?.id, status: approved ? 'published' : 'pending' });
  } catch {
    return reply(502, { error: 'guestbook_unavailable' });
  }
});
