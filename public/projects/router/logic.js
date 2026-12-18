export const names = ['Claude', 'Local Qwen', 'Codex', 'DeepSeek flash', 'DeepSeek v4-pro']
export const rules = ['Context or under 300 tokens', 'Private material', 'Multi-file coding with clear criteria', 'Small classification, extraction or rewrite', 'Harder reasoning', 'Bulk reading or drafting']
export const prices = {
  3: {input: .30, cached: .006, output: 1.20},
  4: {input: 1.32, cached: .044, output: 3.96}
}

export function peakTime(date) {
  const h = date.getUTCHours()
  return date.getUTCDay() % 6 !== 0 && ((h >= 1 && h < 4) || (h >= 6 && h < 10))
}

export function cost(id, {input, output = 8192, peak, cached = 0}) {
  const p = prices[id]
  return p ? ((input - cached) * p.input + cached * p.cached + output * p.output)
    * (peak ? 1 : .5) / 1270000 : 0
}

export function route(task, spent = 0) {
  const {context, input, output = 8192, kind, hard, ssd} = task
  const local = ssd ? 1 : 0
  const checks = [
    [context || input + output < 300, 0, context ? 'Claude needs the conversation history.' : 'The task is too small to hand over.'],
    [task.private, local, ssd ? 'Private work stays on the local model.' : 'Claude keeps private work while the SSD is disconnected.'],
    [kind === 'code', 2, 'Codex handles changes across files with clear acceptance criteria.'],
    [['classify','extract','rewrite'].includes(kind) && input < 6000, ssd ? 1 : 3,
      ssd ? 'Qwen can handle this short task locally.' : 'Flash handles this short task while the SSD is disconnected.'],
    [hard, 4, 'This task needs harder reasoning.'],
    [true, 3, 'Flash handles bulk reading and drafting.']
  ]
  const match = checks.findIndex(row => row[0])
  const [, id, reason] = checks[match]
  const charge = cost(id, {...task, cached: 0})
  const blocked = id >= 3 && spent + charge > 5
  return {match, id: blocked ? local : id, blocked, paid: id >= 3,
    charge: blocked ? 0 : charge,
    reason: blocked ? names[id] + ' would exceed £5, so ' + names[local] + ' keeps the task.' : reason}
}

export function day() {
  let seed = 73
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  return Array.from({length: 40}, (_, i) => ({
    kind: ['read','code','extract','draft','rewrite','read','classify','draft'][i % 8],
    input: Math.floor(100 + random() * (i % 2 === 0 && i % 8 !== 0 ? 5500 : 399900)),
    output: Math.floor(100 + random() * 8093),
    hard: i % 8 === 5, private: i % 11 === 0, context: i % 13 === 0
  }))
}
