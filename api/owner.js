const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{try{
const actor=await owner(req);
if(req.method==='GET'){
await sql`CREATE TABLE IF NOT EXISTS kofeinik_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
const flags=await sql`SELECT value FROM kofeinik_settings WHERE key='nfc_bonus_transfer' LIMIT 1`;
await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS avatar_data TEXT`;
await sql`CREATE TABLE IF NOT EXISTS kofeinik_daily_activity (user_id UUID NOT NULL REFERENCES kofeinik_users(id) ON DELETE CASCADE, activity_date DATE NOT NULL, PRIMARY KEY(user_id,activity_date))`;
const [customers,summary,days]=await Promise.all([
sql`SELECT u.id,u.nickname,u.qr_token,u.avatar_data,u.created_at,COALESCE(b.points,0)::int AS points FROM kofeinik_users u LEFT JOIN kofeinik_balances b ON b.user_id=u.id WHERE u.role='customer' ORDER BY u.created_at DESC LIMIT 500`,
sql`SELECT (SELECT COUNT(*)::int FROM kofeinik_daily_activity WHERE activity_date=(now() AT TIME ZONE 'Europe/Minsk')::date) AS active_today, COALESCE(SUM(CASE WHEN delta>0 AND (created_at AT TIME ZONE 'Europe/Minsk')::date=(now() AT TIME ZONE 'Europe/Minsk')::date THEN delta ELSE 0 END),0)::int AS credited_today, COALESCE(SUM(CASE WHEN delta<0 AND (created_at AT TIME ZONE 'Europe/Minsk')::date=(now() AT TIME ZONE 'Europe/Minsk')::date THEN -delta ELSE 0 END),0)::int AS debited_today, COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0)::int AS credited_all, COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0)::int AS debited_all FROM kofeinik_ledger`,
sql`WITH dates AS (SELECT generate_series((now() AT TIME ZONE 'Europe/Minsk')::date-6,(now() AT TIME ZONE 'Europe/Minsk')::date,interval '1 day')::date AS day) SELECT dates.day, (SELECT COUNT(*)::int FROM kofeinik_daily_activity a WHERE a.activity_date=dates.day) AS active_users, COALESCE(SUM(CASE WHEN l.delta>0 THEN l.delta ELSE 0 END),0)::int AS credited, COALESCE(SUM(CASE WHEN l.delta<0 THEN -l.delta ELSE 0 END),0)::int AS debited FROM dates LEFT JOIN kofeinik_ledger l ON (l.created_at AT TIME ZONE 'Europe/Minsk')::date=dates.day GROUP BY dates.day ORDER BY dates.day`
]);
return send(res,200,{customers,stats:{today:summary[0],days},featureFlags:{nfcBonusTransfer:flags[0]?.value==='true'}});
}
if(req.method==='POST'){
const {qrToken,delta,reason,action,enabled}=req.body||{};
if(action==='feature_flags'){
if(typeof enabled!=='boolean')throw Object.assign(new Error('Некорректное значение переключателя'),{status:400});
await sql`CREATE TABLE IF NOT EXISTS kofeinik_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
await sql`INSERT INTO kofeinik_settings(key,value) VALUES ('nfc_bonus_transfer',${String(enabled)}) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`;
return send(res,200,{ok:true,nfcBonusTransfer:enabled});
}
if(!qrToken)throw Object.assign(new Error('Не указан QR-код клиента'),{status:400});
const n=Number(delta);
if(!Number.isInteger(n)||n===0||Math.abs(n)>10000)throw Object.assign(new Error('Укажите целое число бонусов от -10000 до 10000, кроме нуля'),{status:400});
const why=String(reason|| (n>0?'Начисление бонусов':'Списание бонусов')).slice(0,150);
let rows;
if(n>0){
rows=await sql`WITH target AS (SELECT id FROM kofeinik_users WHERE qr_token=${qrToken} AND role='customer'), changed AS (INSERT INTO kofeinik_balances(user_id,points) SELECT id,${n} FROM target ON CONFLICT(user_id) DO UPDATE SET points=kofeinik_balances.points+${n},updated_at=now() RETURNING user_id,points), added AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT user_id,${n},${why},${actor.id} FROM changed RETURNING id) SELECT changed.points FROM changed`;
}else{
rows=await sql`WITH target AS (SELECT id FROM kofeinik_users WHERE qr_token=${qrToken} AND role='customer'), changed AS (UPDATE kofeinik_balances b SET points=b.points+${n},updated_at=now() FROM target t WHERE b.user_id=t.id AND b.points+${n}>=0 RETURNING b.user_id,b.points), added AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT user_id,${n},${why},${actor.id} FROM changed RETURNING id) SELECT changed.points FROM changed`;
}
if(!rows.length){const found=await sql`SELECT u.id,COALESCE(b.points,0)::int AS points FROM kofeinik_users u LEFT JOIN kofeinik_balances b ON b.user_id=u.id WHERE u.qr_token=${qrToken} AND u.role='customer' LIMIT 1`;if(!found.length)throw Object.assign(new Error('QR-код не найден'),{status:404});throw Object.assign(new Error('Недостаточно бонусов для списания. На счёте: '+found[0].points),{status:400})}
return send(res,200,{ok:true,points:rows[0].points});
}
if(req.method==='DELETE'){
const id=req.body?.id;if(!id)throw Object.assign(new Error('Не указан аккаунт клиента'),{status:400});
const rows=await sql`WITH target AS (SELECT id FROM kofeinik_users WHERE id=${id} AND role='customer'), removed_ledger AS (DELETE FROM kofeinik_ledger WHERE user_id IN (SELECT id FROM target) RETURNING user_id), removed_balance AS (DELETE FROM kofeinik_balances WHERE user_id IN (SELECT id FROM target) AND (SELECT count(*) FROM removed_ledger)>=0 RETURNING user_id), removed_user AS (DELETE FROM kofeinik_users WHERE id IN (SELECT id FROM target) AND role='customer' AND (SELECT count(*) FROM removed_balance)>=0 RETURNING id) SELECT id FROM removed_user`;
if(!rows.length)throw Object.assign(new Error('Клиент не найден'),{status:404});
return send(res,200,{ok:true,deleted:true});
}
throw Object.assign(new Error('Метод не поддерживается'),{status:405});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};