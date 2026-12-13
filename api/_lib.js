const { neon } = require('@neondatabase/serverless');
const crypto = require('crypto');
const sql = neon(process.env.DATABASE_URL);
const secret = process.env.SESSION_SECRET || process.env.OWNER_SETUP_TOKEN;
function send(res,status,obj){res.status(status).setHeader('Cache-Control','no-store').json(obj)}
function only(req,method){if(req.method!==method)throw Object.assign(new Error('Метод не поддерживается'),{status:405})}
function hash(p,s=crypto.randomBytes(16).toString('hex')){const h=crypto.scryptSync(p,s,64).toString('hex');return s+':'+h}
function verify(p,v){if(!v||!v.includes(':'))return false;const [s,h]=v.split(':');const a=crypto.scryptSync(p,s,64),b=Buffer.from(h,'hex');return a.length===b.length&&crypto.timingSafeEqual(a,b)}
function sign(payload){const body=Buffer.from(JSON.stringify({...payload,exp:Date.now()+1000*60*60*24*30})).toString('base64url');const sig=crypto.createHmac('sha256',secret).update(body).digest('base64url');return body+'.'+sig}
function user(req){const h=req.headers.authorization||'';const [body,sig]=h.startsWith('Bearer ')?h.slice(7).split('.'):[];if(!body||!sig)throw Object.assign(new Error('Войдите в аккаунт'),{status:401});const expected=crypto.createHmac('sha256',secret).update(body).digest();const got=Buffer.from(sig,'base64url');if(got.length!==expected.length||!crypto.timingSafeEqual(got,expected))throw Object.assign(new Error('Сессия недействительна'),{status:401});let p;try{p=JSON.parse(Buffer.from(body,'base64url').toString())}catch{throw Object.assign(new Error('Сессия недействительна'),{status:401})}if(!p.exp||p.exp<Date.now())throw Object.assign(new Error('Срок сессии истёк'),{status:401});return p}
async function owner(req){const p=user(req);if(p.role!=='owner')throw Object.assign(new Error('Недостаточно прав'),{status:403});const rows=await sql`SELECT id FROM kofeinik_users WHERE id=${p.id} AND role='owner' LIMIT 1`;if(!rows.length)throw Object.assign(new Error('Аккаунт владельца не найден'),{status:403});return p}
module.exports={sql,send,only,hash,verify,sign,user,owner};
