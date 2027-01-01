import {icon} from './icons.js'

// Keep the stored symbols stable for old backups, exported CSV and API requests.
// In each group the first row is the parent, as in CategoryPresets.swift.
// Shapes use a 24-point grid. A string starting with M is path data; other
// strings refer to shared interface icons. Never interpolate record data into SVG.
const art = new Map()
function group(type, symbol, entries) {
  entries.forEach(([name, tone, shape], index) =>
    art.set(name, {type, symbol, tone, shape, child:index !== 0}))
}
const expense = (symbol, entries) => group('expense', symbol, entries)
const income = (symbol, entries) => group('income', symbol, entries)
const circle = (x,y,r) => `M${x+r} ${y}a${r} ${r} 0 1 1 -${2*r} 0a${r} ${r} 0 1 1 ${2*r} 0Z`
const box = (x,y,w,h,r=2) =>
  `M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} -${r} ${r}h-${w-2*r}q-${r} 0 -${r} -${r}v-${h-2*r}q0 -${r} ${r} -${r}Z`

expense('utensils', [
  ['餐饮', 'honey', 'utensils'],
  ['日常正餐', 'honey', 'M2 12h20q-1 8-10 8T2 12ZM9 21.5h6M4.5 12a4.5 4.5 0 0 1 8.5-2M12 6l8-4M15 9l7-3'],
  ['外卖', 'honey', 'M4 10 7 4h10l3 6M3 10h18l-2 11H5ZM8 10l4 4 4-4M12 4V2'],
  ['水果', 'rose', 'M12 7C2 2 1 15 7 20q2 1.5 5 0 3 1.5 5 0C23 15 22 2 12 7ZM12 7q-1-4-4-4m4 4q1-4 5-5']
])
expense('car', [
  ['交通出行', 'blue', circle(5,17,3)+circle(19,7,3)+'M8 17h4a2.5 2.5 0 1 0 0-5H8a2.5 2.5 0 0 1 0-5h8'],
  ['公交', 'blue', box(4,3,16,16,3)+'M4 7h16M4 12h16M8 15.5h.2m7.8 0h.2M7 19v2m10-2v2'],
  ['地铁', 'green', box(5,2,14,16,4)+'M5 6h14M12 6v5M5 11h14M9 14.5h.2m5.8 0h.2M9 18l-4 4m10-4 4 4'],
  ['打车', 'honey', 'M3 12l3-5h12l3 5M9 7V4h6v3M2 12h20v6H2Zm3 6v2m14-2v2M6 15h1m10 0h1']
])
expense('bag', [
  ['购物', 'rose', 'bag'],
  ['日用百货', 'blue', 'cart'],
  ['服饰鞋帽', 'lilac', 'shirt']
])
expense('home', [
  ['租房', 'cocoa', 'home'],
  ['房租', 'cocoa', 'M3 21h18M5 21V3h14v18M9 7h1m4 0h1m-6 4h1m4 0h1m-5 10v-5h4v5'],
  ['水电费', 'blue', 'M12 2Q4 10 4 14a8 8 0 1 0 16 0q0-4-8-12Zm1 7-3 5h4l-2 4']
])
expense('heart', [
  ['医疗', 'rose', box(3,6,18,15,3)+'M9 6V3h6v3M9 13h6m-3-3v6'],
  ['门诊', 'green', 'M4 4v5a5 5 0 0 0 10 0V4M4 4h2m6 0h2M9 14v1a5 5 0 0 0 10 0v-3'+circle(19,9.5,2.5)]
])
expense('book', [
  ['教育', 'lilac', 'book'],
  ['书籍资料', 'blue', 'M6 3h13v14H6a2 2 0 1 0 0 4h13M4 19V5q0-2 2-2M9 8h6m-6 4h3M18 17v4']
])
expense('game', [
  ['娱乐', 'lilac', 'game']
])
expense('heart', [
  ['运动健身', 'green', box(4,5,4,14,1.5)+box(16,5,4,14,1.5)+'M8 12h8M2 10v4m20-4v4']
])
expense('car', [
  ['汽车', 'blue', 'car']
])
income('wallet', [
  ['工资', 'green', 'wallet']
])
income('gift', [
  ['奖金', 'honey', 'M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2v2q0 4 5 4m11-6h4v2q0 4-5 4M12 14v6m-4 1h8'],
  ['奖学金', 'honey', circle(12,9,6.5)+'M8 14l-2 8 6-3 6 3-2-8M10 9l1.5 1.5L14 8']
])
income('chart', [
  ['投资', 'green', 'chart']
])
income('briefcase', [
  ['兼职', 'blue', 'briefcase']
])
income('other', [
  ['其他', 'gray', 'other']
])

const customTones = {
  utensils:'honey', coffee:'cocoa', gift:'honey', car:'blue', phone:'blue', plane:'blue',
  bag:'rose', heart:'rose', shirt:'rose', game:'lilac', book:'lilac', pet:'lilac',
  home:'cocoa', transfer:'blue', other:'gray', briefcase:'gray'
}
function preset(category) {
  const item=art.get(category?.name)
  if (!item || item.symbol !== category.icon) return
  if (category.type && category.type !== item.type) return
  if (category.parentId !== undefined && Boolean(category.parentId) !== item.child) return
  return item
}

export function categoryTone(category) {
  const symbol=category?.icon || 'other'
  return preset(category)?.tone ?? (Object.hasOwn(customTones,symbol) ? customTones[symbol] : 'green')
}

export function categoryGlyph(category, size=19) {
  if (!Number.isFinite(size) || size<=0) size=19
  const shape=preset(category)?.shape
  if (!shape) return icon(category?.icon || 'other',size)
  if (!shape.startsWith('M')) return icon(shape,size)
  return `<svg class="glyph" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="${shape}"/></svg>`
}
