
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const sessions = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(data));
}

function parseCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || '')
      .split(';')
      .map(v => v.trim().split(/=(.*)/s).slice(0, 2))
      .filter(v => v.length === 2)
  );
}

function getAdmin(req) {
  const token = parseCookies(req).asimko_session;
  const record = token && sessions.get(token);
  return !!record && record.expires > Date.now();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => {
      raw += c;
      if (raw.length > 100000) {
        reject(new Error('Request too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function clean(v, max = 500) {
  return String(v ?? '').trim().slice(0, max);
}

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS packages (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      price INTEGER NOT NULL DEFAULT 0,
      description TEXT DEFAULT '',
      active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id SERIAL PRIMARY KEY,
      customer_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      package_id INTEGER REFERENCES packages(id),
      travel_date DATE,
      passengers INTEGER DEFAULT 1,
      notes TEXT DEFAULT '',
      status TEXT DEFAULT 'new',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    ALTER TABLE packages ADD COLUMN IF NOT EXISTS name_ar TEXT;
    ALTER TABLE packages ADD COLUMN IF NOT EXISTS name_en TEXT;
    ALTER TABLE packages ADD COLUMN IF NOT EXISTS transport_ar TEXT;
    ALTER TABLE packages ADD COLUMN IF NOT EXISTS transport_en TEXT;
    ALTER TABLE packages ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
    ALTER TABLE packages ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT TRUE;

    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS full_name TEXT;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS city TEXT DEFAULT '';
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS service TEXT DEFAULT '';
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS travelers INTEGER DEFAULT 1;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS travel_date DATE;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '';
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new';
  `);

  await pool.query(`
    UPDATE packages
    SET name_ar = COALESCE(NULLIF(name_ar, ''), name),
        name_en = COALESCE(NULLIF(name_en, ''), name),
        transport_ar = COALESCE(NULLIF(transport_ar, ''), 'السكن والتذكرة والترحيل'),
        transport_en = COALESCE(NULLIF(transport_en, ''), 'Accommodation, ticket and transportation')
  `);

  await pool.query(`
    UPDATE bookings
    SET full_name = COALESCE(NULLIF(full_name, ''), customer_name),
        travelers = COALESCE(travelers, passengers, 1)
  `);

  const count = await pool.query('SELECT COUNT(*) AS n FROM packages');

  if (Number(count.rows[0].n) === 0) {
    await pool.query(`
      INSERT INTO packages
        (name, name_ar, name_en, price, description, transport_ar, transport_en)
      VALUES
        ('العمرة بدون خدمة', 'العمرة بدون خدمة', 'Umrah Without Service', 700,
         'السكن والتذكرة والترحيل', 'السكن والتذكرة والترحيل', 'Accommodation, ticket and transportation'),
        ('العمرة بالطيران', 'العمرة بالطيران', 'Umrah By Air', 3200,
         'السكن والتذكرة والترحيل', 'السكن والتذكرة والترحيل', 'Accommodation, ticket and transportation'),
        ('العمرة بحراً', 'العمرة بحراً', 'Umrah By Sea', 2600,
         'السكن والتذكرة والترحيل', 'السكن والتذكرة والترحيل', 'Accommodation, ticket and transportation')
    `);
  }

  console.log('Neon PostgreSQL database ready');
}

function serveFile(req, res) {
  let pathname = decodeURIComponent(
    new URL(req.url, 'http://localhost').pathname
  );

  if (pathname === '/') pathname = '/index.html';

  const file = path.resolve(PUBLIC, '.' + pathname);

  if (
    !file.startsWith(PUBLIC + path.sep) &&
    file !== path.join(PUBLIC, 'index.html')
  ) {
    return send(res, 403, { error: 'Forbidden' });
  }

  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'Not found' });

    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    });

    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  try {
    if (req.method === 'GET' && url.pathname === '/api/public') {
      const result = await pool.query(`
        SELECT id, name_ar, name_en, price, transport_ar, transport_en
        FROM packages
        WHERE active = TRUE
        ORDER BY id
      `);

      return send(res, 200, {
        agency: {
          name: 'عاصمكو للسفر والسياحة',
          nameEn: 'ASIMKO Travel & Tourism',
          founded: 2018,
          license: '38049',
          phone: '0909517669',
          main: 'الخرطوم',
          branches: ['المناقل', 'بورتسودان']
        },
        packages: result.rows
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/bookings') {
      const b = await readBody(req);

      const full_name = clean(b.full_name, 100);
      const phone = clean(b.phone, 30);
      const city = clean(b.city, 80);
      const service = clean(b.service, 80);
      const travelers = Number(b.travelers || 1);
      const travel_date = clean(b.travel_date, 20);
      const notes = clean(b.notes, 1000);

      if (
        !full_name || !phone || !city || !service ||
        !Number.isInteger(travelers) ||
        travelers < 1 || travelers > 50
      ) {
        return send(res, 400, {
          error: 'يرجى إكمال البيانات المطلوبة بشكل صحيح.'
        });
      }

      const result = await pool.query(`
        INSERT INTO bookings
          (customer_name, full_name, phone, city, service,
           travelers, passengers, travel_date, notes)
        VALUES ($1,$1,$2,$3,$4,$5,$5,$6,$7)
        RETURNING id
      `, [full_name, phone, city, service, travelers, travel_date || null, notes]);

      return send(res, 201, {
        ok: true,
        id: result.rows[0].id,
        message: 'تم استلام طلبك بنجاح. سنتواصل معك قريباً.'
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      if (!ADMIN_PASSWORD || !SESSION_SECRET) {
        return send(res, 503, {
          error: 'إعدادات الإدارة غير مكتملة.'
        });
      }

      const b = await readBody(req);
      const supplied = String(b.password || '');

      const a = crypto.createHash('sha256').update(supplied).digest();
      const expected = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();

      if (!crypto.timingSafeEqual(a, expected)) {
        return send(res, 401, { error: 'كلمة المرور غير صحيحة.' });
      }

      const token = crypto.randomBytes(32).toString('hex');

      sessions.set(token, {
        expires: Date.now() + 8 * 60 * 60 * 1000
      });

      return send(res, 200, { ok: true }, {
        'Set-Cookie': `asimko_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/admin/logout') {
      const token = parseCookies(req).asimko_session;
      if (token) sessions.delete(token);

      return send(res, 200, { ok: true }, {
        'Set-Cookie': 'asimko_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
      });
    }

    if (url.pathname.startsWith('/api/admin/')) {
      if (!getAdmin(req)) {
        return send(res, 401, { error: 'يرجى تسجيل الدخول أولاً.' });
      }

      if (req.method === 'GET' && url.pathname === '/api/admin/bookings') {
        const result = await pool.query(
          'SELECT * FROM bookings ORDER BY id DESC LIMIT 300'
        );
        return send(res, 200, { bookings: result.rows });
      }

      if (
        req.method === 'PATCH' &&
        /^\/api\/admin\/bookings\/\d+$/.test(url.pathname)
      ) {
        const id = Number(url.pathname.split('/').pop());
        const b = await readBody(req);
        const status = ['new', 'contacted', 'confirmed', 'cancelled'].includes(b.status)
          ? b.status : null;

        if (!status) return send(res, 400, { error: 'حالة غير صالحة' });

        await pool.query(
          'UPDATE bookings SET status=$1 WHERE id=$2',
          [status, id]
        );

        return send(res, 200, { ok: true });
      }

      if (req.method === 'GET' && url.pathname === '/api/admin/packages') {
        const result = await pool.query('SELECT * FROM packages ORDER BY id');
        return send(res, 200, { packages: result.rows });
      }

      if (req.method === 'POST' && url.pathname === '/api/admin/packages') {
        const b = await readBody(req);

        const ar = clean(b.name_ar, 100);
        const en = clean(b.name_en, 100);
        const price = Number(b.price);
        const ta = clean(b.transport_ar, 100);
        const te = clean(b.transport_en, 100);

        if (!ar || !en || !Number.isInteger(price) || price < 0 || !ta || !te) {
          return send(res, 400, { error: 'تحقق من بيانات العرض' });
        }

        const result = await pool.query(`
          INSERT INTO packages
            (name, name_ar, name_en, price, transport_ar, transport_en)
          VALUES ($1,$1,$2,$3,$4,$5)
          RETURNING id
        `, [ar, en, price, ta, te]);

        return send(res, 201, { ok: true, id: result.rows[0].id });
      }

      if (
        req.method === 'PATCH' &&
        /^\/api\/admin\/packages\/\d+$/.test(url.pathname)
      ) {
        const id = Number(url.pathname.split('/').pop());
        const b = await readBody(req);

        if (b.active !== undefined) {
          await pool.query(
            'UPDATE packages SET active=$1 WHERE id=$2',
            [!!b.active, id]
          );
        } else {
          const price = Number(b.price);

          if (!Number.isInteger(price) || price < 0) {
            return send(res, 400, { error: 'السعر غير صالح' });
          }

          await pool.query(
            'UPDATE packages SET price=$1 WHERE id=$2',
            [price, id]
          );
        }

        return send(res, 200, { ok: true });
      }

      return send(res, 404, { error: 'Not found' });
    }

    if (req.method === 'GET') return serveFile(req, res);

    return send(res, 405, { error: 'Method not allowed' });

  } catch (e) {
    console.error(e);
    return send(res, 500, {
      error: 'حدث خطأ داخلي. حاول مرة أخرى.'
    });
  }
});

async function start() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing');
  }

  await initializeDatabase();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ASIMKO website running on port ${PORT}`);
  });
}

start().catch(err => {
  console.error('Startup failed:', err);
  process.exit(1);
});
