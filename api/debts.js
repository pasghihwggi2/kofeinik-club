const {sql,send,user,customer,owner}=require('./_lib');
async function setup(){
  await sql\`CREATE TABLE IF NOT EXISTS kofeinik_debt_notebooks (user_id UUID PRIMARY KEY REFERENCES kofeinik_users(id) ON DELETE CASCADE, enabled BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())\`;
  await sql\`CREATE TABLE IF NOT EXISTS kofeinik_debt_notes (id BIGSERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES kofeinik_users(id) ON DELETE CASCADE, note TEXT NOT NULL CHECK(length(note)>0 AND length(note)<=500), created_at TIMESTAMPTZ NOT NULL DEFAULT now())\`;
}
module.exports=async(req,res)=>{
 try{
  await setup();
  if(req.method==='GET'){
   const p=user(req);
   if(p.role==='owner'){
    await owner(req);
    const userId=String(req.query?.userId||'');
    if(!userId)throw Object.assign(new Error('Укажи аккаунт клиента'),{status:400});
    const target=await sql\`SELECT id FROM kofeinik_users WHERE id=\${userId} AND role='customer' LIMIT 1\`;
    if(!target.length)throw Object.assign(new Error('Клиент не найден'),{status:404});
    const [state,entries]=await Promise.all([
     sql\`SELECT enabled FROM kofeinik_debt_notebooks WHERE user_id=\${userId} LIMIT 1\`,
     sql\`SELECT id::text,note,created_at FROM kofeinik_debt_notes WHERE user_id=\${userId} ORDER BY created_at DESC,id DESC LIMIT 100\`
    ]);
    return send(res,200,{enabled:state[0]?.enabled===true,entries});
   }
   const c=await customer(req);
   const [state,entries]=await Promise.all([
    sql\`SELECT enabled FROM kofeinik_debt_notebooks WHERE user_id=\${c.id} LIMIT 1\`,
    sql\`SELECT id::text,note,created_at FROM kofeinik_debt_notes WHERE user_id=\${c.id} ORDER BY created_at DESC,id DESC LIMIT 100\`
   ]);
   const enabled=state[0]?.enabled===true;
   return send(res,200,{enabled,entries:enabled?entries:[]});
  }
  if(req.method==='POST'){
   await owner(req);
   const {action,userId,note,enabled,noteId}=req.body||{};
   if(!userId)throw Object.assign(new Error('Не указан аккаунт клиента'),{status:400});
   const target=await sql\`SELECT id FROM kofeinik_users WHERE id=\${userId} AND role='customer' LIMIT 1\`;
   if(!target.length)throw Object.assign(new Error('Клиент не найден'),{status:404});
   if(action==='toggle'){
    if(typeof enabled!=='boolean')throw Object.assign(new Error('Не указан статус тетрадочки'),{status:400});
    await sql\`INSERT INTO kofeinik_debt_notebooks(user_id,enabled) VALUES(\${userId},\${enabled}) ON CONFLICT(user_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()\`;
    return send(res,200,{ok:true,enabled});
   }
   if(action==='add'){
    const value=String(note||'').trim();
    if(!value||value.length>500)throw Object.assign(new Error('Запись должна содержать от 1 до 500 символов'),{status:400});
    await sql\`INSERT INTO kofeinik_debt_notes(user_id,note) VALUES(\${userId},\${value})\`;
    return send(res,200,{ok:true});
   }
   if(action==='delete'){
    if(!noteId)throw Object.assign(new Error('Не указана запись'),{status:400});
    const rows=await sql\`DELETE FROM kofeinik_debt_notes WHERE id=\${noteId} AND user_id=\${userId} RETURNING id\`;
    if(!rows.length)throw Object.assign(new Error('Запись не найдена'),{status:404});
    return send(res,200,{ok:true});
   }
   throw Object.assign(new Error('Неизвестное действие'),{status:400});
  }
  throw Object.assign(new Error('Метод не поддерживается'),{status:405});
 }catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка',code:e.code})}
};
