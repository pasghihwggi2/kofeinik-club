const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{try{
const actor=await owner(req);
if(req.method==='GET'){
await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS avatar_data TEXT`;await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT false`;
await sql`CREATE TABLE IF NOT EXISTS kofeinik_daily_activity (user_id UUID NOT NULL REFERENCES kofeinik_users(id) ON DELETE CASCADE, activity_date DATE NOT NULL, PRIMARY KEY(user_id,activity_date))`;
const [customers,summary,days]=await Promise.all([
sql`SELECT u.id,u.nickname,u.qr_token,u.avatar_data,u.created_at,u.is_blocked,COALESCE(b.points,0)::int AS points FROM kofeinik_users u LEFT JOIN kofeinik_balances b ON b.user_id=u.id WHERE u.role='customer' ORDER BY u.created_at DESC LIMIT 500`,
sql`SELECT (SELECT COUNT(*)::int FROM kofeinik_daily_activity WHERE activity_date=(now() AT TIME ZONE 'Europe/Minsk')::date) AS active_today, COALESCE(SUM(CASE WHEN delta>0 AND (created_at AT TIME ZONE 'Europe/Minsk')::date=(now() AT TIME ZONE 'Europe/Minsk')::date THEN delta ELSE 0 END),0)::int AS credited_today, COALESCE(SUM(CASE WHEN delta<0 AND (created_at AT TIME ZONE 'Europe/Minsk')::date=(now() AT TIME ZONE 'Europe/Minsk')::date THEN -delta ELSE 0 END),0)::int AS debited_today, COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0)::int AS credited_all, COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0)::int AS debited_all FROM kofeinik_ledger`,
sql`WITH dates AS (SELECT generate_series((now() AT TIME ZONE 'Europe/Minsk')::date-6,(now() AT TIME ZONE 'Europe/Minsk')::date,interval '1 day')::date AS day) SELECT dates.day, (SELECT COUNT(*)::int FROM kofeinik_daily_activity a WHERE a.activity_date=dates.day) AS active_users, COALESCE(SUM(CASE WHEN l.delta>0 THEN l.delta ELSE 0 END),0)::int AS credited, COALESCE(SUM(CASE WHEN l.delta<0 THEN -l.delta ELSE 0 END),0)::int AS debited FROM dates LEFT JOIN kofeinik_ledger l ON (l.created_at AT TIME ZONE 'Europe/Minsk')::date=dates.day GROUP BY dates.day ORDER BY dates.day`
]);
return send(res,200,{customers,stats:{today:summary[0],days}});
}
if(req.method==='POST'){
const {qrToken,delta,reason,action,amount,percent,id,blocked}=req.body||{};
if(action==='setBlocked'){if(!id)throw Object.assign(new Error('Не указан аккаунт клиента'),{status:400});if(typeof blocked!=='boolean')throw Object.assign(new Error('Не указан статус блокировки'),{status:400});const changed=await sql`UPDATE kofeinik_users SET is_blocked=${blocked} WHERE id=${id} AND role='customer' RETURNING id,nickname,is_blocked`;if(!changed.length)throw Object.assign(new Error('Клиент не найден'),{status:404});return send(res,200,{ok:true,customer:changed[0]})}
if(!qrToken)throw Object.assign(new Error('Не указан QR-код клиента'),{status:400});
if(action==='redeem'){
const purchase=Number(amount),rate=Number(percent);
if(!Number.isFinite(purchase)||purchase<=0||purchase>1000)throw Object.assign(new Error('Укажи сумму покупки от 0.01 до 1000 BYN'),{status:400});
if(!Number.isFinite(rate)||rate<1||rate>50)throw Object.assign(new Error('Бонусами можно оплатить от 1% до 50% покупки'),{status:400});
const rows=await sql`WITH target AS (SELECT id FROM kofeinik_users WHERE qr_token=${qrToken} AND role='customer' AND is_blocked=false), calc AS (SELECT b.user_id,b.points,ROUND((${purchase}::numeric)*(${rate}::numeric)/10)::int AS debit FROM kofeinik_balances b JOIN target t ON t.id=b.user_id), changed AS (UPDATE kofeinik_balances b SET points=b.points-c.debit,updated_at=now() FROM calc c WHERE b.user_id=c.user_id AND c.debit>0 AND b.points>=c.debit RETURNING b.user_id,b.points), added AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT changed.user_id,-calc.debit,'Оплата покупки ' || ${purchase.toFixed(2)} || ' BYN · скидка ' || ${rate} || '%',${actor.id} FROM changed JOIN calc ON calc.user_id=changed.user_id RETURNING user_id,delta) SELECT changed.points,(-added.delta)::int AS debit FROM changed JOIN added USING(user_id)`;
if(!rows.length){const found=await sql`SELECT u.id,u.is_blocked,COALESCE(b.points,0)::int AS points FROM kofeinik_users u LEFT JOIN kofeinik_balances b ON b.user_id=u.id WHERE u.qr_token=${qrToken} AND u.role='customer' LIMIT 1`;if(!found.length)throw Object.assign(new Error('QR-код не найден'),{status:404});if(found[0].is_blocked)throw Object.assign(new Error('Профиль клиента временно заблокирован'),{status:403});throw Object.assign(new Error('Недостаточно бонусов. По формуле требуется '+Math.round(purchase*rate/10)+' бонусов, на счёте: '+found[0].points),{status:400})}
const redeemed=Number(rows[0].debit),payable=Math.max(0,Math.round((purchase-redeemed/10)*100)/100);
return send(res,200,{ok:true,redeemed,points:rows[0].points,discount:redeemed/10,payable});
}
const n=Number(delta);
if(!Number.isInteger(n)||n===0||Math.abs(n)>10000)throw Object.assign(new Error('Укажите целое число бонусов от -10000 до 10000, кроме нуля'),{status:400});
const why=String(reason|| (n>0?'Начисление бонусов':'Списание бонусов')).slice(0,150);
let rows;
if(n>0){
rows=await sql`WITH target AS (SELECT id FROM kofeinik_users WHERE qr_token=${qrToken} AND role='customer' AND is_blocked=false), changed AS (INSERT INTO kofeinik_balances(user_id,points) SELECT id,${n} FROM target ON CONFLICT(user_id) DO UPDATE SET points=kofeinik_balances.points+${n},updated_at=now() RETURNING user_id,points), added AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT user_id,${n},${why},${actor.id} FROM changed RETURNING id) SELECT changed.points FROM changed`;
}else{
rows=await sql`WITH target AS (SELECT id FROM kofeinik_users WHERE qr_token=${qrToken} AND role='customer' AND is_blocked=false), changed AS (UPDATE kofeinik_balances b SET points=b.points+${n},updated_at=now() FROM target t WHERE b.user_id=t.id AND b.points+${n}>=0 RETURNING b.user_id,b.points), added AS (INSERT INTO kofeinik_ledger(user_id,delta,reason,actor_id) SELECT user_id,${n},${why},${actor.id} FROM changed RETURNING id) SELECT changed.points FROM changed`;
}
if(!rows.length){const found=await sql`SELECT u.id,u.is_blocked,COALESCE(b.points,0)::int AS points FROM kofeinik_users u LEFT JOIN kofeinik_balances b ON b.user_id=u.id WHERE u.qr_token=${qrToken} AND u.role='customer' LIMIT 1`;if(!found.length)throw Object.assign(new Error('QR-код не найден'),{status:404});if(found[0].is_blocked)throw Object.assign(new Error('Профиль клиента временно заблокирован'),{status:403});throw Object.assign(new Error('Недостаточно бонусов для списания. На счёте: '+found[0].points),{status:400})}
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