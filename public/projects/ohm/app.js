import {parse, measure, save} from './logic.js'

const $ = id => document.getElementById(id)
function element(tag, text = '', cls = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = cls
  return node
}
function button(label, action, cls = 'btn ghost small') {
  const node = element('button', label, cls)
  node.onclick = action
  return node
}
function row(parent, values) {
  const tr = element('tr')
  for (const value of values) tr.append(element('td', value ?? '—'))
  parent.append(tr)
}

const notes = $('notes'), lift = $('lift'), metric = $('measure')
const examples = {
  Mixed: notes.defaultValue,
  Presses: 'bb bench 75kg 3x6 @8\nohp 40x8x3',
  Pounds: 'squat 220lb x 5, 240lb x 3\nrdl 180lb*8*3',
  Pulls: 'deadlift 135 for 5 @7.5\nrow 55x8x3\npullup 10kg x 6'
}
for (const [name, value] of Object.entries(examples)) {
  $('examples').append(button(name, () => edit(value)))
}
function edit(value) {
  notes.value = value
  preview()
  notes.focus()
}
let parsed
function preview() {
  parsed = parse(notes.value)
  $('length').textContent = notes.value.length + ' / 4,000'
  $('rows').replaceChildren()
  for (const r of parsed.rows) row($('rows'), [r.exercise, r.kg, r.reps, r.sets, r.rpe, r.volume])
  const errors = $('errors')
  errors.replaceChildren()
  if (parsed.errors.length) {
    errors.append(element('strong', 'Not understood'))
    for (const line of parsed.errors) errors.append(element('div', line))
  }
  $('status').textContent = ''
  $('add').disabled = !parsed.rows.length || !!parsed.errors.length
}
notes.oninput = preview
$('clear').onclick = () => edit('')
preview()

const history = new Map()
function register(name, sessions = []) {
  history.set(name, sessions)
  lift.add(new Option(name, name))
}
const increments = [0,2,2,1,3,4,3,5,5,4,6,7,6,8,7,9]
for (const [name, base] of Object.entries({'Bench press':55, Squat:80, Deadlift:110, 'Overhead press':25})) {
  register(name, increments.map((step, i) => {
    const kg = base + step * 2.5, reps = [6,5,7,6][i % 4]
    return {label:'Week ' + (i+1), rows:[{kg, reps, sets:3, volume:kg*reps*3}]}
  }))
}
$('add').onclick = () => {
  for (const r of parsed.rows) {
    if (!history.has(r.exercise)) register(r.exercise)
    const sessions = history.get(r.exercise)
    if (sessions.at(-1)?.label !== 'Today') sessions.push({label:'Today', rows:[]})
    sessions.at(-1).rows.push(r)
  }
  lift.value = parsed.rows[0].exercise
  $('status').textContent = 'Added to today’s session. Select a lift below to see its progress.'
  $('add').disabled = true
  update()
}

const plot = $('plot'), svg = plot.firstElementChild, tip = document.querySelector('.tip')
let points, index, x, y
const format = v => v === null ? 'No estimate' : v.toLocaleString('en-GB', {maximumFractionDigits:1}) + ' kg'
function update() {
  points = history.get(lift.value).map(s => ({label:s.label, value:measure(s.rows, metric.value)}))
  index = points.length - 1
  const last = points[index].value, previous = points[index-1]?.value
  let comparison = 'This is the first session.'
  if (last === null || previous === null) comparison = 'No comparison available.'
  else if (previous !== undefined) comparison = last === previous ? 'Unchanged from the previous session.'
    : format(Math.abs(last-previous)) + (last > previous ? ' more' : ' less') + ' than the previous session.'
  $('comparison').textContent = lift.value + ' · ' + points[index].label + ' · ' + format(last) + '. ' + comparison
  $('metric').textContent = metric.selectedOptions[0].textContent
  $('sessions').replaceChildren()
  for (const p of points) row($('sessions'), [p.label, format(p.value)])
  plot.setAttribute('aria-valuemax', points.length)
  draw()
}
function mark(tag, attrs, label = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  node.textContent = label
  svg.append(node)
  return node
}
function draw() {
  svg.replaceChildren()
  const width = plot.clientWidth
  const values = points.map(p => p.value).filter(v => v !== null)
  const low = values.length ? Math.min(...values) : 0
  const high = Math.max(1, ...values)
  const raw = Math.max(high-low, high/10)/3, unit = 10**Math.floor(Math.log10(raw))
  const step = [1,2,2.5,5,10].find(n => n*unit >= raw)*unit
  let bottom = Math.max(0, Math.floor(low/step)*step)
  const span = step*4
  const left = Math.max(55, format(bottom+span).length*8)
  x = i => points.length === 1 ? width/2 : left + (width-left-26)*i/(points.length-1)
  y = v => v === null ? 185 : 185 - (v-bottom)*160/span
  for (let i=0; i<=4; i++) {
    const v = bottom + span*i/4
    mark('line', {x1:left, x2:width-20, y1:y(v), y2:y(v), stroke:'var(--grid)'})
    mark('text', {x:left-7, y:y(v)+4, 'text-anchor':'end'}, format(v))
  }
  points.forEach(({label,value}, i) => {
    if (i === 0 || i === points.length-1 || i === 8 && width > 400)
      mark('text', {x:x(i), y:214, 'text-anchor':'middle'}, label)
    if (value === null) return
    if (i && points[i-1].value !== null)
      mark('line',{x1:x(i-1),y1:y(points[i-1].value),x2:x(i),y2:y(value),stroke:'var(--s1)','stroke-width':2})
    mark('circle',{cx:x(i),cy:y(value),r:3,fill:'var(--s1)'})
  })
  mark('circle',{id:'cursor',r:6,fill:'none',stroke:'var(--text)','stroke-width':2})
  select(index, false)
}
function select(i, visible = true) {
  index = Math.max(0, Math.min(points.length-1, i))
  const p = points[index], rect = plot.getBoundingClientRect()
  tip.textContent = p.label + ' · ' + format(p.value)
  plot.setAttribute('aria-valuenow', index+1)
  plot.setAttribute('aria-valuetext', tip.textContent)
  $('cursor').setAttribute('cx', x(index))
  $('cursor').setAttribute('cy', y(p.value))
  $('cursor').setAttribute('visibility', visible && p.value !== null ? 'visible' : 'hidden')
  tip.hidden = !visible
  tip.style.left = Math.max(5,Math.min(innerWidth-tip.offsetWidth-5,rect.left+x(index)-tip.offsetWidth/2))+'px'
  tip.style.top = Math.max(5,rect.top+y(p.value)-52)+'px'
}
plot.onpointerdown = plot.onpointermove = e => {
  select(points.length === 1 ? 0 : Math.round((e.clientX-plot.getBoundingClientRect().left-x(0))/(x(1)-x(0))))
}
plot.onfocus = () => select(index)
plot.onblur = () => select(index,false)
plot.onpointerleave = e => { if (e.pointerType !== 'touch') plot.onblur() }
window.addEventListener('scroll', () => { if (!tip.hidden) plot.onblur() })
plot.onkeydown = e => {
  const keys = {ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,Home:0,End:points.length-1}
  if (e.key === 'Escape') plot.onblur()
  if (Object.hasOwn(keys,e.key)) {
    e.preventDefault()
    select(keys[e.key])
  }
}
lift.onchange = metric.onchange = update
update()
new ResizeObserver(draw).observe(plot)

let server
function displayServer() {
  $('server').replaceChildren(element('span','Server · Revision '+server.revision),element('b',server.kg+' kg'))
}
function device(name) {
  let revision = server.revision
  const panel = element('div','','phone'), version = element('p','Revision 1','small muted')
  const label = element('label','','field'), input = element('input')
  Object.assign(input,{type:'number', min:'0', step:'any', required:true, value:server.kg})
  input.setAttribute('aria-label','Device '+name+' weight in kilograms')
  label.append(element('span','Weight (kg)'),input)
  const message = element('div')
  message.setAttribute('aria-live','polite')
  const submit = button('Save', () => attempt(revision),'btn small')
  submit.setAttribute('aria-label','Save on device '+name)
  function sync(note) {
    revision = server.revision
    version.textContent = 'Revision '+revision
    input.value = server.kg
    message.replaceChildren(element('p',note))
    submit.focus()
  }
  function attempt(expected) {
    if (!input.reportValidity()) return
    const next = save(server,expected,input.valueAsNumber,$('unchecked').checked)
    if (next) {
      server = next
      displayServer()
      sync('Saved.')
      return
    }
    const seen = server.revision
    message.replaceChildren(element('p',`Save refused. Mine is ${input.value} kg. Theirs is ${server.kg} kg.`),
      button('Keep mine', () => attempt(seen)),
      button('Use theirs', () => sync('Loaded the latest weight.')))
  }
  input.oninput = () => message.replaceChildren()
  panel.append(element('h3','Device '+name),version,label,submit,message)
  return panel
}
function reset() {
  server = {revision:1, kg:80}
  displayServer()
  $('devices').replaceChildren(device('A'),$('server'),device('B'))
  $('mode').textContent = $('unchecked').checked ? 'The last save wins silently.' : 'Older revisions need your approval. Changing mode resets both devices.'
}
$('reset').onclick = $('unchecked').onchange = reset
reset()
$('fallback').remove()
