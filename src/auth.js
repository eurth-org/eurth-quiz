// Sign-in with the forum account (DiscourseConnect provider) and a signed session cookie.
// One secret does both jobs; the "session" and "login" labels keep the signatures apart.

const enc = new TextEncoder();
const SESSION = '__Host-quiz';
const LOGIN = '__Host-quiz-login';
const DAY = 86400;

const hmacKey = (secret) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => (/^([0-9a-f]{2})+$/i.test(hex || '') ? Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16)) : new Uint8Array());
const b64 = (s) => btoa(String.fromCharCode(...enc.encode(s)));
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

const sign = async (secret, text) => toHex(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(text)));
const verify = async (secret, text, sig) => crypto.subtle.verify('HMAC', await hmacKey(secret), fromHex(sig), enc.encode(text));

async function seal(secret, label, data) {
  const body = b64(JSON.stringify(data));
  return `${body}.${await sign(secret, `${label}:${body}`)}`;
}
async function open(secret, label, value) {
  const [body, sig] = String(value || '').split('.');
  if (!body || !sig || !(await verify(secret, `${label}:${body}`, sig))) return null;
  try {
    const data = JSON.parse(unb64(body));
    return data.exp > Date.now() / 1000 ? data : null;
  } catch { return null; }
}

const cookies = (request) => Object.fromEntries((request.headers.get('cookie') || '').split(/;\s*/).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const cookie = (name, value, age) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

export const session = (request, env) => open(env.DISCOURSE_CONNECT_SECRET, 'session', cookies(request)[SESSION]);
export const isFreshStaff = (me) => !!me?.staff && Date.now() / 1000 - me.iat < DAY;

// Only pages on the forum or on the quiz site itself may be the way back.
export function safeReturn(value, url, env) {
  try {
    const u = new URL(value, url.origin);
    if (u.origin === new URL(env.FORUM_URL).origin || u.origin === url.origin) return u.href;
  } catch { /* not an address */ }
  return env.FORUM_URL;
}

export async function login(url, env) {
  const nonce = crypto.randomUUID();
  const back = safeReturn(url.searchParams.get('return') || '', url, env);
  const payload = b64(new URLSearchParams({ nonce, return_sso_url: `${url.origin}/callback` }).toString());
  const to = new URL('/session/sso_provider', env.FORUM_URL);
  to.searchParams.set('sso', payload);
  to.searchParams.set('sig', await sign(env.DISCOURSE_CONNECT_SECRET, payload));
  const ticket = await seal(env.DISCOURSE_CONNECT_SECRET, 'login', { nonce, back, exp: Date.now() / 1000 + 1800 });
  return new Response(null, { status: 302, headers: { location: to.href, 'set-cookie': cookie(LOGIN, ticket, 1800), 'cache-control': 'no-store' } });
}

export async function callback(request, url, env) {
  const secret = env.DISCOURSE_CONNECT_SECRET;
  const sso = url.searchParams.get('sso') || '';
  const ticket = await open(secret, 'login', cookies(request)[LOGIN]);
  if (!ticket || !(await verify(secret, sso, url.searchParams.get('sig')))) return null;
  const user = new URLSearchParams(unb64(sso));
  const id = Number(user.get('external_id'));
  if (user.get('nonce') !== ticket.nonce || !Number.isInteger(id) || id <= 0) return null;
  const now = Math.floor(Date.now() / 1000);
  // A member who changed their username keeps their scores under the new name.
  await env.DB.prepare('UPDATE attempts SET username = ?1 WHERE user_id = ?2 AND username != ?1').bind(user.get('username'), id).run();
  const value = await seal(secret, 'session', {
    id, username: user.get('username'), staff: user.get('admin') === 'true' || user.get('moderator') === 'true', iat: now, exp: now + 30 * DAY,
  });
  const headers = new Headers({ location: ticket.back, 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie(SESSION, value, 30 * DAY));
  headers.append('set-cookie', cookie(LOGIN, '', 0));
  return new Response(null, { status: 302, headers });
}
