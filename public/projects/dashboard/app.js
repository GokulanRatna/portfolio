import {generate,report,services,teams,ages,csv} from './logic.js'

const $ = id=>document.getElementById(id)
function add(parent,tag,text,cls){
  const el=document.createElement(tag)
  if(text!=null) el.textContent=text
  if(cls) el.className=cls
  parent.append(el)
  return el
}
function svg(parent,tag,attrs){
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [name,value] of Object.entries(attrs)) el.setAttribute(name,value)
  parent.append(el)
  return el
}
const currency = digits=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP',maximumFractionDigits:digits,minimumFractionDigits:digits}).format
const money=currency(0)
const formats={fees:money,hours:n=>n.toLocaleString('en-GB'),rate:currency(2),outstanding:money,days:n=>n.toFixed(1)}
const labels={fees:'Fees billed',hours:'Hours worked',rate:'Fee per hour',outstanding:'Outstanding',days:'Average days to pay'}
const date=m=>new Date(2025,m,1).toLocaleDateString('en-GB',{month:'short',year:'numeric'})
let data,result,month=null,sort='fees',direction=-1,all=false,open=null,filtered=[]
const tip=$('tip')
const hide=()=>tip.hidden=true
document.addEventListener('scroll',hide,true)
document.addEventListener('keydown',e=>{if(e.key==='Escape') hide()})
document.addEventListener('pointerdown',hide)

function target(parent,label,action,selected){
  const button=add(parent,'button')
  button.setAttribute('aria-label',label)
  if(action) button.setAttribute('aria-pressed',selected)
  function show(){
    const r=button.getBoundingClientRect()
    tip.textContent=label
    tip.hidden=false
    tip.style.left=Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,r.left))+'px'
    tip.style.top=(r.top>145?r.top-tip.offsetHeight-5:r.bottom+4)+'px'
  }
  button.onmouseenter=button.onfocus=show
  button.onmouseleave=button.onblur=hide
  button.onclick=()=>{
    if(!action) return show()
    const id=button.id
    action()
    $(id).focus({preventScroll:true})
    $(id).onfocus()
  }
  return button
}
function chart(box,title,names,values,type,action,selected=-1){
  const expanded=box.querySelector('details')?.open
  const offset=box.querySelector('.scroll')?.scrollLeft||0
  box.replaceChildren()
  const heading=add(box,'h2',title)
  add(heading,'span','Example data','stack')
  if(action) add(box,'p',type==='columns'?'Select a month to filter. Select it again to clear.':'Select a service to filter or clear it.','stack')
  const max=Math.max(1,...values)
  if(type==='bars'){
    names.forEach((name,i)=>{
      const b=target(box,name+' · '+money(values[i]),action&&(()=>action(i)),selected===i)
      b.id=box.id+i
      b.className='bar'
      add(b,'span',name)
      const track=svg(b,'svg',{width:'100%',height:14,'aria-hidden':true})
      svg(track,'rect',{width:100*values[i]/max+'%',height:14,rx:4})
      add(b,'span',money(values[i]))
    })
  }else{
    const spark=type==='spark'
    const scroll=add(box,'div',null,'scroll')
    const plot=add(scroll,'div',null,'plot')
    const w=Math.max(names.length*48,scroll.clientWidth-78)
    const h=spark?60:150
    const step=w/names.length
    plot.style.width=w+74+'px'
    const canvas=svg(plot,'svg',{width:w+74,height:h+24,'aria-hidden':true})
    const unit=10**Math.floor(Math.log10(max||1))
    const ceiling=[1,2,3,4,5,6,8,10].find(n=>n*unit>=max)*unit
    for(const ratio of [0,.5,1]){
      const y=10+h*(1-ratio)
      svg(canvas,'line',{x1:72,x2:w+72,y1:y,y2:y,stroke:'var(--grid)'})
      svg(canvas,'text',{x:67,y:y+4,'text-anchor':'end'}).textContent=money(ceiling*ratio)
    }
    const points=[]
    names.forEach((name,i)=>{
      const x=72+i*step, height=h*values[i]/ceiling
      const y=h+10-height
      if(spark){
        points.push([x+step/2,y])
        svg(canvas,'circle',{cx:x+step/2,cy:y,r:3})
      }else svg(canvas,'rect',{x:x+1,y,width:step-2,height,rx:5,opacity:selected<0||selected===i?1:.48})
      const b=target(plot,name+' · '+money(values[i]),action&&(()=>action(i)),selected===i)
      b.id=box.id+i
      b.style.left=x+'px'
      b.style.width=step+'px'
      b.textContent=name.replace(' 20',' ’')
    })
    if(spark) svg(canvas,'polyline',{points:points.join(' '),fill:'none',stroke:'var(--s1)','stroke-width':2})
    scroll.scrollLeft=offset
  }
  const details=add(box,'details')
  details.open=!!expanded
  add(details,'summary','View data table')
  const table=add(details,'table')
  const head=add(table,'tr')
  add(head,'th',type==='bars'?(action?'Service':'Age'):'Month')
  add(head,'th',box.id==='age'?'Outstanding':'Fees')
  names.forEach((name,i)=>{
    const row=add(table,'tr')
    add(row,'td',name)
    add(row,'td',money(values[i]))
  })
}
function render(){
  hide()
  const length=Number($('period').value)
  const service=$('service').value
  result=report(data,length,service,$('team').value,month)
  const {current,previous,months}=result
  const start=month??months[0]
  const span=month===null?length:1
  const period=m=>date(m)+(span===1?'':' – '+date(m+span-1))
  $('range').textContent=period(start)+(previous?' compared with '+period(start-span):' · no earlier period')
  $('metrics').replaceChildren()
  for(const [key,label] of Object.entries(labels)){
    const tile=add($('metrics'),'div',null,'kpi')
    const format=formats[key]
    add(tile,'span',key==='rate'?'Average fee per hour':label)
    add(tile,'b',current[key]==null?'—':format(current[key]))
    let change='no earlier period'
    if(previous){
      if(current[key]==null||previous[key]==null) change=key==='days'?'No paid comparison':'No hours to compare'
      else{
        const diff=Number((current[key]-previous[key]).toFixed(key==='days'?1:2))
        change=diff===0?'→ Unchanged':(diff>0?'↑ Up ':'↓ Down ')+format(Math.abs(diff))
      }
    }
    add(tile,'span',change)
  }
  chart($('monthly'),'Fees per month',months.map(date),result.monthly(),'columns',i=>{
    month=month===months[i]?null:months[i]
    render()
  },months.indexOf(month))
  chart($('services'),'Fees by service',services,result.byService,'bars',i=>{
    $('service').value=service===services[i]?'':services[i]
    render()
  },services.indexOf(service))
  chart($('age'),'Outstanding invoices by age',ages,result.ageing,'bars')
  clients()
}
const keys=['fees','hours','rate','outstanding']
function clients(){
  const query=$('search').value.trim().toLowerCase()
  filtered=result.clients.filter(r=>r.client.toLowerCase().includes(query))
    .sort((a,b)=>direction*(a[sort]-b[sort])||a.client.localeCompare(b.client))
  keys.forEach((key,i)=>{
    const th=$('headers').children[i+1]
    th.setAttribute('aria-sort',sort!==key?'none':direction===1?'ascending':'descending')
    th.firstChild.textContent=labels[key]+(sort!==key?' ↕':direction===1?' ↑':' ↓')
  })
  const visible=all?filtered:filtered.slice(0,10)
  $('count').textContent=filtered.length?'Showing '+visible.length+' of '+filtered.length+' clients':'No matching clients'
  $('more').hidden=filtered.length<=10
  $('more').textContent=all?'Show top 10':'Show all'
  $('export').disabled=!filtered.length
  $('clients').replaceChildren()
  for(const r of visible){
    const row=add($('clients'),'tr')
    const b=add(add(row,'td'),'button',r.client)
    b.id=r.client.replace(' ','')
    b.setAttribute('aria-expanded',open===r.client)
    b.onclick=()=>{
      open=open===r.client?null:r.client
      clients()
      $(b.id).focus({preventScroll:true})
    }
    keys.forEach(k=>add(row,'td',formats[k](r[k])))
    if(open===r.client){
      const cell=add(add($('clients'),'tr'),'td')
      cell.colSpan=5
      const box=add(cell,'div',null,'detail')
      box.id='spark'
      chart(box,r.client+' monthly fees',result.months.map(date),result.monthly(open),'spark')
    }
  }
}
function init(){
  data=generate()
  for(const [id,list] of [['service',services],['team',teams]]){
    list.forEach(v=>add($(id),'option',v))
    $(id).onchange=render
  }
  $('period').onchange=()=>{month=null;render()}
  $('reset').onclick=()=>{
    month=open=null
    all=false
    sort='fees'
    direction=-1
    $('period').value='12'
    $('search').value=$('service').value=$('team').value=''
    render()
  }
  add($('headers'),'th','Client')
  for(const key of keys){
    add(add($('headers'),'th'),'button').onclick=()=>{
      direction=sort===key?-direction:-1
      sort=key
      clients()
    }
  }
  $('search').oninput=clients
  $('more').onclick=()=>{all=!all;clients()}
  $('export').onclick=()=>{
    const rows=[['Client','Fees (GBP)','Hours','Fee per hour (GBP)','Outstanding (GBP)'],
      ...filtered.map(r=>[r.client,r.fees,r.hours,Number(r.rate.toFixed(2)),r.outstanding])]
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}))
    a.download='example-clients.csv'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  }
  $('error').hidden=true
  $('tool').hidden=false
  render()
}
try{init()}catch{
  $('tool').hidden=true
  $('error').hidden=false
  $('error').textContent='The example data could not load. Reload the page to try again.'
}
