import {flows,score,metrics,effects} from './logic.js'

const $ = id => document.getElementById(id)
const pct = p => (100*p).toFixed(2)+'%'
const number = n => n.toLocaleString('en-GB',{maximumFractionDigits:6})
function add(parent,tag,text,cls) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  parent.append(node)
  return node
}
let delay
function announce(text) {
  clearTimeout(delay)
  delay = setTimeout(()=> $('announcement').textContent = text,400)
}
function kpis(id,labels,values) {
  $(id).replaceChildren()
  labels.forEach((label,i)=>{
    const box = add($(id),'div',undefined,'kpi')
    add(box,'span',label)
    add(box,'b',values[i])
  })
}

const tip = document.querySelector('.tip')
function hide() { tip.hidden = true }
window.addEventListener('scroll',hide,true)
document.addEventListener('pointerdown',hide)
document.addEventListener('keydown',e=>{ if(e.key==='Escape') hide() })

function chart(id,label,data) {
  const root = $(id)
  const details = add(root,'details')
  add(details,'summary','View data table')
  const table = add(details,'table')
  const head = add(table,'tr')
  add(head,'th',id==='types'?'Attack type':'Model')
  add(head,'th',label)
  const axis = add(root,'div',undefined,'axis')
  for(const tick of [0,25,50,75,100]) add(axis,'span',tick+'%')
  root.prepend(axis)
  for(const [name,value,extra] of data) {
    const text = value.toFixed(2)+'%'
    const row = add(root,'button',undefined,'bar')
    root.insertBefore(row,details)
    add(row,'span',name)
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('aria-hidden','true')
    const rect = document.createElementNS(svg.namespaceURI,'rect')
    rect.setAttribute('width',value+'%')
    rect.setAttribute('height','12')
    rect.setAttribute('rx','5')
    svg.append(rect)
    row.append(svg)
    add(row,'strong',text)
    const tr = add(table,'tr')
    add(tr,'td',name)
    add(tr,'td',text)
    function show() {
      const box = row.getBoundingClientRect()
      tip.textContent = name+' · '+label+' '+text+(extra?' · '+extra:'')
      tip.hidden = false
      tip.style.left = Math.max(8,box.right-tip.offsetWidth)+'px'
      tip.style.top = (box.top>tip.offsetHeight+8?box.top-tip.offsetHeight:box.bottom)+'px'
    }
    row.onmouseenter = row.onfocus = row.onclick = show
    row.onmouseleave = row.onblur = hide
  }
}
chart('models','Test accuracy',[
  ['DNN',84.33],['SimpleRNN',84.52],['Bidirectional SimpleRNN',90.17],
  ['LSTM',87.95],['Bidirectional LSTM',86.86],['Bidirectional LSTM with CGAN data',88.62]
])

function setup(m) {
  const samples = flows(m), test = m.test
  let t = 50, original, flow, timer
  const scores = []
  const verdict = p => p*100>=t?'▲ Attack':'○ Normal'
  function replay() {
    let caught=0, missed=0, falseAlarms=0
    $('rows').replaceChildren()
    scores.forEach((p,i)=>{
      const f = samples[i], attack = f.category!=='Normal', flag = p*100>=t
      if(attack) flag ? caught++ : missed++
      else if(flag) falseAlarms++
      if(i<scores.length-12) return
      const row = $('rows').insertRow(0)
      const button = add(row.insertCell(),'button','#'+(i+1),'flow')
      row.onclick = ()=>{
        pause()
        load(i)
        $('sample').focus({preventScroll:true})
        $('editor').scrollIntoView()
      }
      button.setAttribute('aria-label','Edit flow '+(i+1))
      for(const v of [f.proto,f.service,number(f.sbytes),number(f.spkts)]) row.insertCell().textContent=v
      const cell = row.insertCell()
      const meter = add(cell,'meter')
      meter.value = p
      meter.setAttribute('aria-hidden','true')
      cell.append(pct(p))
      row.insertCell().textContent = verdict(p)
      const truth = row.insertCell()
      truth.textContent = f.category+' · '+(flag===attack?'Correct':flag?'False alarm':'Missed')
      if(flag!==attack) truth.className='error'
    })
    kpis('counts',['Flows checked','Attacks caught','Attacks missed','False alarms'],[scores.length,caught,missed,falseAlarms])
    $('step').disabled = scores.length===samples.length
  }
  function pause() {
    clearInterval(timer)
    timer = null
    $('play').textContent = scores.length===samples.length?'Restart':'Start'
  }
  function next() {
    scores.push(score(m,samples[scores.length]))
    replay()
    if(scores.length===samples.length) pause()
  }
  function start() {
    if(scores.length===samples.length) scores.length=0
    $('play').textContent='Pause'
    timer = setInterval(next,+$('speed').value)
    next()
  }
  $('play').onclick = ()=>timer?pause():start()
  $('reset').onclick = ()=>{ scores.length=0; pause(); replay() }
  $('step').onclick = ()=>{ pause(); next(); announce('Flow '+scores.length+' '+verdict(scores.at(-1))) }
  $('speed').onchange = ()=>{
    if(timer) {
      clearInterval(timer)
      timer=setInterval(next,+$('speed').value)
    }
  }
  $('traffic').onfocusin = pause
  $('traffic').onpointerdown = pause

  const labels = {proto:'Protocol',service:'Service',dur:'Duration (s)',spkts:'Packets sent',
    dpkts:'Packets received',sbytes:'Bytes sent',dbytes:'Bytes received',ct_srv_dst:'Connections to the same service'}
  samples.forEach((f,i)=> $('sample').add(new Option('#'+(i+1)+' · '+f.category+' · '+f.proto,i)))
  function update() {
    const p = score(m,flow)
    $('result').textContent = pct(p)+' · '+verdict(p)
    $('baseline').textContent = 'Original '+pct(score(m,original))+' · '+original.category
    const changes = effects(m,original,flow)
    $('effects').textContent = changes.length?'':'No features changed.'
    for(const [k,d] of changes)
      add($('effects'),'div',labels[k]+'  '+(d>0?'+':'')+d.toFixed(2))
    announce('Attack score '+$('result').textContent)
  }
  function load(i) {
    $('sample').value=i
    original=samples[i]
    flow={...original}
    $('fields').replaceChildren()
    for(const [k,name] of Object.entries(labels)) {
      const label=add($('fields'),'label',undefined,'field')
      const title=add(label,'span',name)
      if(m.cats[k]) {
        const select=add(label,'select')
        for(const v of new Set([...m.cats[k],...samples.map(f=>f[k])])) select.add(new Option(v,v))
        select.value=flow[k]
        select.onchange=()=>{ flow[k]=select.value; update() }
      } else {
        const value=add(title,'strong')
        const input=add(label,'input')
        const scale=k==='dur'?1e6:1
        const max=Math.log1p(scale*Math.max(...samples.map(f=>f[k])))
        input.type='range'
        input.min=0
        input.max=1000
        input.value=Math.round(1000*Math.log1p(scale*flow[k])/max)
        function display() {
          value.textContent=number(flow[k])
          input.setAttribute('aria-valuetext',value.textContent)
        }
        display()
        input.oninput=()=>{
          flow[k]=Math.round(Math.expm1(max*input.value/1000))/scale
          display()
          update()
        }
      }
    }
    update()
  }
  $('sample').onchange = $('restore').onclick = ()=>load(+$('sample').value)
  function threshold() {
    t=+$('threshold').value
    $('limit').textContent=t+'%'
    $('jump').textContent='Threshold '+t+'%'
    const rates=metrics(test,t).map(pct)
    kpis('rates',['Attacks caught','False alarms','Precision','Accuracy'],rates)
    const open=$('types').querySelector('details')?.open
    $('types').replaceChildren()
    chart('types','Caught',Object.keys(test.by_category).sort().map(name=>{
      const {n,flagged}=test.by_category[name]
      return [name,100*flagged[t]/n,number(flagged[t])+' of '+number(n)]
    }))
    $('types').querySelector('details').open=!!open
    $('trade').textContent='At '+t+'%, the model catches '+rates[0]+' of attacks but also flags '+rates[1]+' of normal flows.'
    replay()
    update()
    announce($('trade').textContent)
  }
  $('threshold').oninput=threshold
  load(0)
  threshold()
  $('tools').hidden=false
  $('loading').hidden=true
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) start()
}

try {
  const response=await fetch('./model.json',{credentials:'omit'})
  if(!response.ok) throw Error()
  setup(await response.json())
} catch {
  $('loading').textContent='The model or traffic data could not load. Reload the page to try again.'
}
