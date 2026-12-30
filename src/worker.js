// Big Fat Quiz of Eurth (quiz.eurth.org): the server behind the quiz in the forum topic.
//
// GET  /api/quiz                the levels of the live quiz, and how far you are
// POST /api/start               starts your scored attempt at a level, and the clock
// POST /api/answer              saves the answers of one page and gives the next page, or the result
// GET  /api/review?level        your saved result, after you finish
// GET/POST /api/practice        play a finished level again, without a score
// GET  /api/leaderboard?edition&level   the top 20 and your own place; level=overall adds the levels up
// GET  /login, /callback        sign-in with your eurth.org account
// GET  /staff/                  where staff write and publish a quiz (GET/POST /api/staff), built from staff/
//
// Every 15 minutes, the server tries the badges again that are not awarded yet (src/badges.js).

import { parseQuiz, levelsOf, atLevel, pageAt, pagesOf, publicPage, isOption, grade } from './parse.js';
import { session, isFreshStaff, login, callback } from './auth.js';
import { award, badgeState } from './badges.js';

const MAX_BODY = 200_000;
const now = () => new Date().toISOString();

function respond(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
// A staff page (staff/, built with @eurth/style) with the security headers the build wrote. Two
// differences: the preview shows pictures from the forum, and no other site may frame the page.
async function page(env, url, path, status = 200) {
  const built = await env.ASSETS.fetch(new URL(path, url.origin));
  const policy = built.headers.get('content-security-policy');
  if (!built.ok || !policy) throw new Error(`The page ${path} is not built, or has no security headers.`);
  const response = new Response(built.body, { status, headers: built.headers });
  response.headers.set('content-security-policy', policy.replace(/img-src [^;]*/, "img-src 'self' data: https:").replace(/frame-ancestors [^;]*/, "frame-ancestors 'none'"));
  response.headers.set('cache-control', 'no-store');
  response.headers.delete('etag');
  return response;
}

async function readBody(request) {
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch { return null; }
}

const edition = (env, status) => env.DB.prepare('SELECT * FROM editions WHERE status = ?1').bind(status).first();
const attempt = (env, id, user, level) => env.DB.prepare('SELECT * FROM attempts WHERE edition_id = ?1 AND user_id = ?2 AND level = ?3').bind(id, user, level).first();
const chosen = (row) => JSON.parse(row.answers).map(([option]) => option);
const NEW_QUIZ = { error: 'A new quiz is live. Load the page again.', reload: true };

async function getQuiz(env, me) {
  const live = await edition(env, 'live');
  const who = me ? { username: me.username, staff: me.staff } : null;
  if (!live) return respond({ me: who, edition: null });
  const quiz = JSON.parse(live.quiz);
  const [counts, mine] = await env.DB.batch([
    env.DB.prepare('SELECT level, COUNT(*) AS n FROM attempts WHERE edition_id = ?1 AND ms IS NOT NULL GROUP BY level').bind(live.id),
    env.DB.prepare('SELECT level, position, score, ms FROM attempts WHERE edition_id = ?1 AND user_id = ?2').bind(live.id, me?.id ?? 0),
  ]);
  return respond({
    me: who,
    edition: { id: live.id, title: quiz.title, intro: quiz.intro },
    levels: levelsOf(quiz).map((name) => {
      const row = mine.results.find((r) => r.level === name);
      return {
        name,
        count: atLevel(quiz, name).length,
        pages: pagesOf(atLevel(quiz, name)).length,
        players: counts.results.find((r) => r.level === name)?.n ?? 0,
        state: !row ? 'new' : row.ms === null ? 'started' : 'done',
        position: row?.position ?? 0, score: row?.score ?? null, ms: row?.ms ?? null,
      };
    }),
  });
}

// Finds the live quiz and the questions of one level, or gives the answer to send back.
async function openLevel(env, me, editionId, level) {
  if (!me) return { stop: respond({ error: 'Sign in first.' }, 401) };
  const live = await edition(env, 'live');
  if (!live || (editionId !== undefined && editionId !== live.id)) return { stop: respond(NEW_QUIZ, 409) };
  const quiz = JSON.parse(live.quiz);
  const questions = atLevel(quiz, typeof level === 'string' ? level : null);
  if (!questions.length) return { stop: respond({ error: 'This level does not exist.' }, 400) };
  return { live, quiz, questions };
}

// Where the player is: the next page with the clock, or the final result.
function progress(row, quiz, questions) {
  if (row.ms !== null) return { done: true, ms: row.ms, ...grade(questions, chosen(row)) };
  const pages = pagesOf(questions);
  let number = 0;
  for (let at = 0; at <= row.position; at += pages[number++].length);
  return { done: false, position: row.position, number, pages: pages.length, elapsed: Date.now() - row.started_at, page: publicPage(quiz, pageAt(questions, row.position)) };
}

async function start(request, env, me) {
  const body = await readBody(request);
  const { stop, live, quiz, questions } = await openLevel(env, me, body?.edition ?? null, body?.level);
  if (stop) return stop;
  // One attempt per level: a second start, or a reload, continues the first one and its clock.
  await env.DB.prepare('INSERT INTO attempts (edition_id, user_id, level, username, started_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING')
    .bind(live.id, me.id, body.level, me.username, Date.now()).run();
  return respond(progress(await attempt(env, live.id, me.id, body.level), quiz, questions));
}

async function answer(request, env, ctx, me) {
  const body = await readBody(request);
  const { stop, live, quiz, questions } = await openLevel(env, me, body?.edition ?? null, body?.level);
  if (stop) return stop;
  const row = await attempt(env, live.id, me.id, body.level);
  if (!row) return respond({ error: 'Start the level first.' }, 400);
  // A page that arrives twice (a bad connection) changes nothing: go on from where the player is.
  if (row.ms !== null || body.position !== row.position) return respond(progress(row, quiz, questions));
  const page = pageAt(questions, row.position);
  const given = body.answers;
  if (!Array.isArray(given) || given.length !== page.length || !page.every((q, i) => isOption(q, given[i]))) return respond({ error: 'Answer every question on this page first.' }, 400);
  const ms = Date.now() - row.started_at;
  const answers = [...JSON.parse(row.answers), ...given.map((option) => [option, ms])];
  const last = answers.length === questions.length;
  const score = last ? grade(questions, answers.map(([option]) => option)).score : null;
  const saved = await env.DB.prepare('UPDATE attempts SET answers = ?1, position = ?8, ms = ?2, score = ?3 WHERE edition_id = ?4 AND user_id = ?5 AND level = ?6 AND position = ?7')
    .bind(JSON.stringify(answers), last ? ms : null, score, live.id, me.id, body.level, row.position, answers.length).run();
  // After the response, so a slow forum never delays the result.
  if (last && saved.meta.changes) ctx.waitUntil(award(env, me.id).catch((e) => console.error(JSON.stringify({ badges: me.id, error: String(e?.stack || e) }))));
  return respond(progress(await attempt(env, live.id, me.id, body.level), quiz, questions));
}

// The answers of a level are open to a player only after the scored attempt.
async function finished(env, me, editionId, level) {
  const found = await openLevel(env, me, editionId, level);
  if (found.stop) return found;
  const row = await attempt(env, found.live.id, me.id, level);
  if (!row || row.ms === null) return { stop: respond({ error: 'Finish this level first.' }, 403) };
  return { ...found, row };
}

async function review(url, env, me) {
  const { stop, row, quiz, questions } = await finished(env, me, undefined, url.searchParams.get('level') ?? '');
  return stop || respond(progress(row, quiz, questions));
}

async function practice(request, url, env, me) {
  if (request.method === 'GET') {
    const { stop, quiz, questions } = await finished(env, me, undefined, url.searchParams.get('level') ?? '');
    return stop || respond({ pages: pagesOf(questions).map((page) => publicPage(quiz, page)) });
  }
  const body = await readBody(request);
  const { stop, questions } = await finished(env, me, body?.edition ?? null, body?.level);
  if (stop) return stop;
  const result = grade(questions, body.answers);
  return result ? respond(result) : respond({ error: 'Answer every question first.' }, 400);
}

async function leaderboard(url, env, me) {
  const { results: all } = await env.DB.prepare("SELECT id, title, status, quiz FROM editions WHERE status != 'draft' ORDER BY id DESC").all();
  const editions = all.map(({ id, title, status }) => ({ id, title, status }));
  const current = all.find((e) => e.id === (Number(url.searchParams.get('edition')) || all[0]?.id));
  if (!current) return respond({ editions, edition: null, levels: [], level: null, rows: [], you: null });
  const quiz = JSON.parse(current.quiz);
  const levels = levelsOf(quiz);
  const wanted = url.searchParams.get('level');
  const level = levels.length === 1 ? levels[0] : levels.includes(wanted) ? wanted : 'overall';
  // Most right answers first. Same number? Then the shortest time.
  const ranked = level === 'overall'
    ? `SELECT user_id, username, SUM(score) AS score, SUM(ms) AS ms, COUNT(*) AS played, ROW_NUMBER() OVER (ORDER BY SUM(score) DESC, SUM(ms)) AS place
       FROM attempts WHERE edition_id = ?1 AND ms IS NOT NULL AND ?2 = 'overall' GROUP BY user_id`
    : `SELECT user_id, username, score, ms, 1 AS played, ROW_NUMBER() OVER (ORDER BY score DESC, ms) AS place
       FROM attempts WHERE edition_id = ?1 AND ms IS NOT NULL AND level = ?2`;
  const [top, you] = await env.DB.batch([
    env.DB.prepare(`${ranked} ORDER BY place LIMIT 20`).bind(current.id, level),
    env.DB.prepare(`SELECT * FROM (${ranked}) WHERE user_id = ?3`).bind(current.id, level, me?.id ?? 0),
  ]);
  const row = ({ place, username, score, ms, played }) => ({ place, username, score, ms, played });
  return respond({
    editions, edition: current.id, levels, level,
    total: level === 'overall' ? quiz.questions.length : atLevel(quiz, level).length,
    rows: top.results.map(row), you: you.results[0] ? row(you.results[0]) : null,
  });
}

async function staffState(env) {
  const [live, draft] = await Promise.all([edition(env, 'live'), edition(env, 'draft')]);
  const show = (e) => e && { id: e.id, title: e.title, source: e.source, updated_by: e.updated_by, updated_at: e.updated_at, published_at: e.published_at };
  const n = live ? (await env.DB.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM attempts WHERE edition_id = ?1').bind(live.id).first()).n : 0;
  return { live: show(live), draft: show(draft), players: n, badges: await badgeState(env, live?.id) };
}

async function staffSave(request, env, me) {
  const body = await readBody(request);
  if (!body || !['check', 'draft', 'publish', 'correct', 'reset'].includes(body.action)) return respond({ error: 'Unknown action.' }, 400);
  if (body.action === 'reset') { // a staff member removes their own test scores from the live quiz
    const mine = "WHERE user_id = ?1 AND edition_id = (SELECT id FROM editions WHERE status = 'live')";
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM attempts ${mine}`).bind(me.id),
      env.DB.prepare(`DELETE FROM awards ${mine} AND awarded_at IS NULL`).bind(me.id), // a badge that is given stays
    ]);
    return respond({ ok: true, ...(await staffState(env)) });
  }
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
  const same = old.questions.length === quiz.questions.length && old.questions.every((q, i) => q.level === quiz.questions[i].level && q.options.length === quiz.questions[i].options.length);
  if (!same) return respond({ error: 'You added, removed or moved a question or an answer. Publish it as a new edition.' }, 400);
  const { results } = await env.DB.prepare('SELECT * FROM attempts WHERE edition_id = ?1 AND ms IS NOT NULL').bind(live.id).all();
  await env.DB.batch([
    env.DB.prepare('UPDATE editions SET title = ?1, source = ?2, quiz = ?3, updated_by = ?4, updated_at = ?5 WHERE id = ?6').bind(quiz.title, source, json, me.username, t, live.id),
    ...results.map((r) => env.DB.prepare('UPDATE attempts SET score = ?1 WHERE edition_id = ?2 AND user_id = ?3 AND level = ?4').bind(grade(atLevel(quiz, r.level), chosen(r)).score, live.id, r.user_id, r.level)),
  ]);
  return respond({ ok: true, ...(await staffState(env)) });
}

async function route(request, env, ctx, url) {
  const path = url.pathname;
  const method = request.method;
  if (path === '/login' && method === 'GET') return login(url, env);
  if (path === '/callback' && method === 'GET') {
    return (await callback(request, url, env)) || page(env, url, '/staff/sign-in-failed/', 400);
  }
  const me = await session(request, env);
  if (path === '/staff' && method === 'GET') return Response.redirect(`${url.origin}/staff/`, 302);
  if (path === '/staff/' && method === 'GET') {
    if (isFreshStaff(me)) return page(env, url, '/staff/');
    if (me && !me.staff) return page(env, url, '/staff/refused/', 403);
    return Response.redirect(`${url.origin}/login?return=/staff/`, 302);
  }
  if (path === '/api/quiz' && method === 'GET') return getQuiz(env, me);
  if (path === '/api/start' && method === 'POST') return start(request, env, me);
  if (path === '/api/answer' && method === 'POST') return answer(request, env, ctx, me);
  if (path === '/api/review' && method === 'GET') return review(url, env, me);
  if (path === '/api/practice' && ['GET', 'POST'].includes(method)) return practice(request, url, env, me);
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
  async scheduled(_event, env) {
    await award(env);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const forum = new URL(env.FORUM_URL).origin;
    const allowed = origin === forum || origin === url.origin;
    let response;
    if (request.method === 'OPTIONS') response = new Response(null, { status: allowed ? 204 : 403, headers: { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    else if (!['GET', 'HEAD'].includes(request.method) && !allowed) response = respond({ error: 'Not allowed' }, 403);
    else if (!env.DISCOURSE_CONNECT_SECRET) response = respond({ error: 'The quiz server has no secret yet.' }, 503);
    else {
      try { response = await route(request, env, ctx, url); } catch (e) {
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
