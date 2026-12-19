const {sql,send,owner}=require('./_lib');
module.exports=async(req,res)=>{
  try{
    if(req.method!=='GET')throw Object.assign(new Error('Метод не поддерживается'),{status:405});
    await owner(req);
    await sql`CREATE TABLE IF NOT EXISTS kofeinik_daily_activity (user_id UUID NOT NULL REFERENCES kofeinik_users(id) ON DELETE CASCADE, activity_date DATE NOT NULL, PRIMARY KEY(user_id,activity_date))`;
    const raw=Number(req.query?.days??7),days=[0,1,7,30].includes(raw)?raw:7;
    const [base,ledger,coffee,trend]=await Promise.all([
      sql`SELECT
        COUNT(*) FILTER(WHERE role='customer')::int AS clients,
        COUNT(*) FILTER(WHERE role='customer' AND (${days}=0 OR (${days}=1 AND (created_at AT TIME ZONE 'Europe/Minsk')::date=(now() AT TIME ZONE 'Europe/Minsk')::date) OR (${days}>1 AND created_at >= now()- (${days}-1)*interval '1 day')))::int AS new_clients,
        COALESCE((SELECT SUM(points)::int FROM kofeinik_balances),0)::int AS balance
        FROM kofeinik_users`,
      sql`SELECT
        COUNT(*)::int AS operations,
        COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0)::int AS credited,
        COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0)::int AS debited
        FROM kofeinik_ledger
        WHERE ${days}=0 OR created_at >= now()-${days}*interval '1 day'`,
      sql`SELECT
        COUNT(*)::int AS card_users,
        COALESCE(SUM(stamps),0)::int AS stamps,
        COALESCE(SUM(rewards),0)::int AS rewards,
        COALESCE(SUM(rewards),0)::int AS rewards_total,
        COALESCE(SUM(5-stamps),0)::int AS remaining_stamps
        FROM kofeinik_coffee_cards`,
      sql`WITH dates AS (
        SELECT generate_series((now() AT TIME ZONE 'Europe/Minsk')::date-29,(now() AT TIME ZONE 'Europe/Minsk')::date,interval '1 day')::date AS day
      )
      SELECT to_char(d.day,'DD.MM') AS label,
        COALESCE(SUM(CASE WHEN l.delta>0 THEN l.delta ELSE 0 END),0)::int AS credited,
        COALESCE(SUM(CASE WHEN l.delta<0 THEN -l.delta ELSE 0 END),0)::int AS debited
      FROM dates d LEFT JOIN kofeinik_ledger l ON (l.created_at AT TIME ZONE 'Europe/Minsk')::date=d.day
      WHERE ${days}=0 OR d.day >= (now() AT TIME ZONE 'Europe/Minsk')::date-${Math.max(1,days-1)}
      GROUP BY d.day ORDER BY d.day`
    ]);
    const active=await sql`SELECT COUNT(*)::int AS active_today FROM kofeinik_daily_activity WHERE activity_date=(now() AT TIME ZONE 'Europe/Minsk')::date`;
    const b=base[0]||{},l=ledger[0]||{},c=coffee[0]||{};
    return send(res,200,{summary:{
      clients:Number(b.clients||0),newClients:Number(b.new_clients||0),balance:Number(b.balance||0),
      operations:Number(l.operations||0),credited:Number(l.credited||0),debited:Number(l.debited||0),
      activeToday:Number(active[0]?.active_today||0),cardUsers:Number(c.card_users||0),
      stamps:Number(c.stamps||0),rewards:Number(c.rewards||0),rewardsTotal:Number(c.rewards_total||0),
      remainingStamps:Number(c.remaining_stamps||0)
    },trend});
  }catch(e){send(res,e.status||500,{error:e.message||'Внутренняя ошибка',code:e.code})}
};