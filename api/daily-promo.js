const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{try{
await sql`ALTER TABLE kofeinik_promotions ADD COLUMN IF NOT EXISTS image_data TEXT`;
await sql`ALTER TABLE kofeinik_promotions ADD COLUMN IF NOT EXISTS is_daily BOOLEAN NOT NULL DEFAULT false`;
if(req.method==='GET'){
const rows=await sql`SELECT id,title,description,discount,image_data,created_at FROM kofeinik_promotions WHERE active=true AND is_daily=true ORDER BY created_at DESC LIMIT 1`;
return send(res,200,{promotion:rows[0]||null});
}
await owner(req);
if(req.method==='POST'){
const {title,description,discount,image_data}=req.body||{};
if(!String(title||'').trim())throw Object.assign(new Error('Укажите название акции дня'),{status:400});
if(image_data && (!/^data:image\/(jpeg|png|webp);base64,/.test(image_data)||image_data.length>1500000))throw Object.assign(new Error('Изображение слишком большое или неподдерживаемое'),{status:400});
const rows=await sql`WITH disabled AS (
UPDATE kofeinik_promotions SET active=false,updated_at=now() WHERE is_daily=true AND active=true RETURNING image_data
), inserted AS (
INSERT INTO kofeinik_promotions(title,description,discount,image_data,is_daily,active)
VALUES(${String(title).trim().slice(0,100)},${String(description||'').slice(0,1000)},${String(discount||'').slice(0,80)},COALESCE(${image_data||null},(SELECT image_data FROM disabled LIMIT 1)),true,true)
RETURNING id,title,description,discount,image_data,created_at
) SELECT * FROM inserted`;
return send(res,201,{promotion:rows[0]});
}
if(req.method==='DELETE'){
await sql`UPDATE kofeinik_promotions SET active=false,updated_at=now() WHERE is_daily=true AND active=true`;
return send(res,200,{ok:true});
}
throw Object.assign(new Error('Метод не поддерживается'),{status:405});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
