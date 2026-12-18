export function scale(row, m) {
  return m.lo.map((lo,i) => ((i === 3 ? Math.log(row[i]) : row[i])-lo)/(m.hi[i]-lo)*m.w[i])
}

export function decode(buffer,m) {
  if (buffer.byteLength !== m.rows*16) throw Error('Incomplete sales')
  const data = new DataView(buffer)
  return Array.from({length:m.rows},(_,i)=>{
    const row = Array.from({length:8},(_,j)=>data.getUint16(i*16+j*2,true))
    row[0]=(row[0]-33000)/1000
    row[1]=(row[1]+115000)/1000
    row[7]*=1000
    return {row, vector:scale(row,m)}
  })
}

export function predict(sales,m,house,k=m.k) {
  const x=scale(house,m), matches=[]
  let limit=Infinity
  for (const sale of sales) {
    let d=0
    for(let i=0;i<7;i++) d+=Math.abs(x[i]-sale.vector[i])
    if(d>=limit) continue
    let pos=matches.length
    while(pos && matches[pos-1].d>d) pos--
    matches.splice(pos,0,{d,row:sale.row})
    if(matches.length>=k) {
      matches.length=k
      limit=matches[k-1].d
    }
  }
  let total=0, weights=0
  for(const {d,row} of matches) {
    const weight=matches[0].d===0 ? Number(d===0) : 1/d
    total+=weight*row[7]
    weights+=weight
  }
  return {price:total/weights,matches}
}

export function middle(matches) {
  const prices=matches.map(s=>s.row[7]).sort((a,b)=>a-b)
  return [.25,.75].map(q=>{
    const i=q*(prices.length-1), a=prices[Math.floor(i)]
    return a+(prices[Math.ceil(i)]-a)*(i%1)
  })
}

export function km([a,b],[c,d]) {
  return 111.195*Math.hypot(a-c,(b-d)*Math.cos((a+c)*Math.PI/360))
}
