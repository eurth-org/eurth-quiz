// Big Fat Quiz of Eurth (quiz.eurth.org): the server behind the quiz in the forum topic.
//
// GET  /api/quiz                the live quiz without its answers, and your saved result
// POST /api/submit              checks your answers; the first attempt per edition is saved
// GET  /api/leaderboard?edition the top 20 and your own place
// GET  /login, /callback        sign-in with your eurth.org account
// GET  /staff                   where staff write and publish a quiz (GET/POST /api/staff)

import STAFF from './staff.html';
import { parseQuiz, publicQuiz, grade } from './parse.js';
import { session, isFreshStaff, login, callback } from './auth.js';

const MAX_BODY = 200_000;
const now = () => new Date().toISOString();

function respond(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
const html = (body, status = 200) => new Response(body, { status, headers: {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
} });

async function readBody(request) {
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch { return null; }
}

const edition = (env, status) => env.DB.prepare('SELECT * FROM editions WHERE status = ?1').bind(status).first();
const myScore = (env, id, user) => env.DB.prepare('SELECT * FROM scores WHERE edition_id = ?1 AND user_id = ?2').bind(id, user).first();

async function getQuiz(env, me) {
  const live = await edition(env, 'live');
  const who = me ? { username: me.username, staff: me.staff } : null;
  if (!live) return respond({ me: who, edition: null });
  const quiz = JSON.parse(live.quiz);
  const [mine, players] = await Promise.all([
    me ? myScore(env, live.id, me.id) : null,
    env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE edition_id = ?1').bind(live.id).first(),
  ]);
  const open = publicQuiz(quiz);
  return respond({
    me: who,
    edition: { id: live.id, title: open.title, intro: open.intro, count: open.questions.length, players: players.n, published_at: live.published_at },
    questions: me ? open.questions : null,
    result: mine ? grade(quiz, JSON.parse(mine.answers)) : null,
  });
}

async function submit(request, env, me) {
  if (!me) return respond({ error: 'Sign in first.' }, 401);
  const body = await readBody(request);
  const live = await edition(env, 'live');
  if (!live || body?.edition !== live.id) return respond({ error: 'A new quiz is live. Load the page again.', reload: true }, 409);
  const result = grade(JSON.parse(live.quiz), body.answers);
  if (!result) return respond({ error: 'Answer every question first.' }, 400);
  // The table allows one row per member per edition, so only the first attempt counts,
  // also when two attempts arrive at the same moment.
  const saved = await env.DB.prepare(`INSERT INTO scores (edition_id, user_id, username, answers, score, total, finished_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (edition_id, user_id) DO NOTHING`)
    .bind(live.id, me.id, me.username, JSON.stringify(body.answers), result.score, result.total, now()).run();
  return respond({ ...result, ranked: saved.meta.changes === 1 });
}

async function leaderboard(url, env, me) {
  const { results: editions } = await env.DB.prepare("SELECT id, title, status, published_at FROM editions WHERE status != 'draft' ORDER BY id DESC").all();
  const id = Number(url.searchParams.get('edition')) || editions[0]?.id;
  if (!editions.some((e) => e.id === id)) return respond({ editions, edition: null, rows: [], you: null });
  const ranked = `SELECT user_id, username, score, total, finished_at, ROW_NUMBER() OVER (ORDER BY score DESC, finished_at) AS place FROM scores WHERE edition_id = ?1`;
  const [top, you] = await Promise.all([
    env.DB.prepare(`${ranked} ORDER BY place LIMIT 20`).bind(id).all(),
    me ? env.DB.prepare(`SELECT * FROM (${ranked}) WHERE user_id = ?2`).bind(id, me.id).first() : null,
  ]);
  const row = ({ place, username, score, total, finished_at }) => ({ place, username, score, total, finished_at });
  return respond({ editions, edition: id, rows: top.results.map(row), you: you ? row(you) : null });
}

async function staffState(env) {
  const [live, draft] = await Promise.all([edition(env, 'live'), edition(env, 'draft')]);
  const show = (e) => e && { id: e.id, title: e.title, source: e.source, updated_by: e.updated_by, updated_at: e.updated_at, published_at: e.published_at };
  const n = live ? (await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE edition_id = ?1').bind(live.id).first()).n : 0;
  return { live: show(live), draft: show(draft), players: n };
}

async function staffSave(request, env, me) {
  const body = await readBody(request);
  if (!body || !['check', 'draft', 'publish', 'correct'].includes(body.action)) return respond({ error: 'Unknown action.' }, 400);
  const { quiz, errors } = parseQuiz(body.source);
  if (body.action === 'check') return respond({ quiz, errors });
  const source = String(body.source || '');
  const json = JSON.stringify(quiz);
  const t = now();

  if (body.action === 'draft') { // a draft may still have mistakes
    await env.DB.prepare(`INSERT INTO editions (status, title, source, quiz, updated_by, updated_at) VALUES ('draft', ?1, ?2, ?3, ?4, ?5)
      ON CONFLICT (status) WHERE status = 'draft' DO UPDATE SET title = excluded.title, source = excluded.source, quiz = excluded.quiz, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(quiz.title || 'Draft', source, json, me.username, t).run();
    return respond({ ok: true, errors, ...(await staffState(env)) });
  }
  if (errors.length) return respond({ error: 'Correct the mistakes first.', errors }, 400);

  const live = await edition(env, 'live');
  if ((live?.id ?? null) !== (body.live ?? null)) return respond({ error: 'Another staff member changed the live quiz. Load the page again.' }, 409);

  if (body.action === 'publish') { // a new edition: everybody can play for a score again
    await env.DB.batch([
      env.DB.prepare("UPDATE editions SET status = 'past' WHERE status = 'live'"),
      env.DB.prepare("DELETE FROM editions WHERE status = 'draft'"),
      env.DB.prepare("INSERT INTO editions (status, title, source, quiz, updated_by, updated_at, published_at) VALUES ('live', ?1, ?2, ?3, ?4, ?5, ?5)").bind(quiz.title, source, json, me.username, t),
    ]);
    return respond({ ok: true, ...(await staffState(env)) });
  }

  // 'correct': repair the live quiz and mark the saved answers again.
  if (!live) return respond({ error: 'There is no live quiz.' }, 400);
  const old = JSON.parse(live.quiz);
  const same = old.questions.length === quiz.questions.length && old.questions.every((q, i) => q.options.length === quiz.questions[i].options.length);
  if (!same) return respond({ error: 'You added or removed a question or an answer. Publish it as a new edition.' }, 400);
  const { results } = await env.DB.prepare('SELECT user_id, answers FROM scores WHERE edition_id = ?1').bind(live.id).all();
  await env.DB.batch([
    env.DB.prepare('UPDATE editions SET title = ?1, source = ?2, quiz = ?3, updated_by = ?4, updated_at = ?5 WHERE id = ?6').bind(quiz.title, source, json, me.username, t, live.id),
    ...results.map((r) => env.DB.prepare('UPDATE scores SET score = ?1 WHERE edition_id = ?2 AND user_id = ?3').bind(grade(quiz, JSON.parse(r.answers)).score, live.id, r.user_id)),
  ]);
  return respond({ ok: true, ...(await staffState(env)) });
}

async function route(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (path === '/login' && method === 'GET') return login(url, env);
  if (path === '/callback' && method === 'GET') {
    return (await callback(request, url, env)) || html(`<!doctype html><meta charset="utf-8"><title>Sign-in failed</title><p>The sign-in did not work. <a href="${env.FORUM_URL}">Go back to the forum</a> and try again.</p>`, 400);
  }
  if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
  const me = await session(request, env);
  if (path === '/staff' && method === 'GET') {
    if (isFreshStaff(me)) return html(STAFF);
    if (me && !me.staff) return html('<!doctype html><meta charset="utf-8"><title>Staff only</title><p>Only Eurth staff can open this page.</p>', 403);
    return Response.redirect(`${url.origin}/login?return=/staff`, 302);
  }
  if (path === '/api/quiz' && method === 'GET') return getQuiz(env, me);
  if (path === '/api/submit' && method === 'POST') return submit(request, env, me);
  if (path === '/api/leaderboard' && method === 'GET') return leaderboard(url, env, me);
  if (path === '/api/staff') {
    if (!isFreshStaff(me)) return respond({ error: 'Staff only. Sign in again.' }, 403);
    if (method === 'GET') return respond(await staffState(env));
    if (method === 'POST') return staffSave(request, env, me);
  }
  if (path === '/') return Response.redirect(env.FORUM_URL, 302);
  return respond({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const forum = new URL(env.FORUM_URL).origin;
    const allowed = origin === forum || origin === url.origin;
    let response;
    if (request.method === 'OPTIONS') response = new Response(null, { status: allowed ? 204 : 403, headers: { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    else if (!['GET', 'HEAD'].includes(request.method) && !allowed) response = respond({ error: 'Not allowed' }, 403);
    else if (!env.DISCOURSE_CONNECT_SECRET) response = respond({ error: 'The quiz server has no secret yet.' }, 503);
    else {
      try { response = await route(request, env, url); } catch (e) {
        console.error(JSON.stringify({ path: url.pathname, error: String(e?.stack || e) }));
        response = respond({ error: 'The quiz server had a problem. Try again.' }, 500);
      }
    }
    if (origin !== forum) return response;
    response = new Response(response.body, response);
    response.headers.set('access-control-allow-origin', forum);
    response.headers.set('access-control-allow-credentials', 'true');
    response.headers.append('vary', 'Origin');
    return response;
  },
};
