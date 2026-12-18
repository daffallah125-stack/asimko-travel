'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'asimko.sqlite');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS packages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
 price INTEGER NOT NULL, transport_ar TEXT NOT NULL, transport_en TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS bookings (
 id INTEGER PRIMARY KEY AUTOINCREMENT, full_name TEXT NOT NULL, phone TEXT NOT NULL,
 city TEXT NOT NULL, service TEXT NOT NULL, travelers INTEGER NOT NULL,
 travel_date TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'new',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);`);
const count = db.prepare('SELECT COUNT(*) AS n FROM packages').get().n;
if (!count) {
 const insert = db.prepare('INSERT INTO packages (name_ar,name_en,price,transport_ar,transport_en) VALUES (?,?,?,?,?)');
 insert.run('العمرة بدون خدمة','Umrah — Without Service',700,'بدون خدمة إضافية','Without additional service');
 insert.run('العمرة بالطيران','Umrah — By Air',3200,'السفر بالطيران','Air travel');
 insert.run('العمرة بحراً','Umrah — By Sea',2600,'السفر بحراً','Sea travel');
}
const sessions = new Map();
const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon' };
function send(res, status, data, headers={}) { res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', ...headers }); res.end(JSON.stringify(data)); }
function parseCookies(req) { return Object.fromEntries((req.headers.cookie || '').split(';').map(v=>v.trim().split(/=(.*)/s).slice(0,2)).filter(v=>v.length===2)); }
function getAdmin(req) { const token = parseCookies(req).asimko_session; const record = token && sessions.get(token); return !!record && record.expires > Date.now(); }
function readBody(req) { return new Promise((resolve,reject)=>{ let raw=''; req.on('data',c=>{ raw+=c; if(raw.length>100_000) { reject(new Error('Request too large')); req.destroy(); } }); req.on('end',()=>{ try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('Invalid JSON')); } }); req.on('error',reject); }); }
function clean(v,max=500) { return String(v ?? '').trim().slice(0,max); }
function serveFile(req,res) {
 let pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 if (pathname === '/') pathname = '/index.html';
 const file = path.resolve(PUBLIC, '.' + pathname);
 if (!file.startsWith(PUBLIC + path.sep) && file !== path.join(PUBLIC,'index.html')) return send(res,403,{error:'Forbidden'});
 fs.readFile(file,(err,buf)=>{ if(err) return send(res,404,{error:'Not found'}); res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'}); res.end(buf); });
}
const server = http.createServer(async (req,res)=>{
 const url = new URL(req.url,'http://localhost');
 try {
  if (req.method==='GET' && url.pathname==='/api/public') {
   return send(res,200,{agency:{name:'عاصمكو للسفر والسياحة',nameEn:'ASIMKO Travel & Tourism',founded:2018,license:'38049',phone:'0909517669',main:'الخرطوم',branches:['المناقل','بورتسودان']},packages:db.prepare('SELECT id,name_ar,name_en,price,transport_ar,transport_en FROM packages WHERE active=1 ORDER BY id').all()});
  }
  if (req.method==='POST' && url.pathname==='/api/bookings') {
   const b=await readBody(req); const full_name=clean(b.full_name,100), phone=clean(b.phone,30), city=clean(b.city,80), service=clean(b.service,80), travelers=Number(b.travelers||1), travel_date=clean(b.travel_date,20), notes=clean(b.notes,1000);
   if(!full_name||!phone||!city||!service||!Number.isInteger(travelers)||travelers<1||travelers>50) return send(res,400,{error:'يرجى إكمال البيانات المطلوبة بشكل صحيح.'});
   const result=db.prepare('INSERT INTO bookings(full_name,phone,city,service,travelers,travel_date,notes) VALUES(?,?,?,?,?,?,?)').run(full_name,phone,city,service,travelers,travel_date,notes);
   return send(res,201,{ok:true,id:Number(result.lastInsertRowid),message:'تم استلام طلبك بنجاح. سنتواصل معك قريباً.'});
  }
  if (req.method==='POST' && url.pathname==='/api/admin/login') {
   if(!ADMIN_PASSWORD || !SESSION_SECRET) return send(res,503,{error:'إعدادات الإدارة غير مكتملة. يرجى ضبط ADMIN_PASSWORD وSESSION_SECRET.'});
   const b=await readBody(req); const supplied=String(b.password||'');
   const a=crypto.createHash('sha256').update(supplied).digest(); const expected=crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
   if(!crypto.timingSafeEqual(a,expected)) return send(res,401,{error:'كلمة المرور غير صحيحة.'});
   const token=crypto.randomBytes(32).toString('hex'); sessions.set(token,{expires:Date.now()+8*60*60*1000});
   return send(res,200,{ok:true},{'Set-Cookie':`asimko_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${process.env.NODE_ENV==='production'?'; Secure':''}`});
  }
  if (req.method==='POST' && url.pathname==='/api/admin/logout') { const token=parseCookies(req).asimko_session; if(token) sessions.delete(token); return send(res,200,{ok:true},{'Set-Cookie':'asimko_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'}); }
  if (url.pathname.startsWith('/api/admin/')) {
   if(!getAdmin(req)) return send(res,401,{error:'يرجى تسجيل الدخول أولاً.'});
   if(req.method==='GET' && url.pathname==='/api/admin/bookings') return send(res,200,{bookings:db.prepare('SELECT * FROM bookings ORDER BY id DESC LIMIT 300').all()});
   if(req.method==='PATCH' && /^\/api\/admin\/bookings\/\d+$/.test(url.pathname)) { const id=Number(url.pathname.split('/').pop()); const b=await readBody(req); const status=['new','contacted','confirmed','cancelled'].includes(b.status)?b.status:null; if(!status)return send(res,400,{error:'حالة غير صالحة'}); db.prepare('UPDATE bookings SET status=? WHERE id=?').run(status,id); return send(res,200,{ok:true}); }
   if(req.method==='GET' && url.pathname==='/api/admin/packages') return send(res,200,{packages:db.prepare('SELECT * FROM packages ORDER BY id').all()});
   if(req.method==='POST' && url.pathname==='/api/admin/packages') { const b=await readBody(req); const ar=clean(b.name_ar,100),en=clean(b.name_en,100),price=Number(b.price),ta=clean(b.transport_ar,100),te=clean(b.transport_en,100); if(!ar||!en||!Number.isInteger(price)||price<0||!ta||!te)return send(res,400,{error:'تحقق من بيانات العرض'}); const r=db.prepare('INSERT INTO packages(name_ar,name_en,price,transport_ar,transport_en) VALUES(?,?,?,?,?)').run(ar,en,price,ta,te); return send(res,201,{ok:true,id:Number(r.lastInsertRowid)}); }
   if(req.method==='PATCH' && /^\/api\/admin\/packages\/\d+$/.test(url.pathname)) { const id=Number(url.pathname.split('/').pop()),b=await readBody(req); if(b.active!==undefined) db.prepare('UPDATE packages SET active=? WHERE id=?').run(b.active?1:0,id); else { const price=Number(b.price); if(!Number.isInteger(price)||price<0)return send(res,400,{error:'السعر غير صالح'}); db.prepare('UPDATE packages SET price=? WHERE id=?').run(price,id); } return send(res,200,{ok:true}); }
   return send(res,404,{error:'Not found'});
  }
  if(req.method==='GET') return serveFile(req,res);
  return send(res,405,{error:'Method not allowed'});
 } catch(e) { console.error(e); return send(res,500,{error:'حدث خطأ داخلي. حاول مرة أخرى.'}); }
});
server.listen(PORT,'0.0.0.0',()=>console.log(`ASIMKO website running on port ${PORT}`));
