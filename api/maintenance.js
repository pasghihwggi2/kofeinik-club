const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{
  try{
    await sql`CREATE TABLE IF NOT EXISTS kofeinik_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    if(req.method==='GET'){
      const rows=await sql`SELECT key,value FROM kofeinik_settings WHERE key IN ('system_access','maintenance_mode')`;
      const map=Object.fromEntries(rows.map(r=>[r.key,r.value]));
      const access=map.system_access||{};
      return send(res,200,{
        enabled:access.clientEnabled===true||(access.clientEnabled===undefined&&map.maintenance_mode?.enabled===true),
        ownerEnabled:access.ownerEnabled!==false
      });
    }
    if(req.method==='POST'){
      await owner(req);
      const enabled=req.body?.enabled;
      if(typeof enabled!=='boolean')throw Object.assign(new Error('Укажи состояние технического перерыва'),{status:400});
      const rows=await sql`SELECT value FROM kofeinik_settings WHERE key='system_access' LIMIT 1`;
      const current=rows[0]?.value||{};
      await sql`INSERT INTO kofeinik_settings(key,value,updated_at)
        VALUES('system_access',${JSON.stringify({...current,clientEnabled:enabled,ownerEnabled:current.ownerEnabled!==false})}::jsonb,now())
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
      await sql`INSERT INTO kofeinik_settings(key,value,updated_at)
        VALUES('maintenance_mode',${JSON.stringify({enabled})}::jsonb,now())
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
      return send(res,200,{ok:true,enabled});
    }
    throw Object.assign(new Error('Метод не поддерживается'),{status:405});
  }catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка',code:e.code})}
};