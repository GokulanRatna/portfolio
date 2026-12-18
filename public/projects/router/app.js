import {names, rules, route, day, peakTime} from './logic.js'

const $ = id => document.getElementById(id)
function add(parent, tag, text = '', cls = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = cls
  parent.append(node)
  return node
}
function row(body, values) {
  const tr = add($(body), 'tr')
  values.forEach(value => add(tr, 'td', value))
}
const format = n => n.toLocaleString('en-GB', {maximumFractionDigits: 6})
const pence = n => !n ? '0p' : n < 0.0001 ? 'under 0.01p' : (100*n).toFixed(2) + 'p'
const flags = ['private','context','hard','ssd','peak']
$('peak').checked = peakTime(new Date())
const limits = {input:400000, output:8192}
function task() {
  const t = {kind:$('kind').value}
  for (const key of flags) t[key] = $(key).checked
  for (const [key,max] of Object.entries(limits)) {
    t[key] = Math.round(100 * (max/100) ** Number($(key).value))
    $(key).setAttribute('aria-valuetext', format(t[key]) + ' tokens')
  }
  return t
}
const starting = () => Number($('start').value)/100
function preview() {
  const t = task()
  const result = route(t, starting())
  $('criteria').hidden = t.kind !== 'code'
  $('inValue').textContent = format(t.input)
  $('outValue').textContent = format(t.output) + ' tokens'
  $('flow').replaceChildren()
  add($('flow'),'strong','Claude → Rules')
  const paths = add($('flow'),'div')
  names.forEach((name,i) => {
    if (i || !result.id) add(paths,'span',(result.id === i ? '→ ' : '') + (i ? name : 'Keep with Claude'),result.id === i ? 'active' : '')
  })
  $('chosen').textContent = names[result.id]
  $('reason').textContent = result.reason
  $('estimate').textContent = 'Estimated API cost · ' + pence(result.charge)
  $('checks').replaceChildren()
  rules.slice(0,result.match+1).forEach((rule,i) =>
    add($('checks'),'li',rule + (i === result.match ? ' — matched' : ' — no'),i === result.match ? 'match' : 'muted'))
  if (result.paid) add($('checks'),'li','Budget guard — ' + (result.blocked ? 'refused' : 'passed'))
}

const presets = [
  ['Read a report','read',80000,8192],
  ['Sort tickets','classify',2400,500],
  ['Extract private notes','extract',9300,900,'private'],
  ['Refactor files','code',16000,4000],
  ['Check an argument','read',22000,2400,'hard'],
  ['Rewrite a line','rewrite',120,100]
]
presets.forEach(([label,kind,input,output,flag]) => {
  const button = add($('examples'),'button',label,'btn ghost small')
  button.onclick = () => {
    $('kind').value = kind
    for (const key of flags.slice(0,3)) $(key).checked = key === flag
    for (const [key,n] of Object.entries({input,output}))
      $(key).value = Math.log(n/100)/Math.log(limits[key]/100)
    preview()
  }
})
$('examples').firstChild.click()

const queue = day()
let timer, spent, index, refused, counts
const bars = names.map(name => {
  const button = add($('bars'),'button','','bar')
  add(button,'span',name)
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('height','12')
  svg.setAttribute('aria-hidden','true')
  const rect = document.createElementNS(svg.namespaceURI,'rect')
  rect.setAttribute('height','12')
  rect.setAttribute('rx','6')
  svg.append(rect)
  button.append(svg)
  const count = add(button,'b')
  const tip = add(button,'span','','bubble')
  button.onclick = () => button.focus()
  button.onkeydown = e => { if (e.key === 'Escape') button.blur() }
  return n => {
    count.textContent = n
    rect.setAttribute('width',n*2.5+'%')
    tip.textContent = n + ' of 40 tasks · ' + n*2.5 + '%'
  }
})
function draw() {
  $('total').textContent = 'Total spend £' + spent.toFixed(4) + ' / £5 · ' + index + ' of 40 tasks · ' + refused + ' refused by guard'
  $('meter').value = spent
  $('counts').replaceChildren()
  counts.forEach((n,i) => {
    bars[i](n)
    row('counts',[names[i],n])
  })
}
function reset() {
  clearInterval(timer)
  $('run').disabled = false
  spent = starting()
  $('initial').textContent = '£' + spent.toFixed(2)
  $('start').setAttribute('aria-valuetext',$('initial').textContent)
  index = refused = 0
  counts = names.map(() => 0)
  $('ledger').replaceChildren()
  draw()
}
function next() {
  const t = queue[index++]
  const r = route({...t,ssd:$('ssd').checked,peak:$('peak').checked},spent)
  spent += r.charge
  counts[r.id]++
  if (r.blocked) refused++
  row('ledger',[index,t.kind,names[r.id] + (r.blocked ? ' (fallback)' : ''),pence(r.charge)])
  if (index > 10) $('ledger').firstChild.remove()
  draw()
  if (index === 40) {
    clearInterval(timer)
    $('run').disabled = false
  }
}
$('run').onclick = () => {
  reset()
  $('run').disabled = true
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    while (index < 40) next()
  } else timer = setInterval(next,100)
}
$('reset').onclick = reset
$('settings').oninput = $('start').oninput = e => {
  if (['peak','ssd','start'].includes(e.target.id)) reset()
  preview()
}
reset()

const LABELS = {calls:'Tasks routed',tokens_offloaded:'Tokens handled by other models',local_calls:'Local model calls',codex_tasks:'Codex tasks',spend_usd:'DeepSeek spend'}
async function metrics() {
  const panel = $('metrics')
  try {
    const response = await fetch('/api/metrics',{credentials:'omit',redirect:'error'})
    if (!response.ok) throw Error()
    const {metrics} = await response.json()
    panel.replaceChildren()
    for (const key of ['calls','tokens_offloaded','local_calls','codex_tasks','spend_usd']) {
      const item = metrics.find(m => m.key === 'router.' + key)
      if (!item) continue
      const date = new Date(item.updated_at * 1000)
      if (!Number.isFinite(Number(item.value)) || item.value == null || isNaN(date.getTime())) throw Error()
      const card = add(panel,'div','','kpi')
      add(card,'span',LABELS[key])
      add(card,'b',(key === 'spend_usd' ? 'US$' : '') + format(Number(item.value)))
      add(card,'span','Updated ' + date.toLocaleString('en-GB'))
    }
  } catch {
    panel.textContent = 'Live numbers are unavailable right now'
  }
}
metrics()
