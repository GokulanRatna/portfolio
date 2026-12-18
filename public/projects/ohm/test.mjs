import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

// Node 18 treats .js as CommonJS without a package manifest.
const source = await readFile(new URL('./logic.js', import.meta.url))
const {parse, epley, save, measure} = await import('data:text/javascript;base64,'+source.toString('base64'))

for (const [input, kg, reps, sets=1, rpe=null] of [
  ['60kg x 10',60,10],['80kg 5x5',80,5,5],['80kg 3x8',80,8,3],
  ['24kg*10*3',24,10,3],['100 FOR 5',100,5],['140kg x 5 @8',140,5,1,8],
  ['20x12x4',20,12,4],['22.5 KG X 8 @ 7.5',22.5,8,1,7.5],
  ['100lb x 5',45.4,5],['220 LBS 2X6',99.8,6,2],['50 3x4',50,4,3],
  ['0x10',0,10],['40 * 5 * 2 @10',40,5,2,10]
]) {
  const {rows,errors} = parse('BB BENCH '+input)
  assert.deepEqual(errors,[])
  assert.deepEqual(rows,[{exercise:'Bench press',kg,reps,sets,rpe,volume:Math.round(kg*reps*sets*10)/10}])
}
for (const [name,expected] of Object.entries({
  'incline db':'Incline dumbbell press',rdl:'Romanian deadlift',OHP:'Overhead press',
  pullup:'Pull-up',bench:'Bench press','back   squat':'Squat',dl:'Deadlift',row:'Barbell row'
})) assert.equal(parse(name+'\r\n\n40x5').rows[0].exercise,expected)
for (const bad of ['oops','50x5','bench 20','bench -10x5','bench 5x0','bench 10x2x0',
  'bench 5x3 @11','bench 50x5, bad','bench 10x5 junk','bench 5x5,','bench '+'9'.repeat(3990)]) {
  const result = parse('\n'+bad)
  assert.equal(result.rows.length,0)
  assert.match(result.errors[0],/^Line 2/)
}
const workout = parse('squat 100 for 5, 110 for 3\n90x12')
assert.equal(workout.rows.length,3)
assert.equal(measure(workout.rows,'volume'),1910)
assert.equal(measure(workout.rows,'kg'),110)
assert.equal(measure(workout.rows,'max'),121)
assert.equal(measure(workout.rows.slice(2),'max'),null)
assert.equal(parse(' '.repeat(4000)+'bench 10x5').rows.length,0)
assert.equal(epley(90,10),120)
assert.equal(epley(90,11),null)
assert.equal(epley(90,0),null)
const initial = {revision:1,kg:80}
const a = save(initial,1,85)
assert.deepEqual(a,{revision:2,kg:85})
assert.equal(save(a,1,90),null)
assert.deepEqual(save(a,1,90,true),save(a,2,90))
assert.equal(save(save(a,2,95),2,90),null)
assert.equal(initial.kg,80)
console.log('Parser, measures, Epley and revision tests passed.')
