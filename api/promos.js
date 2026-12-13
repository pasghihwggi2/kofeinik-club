const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{try{
if(req.method==='GET'){const rows=await sql`SELECT id,title,description,discount,created_at FROM kofeinik_promotions WHERE active=true ORDER BY created_at DESC`;return send(res,200,{promotions:rows})}
await owner(req);
if(req.method==='POST'){const {title,description,discount}=req.body||{};if(!String(title||'').trim())throw Object.assign(new Error('Укажите название акции'),{status:400});const rows=await sql`INSERT INTO kofeinik_promotions(title,description,discount) VALUES(${String(title).slice(0,100)},${String(description||'').slice(0,1000)},${String(discount||'').slice(0,80)}) RETURNING *`;return send(res,201,{promotion:rows[0]})}
if(req.method==='PATCH'){const {id,title,description,discount,active}=req.body||{};const rows=await sql`UPDATE kofeinik_promotions SET title=COALESCE(${title??null},title),description=COALESCE(${description??null},description),discount=COALESCE(${discount??null},discount),active=COALESCE(${active??null},active),updated_at=now() WHERE id=${id} RETURNING *`;return send(res,200,{promotion:rows[0]})}
if(req.method==='DELETE'){await sql`UPDATE kofeinik_promotions SET active=false,updated_at=now() WHERE id=${req.body?.id}`;return send(res,200,{ok:true})}
throw Object.assign(new Error('Метод не поддерживается'),{status:405});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
