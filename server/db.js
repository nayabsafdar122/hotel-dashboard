// Database layer: schema + first-run seed. Uses Node's built-in SQLite (Node 22.5+).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'hotel.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  full_name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin','manager')),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  ip TEXT,
  user_agent TEXT,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS room_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  rate REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT UNIQUE NOT NULL,
  type_id INTEGER NOT NULL REFERENCES room_types(id),
  floor INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'available'
);
CREATE TABLE IF NOT EXISTS guests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  cnic TEXT,
  email TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  guest_id INTEGER NOT NULL REFERENCES guests(id),
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  room_rent REAL NOT NULL DEFAULT 0,
  service_charge REAL NOT NULL DEFAULT 0,
  restaurant_bill REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  tax REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','checked_in','checked_out','cancelled')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  barcode TEXT,
  category TEXT NOT NULL,
  price REAL NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER REFERENCES bookings(id),
  items TEXT NOT NULL,
  total REAL NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  category TEXT NOT NULL,
  amount REAL NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  note TEXT,
  booking_id INTEGER REFERENCES bookings(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  purchase_date TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(created_at);
`);

// ---------- seed (runs once, on an empty database) ----------
function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
function fmtDate(d) { return d.toISOString().slice(0, 10); }
function fmtDateTime(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function seed() {
  const has = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (has) return null;

  const creds = {
    admin: process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url'),
    manager: process.env.MANAGER_PASSWORD || crypto.randomBytes(9).toString('base64url'),
  };
  const forceChange = !(process.env.ADMIN_PASSWORD && process.env.MANAGER_PASSWORD) ? 1 : 0;
  const insUser = db.prepare('INSERT INTO users (username, full_name, email, role, password_hash, must_change_password) VALUES (?,?,?,?,?,?)');
  insUser.run('admin', 'Administrator', 'admin@hotel.local', 'admin', bcrypt.hashSync(creds.admin, 12), forceChange);
  insUser.run('manager', 'Manager', 'manager@hotel.local', 'manager', bcrypt.hashSync(creds.manager, 12), forceChange);

  db.exec('BEGIN');
  const types = [['Standard', 5000], ['Deluxe', 7000], ['Executive', 9500], ['Suite', 15000]];
  const insType = db.prepare('INSERT INTO room_types (name, rate) VALUES (?,?)');
  types.forEach((t) => insType.run(...t));
  const typeIds = db.prepare('SELECT id, rate FROM room_types ORDER BY id').all();

  const insRoom = db.prepare('INSERT INTO rooms (number, type_id, floor, status) VALUES (?,?,?,?)');
  const roomNums = ['301', '302', '303', '304', '305', '306', '307', '308', '309', '310', '311', '312', '313', '314', '401', '402', '403', '404'];
  roomNums.forEach((n, i) => insRoom.run(n, typeIds[i % 4 === 3 ? 3 : i % 3].id, Number(n[0]), 'available'));
  const rooms = db.prepare('SELECT r.id, r.number, t.rate FROM rooms r JOIN room_types t ON t.id = r.type_id').all();

  // Fictional sample guests (no real people)
  const first = ['Ahmed', 'Bilal', 'Sara', 'Ayesha', 'Usman', 'Hamza', 'Fatima', 'Zainab', 'Omar', 'Hira', 'Imran', 'Nadia', 'Kashif', 'Mariam', 'Faisal', 'Sana', 'Tariq', 'Rabia', 'Danish', 'Iqra', 'Junaid', 'Mehwish', 'Salman', 'Amna'];
  const last = ['Khan', 'Malik', 'Qureshi', 'Siddiqui', 'Butt', 'Chaudhry', 'Raza', 'Sheikh', 'Iqbal', 'Hussain', 'Mirza', 'Farooq', 'Javed', 'Aslam', 'Nawaz'];
  const cities = ['Islamabad', 'Lahore', 'Karachi', 'Multan', 'Peshawar', 'Faisalabad', 'Rawalpindi', 'Quetta', 'Sialkot', 'Hyderabad'];
  const insGuest = db.prepare('INSERT INTO guests (name, phone, cnic, email, address, created_at) VALUES (?,?,?,?,?,?)');
  const guestIds = [];
  for (let i = 0; i < 90; i++) {
    const n = `${rand(first)} ${rand(last)}`;
    const phone = `03${randInt(0, 4)}${randInt(0, 9)}${String(randInt(1000000, 9999999))}`;
    const cnic = `${randInt(10000, 99999)}-${randInt(1000000, 9999999)}-${randInt(1, 9)}`;
    const email = Math.random() < 0.5 ? `${n.toLowerCase().replace(' ', '.')}${randInt(1, 99)}@example.com` : null;
    const r = insGuest.run(n, phone, cnic, email, rand(cities), fmtDateTime(new Date(Date.now() - randInt(0, 200) * 864e5)));
    guestIds.push(Number(r.lastInsertRowid));
  }

  const insBooking = db.prepare(`INSERT INTO bookings (code, guest_id, room_id, check_in, check_out, room_rent, service_charge, restaurant_bill, discount, tax, paid, status, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insTx = db.prepare('INSERT INTO transactions (kind, category, amount, method, note, booking_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)');
  const today = new Date(); today.setHours(12, 0, 0, 0);
  let seq = 3000;
  // Past bookings across 150 days
  for (let d = 150; d >= 1; d--) {
    const count = randInt(1, 4);
    for (let k = 0; k < count; k++) {
      const ci = new Date(today.getTime() - d * 864e5);
      const nights = randInt(1, 4);
      const co = new Date(ci.getTime() + nights * 864e5);
      if (co > today) continue;
      const room = rand(rooms);
      const rent = room.rate * nights;
      const svc = Math.random() < 0.2 ? randInt(5, 30) * 100 : 0;
      const rest = Math.random() < 0.55 ? randInt(2, 60) * 50 : 0;
      const disc = Math.random() < 0.15 ? Math.round(rent * 0.1) : 0;
      const total = rent + svc + rest - disc;
      const created = new Date(ci.getTime() - randInt(0, 3) * 864e5 + randInt(0, 10) * 36e5);
      const code = `${fmtDate(ci).replace(/-/g, '')}-${++seq}`;
      const r = insBooking.run(code, rand(guestIds), room.id, fmtDate(ci), fmtDate(co), rent, svc, rest, disc, 0, total, 'checked_out', 2, fmtDateTime(created), fmtDateTime(co));
      insTx.run('in', 'Room Revenue', rent + svc - disc, rand(['cash', 'cash', 'card', 'cheque']), `Booking ${code}`, Number(r.lastInsertRowid), 2, fmtDateTime(co));
      if (rest) insTx.run('in', 'Restaurant', rest, 'cash', `Restaurant bill ${code}`, Number(r.lastInsertRowid), 2, fmtDateTime(co));
    }
    // Daily / periodic expenses
    if (d % 7 === 0) insTx.run('out', 'Salaries', randInt(80, 120) * 1000, 'cheque', 'Weekly payroll', null, 1, fmtDateTime(new Date(today.getTime() - d * 864e5)));
    if (d % 3 === 0) insTx.run('out', 'Kitchen Supplies', randInt(8, 30) * 500, 'cash', 'Groceries & supplies', null, 2, fmtDateTime(new Date(today.getTime() - d * 864e5)));
    if (d % 30 === 0) insTx.run('out', 'Utilities', randInt(60, 110) * 1000, 'cheque', 'Electricity, gas & water', null, 1, fmtDateTime(new Date(today.getTime() - d * 864e5)));
    if (d % 10 === 0) insTx.run('out', 'Maintenance', randInt(5, 40) * 500, 'cash', 'Repairs', null, 2, fmtDateTime(new Date(today.getTime() - d * 864e5)));
  }

  // Current in-house guests and upcoming reservations
  const shuffled = rooms.slice().sort(() => Math.random() - 0.5);
  const updRoom = db.prepare('UPDATE rooms SET status = ? WHERE id = ?');
  shuffled.slice(0, 7).forEach((room) => {
    const ci = new Date(today.getTime() - randInt(0, 2) * 864e5);
    const nights = randInt(1, 4);
    const co = new Date(ci.getTime() + nights * 864e5 + 864e5);
    const rent = room.rate * nights;
    const rest = randInt(0, 20) * 50;
    const paid = Math.random() < 0.5 ? rent : Math.round(rent / 2);
    const code = `${fmtDate(ci).replace(/-/g, '')}-${++seq}`;
    insBooking.run(code, rand(guestIds), room.id, fmtDate(ci), fmtDate(co), rent, 0, rest, 0, 0, paid, 'checked_in', 2, fmtDateTime(ci), fmtDateTime(ci));
    updRoom.run('occupied', room.id);
  });
  shuffled.slice(7, 11).forEach((room) => {
    const ci = new Date(today.getTime() + randInt(1, 6) * 864e5);
    const nights = randInt(1, 3);
    const co = new Date(ci.getTime() + nights * 864e5);
    const code = `${fmtDate(ci).replace(/-/g, '')}-${++seq}`;
    insBooking.run(code, rand(guestIds), room.id, fmtDate(ci), fmtDate(co), room.rate * nights, 0, 0, 0, 0, 0, 'reserved', 2, fmtDateTime(today), fmtDateTime(today));
  });
  updRoom.run('dirty', shuffled[11].id);
  updRoom.run('dirty', shuffled[12].id);
  updRoom.run('unprepared', shuffled[13].id);
  updRoom.run('reserved', shuffled[14].id);
  updRoom.run('closing', shuffled[15].id);

  const insMenu = db.prepare('INSERT INTO menu_items (name, barcode, category, price) VALUES (?,?,?,?)');
  [
    ['Mineral Water 1.5L', 'BV-01', 'Beverages', 120], ['Green Tea', 'BV-02', 'Beverages', 150], ['Doodh Patti Chai', 'BV-03', 'Beverages', 180],
    ['Black Coffee', 'BV-04', 'Beverages', 350], ['Fresh Lime Soda', 'BV-05', 'Beverages', 300], ['Cappuccino', 'BV-06', 'Beverages', 550],
    ['Omelette with Toast', 'BF-01', 'Breakfast', 650], ['Halwa Puri Platter', 'BF-02', 'Breakfast', 900], ['Paratha & Chanay', 'BF-03', 'Breakfast', 700],
    ['Chicken Karahi (Half)', 'MN-01', 'Main Course', 1800], ['Mutton Biryani', 'MN-02', 'Main Course', 1500], ['Daal Makhni', 'MN-03', 'Main Course', 900],
    ['Chicken Handi', 'MN-04', 'Main Course', 1700], ['Grilled Fish', 'MN-05', 'Main Course', 2200], ['Club Sandwich', 'SN-01', 'Snacks', 850],
    ['Fries', 'SN-02', 'Snacks', 400], ['Samosa (2 pcs)', 'SN-03', 'Snacks', 250], ['Gulab Jamun', 'DS-01', 'Desserts', 400], ['Kheer', 'DS-02', 'Desserts', 450],
    ['Garlic Naan', 'BR-01', 'Breads', 150], ['Roghni Naan', 'BR-02', 'Breads', 120],
  ].forEach((m) => insMenu.run(...m));

  const insOrder = db.prepare('INSERT INTO orders (booking_id, items, total, created_by, created_at) VALUES (?,?,?,?,?)');
  const menu = db.prepare('SELECT id, name, price FROM menu_items').all();
  for (let i = 0; i < 40; i++) {
    const items = [];
    for (let j = 0; j < randInt(1, 4); j++) { const m = rand(menu); items.push({ id: m.id, name: m.name, price: m.price, qty: randInt(1, 3) }); }
    const total = items.reduce((s, it) => s + it.price * it.qty, 0);
    insOrder.run(null, JSON.stringify(items), total, 2, fmtDateTime(new Date(Date.now() - randInt(0, 30) * 864e5 - randInt(0, 12) * 36e5)));
  }

  const insAsset = db.prepare('INSERT INTO assets (name, type, quantity, unit_cost, purchase_date) VALUES (?,?,?,?,?)');
  [['Washroom Kit', 'Room Supplies', 120, 350, '2026-06-10'], ['Bed Sheets (King)', 'Linen', 60, 2200, '2026-03-02'], ['Towels', 'Linen', 140, 650, '2026-03-02'],
    ['Split AC 1.5 Ton', 'Equipment', 18, 145000, '2025-05-15'], ['LED TV 43"', 'Equipment', 18, 82000, '2025-05-15'], ['Electric Kettle', 'Equipment', 20, 4500, '2026-01-20'],
    ['Vacuum Cleaner', 'Housekeeping', 3, 38000, '2025-11-11']].forEach((a) => insAsset.run(...a));

  db.exec('COMMIT');
  return { creds, forceChange };
}

module.exports = { db, seed, fmtDateTime };
