const {sql,send,user,customer,owner}=require('./_lib');
const webpush=require('web-push');
async function setup(){
 await sql`CREATE TABLE IF NOT EXISTS kofeinik_premium_members(user_id UUID PRIMARY KEY REFERENCES kofeinik_users(id) ON DELETE CASCADE,enabled BOOLEAN NOT NULL DEFAULT false,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
 await sql`CREATE TABLE IF NOT EXISTS kofeinik_preorder_menu(id BIGSERIAL PRIMARY KEY,name TEXT NOT NULL CHECK(length(name)>0 AND length(name)<=80),description TEXT NOT NULL DEFAULT '',price NUMERIC(8,2) NOT NULL CHECK(price>=0 AND price<=500),active BOOLEAN NOT NULL DEFAULT true,sort_order INTEGER NOT NULL DEFAULT 0,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
 await sql`CREATE TABLE IF NOT EXISTS kofeinik_preorders(id BIGSERIAL PRIMARY KEY,user_id UUID NOT NULL REFERENCES kofeinik_users(id) ON DELETE CASCADE,menu_item_id BIGINT,item_name TEXT NOT NULL,price NUMERIC(8,2) NOT NULL,pickup_at TIMESTAMPTZ NOT NULL,note TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'new',created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
 await sql`ALTER TABLE kofeinik_preorders ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb`;
 await sql`ALTER TABLE kofeinik_preorders ADD COLUMN IF NOT EXISTS custom_text TEXT NOT NULL DEFAULT ''`;
 await sql`ALTER TABLE kofeinik_preorders ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ`;
 await sql`DO $tag$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='kofeinik_preorders_status_check_v2' AND conrelid='kofeinik_preorders'::regclass) THEN ALTER TABLE kofeinik_preorders DROP CONSTRAINT IF EXISTS kofeinik_preorders_status_check; ALTER TABLE kofeinik_preorders ADD CONSTRAINT kofeinik_preorders_status_check_v2 CHECK(status IN ('new','accepted','rejected','ready','completed')); END IF; END $tag$`;
}
function minskMinutes(date=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Minsk',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
 const hour=Number(parts.find(x=>x.type==='hour')?.value||0),minute=Number(parts.find(x=>x.type==='minute')?.value||0);
 return hour*60+minute;
}
function orderingAvailable(date=new Date()){const minutes=minskMinutes(date);return minutes>=9*60&&minutes<20*60}
async function pushTo(userId,payload){
 try{
  if(!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY)return 0;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT||'mailto:hello@example.com',process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
  const subs=userId==='__owners__'?await sql`SELECT s.endpoint,s.p256dh,s.auth FROM kofeinik_push_subscriptions s JOIN kofeinik_users u ON u.id::text=s.user_id WHERE u.role='owner'`:await sql`SELECT endpoint,p256dh,auth FROM kofeinik_push_subscriptions WHERE user_id=${String(userId)}`;
  const results=await Promise.allSettled(subs.map(s=>webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify(payload))));
  const expired=[];results.forEach((x,i)=>{if(x.status==='rejected'&&(x.reason?.statusCode===404||x.reason?.statusCode===410))expired.push(subs[i].endpoint)});
  for(const endpoint of expired)await sql`DELETE FROM kofeinik_push_subscriptions WHERE endpoint=${endpoint}`;
  return results.filter(x=>x.status==='fulfilled').length;
 }catch(e){console.error('Order push failed:',e);return 0}
}
module.exports=async(req,res)=>{try{
 const p=user(req);await setup();
 if(req.method==='GET'){
  if(p.role==='owner'){
   await owner(req);
   const [menu,orders]=await Promise.all([
    sql`SELECT id::text,name,description,price::float8 AS price,active FROM kofeinik_preorder_menu ORDER BY sort_order,id`,
    sql`SELECT o.id::text,o.user_id::text,u.nickname,o.item_name,o.price::float8 AS price,o.items,o.custom_text,o.pickup_at,o.note,o.status,o.created_at,o.status_updated_at FROM kofeinik_preorders o JOIN kofeinik_users u ON u.id=o.user_id ORDER BY CASE WHEN o.status='new' THEN 0 WHEN o.status='accepted' THEN 1 WHEN o.status='ready' THEN 2 ELSE 3 END,o.pickup_at LIMIT 100`
   ]);
   return send(res,200,{menu,orders});
  }
  const c=await customer(req);
  const access=await sql`SELECT enabled FROM kofeinik_premium_members WHERE user_id=${c.id} LIMIT 1`;
  const enabled=access[0]?.enabled===true;
  if(!enabled)return send(res,200,{enabled:false,menu:[],orders:[]});
  const [menu,orders]=await Promise.all([
   sql`SELECT id::text,name,description,price::float8 AS price FROM kofeinik_preorder_menu WHERE active=true ORDER BY sort_order,id`,
   sql`SELECT id::text,item_name,price::float8 AS price,items,custom_text,pickup_at,note,status,created_at,status_updated_at FROM kofeinik_preorders WHERE user_id=${c.id} ORDER BY created_at DESC LIMIT 30`
  ]);
  return send(res,200,{enabled:true,menu,orders,orderingAvailable:orderingAvailable(),orderHours:'09:00–20:00'});
 }
 if(req.method==='POST'){
  if(p.role==='owner'){
   await owner(req);const {action,userId,enabled,id,name,description,price,active,status}=req.body||{};
   if(action==='clearCustomerHistory'){
    if(!userId)throw Object.assign(new Error('Не указан клиент'),{status:400});
    const target=await sql`SELECT id FROM kofeinik_users WHERE id=${userId} AND role='customer' LIMIT 1`;
    if(!target.length)throw Object.assign(new Error('Клиент не найден'),{status:404});
    const rows=await sql`DELETE FROM kofeinik_preorders WHERE user_id=${userId} AND status IN ('rejected','completed') RETURNING id`;
    return send(res,200,{ok:true,deleted:rows.length});
   }
   if(action==='setPremium'){
    if(!userId||typeof enabled!=='boolean')throw Object.assign(new Error('Укажи аккаунт и статус Premium'),{status:400});
    const target=await sql`SELECT id FROM kofeinik_users WHERE id=${userId} AND role='customer' LIMIT 1`;
    if(!target.length)throw Object.assign(new Error('Клиент не найден'),{status:404});
    await sql`INSERT INTO kofeinik_premium_members(user_id,enabled) VALUES(${userId},${enabled}) ON CONFLICT(user_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()`;
    return send(res,200,{ok:true,enabled});
   }
   if(action==='saveMenu'){
    const n=String(name||'').trim(),d=String(description||'').trim(),v=Number(price);
    if(!n||n.length>80||d.length>180||!Number.isFinite(v)||v<0||v>500)throw Object.assign(new Error('Проверь название, описание и цену'),{status:400});
    let rows;if(id)rows=await sql`UPDATE kofeinik_preorder_menu SET name=${n},description=${d},price=${v} WHERE id=${id} RETURNING id::text`;else rows=await sql`INSERT INTO kofeinik_preorder_menu(name,description,price,sort_order) VALUES(${n},${d},${v},(SELECT COALESCE(MAX(sort_order),0)+1 FROM kofeinik_preorder_menu)) RETURNING id::text`;
    if(!rows.length)throw Object.assign(new Error('Позиция не найдена'),{status:404});return send(res,200,{ok:true,id:rows[0].id});
   }
   if(action==='setMenuActive'){await sql`UPDATE kofeinik_preorder_menu SET active=${!!active} WHERE id=${id}`;return send(res,200,{ok:true})}
   if(action==='deleteMenu'){await sql`DELETE FROM kofeinik_preorder_menu WHERE id=${id}`;return send(res,200,{ok:true})}
   if(action==='status'){
    if(!['accepted','rejected','ready','completed'].includes(status))throw Object.assign(new Error('Неизвестный статус заказа'),{status:400});
    const expected=status==='ready'?'accepted':status==='completed'?'ready':'new';
    const rows=await sql`UPDATE kofeinik_preorders SET status=${status},status_updated_at=now() WHERE id=${id} AND status=${expected} RETURNING user_id::text,item_name,pickup_at`;
    if(!rows.length)throw Object.assign(new Error('Заказ уже обработан или не найден'),{status:409});
    if(status!=='completed'){
     const notification=status==='accepted'
      ?{title:'☕ Заказ принят!',body:'Кофейня подтвердила твой заказ. Ждём тебя!'}
      :status==='ready'
      ?{title:'☕ Твой заказ готов!',body:'Всё готово — можешь забирать заказ в кофейне.'}
      :{title:'Заказ отклонён',body:'Кофейня не смогла принять этот заказ. Открой приложение, чтобы оформить новый.'};
     await pushTo(rows[0].user_id,{...notification,url:'/',tag:'order-decision-'+id});
    }
    return send(res,200,{ok:true,status});
   }
   if(action==='clearReadyOrders'){
    const rows=await sql`DELETE FROM kofeinik_preorders WHERE status IN ('ready','completed','rejected') RETURNING id`;
    return send(res,200,{ok:true,deleted:rows.length});
   }
   throw Object.assign(new Error('Неизвестное действие'),{status:400});
  }
  const c=await customer(req),{action,pickupAt,note,items,customText}=req.body||{};
  if(action==='clearMyHistory'){
   const rows=await sql`DELETE FROM kofeinik_preorders WHERE user_id=${c.id} AND status IN ('rejected','completed') RETURNING id`;
   return send(res,200,{ok:true,deleted:rows.length});
  }
  if(action!=='create')throw Object.assign(new Error('Неизвестное действие'),{status:400});
  const access=await sql`SELECT enabled FROM kofeinik_premium_members WHERE user_id=${c.id} LIMIT 1`;
  if(access[0]?.enabled!==true)throw Object.assign(new Error('Заказы доступны только Premium-клиентам'),{status:403});
  const dt=new Date(pickupAt),now=new Date();
  const minskDay=d=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Minsk',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).filter(x=>['year','month','day'].includes(x.type)).map(x=>x.value).join('-');
  if(!orderingAvailable(now))throw Object.assign(new Error('Сейчас заказы не принимаются. Приём заказов открыт ежедневно с 09:00 до 20:00 по Минску.'),{status:403});
  if(!pickupAt||!Number.isFinite(dt.getTime())||dt.getTime()<=now.getTime()||minskDay(dt)!==minskDay(now))throw Object.assign(new Error('Заказ можно оформить только на сегодня и на время позже текущего'),{status:400});
  const pickupMinutes=minskMinutes(dt);
  if(pickupMinutes<9*60||pickupMinutes>=20*60)throw Object.assign(new Error('Время получения должно быть с 09:00 до 20:00 по Минску'),{status:400});
  const msg=String(note||'').trim(),custom=String(customText||'').trim();
  if(msg.length>300||custom.length>500)throw Object.assign(new Error('Текст слишком длинный'),{status:400});
  const clean=[];
  if(Array.isArray(items))for(const entry of items.slice(0,30)){
   const itemId=String(entry?.id||'');const qty=Math.max(1,Math.min(20,Math.floor(Number(entry?.qty)||1)));
   const found=await sql`SELECT id::text,name,price::float8 AS price FROM kofeinik_preorder_menu WHERE id=${itemId} AND active=true LIMIT 1`;
   if(!found.length)throw Object.assign(new Error('Одна из позиций больше недоступна. Обнови меню.'),{status:409});
   const old=clean.find(x=>x.id===found[0].id);if(old)old.qty=Math.min(20,old.qty+qty);else clean.push({...found[0],qty});
  }
  if(!clean.length&&!custom)throw Object.assign(new Error('Добавь напиток в корзину или опиши свой заказ'),{status:400});
  const total=clean.reduce((sum,x)=>sum+x.price*x.qty,0);
  const title=[...clean.map(x=>x.name+' × '+x.qty),custom?'Свой заказ':''].filter(Boolean).join(', ').slice(0,500);
  const rows=await sql`INSERT INTO kofeinik_preorders(user_id,item_name,price,pickup_at,note,items,custom_text,status_updated_at) VALUES(${c.id},${title},${total},${dt.toISOString()},${msg},${JSON.stringify(clean)},${custom},now()) RETURNING id::text`;
  await pushTo('__owners__',{title:'☕ Новый Premium-заказ',body:(c.nickname||'Клиент')+' · '+title+' · '+dt.toLocaleString('ru-RU',{timeZone:'Europe/Minsk'}),url:'/owner.html',tag:'order-'+rows[0].id});
  return send(res,201,{ok:true,id:rows[0].id});
 }
 throw Object.assign(new Error('Метод не поддерживается'),{status:405});
 }catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка',code:e.code})}};
