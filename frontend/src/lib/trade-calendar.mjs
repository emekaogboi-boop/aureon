// UTC close-date calendar. Full position net is attributed to its final close date,
// not an intraday cashflow statement. Open/incomplete records never enter totals.
export function monthBounds(month) {
  if(typeof month!=="string"||!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))return null;
  const [y,m]=month.split("-").map(Number);
  return {start:new Date(Date.UTC(y,m-1,1)).toISOString(),end:new Date(Date.UTC(y,m,1)).toISOString()};
}
export function shiftMonth(month,offset){
  const bounds=monthBounds(month);
  if(!bounds)return month;
  const d=new Date(bounds.start);d.setUTCMonth(d.getUTCMonth()+offset);
  return d.toISOString().slice(0,7);
}
export function calendarWeeks(month,rows) {
  const bounds=monthBounds(month);
  if(!bounds)return [];
  const grouped=new Map();
  for(const r of rows){
    if(r.status!=="CLOSED"||r.pnl===null||r.pnl===undefined||r.pnl===""||!Number.isFinite(Number(r.pnl)))continue;
    const time=Date.parse(r.closed_at_utc);
    if(!Number.isFinite(time)||time<Date.parse(bounds.start)||time>=Date.parse(bounds.end))continue;
    const key=new Date(time).toISOString().slice(0,10);
    if(!grouped.has(key))grouped.set(key,[]);
    grouped.get(key).push(r);
  }
  const date=new Date(bounds.start);
  const days=new Date(Date.parse(bounds.end)-86400000).getUTCDate();
  const offset=(date.getUTCDay()+6)%7;
  const cells=Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>{
    const day=i-offset+1;
    if(day<1||day>days)return null;
    const key=month+"-"+String(day).padStart(2,"0");
    const rows=grouped.get(key)??[];
    return {key,day,rows,...calendarTotal(rows)};
  });
  return Array.from({length:cells.length/7},(_,i)=>{
    const days=cells.slice(i*7,i*7+7);
    return {days,...calendarTotal(days.flatMap(d=>d?.rows??[]))};
  });
}
export function calendarTotal(rows) {
  const currencies=new Set(rows.map(r=>r.currency).filter(Boolean));
  const currency=currencies.size===1&&rows.every(r=>r.currency=== [...currencies][0])?[...currencies][0]:null;
  return {count:rows.length,net:rows.length&&currency?rows.reduce((n,r)=>n+Number(r.pnl),0):null,currency,
    wins:rows.filter(r=>Number(r.pnl)>0).length,losses:rows.filter(r=>Number(r.pnl)<0).length};
}
