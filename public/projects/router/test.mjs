import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// Node 18 defaults to CommonJS for .js outside a module package.
const source = readFileSync(new URL('./logic.js',import.meta.url))
const {route,cost,peakTime,day} = await import('data:text/javascript;base64,' + source.toString('base64'))
const base = {input:5999,output:100,kind:'extract',ssd:true,peak:true}
const check = (changes,id,spent=0) => assert.equal(route({...base,...changes},spent).id,id)
check({context:true,private:true},0)
check({input:199,private:true},0)
check({input:200},1)
check({private:true,kind:'code'},1)
check({private:true,ssd:false,hard:true},0)
check({kind:'code',hard:true},2,5)
check({kind:'rewrite',hard:true},1)
check({kind:'classify',ssd:false},3)
check({input:6000,hard:true},4)
check({input:6000},3)
check({ssd:false},0,5)
check({kind:'read',hard:true},1,5)
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-12)
for (const [id,input,cached,output] of [[3,.30,.006,1.20],[4,1.32,.044,3.96]]) {
  const usd = (input*5999+output*100)/1e6
  near(cost(id,base),usd/1.27)
  near(cost(id,{...base,peak:false}),usd/2.54)
  near(cost(id,{...base,cached:5999}),(cached*5999+output*100)/1270000)
  const t = {...base,kind:'read',hard:id===4}
  const left = 5-cost(id,t)
  assert.equal(route(t,left).id,id)
  assert.equal(route(t,left+.000001).blocked,true)
  assert.equal(route(t,5).charge,0)
}
for (let h=0;h<24;h++) {
  assert.equal(peakTime(new Date(Date.UTC(2026,11,18,h))),[1,2,3,6,7,8,9].includes(h))
  assert.equal(peakTime(new Date(Date.UTC(2026,11,19,h))),false)
}
assert.deepEqual(day(),day())
assert.equal(day().length,40)
assert.equal(new Set(day().map(t=>route({...t,ssd:true}).id)).size,5)
console.log('Routing, pricing, guard and daily queue passed')
