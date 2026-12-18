import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = file => readFileSync(new URL(file, import.meta.url))
const {decode,predict,middle,km,scale}=await import('data:text/javascript;base64,'+read('logic.js').toString('base64'))
const m=JSON.parse(read('meta.json'))
const sales=decode(Uint8Array.from(read('sales.bin')).buffer,m)
assert.equal(sales.length,12227)
assert.throws(()=>decode(new ArrayBuffer(1),m))
const house=[-31.927,115.854,160,500,3,2,1990]
const fake=[0,0,1].map((n,i)=>{
  const row=[...house,100000*(i+1)]
  row[4]+=n
  return {row,vector:scale(row,m)}
})
assert.equal(predict(fake,m,house,3).price,150000)
assert.deepEqual(middle(fake),[150000,250000])
assert.ok(Math.abs(km(house,[-30.927,115.854])-111)<1)
const x=scale(house,m)
const sorted=sales.map(({vector,row})=>({row,d:vector.reduce((s,v,i)=>s+Math.abs(v-x[i]),0)})).sort((a,b)=>a.d-b.d)
for(const k of [1,15,30]){
  const top=sorted.slice(0,k), result=predict(sales,m,house,k)
  assert.deepEqual(result.matches,top)
  const expected=top.reduce((s,t)=>s+t.row[7]/t.d,0)/top.reduce((s,t)=>s+1/t.d,0)
  assert.ok(Math.abs(expected-result.price)<.01)
}
const start=performance.now()
for(let i=0;i<100;i++) predict(sales,m,house,30)
const ms=(performance.now()-start)/100
console.log('Average ms per prediction',ms)
assert.ok(ms<30)
