const {sql,send,user}=require('./_lib');
module.exports=async(req,res)=>{try{
 const u=user(req);if(u.role!=='customer')throw Object.assign(new Error('Недостаточно прав'),{status:403});
 if(req.method==='DELETE'){
  await sql`CREATE TABLE IF NOT EXISTS kofeinik_push_subscriptions (id BIGSERIAL PRIMARY KEY,user_id TEXT NOT NULL,endpoint TEXT NOT NULL UNIQUE,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  const removed=await sql`WITH target AS MATERIALIZED (SELECT id FROM kofeinik_users WHERE id=${u.id} AND role='customer'), removed_push AS (DELETE FROM kofeinik_push_subscriptions WHERE user_id=${String(u.id)} AND EXISTS(SELECT 1 FROM target) RETURNING id), removed_ledger AS (DELETE FROM kofeinik_ledger WHERE user_id IN (SELECT id FROM target) RETURNING id), removed_balance AS (DELETE FROM kofeinik_balances WHERE user_id IN (SELECT id FROM target) RETURNING user_id), removed_user AS (DELETE FROM kofeinik_users WHERE id IN (SELECT id FROM target) AND role='customer' AND (SELECT count(*) FROM removed_balance)>=0 AND (SELECT count(*) FROM removed_ledger)>=0 AND (SELECT count(*) FROM removed_push)>=0 RETURNING id) SELECT id FROM removed_user`;
  if(!removed.length)throw Object.assign(new Error('Аккаунт не найден'),{status:404});
  return send(res,200,{ok:true,deleted:true});
 }
 if(req.method!=='POST')throw Object.assign(new Error('Метод не поддерживается'),{status:405});
 const avatar=req.body?.avatar_data;
 if(avatar!==null&&avatar!==undefined&&(typeof avatar!=='string'||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)||avatar.length>500000))throw Object.assign(new Error('Фото слишком большое или имеет неподдерживаемый формат'),{status:400});
 await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS avatar_data TEXT`;
 await sql`UPDATE kofeinik_users SET avatar_data=${avatar||null} WHERE id=${u.id} AND role='customer'`;
 return send(res,200,{ok:true});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
