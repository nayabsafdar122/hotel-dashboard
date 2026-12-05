// Authentication, sessions and role-based permissions. Everything here runs on the server,
// so hiding a button in the browser is never the only thing protecting data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

// ---- Role permission matrix (single source of truth) ----
const PERMISSIONS = {
  admin: [
    'dashboard.view', 'dashboard.finance',
    'frontdesk.view', 'frontdesk.edit',
    'bookings.view', 'bookings.create', 'bookings.edit', 'bookings.checkout', 'bookings.delete',
    'guests.view', 'guests.create', 'guests.sensitive', 'guests.export',
    'restaurant.view', 'restaurant.order', 'restaurant.menu', 'restaurant.delete',
    'assets.view', 'assets.edit', 'assets.delete',
    'rooms.rates',
    'finance.view', 'finance.edit',
    'reports.view',
    'users.manage',
    'audit.view',
  ],
  manager: [
    'dashboard.view',
    'frontdesk.view', 'frontdesk.edit',
    'bookings.view', 'bookings.create', 'bookings.edit', 'bookings.checkout',
    'guests.view', 'guests.create',
    'restaurant.view', 'restaurant.order', 'restaurant.menu',
    'assets.view', 'assets.edit',
  ],
};

const SESSION_HOURS = Number(process.env.SESSION_HOURS || 10);
const IDLE_MINUTES = Number(process.env.IDLE_MINUTES || 30);
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const COOKIE = 'hm_session';

function loadSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32) return process.env.JWT_SECRET;
  const p = path.join(__dirname, '..', 'data', '.jwt-secret');
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim();
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(p, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();

function audit(req, action, entity, entityId, details) {
  const u = req.user || {};
  db.prepare('INSERT INTO audit_log (user_id, username, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?,?)')
    .run(u.id ?? null, u.username ?? (details && details.username) ?? null, action, entity ?? null, entityId != null ? String(entityId) : null,
      details ? JSON.stringify(details).slice(0, 1000) : null, req.ip);
}

function cookieOpts() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1',
    maxAge: SESSION_HOURS * 3600 * 1000,
    path: '/',
  };
}

// Constant-ish time: always run bcrypt even for unknown users.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

async function login(req, res) {
  const username = String(req.body?.username || '').trim().slice(0, 64);
  const password = String(req.body?.password || '').slice(0, 200);
  const generic = { error: 'Invalid username or password.' };
  if (!username || !password) return res.status(400).json(generic);

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  const now = Date.now();
  if (user && user.locked_until && user.locked_until > now) {
    const mins = Math.ceil((user.locked_until - now) / 60000);
    audit(req, 'login.blocked', 'user', user.id, { username });
    return res.status(423).json({ error: `Account locked after too many failed attempts. Try again in ${mins} min.` });
  }
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok || !user.active) {
    if (user) {
      const fails = user.failed_attempts + 1;
      const lock = fails >= MAX_FAILED ? now + LOCK_MINUTES * 60000 : null;
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(lock ? 0 : fails, lock, user.id);
    }
    audit(req, 'login.failed', 'user', user?.id, { username });
    if (user && ok && !user.active) return res.status(403).json({ error: 'This account has been disabled. Contact the administrator.' });
    return res.status(401).json(generic);
  }

  db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login = datetime('now','localtime') WHERE id = ?").run(user.id);
  const sid = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (id, user_id, created_at, last_seen, ip, user_agent) VALUES (?,?,?,?,?,?)')
    .run(sid, user.id, now, now, req.ip, String(req.get('user-agent') || '').slice(0, 200));
  const token = jwt.sign({ sid, uid: user.id }, SECRET, { expiresIn: `${SESSION_HOURS}h`, algorithm: 'HS256' });
  res.cookie(COOKIE, token, cookieOpts());
  req.user = user;
  audit(req, 'login.success', 'user', user.id);
  res.json({ user: publicUser(user) });
}

function publicUser(u) {
  return {
    id: u.id, username: u.username, full_name: u.full_name, email: u.email, role: u.role,
    must_change_password: !!u.must_change_password, permissions: PERMISSIONS[u.role] || [],
    idle_minutes: IDLE_MINUTES,
  };
}

// Verifies the cookie, session (not revoked, not idle), and that the user is still active.
function authenticate(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: 'Not signed in.' });
  let payload;
  try { payload = jwt.verify(token, SECRET, { algorithms: ['HS256'] }); } catch { return deny(res); }
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(payload.sid);
  const now = Date.now();
  if (!s || s.revoked || s.user_id !== payload.uid) return deny(res);
  if (now - s.last_seen > IDLE_MINUTES * 60000) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(s.id);
    return deny(res, 'Session expired due to inactivity.');
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
  if (!user || !user.active) return deny(res);
  db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').run(now, s.id);
  req.user = user;
  req.sessionId = s.id;
  req.can = (perm) => (PERMISSIONS[user.role] || []).includes(perm);
  // Until the initial password is changed, only allow the endpoints needed to change it.
  if (user.must_change_password && !['/auth/me', '/auth/change-password', '/auth/logout'].includes(req.path)) {
    return res.status(403).json({ error: 'Please set a new password first.', code: 'MUST_CHANGE_PASSWORD' });
  }
  next();
}

function deny(res, msg = 'Session ended. Please sign in again.') {
  res.clearCookie(COOKIE, { ...cookieOpts(), maxAge: undefined });
  return res.status(401).json({ error: msg });
}

function requirePerm(...perms) {
  return (req, res, next) => {
    if (perms.every((p) => req.can(p))) return next();
    audit(req, 'access.denied', 'route', null, { path: req.originalUrl, method: req.method, needs: perms });
    res.status(403).json({ error: 'You do not have permission to do this.' });
  };
}

function logout(req, res) {
  const token = req.cookies?.[COOKIE];
  try {
    const p = jwt.verify(token, SECRET, { algorithms: ['HS256'] });
    db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(p.sid);
  } catch { /* already invalid */ }
  audit(req, 'logout', 'user', req.user?.id);
  res.clearCookie(COOKIE, { ...cookieOpts(), maxAge: undefined });
  res.json({ ok: true });
}

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Password must be at least 10 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers.';
  return null;
}

async function changePassword(req, res) {
  const { current, next: newPw } = req.body || {};
  const ok = await bcrypt.compare(String(current || ''), req.user.password_hash);
  if (!ok) return res.status(400).json({ error: 'Current password is incorrect.' });
  const err = validatePassword(newPw);
  if (err) return res.status(400).json({ error: err });
  if (newPw === current) return res.status(400).json({ error: 'New password must be different.' });
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(await bcrypt.hash(newPw, 12), req.user.id);
  // Sign out every other session of this user.
  db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ? AND id != ?').run(req.user.id, req.sessionId);
  audit(req, 'password.changed', 'user', req.user.id);
  res.json({ ok: true });
}

module.exports = { PERMISSIONS, login, logout, authenticate, requirePerm, publicUser, changePassword, validatePassword, audit };
