const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{try{
const actor=await owner(req);
if(req.method==='GET'){
await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS avatar_data TEXT`;
const customers=await sql`SELECT u.id,u.nickname,u.qr_token,u.avatar_data,u.created_at,COALESCE(b.points,0)::int AS points FROM kofeinik_users u LEFT JOIN kofeinik_balances b ON b.user_id=u.id WHERE u.role='customer' ORDER BY u.created_at DESC LIMIT 500`;
return send(res,200,{customers});
}
if(req.method==='POST'){
const {qrToken,delta,reason}=req.body||{};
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