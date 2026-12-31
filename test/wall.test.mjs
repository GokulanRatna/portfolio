// The home page promises one dot per thing counted, so check the numerals keep to it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {GLYPHS, layout, STROKE} from '../public/digits.js'

const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
const read = (p) => JSON.parse(readFileSync(new URL('../public/projects/' + p, import.meta.url)))

test('numbers printed on the home page match the project data', () => {
  const {test: t} = read('intrusion/model.json'), all = t.n_attack + t.n_normal, gb = (n) => n.toLocaleString('en-GB')
  const missed = t.n_attack - t.flagged_attack[50], alarms = t.flagged_normal[50]
  assert.ok(page.includes(`<span class="num">${gb(all)}</span>`))
  assert.ok(page.includes(`It gets ${((all - missed - alarms) / all * 100).toFixed(1)}% right, misses ${gb(missed)} attacks and raises ${gb(alarms)} false alarms.`))
  const perth = read('perth/meta.json')
  assert.ok(page.includes(`<span class="num">${gb(perth.rows)}</span>`))
  assert.ok(page.includes(`within ${perth.holdout.median_pct_err}%`) && page.includes(`the ${perth.k} most similar`))
})

test('every hook the scripts need is on the page', () => {
  for (const id of ['snake', 'snakepy', 'dpad', 'dpadpy', 'c-state', 'py-state',
    'balance', 'py-sub', 'boot', 'speeds', 'bar-c', 'bar-py', 't-c', 't-py',
    'leaders', 'submit-score', 'final', 'final-build', 'initials', 'widgets', 'year', 'work', 'contact'])
    assert.equal(page.split(`id="${id}"`).length, 2, id)
  // both direction pads, so neither game ships without its controls
  assert.equal(page.split('data-dir="up"').length, 3)
  assert.doesNotMatch(page, / style="|<style|<script>/)  // the CSP would block these
})

test('widening a numeral keeps it inside its own width', () => {
  for (const ch of '0123456789') for (const k of [1, 1.4, 1.8]) {
    const {width, lines} = layout(ch, k)
    assert.ok(Math.abs(width - GLYPHS[ch][0] * k) < .01)
    for (const {d, x} of lines) for (const m of d.matchAll(/M\s*([\d.-]+)/g)) {
      assert.ok(x + +m[1] > -STROKE / 2 && x + +m[1] < width + STROKE / 2, ch + d)
    }
  }
})
