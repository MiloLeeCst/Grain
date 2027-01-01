import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {categoryGlyph, categoryTone} from '../Web/category-art.js'
import {icon} from '../Web/icons.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../Sources/XiaomanCore/CategoryPresets.swift')
const css = read('../Web/ledger.css')
const presets = []
for (const match of source.matchAll(/\("([^"]+)",\s*"([^"]+)",\s*(\[.*?\])\)/g)) {
  const [,root,symbol,children] = match
  const type = match.index < source.indexOf('private let income') ? 'expense' : 'income'
  for (const name of [root,...JSON.parse(children)]) {
    presets.push({name, type, icon:symbol, parentId:name === root ? '' : root})
  }
}

test('each default category has a distinct 24-point vector mark and a ledger tone', () => {
  assert.equal(presets.length,27)
  const seen = new Map()
  for (const item of presets) {
    const svg = categoryGlyph(item)
    const tone = categoryTone(item)
    assert.match(svg, /^<svg class="glyph".*width="19" height="19" viewBox="0 0 24 24".*stroke="currentColor".*<path d="M[^"]+"\/><\/svg>$/)
    assert.equal(categoryGlyph(item,25), svg.replace('width="19" height="19"', 'width="25" height="25"'))
    assert.ok(tone === 'green' || css.includes('.lg-' + tone + ' {'), item.name)
    assert.ok(!seen.has(svg), item.name + ' duplicates ' + seen.get(svg))
    seen.set(svg,item.name)
  }
})

test('custom symbols, renamed categories and non-preset names keep their chosen icon', () => {
  const apple = presets.find(item => item.name === '水果')
  assert.notEqual(categoryGlyph(apple),icon('utensils',19))
  for (const changes of [{icon:'phone'}, {name:'自定义'}, {type:'income'}, {parentId:''}]) {
    const edited = {...apple,...changes}
    assert.equal(categoryGlyph(edited),icon(edited.icon,19))
  }
  assert.equal(categoryTone({...apple,icon:'phone'}),'blue')
  assert.equal(categoryGlyph({name:'__proto__',icon:'<img>'}, '"><img>'),icon('other',19))
  assert.equal(categoryGlyph(null),icon('other',19))
})
