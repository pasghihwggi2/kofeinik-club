const crypto=require('crypto');
const {sql,send,user}=require('./_lib');
const hashCode=value=>crypto.createHash('sha256').update(String(value)).digest('hex');
async function enabled(){await sql`CREATE TABLE IF NOT EXISTS kofeinik_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;const r=await sql`SELECT value FROM kofeinik_settings WHERE key='nfc_bonus_transfer' LIMIT 1`;return r[0]?.value==='true'}
async function tables(){await sql`CREATE TABLE IF NOT EXISTS kofeinik_bonus_transfers (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), sender_id UUID NOT NULL REFERENCES kofeinik_users(id) ON DELETE CASCADE, recipient_id UUID REFERENCES kofeinik_users(id) ON DELETE SET NULL, amount INTEGER NOT NULL CHECK(amount>0), code_hash TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','expired')), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL)`}
module.exports=async(req,res)=>{try{
const actor=user(req);if(actor.role!=='customer')throw Object.assign(new Error('Передавать бонусы могут только клиенты'),{status:403});
if(req.method!=='POST')throw Object.assign(new Error('Метод не поддерживается'),{status:405});
if(!await enabled())throw Object.assign(new Error('NFC-передача временно отключена владельцем'),{status:403});
await tables();
const {action,amount,code}=req.body||{};
if(action==='create'){
const n=Number(amount);if(!Number.isInteger(n)||n<1||n>10000)throw Object.assign(new Error('Можно передать от 1 до 10000 бонусов'),{status:400});
const balance=await sql`SELECT points FROM kofeinik_balances WHERE user_id=${actor.id} LIMIT 1`;
if(!balance.length||balance[0].points<n)throw Object.assign(new Error('Недостаточно бонусов'),{status:400});
const raw=crypto.randomBytes(24).toString('base64url');
const rows=await sql`INSERT INTO kofeinik_bonus_transfers(sender_id,amount,code_hash,expires_at) VALUES(${actor.id},${n},${hashCode(raw)},now()+interval '2 minutes') RETURNING id,amount,expires_at`;
return send(res,200,{ok:true,code:raw,amount:rows[0].amount,expiresAt:rows[0].expires_at});
}
if(action==='preview'){
if(typeof code!=='string'||code.length<20||code.length>100)throw Object.assign(new Error('Код NFC-соединения недействителен'),{status:400});
const rows=await sql`SELECT t.amount,u.nickname AS sender FROM kofeinik_bonus_transfers t JOIN kofeinik_users u ON u.id=t.sender_id WHERE t.code_hash=${hashCode(code)} AND t.status='pending' AND t.expires_at>now() AND t.sender_id<>${actor.id} LIMIT 1`;
if(!rows.length)throw Object.assign(new Error('Перевод недоступен или уже истёк'),{status:409});
return send(res,200,{ok:true,amount:rows[0].amount,sender:rows[0].sender});
}
if(action==='accept'){
if(typeof code!=='string'||code.length<20||code.length>100)throw Object.assign(new Error('Код NFC-соединения недействителен'),{status:400});
const digest=hashCode(code);
const rows=await sql`WITH candidate AS (SELECT t.id,t.sender_id,t.amount FROM kofeinik_bonus_transfers t WHERE t.code_hash=${digest} AND t.status='pending' AND t.expires_at>now() AND t.sender_id<>${actor.id} AND EXISTS(SELECT 1 FROM kofeinik_balances b WHERE b.user_id=t.sender_id AND b.points>=t.amount) FOR UPDATE), claimed AS (UPDATE kofeinik_bonus_transfers t SET status='completed',recipient_id=${actor.id} FROM candidate c WHERE t.id=c.id RETURNING t.sender_id,t.amount), debited AS (UPDATE kofeinik_balances b SET points=b.points-c.amount,updated_at=now() FROM claimed c WHERE b.user_id=c.sender_id RETURNING b.user_id,b.points), credited AS (INSERT INTO kofeinik_balances(user_id,points) SELECT ${actor.id},c.amount FROM claimed c ON CONFLICT(user_id) DO UPDATE SET points=kofeinik_balances.points+EXCLUDED.points,updated_at=now() RETURNING points), sender_log AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT c.sender_id,-c.amount,'Передача бонусов другому клиенту',${actor.id} FROM claimed c RETURNING id), recipient_log AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT ${actor.id},c.amount,'Получение бонусов от клиента',c.sender_id FROM claimed c RETURNING id) SELECT c.amount,d.points AS sender_points,cr.points AS recipient_points FROM claimed c CROSS JOIN debited d CROSS JOIN credited cr`;
if(!rows.length)throw Object.assign(new Error('Перевод недоступен: код истёк, уже использован или у отправителя недостаточно бонусов'),{status:409});
return send(res,200,{ok:true,amount:rows[0].amount,senderPoints:rows[0].sender_points,recipientPoints:rows[0].recipient_points});
}
throw Object.assign(new Error('Неизвестное действие'),{status:400});
}catch(e){return send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
