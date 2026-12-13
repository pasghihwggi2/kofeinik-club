const {sql,send,user}=require('./_lib');
module.exports=async(req,res)=>{try{
 if(req.method!=='POST')throw Object.assign(new Error('Метод не поддерживается'),{status:405});
 const u=user(req);if(u.role!=='customer')throw Object.assign(new Error('Недостаточно прав'),{status:403});
 const avatar=req.body?.avatar_data;
 if(avatar!==null&&avatar!==undefined&&(typeof avatar!=='string'||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)||avatar.length>500000))throw Object.assign(new Error('Фото слишком большое или имеет неподдерживаемый формат'),{status:400});
 await sql`ALTER TABLE kofeinik_users ADD COLUMN IF NOT EXISTS avatar_data TEXT`;
 await sql`UPDATE kofeinik_users SET avatar_data=${avatar||null} WHERE id=${u.id} AND role='customer'`;
 return send(res,200,{ok:true});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
