import { db, h, icon, money, ymd, localTime, modal, confirmDialog, toast, mutate } from './ui.js'
import { categoryGlyph,categoryTone } from './category-art.js'
import { accountIcon } from './banks.js'
import { makeAccountEditor } from './account-editor.js'
import { flows, routes, kindOf, children, roots, categoryPath, accountRows, categoryRows, assetStrip } from './ledger-groups.js'

const types = { expense: '支出', income: '收入', transfer: '转账' }
const symbols = {
  utensils: '餐饮', coffee: '咖啡', car: '交通', bag: '购物', home: '居住', game: '娱乐',
  heart: '医疗', book: '学习', briefcase: '工作', wallet: '钱包', gift: '礼物', chart: '投资',
  cart: '采购', plane: '旅行', phone: '通讯', pet: '宠物', shirt: '服装', other: '其他'
}
const palettes = {
  utensils: 'honey', coffee: 'cocoa', gift: 'honey', car: 'blue', phone: 'blue', plane: 'blue',
  bag: 'rose', heart: 'rose', shirt: 'rose', game: 'lilac', book: 'lilac', pet: 'lilac',
  home: 'cocoa', transfer: 'blue', other: 'gray', briefcase: 'gray'
}
const maxCents = 9999999999999
const maxDay = '9999-12-31'
const minDay = '0001-01-01'
const pad = n => String(n).padStart(2, '0')
const currentMonth = () => ymd().slice(0, 7)
const byId = (records, id) => records.find(r => r.id === id)
const signedMoney = cents => (cents < 0 ? '−' : '') + money(Math.abs(cents))
const monthLabel = month => month.slice(0, 4) + '年' + Number(month.slice(5)) + '月'
const dayLabel = date => Number(date.slice(5, 7)) + '月' + Number(date.slice(8, 10)) + '日'
const shortDay = day => day.slice(0, 4) === ymd().slice(0, 4) ? dayLabel(day) : day.replaceAll('-', '/')
const iconBadge = (name = 'other', size=19) => {
  if(typeof name==='object')return `<span class="lg-icon lg-${categoryTone(name)}">${categoryGlyph(name,size)}</span>`
  const tone = Object.hasOwn(palettes, name) ? palettes[name] : 'green'
  return `<span class="lg-icon lg-${tone}">${icon(name, 19)}</span>`
}
const options = (items, chosen = '') => items.map(({ id, name }) =>
  `<option value="${h(id)}"${id === chosen ? ' selected' : ''}>${h(name)}</option>`
).join('')
const choices = obj => Object.entries(obj).map(([id, name]) => ({ id, name }))
const on = (el, selector, action) => el.querySelectorAll(selector).forEach(node =>
  node.addEventListener('click', event => action(node, event)))
const freshFilters = () => ({ type: '', categoryId: '', accountId: '', keyword: '' })
const state = {
  tab: 'list', month: null, range: null, quick: null, filters: freshFilters(),
  panel:'accounts', opened:new Set(), lastAccount: '', lastCategory: {}, limit: 100
}

// Fine lines reminiscent of the engraved patterns on printed currency.
// Storing one path keeps a large deck of accounts lightweight.
const engraving = `<svg class="lg-engraving" aria-hidden="true" viewBox="0 0 300 130" preserveAspectRatio="none">
  <path fill="none" vector-effect="non-scaling-stroke" d="${Array.from({length:21},(_,i)=>
    `M-10 ${126+i*3}C55 ${80+i*4} 119 ${190-i*4} 190 ${106-i*1.15}S280 ${58+i*5} 320 ${4+i*4}`
  ).join(' ')}"/></svg>`

function emptyArt(kind) {
  // Keep empty states distinct without drawing charts for nonexistent data.
  return `<svg viewBox="0 0 180 126" class="lg-illustration" aria-hidden="true">
    <ellipse cx="88" cy="111" rx="72" ry="5" fill="#749980" opacity=".17"/>
    <path d="M43 101C1 69 51 5 98 10c43 6 73 53 45 79-23 28-73 25-100 12" fill="#98c794" opacity=".16"/>
    <path d="M30 105Q5 97 9 73q20 9 21 32M33 98Q14 66 32 48q14 15 1 50M145 98q3-28 26-34-1 24-26 34" fill="#8dbfa0"/>
    <g fill="none" stroke="#477f5e" stroke-width="1.4" stroke-linecap="round"><path d="M16 85q12 14 18 25M33 108l-2-46m106 46 25-32"/></g>
    <path d="M150 48q-3-9 6-15 6 10-6 15M143 62q-16-1-14-12 11-1 14 12" fill="#a1bf69"/>
    <path d="M139 76l12-34" stroke="#8fa05b" stroke-width="1.3"/>
    <g transform="rotate(-8 88 63)">
      <rect x="42" y="23" width="79" height="84" rx="9" fill="#356c55"/>
      <rect x="45" y="24" width="75" height="79" rx="7" fill="#e3d9c2"/>
      <rect x="44" y="22" width="76" height="78" rx="7" fill="#fff8de"/>
      <rect x="41" y="19" width="74" height="79" rx="7" fill="#66a485"/>
      <path d="M50 21v75" stroke="#47826b" stroke-width="2"/>
      <path d="M65 37h36M65 45h22" stroke="#cce0bd" stroke-width="4" stroke-linecap="round"/>
      <path d="M73 99v13l5-5 5 5V99" fill="#e3a448"/>
    </g>
    <g transform="rotate(9 102 78)">
      <path d="M76 38H132v64l-5-4-5 4-5-4-5 4-6-4-5 4-5-4-5 4-5-4-5 4-5-4Z" fill="#fffefa" stroke="#dfd6be" stroke-width="1.2"/>
      <path d="M86 49h17m-17 8h32m-32 8h21m-21 8h28m-28 9h19" stroke="#cad6c6" stroke-linecap="round" stroke-width="3"/>
    </g>
    ${kind==='search'?`<g stroke-linecap="round"><path d="m133 91 17 16" stroke="#3b816d" stroke-width="9"/>
      <circle cx="120" cy="79" r="18" fill="#e9f5ee" fill-opacity=".8" stroke="#4c917c" stroke-width="6"/>
      <path d="M110 79q0-6 7-9" stroke="#fff" stroke-width="4" fill="none"/></g>`:`
      <circle cx="126" cy="91" r="21" fill="#d98b37"/><circle cx="124" cy="89" r="20" fill="#ffe3a3"/>
      <circle cx="124" cy="89" r="16" fill="#f5bd64"/><path d="m117 80 7 8 7-8m-13 8h12m-12 5h12m-6-5v11"
        stroke="#fff4c5" stroke-linecap="round" stroke-width="2.7" fill="none"/>`}
    <path fill="#e5ad56" d="M30 13q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9m101 3q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7"/>
  </svg>`
}

function emptyPanel(kind) {
  const filtered = kind === 'search'
  const stats = kind === 'stats'
  const first = !db.transactions.length
  const prompt = filtered ? '没有匹配的账单' : stats ? '本月还没有支出' : first ? '记下第一笔收支' : '这段时间还没有账单'
  const hint = filtered ? '换个关键词，或清除筛选条件试试。' :
    stats ? '记下支出后，这里会显示每日趋势和分类排行。' :
    first ? '从一杯咖啡、一次出行开始，慢慢了解钱花在哪里。' : '选择其他日期查看，或添加一笔新记录。'
  return `<div class="lg-empty">
    ${emptyArt(kind)}<strong>${prompt}</strong><p>${hint}</p>
    ${filtered ? '<button class="btn small" data-reset>清除筛选</button>' :
      `<button class="lg-ghost" data-add>${icon('plus',16)} 记一笔</button>`}
  </div>`
}

// Calendar keys are local date strings, including for comparisons near midnight.
function shiftMonth(month, step) {
  const date = new Date(month + '-01T12:00')
  date.setMonth(date.getMonth() + step)
  return date.getFullYear() < 1 || date.getFullYear() > 9999 ? month : ymd(date).slice(0, 7)
}

function endOfMonth(month) {
  const date = new Date(month + '-01T12:00')
  date.setMonth(date.getMonth() + 1, 0)
  return month + '-' + pad(date.getDate())
}

function period(month = state.month || currentMonth()) {
  return state.range || [month + '-01', endOfMonth(month)]
}

function shortcuts() {
  const today = ymd()
  const year = today.slice(0, 4)
  const monday = new Date(today + 'T12:00')
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return {
    '今天': [today, today],
    '本周': [ymd(monday), ymd(sunday)],
    '本月': [currentMonth() + '-01', endOfMonth(currentMonth())],
    '今年': [year + '-01-01', year + '-12-31'],
    '全部': [minDay, maxDay]
  }
}

function quickDates() {
  const [start, end] = period()
  return `<div class="lg-quick">${Object.entries(shortcuts()).map(([name, [from, to]]) => {
    const active = from === start && end === to
    return `<button data-quick="${name}" aria-pressed="${active}" class="${active ? 'active' : ''}">${name}</button>`
  }).join('')}</div>`
}

function matches(t, f) {
  if (f.type && f.type !== (t.flow||t.type)) return false
  if (f.categoryId?.startsWith('direct-')) {
    if(f.categoryId.slice(7)!==t.categoryId)return false
  } else if (f.categoryId && f.categoryId !== t.categoryId && f.categoryId !== byId(db.categories,t.categoryId)?.parentId) return false
  if (f.accountId && f.accountId !== t.accountId && f.accountId !== t.toAccountId) return false
  const q = f.keyword.trim().toLowerCase()
  if (!q) return true
  return [t.note, flows[t.flow] || types[t.type], categoryPath(byId(db.categories, t.categoryId)), byId(db.accounts, t.accountId)?.name,
    byId(db.accounts, t.toAccountId)?.name, (t.amountCents / 100).toFixed(2), t.date]
    .some(s => s?.toLowerCase().includes(q))
}

function totals(records) {
  const result = { expense: 0, income: 0 }
  for (const t of records) if (t.type !== 'transfer') result[t.type] += t.amountCents
  return result
}

export function showAssets(){
  state.tab='manage'
  state.panel='accounts'
}
export function currentAssets(hidden=false){
  return assetStrip(balances(),hidden)
}
export function balances() {
  const result = new Map(db.accounts.map(a => [a.id, a.openingCents]))
  for (const t of db.transactions) {
    result.set(t.accountId, result.get(t.accountId) + (t.type === 'income' ? 1 : -1) * t.amountCents)
    if (t.type === 'transfer') result.set(t.toAccountId, result.get(t.toAccountId) + t.amountCents)
  }
  return result
}

export function transactionRows(records, detailed = false) {
  return records.map(t => {
    const cat = byId(db.categories, t.categoryId)
    const source = byId(db.accounts, t.accountId)
    const target = t.type === 'transfer' ? byId(db.accounts, t.toAccountId) : null
    const account = [source?.name, target?.name].filter(Boolean).join(' → ')
    const time = t.date.slice(11, 16)
    const title = categoryPath(cat) || flows[t.flow] || types[t.type]
    const subtitle = detailed ? [time, t.note].filter(Boolean).join(' · ') :
      [shortDay(t.date) + ' ' + time, account].filter(Boolean).join(' · ')
    const amount = ({ income: '+', expense: '−', transfer: '' })[t.type] + money(t.amountCents)
    return `<button type="button" data-transaction="${h(t.id)}" class="lg-row ${detailed ? 'lg-detailed' : ''}"
        title="${h([title, account, t.note, '点击编辑'].filter(Boolean).join(' · '))}">
      ${iconBadge(t.type === 'transfer' ? 'transfer' : cat)}
      <span class="lg-item"><strong>${h(title)}${!detailed && t.note ? `<span class="lg-caption"> · ${h(t.note)}</span>` : ''}</strong>
        <small>${h(subtitle)}</small></span>
      ${detailed ? `<span class="lg-account" title="${h(account)}"><span class="lg-account-icons">
        ${source ? accountIcon(source, 21) : ''}${target ? accountIcon(target, 21) : ''}</span><span>${h(account)}</span></span>` : ''}
      <span class="lg-amount lg-${t.type}">${amount}</span>
    </button>`
  }).join('')
}

export function showAllTransactions() {
  Object.assign(state, {tab:'list', month:null, range:null, quick:'全部', filters:freshFilters(), limit:100})
}

function monthBar(month) {
  const isRange = state.tab === 'list' && state.range
  let label = monthLabel(month)
  if (isRange) {
    const [from, to] = state.range
    label = from === minDay && to === maxDay ? '全部日期' : from === to ? shortDay(from) :
      shortDay(from) + ' – ' + shortDay(to)
  }
  const step = (direction, text, glyph) => isRange ? '' :
    `<button class="icon-btn" title="${text}" aria-label="${text}" data-month="${direction}"
      ${month === shiftMonth(month, direction) ? 'disabled' : ''}>${icon(glyph, 16)}</button>`
  return `<div class="lg-period">
    <button class="lg-period-picker" title="选择日期" data-period>${label}${icon('chevron-down', 15)}</button>
    ${!isRange ? `<div class="lg-month-step">${step(-1, '上个月', 'chevron-left')}${step(1, '下个月', 'chevron-right')}</div>` : ''}
    ${!isRange && month !== currentMonth() ? '<button class="lg-link" data-month="0">回到本月</button>' : ''}
  </div>`
}

function datePicker(root, month) {
  const [from, to] = period(month)
  const modes = state.tab === 'list' ? { month: '按月', range: '指定日期', all: '全部日期' } : { month: '按月' }
  let mode = state.tab !== 'list' || !state.range ? 'month' : from === minDay && to === maxDay ? 'all' : 'range'
  const d = modal({
    title: '选择日期', width: 410,
    body: `<form id="lg-date-form" class="lg-date-form" novalidate>
      ${state.tab === 'list' ? segments(modes, mode) : ''}
      <div data-mode="month" class="form-grid">
        <div class="field"><label for="lg-year">年份</label>
          <input id="lg-year" inputmode="numeric" maxlength="4" value="${month.slice(0, 4)}"></div>
        <div class="field"><label for="lg-month">月份</label><select id="lg-month">
          ${options(Array.from({length: 12}, (_, i) => ({id: pad(i + 1), name: (i + 1) + ' 月'})), month.slice(5))}</select></div>
      </div>
      <div data-mode="range" class="form-grid">
        <div class="field"><label for="lg-from">起始日期</label><input type="date" id="lg-from" value="${mode === 'all' ? ymd() : from}"></div>
        <div class="field"><label for="lg-to">结束日期</label><input type="date" id="lg-to" value="${mode === 'all' ? ymd() : to}"></div>
      </div>
      <p data-mode="all" class="muted">显示所有月份的账单。</p>
      <div class="form-error" role="alert"></div>
    </form>`,
    footer: `${state.tab === 'list' ? '<button class="lg-link lg-left" data-today>只看今天</button>' : ''}
      <button class="btn" data-cancel>取消</button><button class="btn primary" type="submit" form="lg-date-form">确定</button>`
  })
  const $ = s => d.el.querySelector(s)
  const setMode = next => {
    mode = next
    setActive(d.el, mode)
    d.el.querySelectorAll('[data-mode]').forEach(n => n.hidden = n.dataset.mode !== mode)
    $('.form-error').textContent = ''
  }
  setMode(mode)
  on(d.el, '[data-segment]', n => setMode(n.dataset.segment))
  on(d.el, '[data-cancel]', () => d.close())
  const apply = range => {
    state.quick = null
    state.range = range
    state.limit = 100
    d.close()
    renderLedger(root)
  }
  on(d.el, '[data-today]', () => apply([ymd(), ymd()]))
  $('#lg-date-form').onsubmit = event => {
    event.preventDefault()
    const year = $('#lg-year').value.trim()
    const start = $('#lg-from').value
    const end = $('#lg-to').value
    if (mode === 'all') return apply([minDay, maxDay])
    if (mode === 'range') {
      if (!start || !end || start < minDay || end > maxDay || start > end)
        return $('.form-error').textContent = '请选择有效日期，结束日期不能早于起始日期。'
      return apply([start, end])
    }
    if (!/^\d{4}$/.test(year) || year === '0000') return $('.form-error').textContent = '请输入有效的四位年份。'
    state.month = year + '-' + $('#lg-month').value
    apply(null)
  }
}

// Smaller currency and fraction marks, without rounding cents in compact mode.
function price(cents, digits = signedMoney(cents).length) {
  const [whole, fraction] = money(Math.abs(cents)).slice(1).split('.')
  return `<strong class="lg-price" style="--digits:${digits}"><span>${cents < 0 ? '−' : ''}¥</span>${whole}<em>.${fraction}</em></strong>`
}

function summary(records) {
  const { income, expense } = totals(records)
  const digits = Math.max(...[income, expense, income-expense].map(value => signedMoney(value).length))
  const metric = (name, amount, type, glyph) => `<div class="lg-metric lg-${type}">
    <small><i>${icon(glyph,15)}</i>${name}</small>${price(amount,digits)}
  </div>`
  return `<div class="lg-summary">
    ${metric('总支出',expense,'expense','arrow-up')}
    ${metric('总收入',income,'income','arrow-down')}
    ${metric('结余',income - expense,'balance','wallet')}
  </div>`
}

function filters() {
  const f = state.filters
  const field = (id, title, items = []) => `<label class="lg-select">
      <select data-filter="${id}" aria-label="${title}"><option value="">全部${title}</option>${options(items,f[id])}</select>
      ${icon('chevron-down',14)}
    </label>`
  return `<div class="lg-filters">
    <label class="lg-search">${icon('search', 17)}<input type="search" placeholder="搜索备注、分类、金额…" aria-label="搜索账单" data-filter="keyword" value="${h(f.keyword)}"></label>
    ${field('type','类型',choices({...types,...flows}))}${field('categoryId','分类')}${field('accountId','账户',db.accounts)}
    <button class="lg-link" data-reset title="清除筛选条件">重置</button>
  </div>`
}

function results(records) {
  const groups = new Map()
  for (const [i, t] of records.entries()) {
    const date = t.date.slice(0, 10)
    if (!groups.has(date) && i >= state.limit) break
    if (!groups.has(date)) groups.set(date, { items: [], expense: 0, income: 0 })
    const day = groups.get(date)
    if (t.type !== 'transfer') day[t.type] += t.amountCents
    if (i < state.limit) day.items.push(t)
  }
  if (!records.length) {
    const filtered = Object.values(state.filters).some(Boolean)
    return emptyPanel(filtered ? 'search' : 'bills')
  }
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  return Array.from(groups, ([date, { items, expense, income }]) => {
    const weekday = '日一二三四五六'[new Date(date + 'T12:00').getDay()]
    const label = date === ymd() ? '今天' : date === ymd(yesterday) ? '昨天' : ''
    const day = label ? `<strong>${label}</strong>${shortDay(date)}` : `<strong>${shortDay(date)}</strong>周${weekday}`
    const subtotal = [expense && '支出 ' + money(expense), income && '收入 ' + money(income)].filter(Boolean).join('　')
    return `<div class="lg-day"><div class="lg-day-head"><span>${day}</span><span>${subtotal}</span></div>${transactionRows(items, true)}</div>`
  }).join('') + (state.limit < records.length ? `<button class="lg-link lg-more" data-more>继续加载 · 还有 ${records.length - state.limit} 笔</button>` : '')
}

// All bar heights use the same zero baseline. Empty days keep a hit target
// and a keyboard label, without introducing fictional expenses.
function expenseTrend(daily, month, total, count) {
  const peak = Math.max(...daily)
  const peakDay = month + '-' + pad(daily.indexOf(peak)+1)
  const active = daily.filter(Boolean).length
  const unit = 10 ** Math.floor(Math.log10(peak))
  // Round to even cents to keep the midpoint tick exact for sub-yuan amounts.
  const step = unit < 100 ? 2 : unit / 2
  const ceiling = Math.ceil(peak / step) * step
  const chart = daily.map((value, i) => {
    const date = month + '-' + pad(i + 1)
    const label = dayLabel(date) + ' · ' + money(value)
    const flags = [date === ymd() ? 'lg-today':'', value === peak ? 'lg-peak':''].join(' ')
    return `<button class="lg-bar ${flags}" data-day="${date}" aria-label="${label}" data-label="${label}">
      ${value ? `<span class="lg-column" style="height:${value / ceiling * 100}%"></span>` : ''}
      <small>${i === 0 || (i + 1) % 5 === 0 ? i + 1 : ''}</small></button>`
  }).join('')
  const observation = (label, amount) => `<div><small>${label}</small><b>${amount}</b></div>`
  const ticks = [ceiling, Math.round(ceiling / 2), 0].map(cents =>
    `<span>${money(cents).replace(/\.00$/, '')}</span>`
  ).join('')
  return `<section class="card lg-report lg-trend">
    <div class="lg-section-head"><h2>每日支出趋势</h2><span class="muted">共 ${active} 天有支出</span></div>
    <div class="lg-chart"><div class="lg-axis">${ticks}</div>
      <div class="lg-plot">${chart}</div>
    </div>
    <div class="lg-observations">
      ${observation('单日最高 · ' + dayLabel(peakDay), money(peak))}
      ${observation('平均每笔支出', money(Math.round(total / count)))}
    </div>
  </section>`
}

function groupAmounts(type, amounts) {
  return roots(type).map(parent => {
    const direct = amounts.get(parent.id) || 0
    const included = children(parent.id).filter(c => amounts.has(c.id))
      .map(c => ({...c, amount:amounts.get(c.id)})).sort((a,b) => b.amount-a.amount)
    const amount = included.reduce((sum,c) => sum+c.amount,direct)
    return {...parent, direct, amount, children:included}
  }).filter(c => c.amount > 0).sort((a,b) => b.amount-a.amount)
}

function expenseRanking(categories, total) {
  // Angles, track lengths, percentages and ordering all share the same
  // unrounded amounts. Limit labels only, never truncate the data series.
  const colors = ['#4b9e80','#e7ab57','#719ac7','#c87c8c','#9687c8','#7fbcaf','#bc936d','#90ae59']
  let offset = 0
  const slices = groupAmounts('expense', categories).map((category, i) => {
    const {id,amount} = category
    const share = amount / total * 100
    const slice = { id, amount, category, share, offset, color:colors[i%colors.length] }
    offset += share
    return slice
  })
  const ring = slices.map(({offset,share,color}) =>
    `<circle cx="20" cy="20" r="15.9155" fill="none" stroke="${color}" stroke-width="5.1"
        stroke-dasharray="${share} ${100-share}" stroke-dashoffset="-${offset}"/>`
  ).join('')
  const rows = slices.map(({id,amount,category,share,color}) => {
    const caption = share < .1 ? '<0.1%' : share.toFixed(1) + '%'
    const {name, children, direct} = category
    const nested = children.length > 0
    const line = (key,label,cents,item) => `<button data-rank-item="${h(key)}" title="${h(label)} · 查看明细">
      ${item ? iconBadge(item,15) : ''}<span>${h(label)}</span><strong>${money(cents)}</strong>${icon('chevron-right',13)}</button>`
    return `<div class="lg-rank-block"><button class="lg-rank" data-rank="${h(id)}" style="--ink:${color}"
        title="${h(name)} · ${money(amount)} · ${nested ? '展开分类' : '查看明细'}" ${nested ? 'aria-expanded="false"' : ''}>
      ${iconBadge(category)}
      <span class="lg-rank-label"><b>${h(name)}${nested ? icon('chevron-down',13) : ''}</b>
        <span class="lg-track"><span style="width:${share}%"></span></span>
      </span>
      <span class="muted">${h(caption)}</span><strong>${money(amount)}</strong></button>
      ${nested ? `<div class="lg-breakdown" hidden>
        ${children.map(c => line(c.id,c.name,c.amount,c)).join('')}
        ${direct ? line('direct-'+id,'未细分',direct) : ''}
        <button data-rank-item="${h(id)}" class="lg-link">查看全部明细 ${icon('chevron-right',13)}</button>
      </div>` : ''}</div>`
  }).join('')
  return `<section class="card lg-report lg-ranking">
    <div class="lg-section-head"><h2>分类支出排行</h2>
      <svg class="lg-ring" viewBox="0 0 40 40" aria-hidden="true">${ring}</svg></div>
    ${rows}
  </section>`
}

function stats(records, month) {
  const daily = Array(Number(endOfMonth(month).slice(-2))).fill(0)
  const categories = new Map()
  const transfers = new Map()
  let count = 0
  for (const t of records) {
    if (t.type === 'transfer') {
      const flow = t.flow || 'transfer'
      transfers.set(flow,(transfers.get(flow) || 0) + t.amountCents)
    }
    if (t.type !== 'expense') continue
    count++
    daily[Number(t.date.slice(8, 10)) - 1] += t.amountCents
    categories.set(t.categoryId, (categories.get(t.categoryId) || 0) + t.amountCents)
  }
  const spent = daily.reduce((sum, value) => sum + value, 0)
  const report = spent ? `<div class="lg-stat-grid">${expenseTrend(daily,month,spent,count)}${expenseRanking(categories,spent)}</div>` :
    `<section class="card lg-report">${emptyPanel('stats')}</section>`
  const lending = !transfers.size ? '' : `<section class="card lg-flow-stats">
    <div class="lg-section-head"><h2>转账与借还</h2><span class="muted">不计入收支</span></div>
    <div class="lg-flow-items">${Object.entries({transfer:'转账',...flows}).map(([key,label])=> `<button
      data-flow-total="${key}" ${transfers.has(key) ? '' : 'disabled'}>
        <small>${label}${transfers.has(key) ? icon('chevron-right',12) : ''}</small>
        ${price(transfers.get(key) || 0)}</button>`).join('')}</div>
    </section>`
  return spent ? report + lending : lending + report
}

function management() {
  const items={accounts:'资产账户',expense:'支出分类',income:'收入分类'}
  return `<div class="lg-controls"><div class="seg">${Object.entries(items).map(([id,name])=>
    `<button data-manage="${id}" aria-pressed="${state.panel===id}" class="${state.panel===id?'active':''}">${name}</button>`).join('')}</div></div>
    ${state.panel==='accounts'?accountRows(balances()):categoryRows(state.panel,iconBadge,state.opened)}`
}

function move(action,id){
  const side=(action==='repay'||action==='lend'||action==='in')?'toAccountId':'accountId'
  const date=localTime()
  if(action==='yield'){
    const cat=roots('income').find(c=>c.name==='投资')
    if(!cat)toast('请为收益选择收入分类')
    openTransaction(null,{type:'income',date,accountId:id,categoryId:cat?.id,note:'理财收益',yield:true})
    return
  }
  openTransaction(null,{type:action==='expense'?'expense':'transfer',flow:flows[action]?action:'',date,[side]:id})
}

function segments(items, active) {
  const glyph = {expense:'arrow-up', income:'arrow-down', transfer:'transfer'}
  return `<div class="seg">${Object.entries(items).map(([id, label]) =>
    `<button type="button" data-segment="${id}" class="${id === active ? 'active' : ''}" aria-pressed="${id === active}">
      ${glyph[id] ? icon(glyph[id],15) : ''}${label}</button>`
  ).join('')}</div>`
}

function setActive(el, active) {
  el.querySelectorAll('[data-segment]').forEach(n => {
    n.classList.toggle('active', n.dataset.segment === active)
    n.setAttribute('aria-pressed', String(n.dataset.segment === active))
  })
}

export function renderLedger(root) {
  if (state.quick) state.range = shortcuts()[state.quick]
  const month = state.month || currentMonth()
  const isList = state.tab === 'list'
  const isManage = state.tab === 'manage'
  const [start, end] = isList ? period(month) : [month + '-01', endOfMonth(month)]
  const records = db.transactions.filter(t => {
    const day = t.date.slice(0, 10)
    return day >= start && day <= end
  }).sort((a, b) => b.date.localeCompare(a.date))
  const f = state.filters
  if (f.accountId && !byId(db.accounts, f.accountId)) f.accountId = ''
  if (f.categoryId && !byId(db.categories, f.categoryId.replace(/^direct-/,''))) f.categoryId = ''
  root.innerHTML = `<div class="lg-page">
    <div class="page-head"><div class="actions"><h1>记账</h1>
      ${segments({list: '账单', stats: '月度统计', manage: '账户与分类'}, state.tab)}</div>
      <button class="btn primary" data-add title="记一笔　⌘N">${icon('plus')} 记一笔</button>
    </div>
    <div class="lg-content">${isManage ? management() : `
      ${currentAssets()}
      <section class="card lg-overview">
        ${engraving}
        <div class="lg-period-head">${monthBar(month)}<small class="muted" data-count></small>${isList ? quickDates() : ''}</div>
        <div data-summary></div>
      </section>
      ${isList ? `<section class="card lg-list">${filters()}<div data-results></div></section>` : stats(records, month)}`}</div>
  </div>`
  const $ = s => root.querySelector(s)
  const restart = () => { state.limit = 100; renderLedger(root) }
  on(root, '[data-segment]', n => { state.tab = n.dataset.segment; restart() })
  on(root, '[data-add]', () => openTransaction())
  on(root,'[data-assets]',()=>{showAssets();restart();root.scrollIntoView({block:'start'})})
  if (isManage) {
    const detail = filter => {
      state.tab = 'list'
      state.quick = '全部'
      state.filters = { ...freshFilters(), ...filter }
      restart()
      root.scrollIntoView({block: 'start'})
    }
    on(root,'[data-manage]', n=>{state.panel=n.dataset.manage; restart()})
    root.querySelectorAll('[data-tree]').forEach(d=>{
      d.ontoggle=()=>{if(d.isConnected) {
        state.opened[d.open?'add':'delete'](d.dataset.tree)
        $('[data-expand]').textContent=roots(state.panel).every(c=>state.opened.has(c.id)||!children(c.id).length)?'全部收起':'全部展开'
      }}
    })
    on(root,'[data-expand]',n=>{
      for(const c of roots(state.panel)) state.opened[n.textContent==='全部收起'?'delete':'add'](c.id)
      restart()
    })
    on(root,'[data-history]',n=>detail({accountId:n.dataset.history}))
    on(root,'[data-move]',n=>move(n.dataset.move,n.dataset.id))
    on(root, '[data-account]', n => editAccount(byId(db.accounts, n.dataset.account), null, detail))
    on(root, '[data-category]', (n,e) => {
      e.preventDefault()
      editCategory(n.dataset.kind,byId(db.categories,n.dataset.category),c=>{
        if(c.parentId){state.opened.add(c.parentId);restart()}
      },detail,n.dataset.parent)
    })
    return
  }
  on(root, '[data-period]', () => datePicker(root, month))
  on(root, '[data-quick]', n => {
    state.month = null
    state.quick = n.dataset.quick === '本月' ? null : n.dataset.quick
    state.range = null
    restart()
  })
  on(root, '[data-month]', n => {
    state.quick = null
    state.month = n.dataset.month === '0' ? null : shiftMonth(month, Number(n.dataset.month))
    state.range = null
    restart()
  })
  const showTotals = selected => {
    $('[data-summary]').innerHTML = summary(selected)
    const filtered = isList && Object.values(f).some(Boolean)
    const count = $('[data-count]')
    count.textContent = `${filtered ? '已筛选 ' : ''}${selected.length} 笔${isList ? '' : '记录 · 转账和借还不计入收支'}`
    count.title = '转账和借还不计入收支'
  }
  if (!isList) {
    showTotals(records)
    const ring = $('.lg-ring')
    root.querySelectorAll('[data-rank]').forEach((row,i) => {
      const highlight = active => {
        ring.classList.toggle('has-focus', active)
        ring.children[i].classList.toggle('focused', active)
      }
      row.onmouseenter = row.onfocus = () => highlight(true)
      row.onmouseleave = row.onblur = () => highlight(false)
    })
    on(root, '[data-rank], [data-day], [data-rank-item], [data-flow-total]', n => {
      if (n.hasAttribute('aria-expanded')) {
        const open = n.getAttribute('aria-expanded') !== 'true'
        n.setAttribute('aria-expanded', String(open))
        n.nextElementSibling.hidden = !open
        if (open) n.nextElementSibling.scrollIntoView({block:'nearest'})
        return
      }
      state.filters = { ...freshFilters(), type: n.dataset.flowTotal || 'expense',
        categoryId: n.dataset.rank || n.dataset.rankItem || '' }
      state.quick = null
      state.range = n.dataset.day ? [n.dataset.day, n.dataset.day] : null
      state.tab = 'list'
      restart()
      root.scrollIntoView({block:'start'})
    })
    return
  }
  const reset = () => { state.filters = freshFilters(); restart() }
  const updateCategories = () => {
    const control = $('[data-filter="categoryId"]')
    const available = db.categories.filter(c => !f.type || c.type === f.type)
      .map(c => ({...c, name: categoryPath(c)+(f.type ? '' : ' · ' + types[c.type])}))
    if(f.categoryId?.startsWith('direct-')) {
      const selected=byId(available,f.categoryId.slice(7))
      if(selected) available.push({id:f.categoryId,name:selected.name+' · 未细分'})
    }
    if (!byId(available, f.categoryId)) f.categoryId = ''
    control.innerHTML = '<option value="">全部分类</option>' + options(available, f.categoryId)
    control.disabled = f.type === 'transfer' || !!flows[f.type]
  }
  function updateRows() {
    const selected = records.filter(t => matches(t, f))
    showTotals(selected)
    root.querySelectorAll('.lg-select select').forEach(n => {
      n.classList.toggle('selected', Boolean(n.value))
      n.title = n.selectedOptions[0]?.textContent || ''
    })
    const list = $('[data-results]')
    list.innerHTML = results(selected)
    on(list, '[data-transaction]', n => openTransaction(byId(db.transactions, n.dataset.transaction)))
    on(list, '[data-more]', () => { state.limit += 100; updateRows() })
    on(list, '[data-reset]', reset)
    on(list, '[data-add]', () => openTransaction())
    $('.lg-filters [data-reset]').disabled = !Object.values(f).some(Boolean)
  }
  on(root, '[data-reset]', reset)
  root.querySelectorAll('[data-filter]').forEach(n => {
    n.addEventListener(n.tagName === 'SELECT' ? 'change' : 'input', () => {
      f[n.dataset.filter] = n.value
      if (n.dataset.filter === 'type') updateCategories()
      state.limit = 100
      updateRows()
    })
  })
  updateCategories()
  updateRows()
}

window.addEventListener('keydown', event => {
  if (event.metaKey && event.key === 'f' && !event.isComposing && !document.querySelector('.modal')) {
    const search = document.querySelector('.lg-page [data-filter="keyword"]')
    if (!search) return
    event.preventDefault()
    search.focus()
    search.select()
  }
})

// Work in integer cents throughout, including the optional quick-entry calculation.
function readCents(value, opening = false) {
  const text = value.normalize('NFKC').replaceAll('−', '-').trim()
  if (!text) throw new Error(opening ? '请输入初始余额，留空时可填 0。' : '请输入金额。')
  if (!/^[+-]?(?:\d+\.?\d{0,2}|\.\d{1,2})(?:\s*[+-]\s*(?:\d+\.?\d{0,2}|\.\d{1,2}))*$/.test(text))
    throw new Error('金额最多两位小数，支持加减，比如 25.5+6。')
  const terms = text.replace(/\s/g, '').match(/[+-]?[\d.]+/g)
  let total = 0
  for (const term of terms) {
    const [whole, part = ''] = term.replace(/^[+-]/, '').split('.')
    const cents = Number(whole || 0) * 100 + Number(part.padEnd(2, '0'))
    if (cents > maxCents) throw new Error('金额超出上限，最多可输入 99999999999.99 元。')
    total += term.startsWith('-') ? -cents : cents
  }
  if (Math.abs(total) > maxCents) throw new Error('金额超出上限，最多可输入 99999999999.99 元。')
  if (!opening && total <= 0) throw new Error('金额必须大于 0 元。')
  return total
}

function validateName(value) {
  const name = value.trim()
  if (!name || name.length > 40) throw new Error('名称需要 1 至 40 个字。')
  return name
}

// A nested category/account form should never discard a partially entered transaction.
function editor({ title, entity, record, width = 430, body, collect, saved, detail }) {
  const isTransaction = entity === 'transaction'
  const id = 'lg-' + entity
  const noun = { transaction: '账单', account: '账户', category: '分类' }[entity]
  const d = modal({
    title, width,
    body: `<form id="${id}" class="lg-form" novalidate>
      ${body}<div class="form-error" role="alert" aria-live="polite"></div></form>`,
    footer: `${record ? `<button type="button" class="lg-delete lg-left" data-delete>${icon('trash', 16)} 删除${noun}</button>` : ''}
      ${record && detail ? '<button type="button" class="lg-link" data-detail>查看账单</button>' : ''}
      ${record && isTransaction ? '<button type="button" class="lg-link" data-duplicate>再记一笔</button>' : ''}
      <button type="button" class="btn" data-cancel>取消</button>
      ${!record && isTransaction ? `<button type="submit" class="btn" data-next form="${id}" title="保存并继续记账　⇧↩">保存再记</button>` : ''}
      <button type="submit" class="btn primary" form="${id}">保存</button>`
  })
  const form = d.el.querySelector('form')
  const $ = s => d.el.querySelector(s)
  let pending = false
  // A retry after a successful write but failed refresh must not post twice.
  const requestId = !record && isTransaction ? 'form-'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-') : ''
  async function perform(action) {
    if (pending) return
    pending = true
    $('.form-error').textContent = ''
    const buttons = d.el.querySelectorAll('button[type="submit"], [data-delete], [data-cancel]')
    buttons.forEach(n => n.disabled = true)
    try {
      await action()
    } catch (error) {
      $('.form-error').textContent = error.message
      $('.form-error').scrollIntoView({ block: 'nearest' })
    } finally {
      pending = false
      buttons.forEach(n => n.disabled = false)
    }
  }
  on(d.el, '[data-cancel]', () => d.close())
  on(d.el, '[data-duplicate]', () => {
    d.close()
    openTransaction(null, { ...record, date:localTime(), duplicate:true })
  })
  on(d.el, '[data-detail]', () => {
    d.close()
    detail({ [entity + 'Id']: record.id })
  })
  on(d.el, '[data-delete]', () => perform(async () => {
    const description = isTransaction ?
      `确定删除这笔${flows[record.flow] || types[record.type]}${money(record.amountCents)} 吗？账户余额会同步更新，删除后无法撤销。` :
      `确定删除${noun}「${record.name}」吗？这项操作无法撤销。`
    if (!await confirmDialog({ title: '删除' + noun, message: description })) return
    await mutate({ op: 'delete', entity, id: record.id })
    d.close()
    toast(noun + '已删除')
  }))
  form.onsubmit = event => {
    event.preventDefault()
    const next = Boolean(event.submitter?.hasAttribute('data-next'))
    perform(async () => {
      const data = collect($)
      if (record) data.id = record.id
      const result = await mutate({ op: 'save', entity, data, ...(requestId?{requestId}:{}) })
      d.close()
      toast(noun + (record ? '已更新' : '已保存'))
      saved?.(result, next)
    })
  }
  form.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return
    if (event.target.type === 'search') {
      event.preventDefault()
      const found = d.el.querySelectorAll('[data-bank]:not([hidden])')
      if (found.length === 1) found[0].click()
      return
    }
    if (event.target.tagName !== 'INPUT' && !(event.target.tagName === 'TEXTAREA' && event.metaKey)) return
    // Avoid invoking the first external submit button ("保存再记") on Return.
    event.preventDefault()
    if (event.shiftKey && $('[data-next]')) form.requestSubmit($('[data-next]'))
    else form.requestSubmit()
  })
  const first = $('input')
  first?.focus()
  first?.select()
  return { ...d, $ }
}

const editAccount = makeAccountEditor({ editor, readCents, validateName })

function editCategory(type, record, saved, detail, parentId = '') {
  const parent=record?.parentId || parentId
  const fixed=record && children(record.id).length>0
  let symbol = record?.icon || byId(db.categories,parent)?.icon || 'other'
  const d = editor({
    title: (record ? '编辑' : '新增') + types[type] + '分类', entity: 'category', record, saved, detail,
    body: `<div class="field"><label for="lg-category-parent">所属分类</label>
        <select id="lg-category-parent" ${fixed?'disabled':''}><option value="">一级分类</option>${options(roots(type).filter(c=>c.id!==record?.id),parent)}</select>
        ${fixed?'<small class="muted">含二级分类。删除或调整层级前，请先移动或删除下级分类。</small>':''}</div>
      <div class="field"><label for="lg-category-name">分类名称</label>
        <input id="lg-category-name" maxlength="40" placeholder="例如，咖啡" value="${h(record?.name || '')}"></div>
      <div class="field"><label>选择图标</label>
        <div class="lg-symbols">${Object.entries(symbols).map(([key, caption]) =>
          `<button type="button" data-symbol="${key}" class="${symbol === key ? 'selected' : ''}" title="${caption}" aria-label="${caption}" aria-pressed="${symbol === key}">
            ${iconBadge(key)}</button>`
        ).join('')}</div></div>`,
    collect: $ => ({ type, name: validateName($('#lg-category-name').value), icon: symbol, parentId: $('#lg-category-parent').value })
  })
  on(d.el, '[data-symbol]', n => {
    symbol = n.dataset.symbol
    d.el.querySelectorAll('[data-symbol]').forEach(el => {
      el.classList.toggle('selected', el === n)
      el.setAttribute('aria-pressed', String(el === n))
    })
  })
}

export function openTransaction(record = null, previous = null, onSaved = null) {
  let type = record?.type || previous?.type || 'expense'
  let flow=record?.flow||previous?.flow||''
  const selectedCategories = previous?.assistantDraft ? {} : { ...state.lastCategory }
  if (previous?.categoryId || previous?.yield)selectedCategories[type]=previous.categoryId || ''
  const original = record || (previous?.duplicate ? previous : null)
  if (original?.categoryId) selectedCategories[type] = original.categoryId
  const recent=db.transactions[0]
  const recentID=recent?.flow==='borrow'||recent?.flow==='collect'?recent.toAccountId:recent?.accountId
  const eligible=a=>a&&['asset','savings','prepaid','credit'].includes(kindOf(a))
  const usual=[state.lastAccount,recentID].find(id=>eligible(byId(db.accounts,id)))||db.accounts.find(eligible)?.id
  let source = record?.accountId || previous?.accountId || (previous?.assistantDraft?'':usual)
  let target = record?.toAccountId || previous?.toAccountId || ''
  if (previous?.toAccountId && !previous?.accountId && source===target) source=''
  const date = record?.date || (previous?.assistantDraft && previous.date) || (previous ? previous.date.slice(0, 10) + localTime().slice(10) : localTime())
  const d = editor({
    title: record ? '编辑账单' : '记一笔', entity: 'transaction', record, width: 596,
    body: `<div class="lg-types">${segments({...types,...flows}, flow||type)}</div>
      <label class="lg-value" for="lg-amount">
        <span>¥</span><input id="lg-amount" aria-label="金额（元）" autocomplete="off" inputmode="decimal" placeholder="0.00"
          maxlength="60" value="${original ? (original.amountCents / 100).toFixed(2) : ''}">
        <small data-preview aria-live="polite">支持加减</small></label>
      <div class="field" data-category-field><label data-chosen-label>一级分类</label><div class="lg-choices" data-choices role="group" aria-label="一级分类"></div>
        <div data-subchoices role="group" aria-label="二级分类"></div></div>
      <div data-flowhint class="lg-flowhint" hidden></div>
      <div class="form-grid">
        <div class="field"><label for="lg-source" data-source-label>账户</label>
          <div class="lg-bank-field"><span data-source-icon></span><select id="lg-source"></select></div></div>
        <div class="field" data-target-field><label for="lg-target">转入账户</label>
          <div class="lg-bank-field"><span data-target-icon></span><select id="lg-target"></select></div></div>
        <div class="field" data-date-field><label for="lg-date">日期时间</label>
          <input id="lg-date" type="datetime-local" min="${minDay}T00:00" max="${maxDay}T23:59" value="${h(date)}"></div>
        <div class="field" data-note-field><label for="lg-note">备注</label>
          <textarea id="lg-note" rows="1" placeholder="写点备注（选填）" maxlength="5000">${h(original?.note || (previous?.yield?previous.note:''))}</textarea></div>
      </div>`,
    collect: $ => {
      const amountCents = readCents($('#lg-amount').value)
      const categoryId = type === 'transfer' ? '' : selectedCategories[type] || ''
      if (!categoryId && type !== 'transfer') throw new Error('请选择或添加一个分类。')
      if (!source) throw new Error('请先选择或添加'+$('[data-source-label]').textContent+'。')
      if (type === 'transfer') {
        if (!target) throw new Error('请先选择或添加'+$('label[for=lg-target]').textContent+'。')
        if (target === source) throw new Error('转出账户和转入账户不能相同。')
      }
      const date = $('#lg-date').value
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date) || !$('#lg-date').validity.valid)
        throw new Error('请选择有效的日期和时间。')
      return { type, flow, amountCents, categoryId, accountId: source, toAccountId: type === 'transfer' ? target : '',
        date, note: $('#lg-note').value.trim() }
    },
    saved: (result, next) => {
      state.lastAccount = flow==='borrow'||flow==='collect'?target:source
      if (type !== 'transfer') state.lastCategory[type] = selectedCategories[type]
      onSaved?.(result)
      if (next) openTransaction(null, result)
    }
  })
  const $ = d.$
  const amount = $('#lg-amount')
  amount.addEventListener('input', () => {
    amount.classList.toggle('lg-long', amount.value.length > 13)
    let preview = '支持加减'
    if (/[+−-]/.test(amount.value)) {
      try { preview = '= ' + money(readCents(amount.value)) } catch { preview = '' }
    }
    $('[data-preview]').textContent = preview
    previewFlow()
  })
  amount.dispatchEvent(new Event('input'))

  function showCategories() {
    const group = $('[data-choices]')
    $('[data-category-field]').hidden = type === 'transfer'
    if (type === 'transfer') return
    const list = roots(type)
    if (byId(db.categories,selectedCategories[type])?.type!==type) selectedCategories[type]=(previous?.assistantDraft||previous?.yield&&type==='income')?'':list[0]?.id
    const current=byId(db.categories,selectedCategories[type])
    const active=current?.parentId||current?.id
    const ahead=group.scrollTop
    $('[data-chosen-label]').textContent='分类'+(current?'　'+categoryPath(current):'')
    group.innerHTML=list.map(c=>`<button type="button" data-choice="${h(c.id)}" title="${h(c.name)}" class="${active===c.id?'selected':''}" aria-pressed="${active===c.id}">
      ${iconBadge(c)}<span>${h(c.name)}</span><i>${icon('check',11)}</i></button>`).join('')+
      `<button type="button" data-choice="" aria-label="新增一级分类"><span class="lg-icon">${icon('plus',18)}</span><span>新增</span></button>`
    const sub=$('[data-subchoices]')
    sub.hidden=!active
    sub.innerHTML=active?`<small>二级分类</small>${children(active).map(child=>`<button type="button" aria-pressed="${child.id===current.id}" data-sub="${h(child.id)}">${h(child.name)}</button>`).join('')}
      <button type="button" data-sub="" class="lg-link">＋ 新增二级</button>`:''
    function choose(id,parent){
      if(!id){
        editCategory(type,null,cat=>choose(cat.id),null,parent);return
      }
      selectedCategories[type]=id
      showCategories()
    }
    on(group,'[data-choice]',n=>choose(n.dataset.choice))
    on(sub,'[data-sub]',n=>choose(n.dataset.sub,active))
    group.scrollTop=ahead
    const button=group.querySelector('.selected')
    if(button&&(button.offsetTop<ahead || button.offsetTop+button.offsetHeight>group.clientHeight+ahead))group.scrollTop=button.offsetTop
  }

  function allowed(key) {
    const kinds=routes[flow]?.[key==='source'?0:1]
    return db.accounts.filter(a=>(!kinds||kinds.includes(kindOf(a))) &&
      !(key==='target'&&source===a.id))
  }
  function previewFlow(){
    const label=$('[data-flowhint]')
    label.hidden=type!=='transfer'
    if(label.hidden)return
    const text=routes[flow]?.[4]||'两个账户间划转，不计入收入或支出。'
    const current=balances()
    if(record) {
      current.set(record.accountId,current.get(record.accountId)+(record.type==='income'?-1:1)*record.amountCents)
      if(record.toAccountId)current.set(record.toAccountId,current.get(record.toAccountId)-record.amountCents)
    }
    let value=0
    try{value=readCents(amount.value)}catch{}
    const describe=(id,delta)=>{
      const a=byId(db.accounts,id)
      if(!a)return ''
      const n=current.get(id)+delta
      return `<b>${h(a.name)}</b> ${n<0&&['credit','payable','loan'].includes(kindOf(a))?'待还 '+money(-n):signedMoney(n)}`
    }
    const excess=flow==='repay'&&target&&value>Math.max(0,-current.get(target))?'还款金额超过当前欠款，超出部分将形成正余额。':
      flow==='collect'&&source&&value>Math.max(0,current.get(source))?'收回金额超过当前应收，将形成负余额。':''
    label.innerHTML=`${text}${source&&target&&value?`<div>记账后　${describe(source,-value)}　·　${describe(target,value)}</div>`:''}${excess?'<strong>'+excess+'</strong>':''}`
  }
  function showAccounts() {
    const src=allowed('source')
    if (!byId(src,source))source=previous?.assistantDraft?'':src.find(a=>a.id!==target&&eligible(a))?.id||src.find(a=>a.id!==target)?.id||src[0]?.id||''
    const dest=allowed('target')
    if (!byId(dest,target))target=previous?.assistantDraft?'':dest.find(eligible)?.id||dest[0]?.id||''
    const menu=(selection,items,key)=>(!selection?`<option value="">请选择或新增${key}</option>`:'')+options(items,selection)+'<option value="new">＋ 新增账户</option>'
    $('#lg-source').innerHTML=menu(source,src,$('[data-source-label]').textContent)
    $('#lg-target').innerHTML=menu(target,dest,$('label[for=lg-target]').textContent)
    $('[data-source-icon]').innerHTML=source?accountIcon(byId(db.accounts,source),23):icon('wallet')
    $('[data-target-icon]').innerHTML=target?accountIcon(byId(db.accounts,target),23):icon('wallet')
    previewFlow()
  }
  for (const key of ['source', 'target']) {
    const select = $('#lg-' + key)
    // Pointer users see bank badges and live balances. Retain the native
    // select for keyboard navigation, type-ahead and screen readers.
    select.addEventListener('mousedown', e => {
      if (e.button !== 0) return
      e.preventDefault()
      const amounts = balances()
      const picker = modal({
        title:'选择'+(key==='target'?$('label[for=lg-target]'):$('[data-source-label]')).textContent,width:412,
        body:`<div class="lg-pick-list">${allowed(key).map(account => `
          <button data-pick="${h(account.id)}" aria-pressed="${select.value===account.id}"
              ${key==='target'&&source===account.id?'disabled':''}>
            ${accountIcon(account,30)}<span>${h(account.name)}</span>
            <small>${signedMoney(amounts.get(account.id))}</small>${select.value===account.id?icon('check',16):''}
          </button>`).join('')}
          <button data-pick="new" class="lg-create">${icon('plus',16)} 新增账户</button>
          </div>`
      })
      on(picker.el,'[data-pick]',button=>{
        const id = button.dataset.pick
        picker.close()
        select.value=id
        select.dispatchEvent(new Event('change'))
      })
      picker.el.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'})
    })
    select.onchange = () => {
      const apply = id => {
        if (key === 'target') target = id
        else {
          if (type === 'transfer' && id === target) target = source
          source = id
        }
        showAccounts()
      }
      if (select.value === 'new') {
        showAccounts()
        const kinds=routes[flow]?.[key==='source'?0:1]
        editAccount(null,account=>{
          if(kinds&&!kinds.includes(kindOf(account)))toast('账户已添加，当前操作需选择匹配的账户类型')
          else apply(account.id)
        },null,kinds?.[0],kinds)
      } else apply(select.value)
    }
  }
  function changeType(next) {
    const oldFlow=flow
    flow=flows[next]?next:''
    type=flow?'transfer':next
    if(flow && oldFlow!==flow){
      // Keep both ends when a plain transfer is reclassified. Swap only
      // when the opposite orientation retains more compatible accounts.
      const [left,right]=routes[flow]
      const fits=(id,kinds)=>Number(!!id&&kinds.includes(kindOf(byId(db.accounts,id))))
      const score=(a,b)=>fits(a,left)+fits(b,right)
      if(score(target,source)>score(source,target)) [source,target]=[target,source]
    }
    if(oldFlow && type!=='transfer' && !eligible(byId(db.accounts,source))) {
      source=eligible(byId(db.accounts,target)) ? target : usual
    }
    $('#lg-transaction').dataset.kind = type
    const transfer = type === 'transfer'
    setActive(d.el, flow||type)
    $('[data-source-label]').textContent = routes[flow]?.[2] || (transfer ? '转出账户' : '账户')
    $('label[for=lg-target]').textContent = routes[flow]?.[3]||'转入账户'
    $('[data-target-field]').hidden = !transfer
    $('[data-note-field]').classList.toggle('full', !transfer)
    if (transfer && source === target) target = ''
    showCategories()
    showAccounts()
    $('.form-error').textContent = ''
  }
  on(d.el, '[data-segment]', n => changeType(n.dataset.segment))
  changeType(flow||type)
}
