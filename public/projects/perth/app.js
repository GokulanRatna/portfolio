import {decode,predict,middle,km} from './logic.js'

const $=id=>document.getElementById(id)
const number=n=>Math.round(n).toLocaleString('en-GB')
const money=n=>'$'+number(n)
const signed=n=>(n<0?'−':n>0?'+':'')+money(Math.abs(n))
function add(parent,tag,text=''){
  const node=document.createElement(tag)
  node.textContent=text
  parent.append(node)
  return node
}
function table(id,headers,rows){
  const t=document.createElement('table')
  const head=add(add(t,'thead'),'tr')
  headers.forEach(h=>add(head,'th',h))
  const body=add(t,'tbody')
  for(const values of rows){
    const tr=add(body,'tr')
    values.forEach(v=>add(tr,'td',v))
  }
  $(id).replaceChildren(t)
}
const tip=$('tip')
function show(text,x,y){
  tip.textContent=text
  tip.hidden=false
  tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-4,x+10))+'px'
  tip.style.top=Math.max(4,y-tip.offsetHeight-10)+'px'
}
function hide(){tip.hidden=true}
window.addEventListener('scroll',hide,true)
document.addEventListener('pointerdown',hide)
document.addEventListener('keydown',e=>{if(e.key==='Escape') hide()})

function chart(id,height){
  const host=$(id), width=Math.max(280,host.clientWidth) // width is 0 until styles load
  host.replaceChildren()
  function draw(tag,attrs,text=''){
    const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [key,value] of Object.entries(attrs)) n.setAttribute(key,value)
    n.textContent=text
    ;(tag==='svg'?host:svg).append(n)
    return n
  }
  const svg=draw('svg',{height,role:'group','aria-label':id==='bars'?'Estimate differences':'Mean absolute error'})
  function inspect(n,label){
    n.setAttribute('aria-label',label)
    n.setAttribute('tabindex',0)
    n.setAttribute('role','img')
    n.onfocus=()=>{
      const r=n.getBoundingClientRect()
      show(label,r.x+r.width/2,r.y)
    }
    n.onpointermove=n.onclick=e=>show(label,e.clientX,e.clientY)
    n.onblur=n.onpointerleave=hide
  }
  return {width,draw,inspect}
}

function bars(values){
  const {width,draw,inspect}=chart('bars',250)
  const zero=width/2, max=Math.max(1,...values.map(v=>Math.abs(v[1])))
  draw('line',{x1:zero,x2:zero,y1:0,y2:250,stroke:'var(--grid)','stroke-width':2})
  values.forEach(([name,value],i)=>{
    const y=i*50, len=Math.abs(value)/max*(zero-3)
    draw('text',{x:0,y:y+15},name)
    draw('text',{x:width,y:y+15,'text-anchor':'end',class:'value'},signed(value))
    draw('rect',{x:value<0?zero-len:zero,y:y+24,width:len,height:12,rx:5,fill:'var(--s1)'})
    inspect(draw('rect',{x:0,y,width,height:48,fill:'transparent'}),name+' · '+signed(value)+' AUD')
  })
}

function line(curve,k){
  const {width,draw,inspect}=chart('curve',210)
  const x=i=>52+(width-66)*(i-1)/29, y=v=>16+(100000-v)/200
  for(const v of [70000,80000,90000,100000]){
    draw('line',{x1:50,x2:width,y1:y(v),y2:y(v),stroke:'var(--grid)'})
    draw('text',{x:0,y:y(v)+4},'$'+v/1000+'k')
  }
  draw('polyline',{points:curve.map(([i,v])=>[x(i),y(v)].join(',')).join(' '),fill:'none',stroke:'var(--s1)','stroke-width':2})
  for(const i of [1,5,10,15,20,25,30]) draw('text',{x:x(i),y:190,'text-anchor':'middle'},i)
  const marker=draw('circle',{r:5,fill:'var(--s1)',stroke:'var(--text)','stroke-width':2})
  function mark(i){
    marker.setAttribute('cx',x(i))
    marker.setAttribute('cy',y(curve[i-1][1]))
  }
  mark(k)
  const hit=draw('rect',{x:40,y:0,width:width-40,height:200,fill:'transparent',role:'slider',tabindex:0,'aria-label':'Inspect error by k','aria-valuemin':1,'aria-valuemax':30})
  let index=k
  function select(i,visible=true){
    index=Math.max(1,Math.min(30,i))
    const label='k = '+index+' · '+money(curve[index-1][1])+' AUD'
    hit.setAttribute('aria-valuenow',index)
    hit.setAttribute('aria-valuetext',label)
    if(visible){
      const rect=hit.getBoundingClientRect()
      show(label,rect.left-40+x(index),rect.top+y(curve[index-1][1]))
    }
  }
  select(k,false)
  hit.onfocus=()=>select(index)
  hit.onblur=hit.onpointerleave=hide
  hit.onpointermove=hit.onclick=e=>select(1+Math.round((e.clientX-hit.getBoundingClientRect().left-12)*29/(width-66)))
  hit.onkeydown=e=>{
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:1,ArrowDown:-1,Home:-30,End:30}[e.key]
    if(delta){e.preventDefault();select(index+delta)}
  }
  return mark
}

function mapView(sales,suburbs,move){
  const base=$('base'), overlay=$('overlay')
  const rows=sales.map(s=>s.row)
  const bounds=i=>[Math.min(...rows.map(r=>r[i])),Math.max(...rows.map(r=>r[i]))]
  const [south,north]=bounds(0),[west,east]=bounds(1),[low,high]=bounds(7)
  const cos=Math.cos((south+north)*Math.PI/360)
  let project,invert
  function resize(){
    const w=base.clientWidth,h=base.clientHeight,d=devicePixelRatio
    for(const c of [base,overlay]){
      c.width=w*d
      c.height=h*d
      c.getContext('2d').scale(d,d)
    }
    const scale=Math.min((w-28)/((east-west)*cos),(h-28)/(north-south))
    const left=(w-(east-west)*scale*cos)/2,top=(h-(north-south)*scale)/2
    project=([a,b])=>[left+(b-west)*scale*cos,top+(north-a)*scale]
    invert=(x,y)=>[north-(y-top)/scale,west+(x-left)/(scale*cos)]
    const ctx=base.getContext('2d')
    for(const row of rows){
      const [x,y]=project(row)
      ctx.fillStyle='hsl(211 78% '+(54+42*Math.log(row[7]/low)/Math.log(high/low))+'%)'
      ctx.fillRect(x-1,y-1,2,2)
    }
    ctx.font='12px system-ui'
    ctx.lineWidth=3
    ctx.strokeStyle=getComputedStyle(base).getPropertyValue('--bg')
    ctx.fillStyle=getComputedStyle(base).getPropertyValue('--text')
    const boxes=[]
    for(const name of ['Fremantle','Rockingham','Armadale','Joondalup','Scarborough','North Perth','Ellenbrook','Kalamunda']){
      const suburb=suburbs.find(s=>s[0]===name)
      if(!suburb) continue
      const [x,y]=project(suburb.slice(1)), len=ctx.measureText(name).width
      const a=Math.max(3,Math.min(w-len-3,x+(x<w/2?-len-5:5)))
      for(const b of [y+4,y-14,y+22]){
        if(b<13||b>h-4||boxes.some(([l,r,t])=>a<r+4&&a+len+4>l&&Math.abs(b-t)<17)) continue
        boxes.push([a,a+len,b])
        ctx.strokeText(name,a,b)
        ctx.fillText(name,a,b)
        break
      }
    }
  }
  function highlight(house,matches){
    const ctx=overlay.getContext('2d')
    ctx.clearRect(0,0,overlay.width,overlay.height)
    ctx.strokeStyle='#fff'
    ctx.lineWidth=2
    for(const {row} of matches){
      ctx.beginPath()
      ctx.arc(...project(row),5,0,Math.PI*2)
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(...project(house))
    ctx.rotate(Math.PI/4)
    ctx.fillStyle=getComputedStyle(base).getPropertyValue('--s2')
    ctx.fillRect(-6,-6,12,12)
    ctx.strokeRect(-6,-6,12,12)
    ctx.restore()
  }
  function probe(e){
    const point=invert(e.offsetX,e.offsetY)
    let best=Infinity, sale
    for(const row of rows){
      const d=km(point,row)
      if(d<best){best=d;sale=row}
    }
    const [x,y]=project(sale)
    if(Math.hypot(e.offsetX-x,e.offsetY-y)<18)
      show(money(sale[7])+' AUD · '+sale[4]+' beds · '+sale[2]+' m² · built '+sale[6],e.clientX,e.clientY)
    else hide()
    return point
  }
  overlay.onpointermove=probe
  overlay.onpointerleave=hide
  overlay.onclick=e=>move(probe(e))
  return {resize,highlight}
}

function start(m,sales){
  const {suburbs,holdout:h}=m
  const suburb=$('suburb')
  suburbs.forEach(([name],i)=>add(suburb,'option',name).value=i)
  const custom=add(suburb,'option','Custom spot')
  custom.disabled=custom.hidden=true
  suburb.selectedIndex=suburbs.findIndex(s=>s[0]==='North Perth')
  let house=[0,0,160,500,3,2,1990], k=m.k
  let current, differences, mark, timer, announcement
  function choose(){
    const [name,a,b]=suburbs[suburb.selectedIndex]
    house[0]=a
    house[1]=b
    $('place').textContent=name
  }
  choose()
  suburb.onchange=()=>{choose();update()}
  const map=mapView(sales,suburbs,point=>{
    ;[house[0],house[1]]=point
    const nearest=suburbs.reduce((a,b)=>km(point,a.slice(1))<=km(point,b.slice(1))?a:b)
    custom.textContent='Custom spot near '+nearest[0]
    custom.selected=true
    $('place').textContent=custom.textContent
    update()
  })
  for(const [name,i,min,max] of [['Bedrooms',4,1,7],['Bathrooms',5,1,5],['Floor area (m²)',2,40,600],['Land area (m²)',3,80,10000],['Build year',6,1900,2017],['Neighbours (k)',7,1,30]]){
    const label=add($('fields'),'label')
    label.className='field'
    const value=add(add(label,'span',name),'b')
    const input=add(label,'input')
    const log=i===3
    const encode=n=>log?Math.log(n):n
    Object.assign(input,{type:'range',min:encode(min),max:encode(max),step:log?'any':1,value:encode(house[i]??k)})
    input.setAttribute('aria-label',name)
    function read(){
      const n=log?Math.round(Math.exp(input.valueAsNumber)):input.valueAsNumber
      if(i===7) k=n
      else house[i]=n
      value.textContent=i===6?String(n):number(n)
      input.setAttribute('aria-valuetext',value.textContent)
    }
    read()
    input.oninput=()=>{
      read()
      if(!timer) timer=requestAnimationFrame(()=>{timer=0;update()})
    }
  }
  for(const [name,value] of [['Typical error (median)',h.median_pct_err+'%'],['Mean absolute error (AUD)',money(h.mae)],['R squared',h.r2],['Sales held out',number(h.n)]]){
    const item=add($('stats'),'div')
    item.className='kpi'
    add(item,'span',name)
    add(item,'b',value)
  }
  table('errors',['k','Mean absolute error (AUD)'],h.curve.map(([i,v])=>[i,money(v)]))
  function update(){
    current=predict(sales,m,house,k)
    const {price,matches}=current
    $('price').textContent=money(Math.round(price/1000)*1000)
    $('range').textContent=middle(matches).map(money).join(' – ')
    clearTimeout(announcement)
    announcement=setTimeout(()=>{
      $('announcement').textContent='Estimated price '+$('price').textContent+' AUD. Middle half of similar sales '+$('range').textContent
    },350)
    map.highlight(house,matches)
    table('sales',['km','Beds','Baths','Floor (m²)','Land (m²)','Built','Price (AUD)'],matches.map(({row:r})=>
      [km(house,r).toFixed(1),r[4],r[5],r[2],number(r[3]),r[6],money(r[7])]))
    differences=[['One more bedroom',4,1],['One more bathroom',5,1],['20 m² more floor',2,20],['100 m² more land',3,100],['Built 10 years later',6,10]].map(([label,i,n])=>{
      const copy=house.slice()
      copy[i]+=n
      return [label,Math.round(predict(sales,m,copy,k).price-price)]
    })
    bars(differences)
    table('diff',['Change','Difference (AUD)'],differences.map(([name,v])=>[name,signed(v)]))
    $('caption').textContent='Mean absolute error by number of neighbours · k = '+k+' · '+money(h.curve[k-1][1])+' AUD'
    mark(k)
  }
  $('tool').hidden=false
  function resize(){
    map.resize()
    mark=line(h.curve,k)
    if(current){
      map.highlight(house,current.matches)
      bars(differences)
    }
  }
  resize()
  update()
  new ResizeObserver(resize).observe($('map'))
  $('status').hidden=true
}

async function load(file){
  const response=await fetch(file)
  if(!response.ok) throw Error(file)
  return file.endsWith('json')?response.json():response.arrayBuffer()
}
try{
  const [m,buffer]=await Promise.all([load('meta.json'),load('sales.bin')])
  start(m,decode(buffer,m))
}catch{
  $('tool').hidden=true
  $('status').textContent='Could not load the Perth sales. Reload the page to try again.'
}
