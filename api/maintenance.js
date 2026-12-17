const {sql,send,owner}=require('./_lib');

module.exports=async(req,res)=>{
  try{
    await sql\`CREATE TABLE IF NOT EXISTS kofeinik_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )\`;
    if(req.method==='GET'){
      const rows=await sql\`SELECT value FROM kofeinik_settings WHERE key='maintenance_mode' LIMIT 1\`;
      const settings=rows[0]?.value||{enabled:false};
      return send(res,200,{enabled:settings.enabled===true,message:'Скоро всё заработает!'});
    }
    if(req.method==='POST'){
      await owner(req);
      const enabled=req.body?.enabled;
      if(typeof enabled!=='boolean')throw Object.assign(new Error('Укажи состояние технического перерыва'),{status:400});
      await sql\`INSERT INTO kofeinik_settings(key,value,updated_at)
        VALUES('maintenance_mode',\${JSON.stringify({enabled})}::jsonb,now())
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()\`;
      return send(res,200,{ok:true,enabled});
    }
    throw Object.assign(new Error('Метод не поддерживается'),{status:405});
  }catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}
};
