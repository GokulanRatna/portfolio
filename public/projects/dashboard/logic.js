export const services = ['Accounts','Tax','Payroll','Bookkeeping']
export const teams = ['Team A','Team B','Team C','Team D']
export const ages = ['0–30 days','31–60 days','61–90 days','Over 90 days']
const day = 86400000
const today = Date.UTC(2026,11,31)
export function generate(){
  let seed = 417
  const rand = n => Math.floor(n * ((seed = Math.imul(seed,1664525)+1013904223 >>> 0)/4294967296))
  const rows = []
  for(let month=0; month<24; month++){
    for(let i=0; i<48; i++){
      const client = 'Client '+String(i+1).padStart(2,'0')
      services.forEach((service,j)=>{
        if(rand(100) >= [28,month%12===0?95:18,55,62][j]) return
        const issue = Date.UTC(2025,month,1+rand(28))
        const age = (today-issue)/day
        const delay = 3+rand(53)
        const paid = delay<=age && rand(100)>=3 ? issue+delay*day : null
        const hours = 1+rand([14,10,4,7][j])
        const net = hours*([90,110,45,55][j]+rand(21))
        rows.push({month,client,team:teams[i%4],service,issue,paid,hours,net,age})
      })
    }
  }
  return rows
}
export function totals(rows){
  let fees=0,hours=0,outstanding=0,days=0,count=0
  for(const r of rows){
    fees+=r.net
    hours+=r.hours
    if(r.paid===null) outstanding+=r.net
    else { days+=(r.paid-r.issue)/day; count++ }
  }
  return {fees,hours,rate:hours?fees/hours:null,outstanding,days:count?days/count:null}
}
export function report(data,length,service='',team='',month=null){
  const months = Array.from({length},(_,i)=>24-length+i)
  const start = month ?? months[0]
  const size = month===null?length:1
  const base = data.filter(r=>(!team||team===r.team)&&(!service||service===r.service))
  const range = from => base.filter(r=>r.month>=from && r.month<from+size)
  const rows = range(start)
  const monthly = client => months.map(m=>totals(base.filter(r=>r.month===m&&(!client||client===r.client))).fees)
  return {
    current:totals(rows), previous:start<size?null:totals(range(start-size)),
    months, monthly,
    byService:services.map(s=>totals(rows.filter(r=>r.service===s)).fees),
    ageing:ages.map((_,i)=>totals(rows.filter(r=>[30,60,90,Infinity].findIndex(limit=>r.age<=limit)===i)).outstanding),
    clients:[...new Set(rows.map(r=>r.client))].map(client=>({client,...totals(rows.filter(r=>r.client===client))}))
  }
}
export function csv(rows){
  return rows.map(row=>row.map(v=>typeof v==='string'?
    '"'+v.replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"':v).join(',')).join('\r\n')
}
