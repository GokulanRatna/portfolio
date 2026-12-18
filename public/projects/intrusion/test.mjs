import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source = readFileSync(new URL('./logic.js',import.meta.url))
const {flows,score,metrics,effects} = await import('data:text/javascript;base64,'+source.toString('base64'))
const m = JSON.parse(readFileSync(new URL('model.json',import.meta.url)))
const rows = flows(m), first = rows[m.check.i]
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
