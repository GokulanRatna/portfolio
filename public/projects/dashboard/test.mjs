import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
// Load the browser module on Node versions that default .js to CommonJS.
const source=await readFile(new URL('./logic.js',import.meta.url))
const {generate,report,services,teams,csv,totals}=await import('data:text/javascript;base64,'+source.toString('base64'))
const data=generate()
assert.deepEqual(data,generate())
assert.equal(new Set(data.map(r=>r.client)).size,48)
const sum=values=>values.reduce((a,b)=>a+b,0)
let checks=0
for(const length of [3,6,12,24]){
  for(const service of ['',...services]){
    for(const team of ['',...teams]){
      for(const month of [null,24-length,23]){
        const r=report(data,length,service,team,month)
        const rows=data.filter(x=>(month===null?x.month>=24-length:x.month===month)
          &&(!service||service===x.service)&&(!team||team===x.team))
        assert.deepEqual(r.current,totals(rows))
        assert.equal(r.current.fees,month===null?sum(r.monthly()):r.monthly()[r.months.indexOf(month)])
        assert.equal(r.current.fees,sum(r.byService))
        assert.equal(r.current.outstanding,sum(r.ageing))
        for(const key of ['fees','hours','outstanding'])
          assert.equal(r.current[key],sum(r.clients.map(c=>c[key])))
        assert.equal(r.previous===null,month===null?length===24:month===0)
        checks++
      }
    }
  }
}
assert.equal(totals(data.filter(x=>!x.paid)).days,null)
assert.equal(csv([['=x','+x','-x','@x',-1]]),`"'=x","'+x","'-x","'@x",-1`)
console.log(checks,'filter combinations passed')
