const aliases = new Map()
for (const group of [
  'Bench press|bench|bb bench|barbell bench press|bb bench press',
  'Incline dumbbell press|incline db|incline db press|incline dumbbell',
  'Dumbbell bench press|db bench|db bench press',
  'Incline bench press|incline bench', 'Squat|back squat|bb squat',
  'Front squat|fs', 'Deadlift|dl|conventional deadlift',
  'Romanian deadlift|rdl', 'Overhead press|ohp|military press',
  'Pull-up|pullup|pull up|pullups|pull-ups', 'Chin-up|chinup|chin up',
  'Barbell row|row|bb row|bent over row', 'Dumbbell row|db row',
  'Lat pulldown|pulldown', 'Leg press', 'Leg curl|hamstring curl',
  'Leg extension', 'Hip thrust|hip thrusts', 'Biceps curl|curl|curls|bicep curl',
  'Dip|dips', 'Lateral raise|lateral raises', 'Calf raise|calf raises'
]) {
  const names = group.split('|')
  for (const name of names) aliases.set(name.toLowerCase(), names[0])
}

export const round = n => Math.round(n * 10) / 10
const pattern = /^(\d{1,7}(?:\.\d{1,6})?)\s*(kg|lbs?)?(?:\s*(?:x|\*|for)\s*(\d{1,5})(?:\s*[x*]\s*(\d{1,5}))?|\s+(\d{1,5})\s*x\s*(\d{1,5}))\s*(?:@\s*(\d{1,2}(?:\.\d+)?))?$/i

function readSet(text, exercise) {
  const m = pattern.exec(text.trim())
  if (!m) return null
  const [, weight, unit, r, s, count, repsAfter, effort] = m
  const kg = /^lb/i.test(unit) ? round(weight * 0.45359237) : +weight
  const reps = +(r ?? repsAfter), sets = +(s ?? count ?? 1)
  const rpe = effort === undefined ? null : +effort
  if (!reps || !sets || rpe > 10) return null
  return {exercise, kg, reps, sets, rpe, volume: round(kg * reps * sets)}
}

export function parse(input) {
  const rows = [], errors = []
  let exercise
  input.slice(0, 4000).split(/\r?\n/).forEach((line, i) => {
    const text = line.trim().toLowerCase().replace(/\s+/g, ' ')
    if (!text) return
    const pos = text.search(/\d/)
    const name = pos < 0 ? text : text.slice(0, pos).trim()
    if (name) exercise = aliases.get(name)
    if (pos < 0 && exercise) return
    const parts = text.slice(pos).split(',').map(part => readSet(part, exercise))
    if (!exercise || parts.includes(null)) errors.push(`Line ${i+1} — ${line}`)
    else rows.push(...parts)
  })
  return {rows, errors}
}

export const epley = (kg, reps) => reps >= 1 && reps <= 10 ? kg * (1 + reps / 30) : null

export function measure(rows, key) {
  if (key === 'volume') return round(rows.reduce((sum, row) => sum + row.volume, 0))
  const values = rows.map(r => key === 'kg' ? r.kg : epley(r.kg, r.reps)).filter(v => v !== null)
  return values.length ? round(Math.max(...values)) : null
}

export function save(server, revision, kg, unchecked = false) {
  if (!unchecked && server.revision !== revision) return null
  return {revision: server.revision + 1, kg}
}
