// Local player accounts: sign up, log in, log out, nickname changes. Data stays on this device.
// Passwords are salted + hashed (SHA-256 via WebCrypto, with a non-crypto fallback for insecure contexts).

const ACCOUNTS_KEY = 'horizon.accounts.v2';
const SESSION_KEY = 'horizon.session.v2';
const NICK_RE = /^[A-Za-z0-9][A-Za-z0-9 _.\-]{1,15}$/;

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode / quota */ }
}

function fnv1a(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c + i, 2654435761) >>> 0;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function randomSalt() {
  try {
    const a = new Uint8Array(12);
    (globalThis.crypto || {}).getRandomValues?.(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

/** Salted password hash. SHA-256 when WebCrypto is available, stronger FNV mix otherwise. */
export async function hashPassword(password, salt) {
  const input = `${salt}:${password}`;
  try {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (subtle && typeof TextEncoder !== 'undefined') {
      const buf = await subtle.digest('SHA-256', new TextEncoder().encode(input));
      return 'sha256:' + Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch { /* fall through */ }
  return 'fnv:' + fnv1a(input) + fnv1a(input.split('').reverse().join(''));
}

function loadAccounts() {
  const list = readJSON(ACCOUNTS_KEY, []);
  return Array.isArray(list) ? list.filter((a) => a && a.id && a.nickname) : [];
}
function saveAccounts(list) { writeJSON(ACCOUNTS_KEY, list); }

/** Validate a nickname. Returns null when valid, otherwise a human-readable error. */
export function validateNickname(nickname) {
  const n = String(nickname || '').trim();
  if (!n) return 'Nickname is required.';
  if (n.length < 2) return 'Nickname must be at least 2 characters.';
  if (n.length > 16) return 'Nickname must be 16 characters or fewer.';
  if (!NICK_RE.test(n)) return 'Use letters, numbers, spaces, dot, dash or underscore (start with a letter or number).';
  return null;
}

function publicAccount(a) {
  if (!a) return null;
  return { id: a.id, nickname: a.nickname, createdAt: a.createdAt, lastLogin: a.lastLogin, hasPass: !!a.passHash };
}

export const account = {
  /** All registered accounts (public info only — hashes never leave this module). */
  list() { return loadAccounts().map(publicAccount); },
  hasAccounts() { return loadAccounts().length > 0; },

  /** Currently signed-in account, or null. */
  current() {
    const id = readJSON(SESSION_KEY, null);
    if (!id) return null;
    return publicAccount(loadAccounts().find((a) => a.id === id) || null);
  },

  isLoggedIn() { return !!this.current(); },

  /**
   * Register a new local account and sign in.
   * @returns {Promise<{ok:boolean, account?:object, error?:string}>}
   */
  async signUp({ nickname, password } = {}) {
    const nick = String(nickname || '').trim();
    const nickErr = validateNickname(nick);
    if (nickErr) return { ok: false, error: nickErr };
    if (typeof password !== 'string' || password.length < 4) return { ok: false, error: 'Password must be at least 4 characters.' };
    const accounts = loadAccounts();
    if (accounts.some((a) => a.nickname.toLowerCase() === nick.toLowerCase())) return { ok: false, error: 'That nickname is already registered — log in instead.' };
    const salt = randomSalt();
    const passHash = await hashPassword(password, salt);
    const acc = {
      id: 'acc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      nickname: nick,
      salt,
      passHash,
      createdAt: Date.now(),
      lastLogin: Date.now(),
    };
    accounts.push(acc);
    saveAccounts(accounts);
    writeJSON(SESSION_KEY, acc.id);
    return { ok: true, account: publicAccount(acc) };
  },

  /** Log in to an existing local account. @returns {Promise<{ok:boolean, account?:object, error?:string}>} */
  async logIn({ nickname, password } = {}) {
    const nick = String(nickname || '').trim();
    if (!nick) return { ok: false, error: 'Enter your nickname.' };
    if (!password) return { ok: false, error: 'Enter your password.' };
    const accounts = loadAccounts();
    const acc = accounts.find((a) => a.nickname.toLowerCase() === nick.toLowerCase());
    if (!acc) return { ok: false, error: 'No account with that nickname on this device.' };
    const hash = await hashPassword(password, acc.salt || '');
    if (hash !== acc.passHash) return { ok: false, error: 'Wrong password.' };
    acc.lastLogin = Date.now();
    saveAccounts(accounts);
    writeJSON(SESSION_KEY, acc.id);
    return { ok: true, account: publicAccount(acc) };
  },

  logOut() {
    try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    return true;
  },

  /** Change the signed-in account's nickname. @returns {{ok:boolean, account?:object, error?:string}} */
  setNickname(newNickname) {
    const cur = this.current();
    if (!cur) return { ok: false, error: 'Log in first to change your nickname.' };
    const nick = String(newNickname || '').trim();
    const err = validateNickname(nick);
    if (err) return { ok: false, error: err };
    const accounts = loadAccounts();
    if (accounts.some((a) => a.id !== cur.id && a.nickname.toLowerCase() === nick.toLowerCase())) return { ok: false, error: 'That nickname is already taken on this device.' };
    const acc = accounts.find((a) => a.id === cur.id);
    acc.nickname = nick;
    saveAccounts(accounts);
    return { ok: true, account: publicAccount(acc) };
  },

  /** Wipe accounts + session (used by a full reset). */
  _clearAll() {
    try { localStorage.removeItem(ACCOUNTS_KEY); localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  },
};

export { ACCOUNTS_KEY, SESSION_KEY };
