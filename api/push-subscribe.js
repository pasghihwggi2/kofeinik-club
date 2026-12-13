const {send,user,sql}=require('./_lib');
module.exports=async(req,res)=>{try{
 const actor=user(req);if(actor.role!=='customer')throw Object.assign(new Error('Только клиентский аккаунт может подписаться'),{status:403});
 await sql`CREATE TABLE IF NOT EXISTS kofeinik_push_subscriptions (id BIGSERIAL PRIMARY KEY,user_id TEXT NOT NULL,endpoint TEXT NOT NULL UNIQUE,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
 if(req.method==='GET')return send(res,200,{publicKey:process.env.VAPID_PUBLIC_KEY||null});
 if(req.method==='POST'){const s=req.body?.subscription;if(!s?.endpoint||!s?.keys?.p256dh||!s?.keys?.auth)throw Object.assign(new Error('Некорректная подписка браузера'),{status:400});await sql`INSERT INTO kofeinik_push_subscriptions(user_id,endpoint,p256dh,auth) VALUES(${String(actor.id)},${s.endpoint},${s.keys.p256dh},${s.keys.auth}) ON CONFLICT(endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth`;return send(res,200,{ok:true})}
 if(req.method==='DELETE'){const endpoint=req.body?.endpoint;if(!endpoint)throw Object.assign(new Error('Подписка не указана'),{status:400});await sql`DELETE FROM kofeinik_push_subscriptions WHERE user_id=${String(actor.id)} AND endpoint=${endpoint}`;return send(res,200,{ok:true})}
 throw Object.assign(new Error('Метод не поддерживается'),{status:405});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
