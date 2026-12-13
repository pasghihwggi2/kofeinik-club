const {sql,send,only,hash,verify,sign}=require('./_lib');
module.exports=async(req,res)=>{try{
only(req,'POST');const {action,nickname,password}=req.body||{};const nick=String(nickname||'').trim().toLowerCase();
if(!/^[a-z0-9_]{3,24}$/.test(nick))throw Object.assign(new Error('Ник: 3–24 символа, латиница, цифры и _'),{status:400});
if(typeof password!=='string'||password.length<8||password.length>128)throw Object.assign(new Error('Пароль должен содержать от 8 до 128 символов'),{status:400});
if(action==='register'){
const rows=await sql`INSERT INTO kofeinik_users(nickname,password_hash,role) VALUES(${nick},${hash(password)},'customer') ON CONFLICT(nickname) DO NOTHING RETURNING id,nickname,role,qr_token`;
if(!rows.length)throw Object.assign(new Error('Этот ник уже занят'),{status:409});
await sql`INSERT INTO kofeinik_balances(user_id) VALUES(${rows[0].id})`;
return send(res,201,{token:sign({id:rows[0].id,nickname:nick,role:'customer'}),user:rows[0]});
}
if(action==='login'){
const rows=await sql`SELECT id,nickname,role,qr_token,password_hash FROM kofeinik_users WHERE nickname=${nick} LIMIT 1`;
if(!rows.length||!verify(password,rows[0].password_hash))throw Object.assign(new Error('Неверный ник или пароль'),{status:401});
const u=rows[0];return send(res,200,{token:sign({id:u.id,nickname:u.nickname,role:u.role}),user:{id:u.id,nickname:u.nickname,role:u.role,qr_token:u.qr_token}});
}
throw Object.assign(new Error('Неизвестное действие'),{status:400});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
