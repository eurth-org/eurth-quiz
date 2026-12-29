// Badges on the forum. Discourse cannot see this database, so the quiz server awards them.
//
// BADGES in wrangler.jsonc says which badge belongs to which result: {"Easy": 101, "perfect": 104}
//   Easy, Normal, Medium, Hard   finished that level
//   perfect                      every answer right in a level
//   all                          finished every level of the quiz
// A name that is not in BADGES gives no badge. Without DISCOURSE_BADGE_KEY, nothing is awarded.
//
// What a member earned always comes from the saved attempts. So a badge that failed, that was made
// later, or that is earned by a correction of the quiz, is awarded at the next try.

import { levelsOf, atLevel } from './parse.js';

const MAX_PER_RUN = 30; // a Worker may make 50 requests per run on the free plan

// The results of one member that can give a badge. `attempts` are their finished levels.
export function earned(quiz, attempts) {
  const levels = levelsOf(quiz);
  const done = attempts.filter((a) => levels.includes(a.level));
  const names = done.map((a) => a.level).filter(Boolean);
  if (done.some((a) => a.score === atLevel(quiz, a.level).length)) names.push('perfect');
  if (levels.length && done.length === levels.length) names.push('all');
  return names;
}

export function badgeIds(env) {
  const ids = typeof env.BADGES === 'string' ? JSON.parse(env.BADGES) : env.BADGES;
  return Object.fromEntries(Object.entries(ids ?? {}).filter(([, id]) => Number.isInteger(id) && id > 0));
}

async function give(env, username, badge) {
  const response = await fetch(new URL('/user_badges.json', env.FORUM_URL), {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', 'api-key': env.DISCOURSE_BADGE_KEY, 'api-username': 'system' },
    body: JSON.stringify({ username, badge_id: badge }),
  });
  const text = await response.text();
  let given = null;
  try { given = JSON.parse(text)?.user_badge?.id; } catch { /* not JSON */ }
  // A badge that is switched off in Discourse gives no error, but also no user_badge.
  if (!response.ok || !given) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
}

// Awards what is earned in the live quiz and not awarded yet: to one member, or to everybody.
// It is safe to run twice: Discourse gives a badge once, unless it "can be granted multiple times".
export async function award(env, userId = null) {
  const ids = badgeIds(env);
  if (!env.DISCOURSE_BADGE_KEY || !Object.keys(ids).length) return;
  const live = await env.DB.prepare("SELECT id, quiz FROM editions WHERE status = 'live'").first();
  if (!live) return;
  const [attempts, awards] = await env.DB.batch([
    env.DB.prepare('SELECT user_id, username, level, score FROM attempts WHERE edition_id = ?1 AND ms IS NOT NULL AND (?2 IS NULL OR user_id = ?2)').bind(live.id, userId),
    env.DB.prepare('SELECT user_id, badge_id, tries, awarded_at FROM awards WHERE edition_id = ?1 AND (?2 IS NULL OR user_id = ?2)').bind(live.id, userId),
  ]);
  const quiz = JSON.parse(live.quiz);
  const known = new Map(awards.results.map((a) => [`${a.user_id}:${a.badge_id}`, a]));
  const waiting = [...Map.groupBy(attempts.results, (a) => a.user_id)].flatMap(([user, rows]) =>
    [...new Set(earned(quiz, rows).map((name) => ids[name]).filter(Boolean))]
      .map((badge) => ({ user, badge, username: rows[0].username, ...known.get(`${user}:${badge}`) })))
    .filter((w) => !w.awarded_at)
    .sort((a, b) => (a.tries ?? 0) - (b.tries ?? 0)); // one bad badge must not block the others

  for (const { user, badge, username } of waiting.slice(0, MAX_PER_RUN)) {
    let error = null;
    try { await give(env, username, badge); } catch (e) {
      error = String(e?.message || e);
      console.error(JSON.stringify({ badge, user, error }));
    }
    await env.DB.prepare(`INSERT INTO awards (edition_id, user_id, badge_id, tries, error, awarded_at) VALUES (?1, ?2, ?3, 1, ?4, ?5)
      ON CONFLICT DO UPDATE SET tries = tries + 1, error = excluded.error, awarded_at = excluded.awarded_at WHERE awarded_at IS NULL`)
      .bind(live.id, user, badge, error, error ? null : new Date().toISOString()).run();
  }
}

// For the staff page: how many badges are given, and what went wrong last.
export async function badgeState(env, editionId) {
  const on = !!env.DISCOURSE_BADGE_KEY && Object.keys(badgeIds(env)).length > 0;
  if (!on || !editionId) return { on, given: 0, failed: 0, error: null };
  const row = await env.DB.prepare('SELECT COUNT(awarded_at) AS given, COUNT(*) - COUNT(awarded_at) AS failed, MAX(error) AS error FROM awards WHERE edition_id = ?1').bind(editionId).first();
  return { on, ...row };
}
