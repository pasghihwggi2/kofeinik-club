const {sql,send,user}=require('./_lib');
module.exports=async(req,res)=>{try{
 const u=user(req);if(u.role!=='customer')throw Object.assign(new Error('Недостаточно прав'),{status:403});
 if(req.method!=='POST')throw Object.assign(new Error('Метод не поддерживается'),{status:405});
 const value=req.body?.favorite_drink;
 const allowed=['','Эспрессо','Американо','Капучино','Латте','Флэт уайт','Раф','Мокка','Какао','Чай','Другое'];
 if(typeof value!=='string'||!allowed.includes(value))throw Object.assign(new Error('Выбери напиток из списка'),{status:400});
 await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS favorite_drink TEXT`;
 await sql`UPDATE kofeinik_users SET favorite_drink=${value||null} WHERE id=${u.id} AND role='customer'`;
 return send(res,200,{ok:true,favorite_drink:value||null});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
