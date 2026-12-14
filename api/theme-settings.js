const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{try{
await sql`CREATE TABLE IF NOT EXISTS kofeinik_app_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)`;
await sql`INSERT INTO kofeinik_app_settings(key,value) VALUES ('new_year_theme_enabled','true') ON CONFLICT(key) DO NOTHING`;
if(req.method==='GET'){const rows=await sql`SELECT value FROM kofeinik_app_settings WHERE key='new_year_theme_enabled' LIMIT 1`;return send(res,200,{newYearEnabled:rows[0]?.value==='true'})}
if(req.method==='POST'){await owner(req);const enabled=req.body?.newYearEnabled;if(typeof enabled!=='boolean')throw Object.assign(new Error('Укажи состояние новогодней темы'),{status:400});await sql`INSERT INTO kofeinik_app_settings(key,value) VALUES ('new_year_theme_enabled',${String(enabled)}) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`;return send(res,200,{ok:true,newYearEnabled:enabled})}
throw Object.assign(new Error('Метод не поддерживается'),{status:405});
}catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка'})}};
