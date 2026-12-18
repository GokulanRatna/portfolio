import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source = readFileSync(new URL('./logic.js',import.meta.url))
const {flows,score,metrics,effects} = await import('data:text/javascript;base64,'+source.toString('base64'))
const m = JSON.parse(readFileSync(new URL('model.json',import.meta.url)))
const rows = flows(m), first = rows[m.check.i]
// Accumulate each input into the layer's outputs, independently of score().
function forward(row) {
  const features = m.num.map(key => Math.log1p(row[key]))
  for (const key of ['proto','service']) {
    const index = m.cats[key].indexOf(row[key])
    for (let i=0; i<m.cats[key].length; i++) features.push(i === index ? 1 : 0)
  }
  let input = features.map((v,i) => (v-m.mean[i])/m.std[i])
  for (const [layer, weights] of m.W.entries()) {
    const sums = [...m.b[layer]]
    for (const [i,x] of input.entries())
      for (let j=0; j<sums.length; j++) sums[j] += x*weights[j][i]
    if (layer === m.W.length-1) return 1/(1+Math.exp(-sums[0]))
    input = sums.map(x => x > 0 ? x : 0)
  }
}

const attacks = [], normal = []
for (const [i,row] of rows.entries()) {
  const p = score(m,row)
  assert.ok(Math.abs(p-forward(row)) < 1e-10, 'forward pass for sample '+i)
  if (row.category === 'Normal') normal.push(p)
  else attacks.push(p)
}
assert.ok(new Set([...attacks,...normal]).size >= 5)
const wins = attacks.reduce((n,p) => n + normal.filter(q => p > q).length, 0)
assert.ok(wins > 0.8 * attacks.length * normal.length, 'attack outranks normal in over 80% of pairs')

assert.ok(Math.abs(score(m,first)-m.check.p)<0.01)
for (const row of rows) assert.ok(score(m,row)>=0 && score(m,row)<=1)
assert.equal(score(m,first),score(m,{...first,proto:'unknown'}))
assert.deepEqual(effects(m,first,first),[])
const edit = {...first,sbytes:0}
assert.deepEqual(effects(m,first,edit),[['sbytes',100*(score(m,edit)-score(m,first))]])
assert.equal((100*metrics(m.test,50)[3]).toFixed(1),'89.2')
for(let i=1;i<=99;i++) {
  const rates = metrics(m.test,i)
  assert.ok(rates.every(x=>x>=0 && x<=1))
  assert.ok(rates.slice(0,2).every((x,j)=>x<=metrics(m.test,i-1)[j]))
}
console.log('Passed',rows.length,'samples and 99 thresholds')
