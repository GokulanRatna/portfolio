export function flows(m) {
  return m.samples.map(row => Object.fromEntries(m.sample_cols.map((k,i) => [k,row[i]])))
}

export function score(m, flow) {
  const values = m.num.map(k => Math.log1p(flow[k]))
  for (const k of ['proto','service'])
    values.push(...m.cats[k].map(v => Number(flow[k] === v)))
  let x = values.map((v,i) => (v-m.mean[i])/m.std[i])
  m.W.forEach((layer,l) => {
    x = layer.map((weights,j) => {
      const z = weights.reduce((sum,w,i) => sum+w*x[i], m.b[l][j])
      return l === 2 ? 1/(1+Math.exp(-z)) : Math.max(0,z)
    })
  })
  return x[0]
}

export function metrics(test,t) {
  const caught = test.flagged_attack[t], alarms = test.flagged_normal[t]
  const {n_attack:a,n_normal:n} = test
  return [caught/a, alarms/n, caught/(caught+alarms), (caught+n-alarms)/(a+n)]
}

export function effects(m, original, flow) {
  const p = score(m,flow)
  return Object.keys(flow).filter(k => flow[k] !== original[k])
    .map(k => [k,100*(p-score(m,{...flow,[k]:original[k]}))])
}
