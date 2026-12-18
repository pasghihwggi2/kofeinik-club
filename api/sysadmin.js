const {sql,send,sysadmin}=require('./_lib');
module.exports=async(req,res)=>{
  try{
    await sysadmin(req);
    await sql`CREATE TABLE IF NOT EXISTS kofeinik_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    if(req.method==='GET'){
      const rows=await sql`SELECT key,value,updated_at FROM kofeinik_settings WHERE key IN ('system_access','maintenance_mode')`;
      const map=Object.fromEntries(rows.map(r=>[r.key,r]));
      const access=map.system_access?.value||{};
      return send(res,200,{
        clientEnabled:access.clientEnabled===true||(access.clientEnabled===undefined&&map.maintenance_mode?.value?.enabled===true),
        ownerEnabled:access.ownerEnabled!==false,
        updatedAt:map.system_access?.updated_at||null
      });
    }
    if(req.method==='POST'){
      const {clientEnabled,ownerEnabled}=req.body||{};
      if(typeof clientEnabled!=='boolean'||typeof ownerEnabled!=='boolean')
        throw Object.assign(new Error('Нужно передать оба состояния доступа'),{status:400});
      const value={clientEnabled,ownerEnabled};
      await sql`INSERT INTO kofeinik_settings(key,value,updated_at)
        VALUES('system_access',${JSON.stringify(value)}::jsonb,now())
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
      await sql`INSERT INTO kofeinik_settings(key,value,updated_at)
        VALUES('maintenance_mode',${JSON.stringify({enabled:clientEnabled})}::jsonb,now())
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
      return send(res,200,{ok:true,...value});
    }
    throw Object.assign(new Error('Метод не поддерживается'),{status:405});
  }catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка',code:e.code})}
};