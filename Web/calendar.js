import {layerButton,layerEvents,showSources,externalDetails,loadSystem,invalidateSystem} from './calendar-layers.js'
import {setupScale,zoomBar} from './time-scale.js'
import { createWeekSwipe } from './week-swipe.js'
import { db, h, icon, ymd, localTime, modal, confirmDialog, toast, mutate } from './ui.js'
import { addDays, midnight, daysBetween, occurrences, conflicts } from './recurrence.js'
export { occurrences }

const colors = { green: '青绿', blue: '湖蓝', orange: '杏橙', purple: '藤紫', pink: '蔷薇' }
const repeats = { none: '不重复', daily: '每天', weekly: '每周', monthly: '每月', yearly: '每年' }
const reminders = {
  '-1': '不提醒', 0: '开始时', 5: '提前 5 分钟', 15: '提前 15 分钟', 60: '提前 1 小时', 1440: '提前 1 天',
}
const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const days = (start, count) => Array.from({ length: count }, (_, i) => addDays(start, i))
const asDate = value => new Date(`${value}T00:00`)
const weekStart = date => addDays(midnight(date), -((date.getDay() + 6) % 7))
const timeText = date => localTime(date).slice(11)
const monthDay = date => `${date.getMonth() + 1}月${date.getDate()}日`
const fullDate = date => `${date.getFullYear()}年${monthDay(date)}`
const clockMinutes = date => date.getHours() * 60 + date.getMinutes()
const isToday = date => ymd(date) === ymd()
const eventTag = item => `data-event="${h(item.event.id)}" data-cal-color="${h(item.event.color)}" title=""
  data-start="${+item.start}" data-end="${+item.end}"`
const touchesDay = ({start, end}, date) => end > date && start < addDays(date, 1)
const sortDay = (a, b) => Number(b.event.allDay) - Number(a.event.allDay) || a.start - b.start

let focus = midnight(new Date())
let mode = 'month'
let query = ''
let timelineScroll = null
let showAgenda = false
let shown = [], calendarCleanup, scaleTimed
const swatch = e => e.holiday ? '--cal-color:#e64a5c;' : /^#[0-9a-f]{6}$/i.test(e.swatch) ? '--cal-color:'+e.swatch+';' : ''
const findShown = id => shown.find(e=>e.id===id) || db.events.find(e=>e.id===id)
let previousDay = ymd()

// Choose a day from the home agenda, leaving navigation to the caller.
export function showCalendarDay(date) {
  focus = midnight(date)
  previousDay = ymd()
  mode = 'day'
  query = ''
  timelineScroll = null
}

// The local system calendar supplies the leap-month rules. On systems where
// that calendar is unavailable, keep Gregorian dates and omit the extra label.
function makeLunarCalendar() {
  try {
    const fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {month:'long',day:'numeric'})
    if (fmt.resolvedOptions().calendar === 'chinese') return fmt
  } catch { /* System does not expose the Chinese calendar. */ }
}
const lunarCalendar = makeLunarCalendar()
const lunarDays = [
  '初一','初二','初三','初四','初五','初六','初七','初八','初九','初十',
  '十一','十二','十三','十四','十五','十六','十七','十八','十九','二十',
  '廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十',
]
export function lunar(date, includeMonth = false) {
  if (!lunarCalendar || date.getFullYear() < 1901 || date.getFullYear() > 2099) return ''
  const parts = lunarCalendar.formatToParts(date)
  const month = (parts.find(p => p.type === 'month')?.value || '').replace(/^十一月$/, '冬月').replace(/^十二月$/, '腊月').replace(/^一月$/, '正月')
  const day = parts.find(p => p.type === 'day')?.value
  const name = lunarDays[Number(day)-1] || day
  if (!month || !lunarDays.includes(name)) return ''
  return includeMonth ? '农历' + month + name : name === '初一' ? month : name
}

function changeMonth(date, year, month) {
  const next = new Date(date)
  next.setFullYear(year, month + 1, 0)
  next.setDate(Math.min(next.getDate(), date.getDate()))
  return next
}

function advance(delta) {
  const next = mode === 'month'
    ? changeMonth(focus, focus.getFullYear(), focus.getMonth() + delta)
    : addDays(focus, delta * (mode === 'week' ? 7 : 1))
  if (next.getFullYear() >= 1 && next.getFullYear() <= 9999) focus = next
}

function rangeTitle() {
  if (mode === 'day') return fullDate(focus)
  if (mode === 'month') return `${focus.getFullYear()}年${focus.getMonth() + 1}月`
  const from = weekStart(focus), end = addDays(from, 6)
  if (from.getFullYear() !== end.getFullYear()) return `${fullDate(from)} – ${fullDate(end)}`
  if (from.getMonth() !== end.getMonth()) return `${fullDate(from)} – ${monthDay(end)}`
  return `${fullDate(from)} – ${end.getDate()}日`
}

function picker(year) {
  return `<div class="cal-year">
    <button class="icon-btn" aria-label="上一年" data-year="${year - 1}">${icon('chevron-left', 16)}</button>
    <strong>${year} 年</strong>
    <button class="icon-btn" aria-label="下一年" data-year="${year + 1}">${icon('chevron-right', 16)}</button>
  </div><div class="cal-months">${Array.from({ length: 12 }, (_, i) => `
    <button data-month="${year}-${i}" class="${year === focus.getFullYear() && i === focus.getMonth() ? 'active' : ''}">${i + 1}月</button>`).join('')}</div>`
}

function toolbar() {
  const agendaTitle = showAgenda ? '收起日程栏' : '显示日程栏'
  const title = rangeTitle().replace(/^(\d+年)/, '<span>$1</span>')
  return `<div class="cal-tools">
    <div class="cal-tools-left">
      <div class="cal-picker-wrap">
        <button class="cal-when" data-act="jump" title="跳转月份" aria-expanded="false">${title}${icon('chevron-down', 15)}</button>
        <div class="cal-picker card" hidden>${picker(focus.getFullYear())}</div>
      </div>
      <div class="cal-nav">
        <button class="icon-btn" data-act="prev" title="上一页  ⌘←" aria-label="上一页">${icon('chevron-left', 17)}</button>
        <button data-act="today" title="回到今天  ⌘T">今天</button>
        <button class="icon-btn" data-act="next" title="下一页  ⌘→" aria-label="下一页">${icon('chevron-right', 17)}</button>
      </div>
    </div>
    <div class="cal-switches">
      <div class="seg" role="group" aria-label="日历视图">
        ${[['month', '月', '3'], ['week', '周', '2'], ['day', '日', '1']].map(([key, name, shortcut]) =>
          `<button data-mode="${key}" title="${name}视图  ⌘${shortcut}" aria-pressed="${mode === key}" class="${mode === key ? 'active' : ''}">${name}</button>`).join('')}
      </div>
      ${mode !== 'week' ? `<button class="icon-btn cal-rail-toggle" data-act="rail" aria-label="${agendaTitle}" title="${agendaTitle}" aria-pressed="${showAgenda}">
        <svg class="glyph" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="M14.75 4v16"/>
          ${showAgenda?'<path d="M16 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3Z" fill="currentColor" opacity=".24" stroke="none"/>':''}
        </svg>
      </button>` : ''}
    </div>
  </div>`
}

function occurrenceText({ event, start, end }, viewedDay) {
  if (event.allDay) {
    const last = new Date(+end - 1)
    return ymd(start) === ymd(last) ? '全天' : `${monthDay(start)} – ${monthDay(last)} · 全天`
  }
  const startDay = viewedDay && start < viewedDay ? `${monthDay(start)} ` : ''
  const endDay = ymd(start) === ymd(end) ? '' : `${monthDay(end)} `
  return `${startDay}${timeText(start)} – ${endDay}${timeText(end)}`
}

function datedOccurrence(item, includeYear = false) {
  const {start,event,end} = item
  const text = occurrenceText(item)
  if (event.allDay && ymd(start)!==ymd(new Date(+end-1))) {
    return includeYear ? `${start.getFullYear()}年${text}` : text
  }
  const date = includeYear ? fullDate(start) : `${monthDay(start)} 周${weekdays[start.getDay()]}`
  return `${date} · ${text}`
}

function chip(item, date, details = false) {
  const { event, start } = item
  const label = `${event.title} · ${occurrenceText(item,date)}${event.location ? ' · ' + event.location : ''}`
  let time = event.allDay ? '' : start < date ? '跨天' : timeText(start)
  if (details && event.allDay) time = '全天'
  if (details && !event.allDay && ymd(start)===ymd(item.end)) time = occurrenceText(item)
  const extra = (event.allDay ? ' all-day' : '')+(event.holiday?' cal-festival':'')
  return `<button class="cal-chip${extra}" style="${swatch(event)}" ${eventTag(item)} aria-label="${h(label)}">${time ? `<time>${h(time)}</time>` : ''}<span>${h(event.title)}</span></button>`
}

function monthView() {
  const first = new Date(focus)
  first.setDate(1)
  const from = weekStart(first)
  const next = changeMonth(first, first.getFullYear(), first.getMonth() + 1)
  const to = addDays(weekStart(addDays(next, -1)), 7)
  const count = daysBetween(from, to)
  const entries = occurrences(shown, from, to).sort(sortDay)
  const selected = entries.filter(item => touchesDay(item, focus))
  const week = days(from, 7).map(d => `<span>周${weekdays[d.getDay()]}</span>`).join('')
  const cells = days(from, count).map(d => {
    const key = ymd(d)
    const list = entries.filter(item => touchesDay(item, d))
    const aside = d.getMonth() !== focus.getMonth()
    const classes = [aside && 'aside', isToday(d) && 'today', ymd(focus) === key && 'chosen'].filter(Boolean)
    return `<div class="cal-cell ${classes.join(' ')}" data-cell="${key}">
      <div class="cal-number">
        <button data-day="${key}" title="查看${monthDay(d)}" aria-label="${fullDate(d)}，${list.length} 个日程" ${isToday(d) ? 'aria-current="date"' : ''}>${d.getDate()}</button>
        <button class="cal-count" data-overflow="${key}" hidden></button>
        <small>${h(lunar(d))}</small>
        <button class="cal-plus" data-add="${key}" title="添加日程" aria-label="${monthDay(d)}添加日程">${icon('plus', 15)}</button>
      </div>
      <div class="cal-lines" data-size="${list.length}">${list.slice(0,18).map(item=>chip(item,d)).join('')}</div>
    </div>`
  }).join('')
  return `<div class="cal-weekdays">${week}</div>
    <div class="cal-month cal-rows-${count / 7}" style="--rows:${count / 7}">${cells}</div>
    ${daySummary(selected)}`
}

function daySummary(selected) {
  const more = selected.length-2
  return `<div class="cal-summary">
      <button data-day="${ymd(focus)}" class="cal-date-link">${monthDay(focus)} · 周${weekdays[focus.getDay()]}${icon('chevron-right', 14)}</button>
      <div class="cal-summary-events">${selected.length
        ? selected.slice(0,2).map(item => chip(item, focus, true)).join('')
        : '<span>还没有安排，双击空白处即可添加日程</span>'}</div>
      ${more>0 ? `<button class="cal-rest" data-overflow="${ymd(focus)}" aria-label="另有 ${more} 个日程，查看当天">另有 ${more} 项</button>` : ''}
      <button data-add="${ymd(focus)}" class="icon-btn" title="添加日程" aria-label="添加日程">${icon('plus', 17)}</button>
    </div>`
}

function quietDay(date) {
  return `<div class="cal-quiet">
    <svg aria-hidden="true" width="132" height="96" viewBox="0 0 132 96" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13 64a44 44 0 0 1 26-45c21-10 46-4 61 11 11 11 15 22 10 40-4 12-20 16-43 16-27 1-50-6-54-22Z" fill="var(--accent-soft)"/>
      <circle cx="31" cy="31" r="13" fill="var(--event-orange)" opacity=".58"/>
      <g stroke="currentColor">
        <path fill="var(--panel)" d="M34 37a5 5 0 0 1 5-5h46a5 5 0 0 1 5 5v35a5 5 0 0 1-5 5H39a5 5 0 0 1-5-5Z"/>
        <path d="M34 46h56M47 28v9m30-9v9M16 77h83m4 0h5"/>
        <path d="M60 70q3-13 12-18"/>
        <path d="M61 65q-2-10-12-9 3 10 12 9Zm3-5q2-10 13-10-3 10-13 10Z" fill="var(--active)"/>
        <path d="M102 23v7m-3.5-3.5h7M18 55v4m-2-2h4m89 5q2-5 6-6m-10 7-1-5"/>
      </g>
    </svg>
    <span>这一天还没有安排</span>
    <button data-add="${date}">${icon('plus',14)}添加日程</button>
  </div>`
}

function agendaRow(item, upcoming) {
  const {event,start} = item
  const when = upcoming ? `${monthDay(start)}　${event.allDay?'全天':timeText(start)}` : occurrenceText(item,focus)
  const flags = `${event.repeat !== 'none' ? icon('repeat',12) : ''}${event.reminderMinutes >= 0 ? icon('bell',12) : ''}`
  return `<button class="cal-entry" style="${swatch(event)}" ${eventTag(item)}>
    <time>${h(when)}${flags}</time>
    <b>${h(event.title)}</b>
    ${event.location ? `<small>${icon('map-pin',12)}<span>${h(event.location)}</span></small>` : ''}
  </button>`
}

function dayAgenda() {
  const tomorrow = addDays(focus,1)
  const week = occurrences(shown,focus,addDays(focus,8))
  const selected = week.filter(item => item.start < tomorrow).sort(sortDay)
  const upcoming = week.filter(item => item.start >= tomorrow)
  const date = ymd(focus)
  const today = isToday(focus)
  return `<aside class="cal-rail card" aria-label="${monthDay(focus)}的日程">
    <button class="cal-stamp" data-day="${date}" title="查看${monthDay(focus)}">
      <span>${focus.getMonth()+1}月 · 星期${weekdays[focus.getDay()]}</span>
      <strong>${focus.getDate()}</strong>
      <small>${h(lunar(focus,true))}</small>
    </button>
    <div class="cal-feed">
      <div class="cal-rail-head"><h3>${today?'今日':'当天'}日程</h3>${selected.length ? `<small>${selected.length}</small>`:''}
        <button class="icon-btn" data-add="${date}" title="添加日程" aria-label="${monthDay(focus)}添加日程">${icon('plus',17)}</button>
      </div>
      ${selected.length ? `<div class="cal-entries">${selected.map(item => agendaRow(item,false)).join('')}</div>` : quietDay(date)}
      ${upcoming.length ? `<div class="cal-rail-head cal-ahead"><h3>接下来七天</h3><small>${upcoming.length}</small></div>
        <div class="cal-entries">${upcoming.map(item => agendaRow(item,true)).join('')}</div>` : ''}
    </div>
  </aside>`
}

// Pack overlapping times into lanes. Independent groups reclaim the full
// width of a day and very short events are given a readable hit target.
function layoutTimes(items, date, minimum, limit) {
  const blocks = []
  let group = [], lanes = []
  const finish = () => {
    if(lanes.length>limit) {
      blocks.push({...group[0],bottom:Math.max(...lanes),columns:1,stack:group.length})
    } else {
      for(const block of group)blocks.push({...block,columns:lanes.length})
    }
    group = []
    lanes = []
  }
  for (const item of items) {
    const start = item.start < date ? 0 : clockMinutes(item.start)
    const end = item.end >= addDays(date, 1) ? 1440 : clockMinutes(item.end)
    const top = start, bottom = Math.max(start+1,end)
    if (lanes.every(until => until <= top)) finish()
    let lane = lanes.findIndex(until => until <= top)
    if (lane < 0) lane = lanes.length
    lanes[lane] = bottom
    group.push({ item, date, top, bottom, lane })
  }
  finish()
  // Preserve the real start and interval graph even when zoomed out.
  // Only enlarge a short label into empty space before its next neighbour.
  const following=new Map()
  let nextFull=1440
  for(let i=blocks.length-1;i>=0;i--) {
    const b=blocks[i], until=Math.min(following.get(b.lane)??1440,nextFull)
    b.limit=Math.max(b.bottom,Math.min(until,b.top+minimum,1440))
    following.set(b.lane,b.top)
    if(b.columns===1)nextFull=b.top
  }
  return blocks
}

function timeBlock({ item, date, top, bottom, lane, columns, limit, stack }, step) {
  // Account for the 1px gap. A 14px title must fit inside its own slot.
  const height=(limit-top)*step/60-1
  const extra=height<14?' cal-mark-only':height<28?' cal-compact':''
  const slot=`top:min(${top/14.4}%,calc(100% - 4px));height:max(4px,calc(${(limit-top)/14.4}% - 1px));`
  if(stack)return `<button class="cal-block cal-grouped${extra}" data-cal-color="blue" data-overflow="${ymd(date)}"
    aria-label="${stack} 项日程重叠，查看当天" style="${slot}left:2px;right:2px">
    <b>${stack} 项日程</b></button>`
  const { event } = item
  const times = occurrenceText(item,date)
  const compact = item.start < date ? '跨天' : timeText(item.start)
  const detail = item.start < date ? ' · '+times : times.slice(5)
  const label = `${times} · ${event.title}${event.location ? ' · ' + event.location : ''}`
  return `<button ${eventTag(item)} class="cal-block${extra}${columns>1?' cal-overlap':''}" aria-label="${h(label)}"
    style="${swatch(event)}${slot}left:calc(${lane / columns * 100}% + 2px); width:calc(${100 / columns}% - 4px)">
    <b>${h(event.title)}</b>
    ${bottom - top > 35 ? `<time>${compact}<span>${h(detail)}</span></time>` : ''}
    ${bottom - top > 55 && event.location ? `<span>${icon('map-pin', 12)} ${h(event.location)}</span>` : ''}
  </button>`
}

function timeView() {
  const dates = mode === 'week' ? days(weekStart(focus), 7) : [focus]
  const entries = occurrences(shown, dates[0], addDays(dates.at(-1), 1))
  const agenda = dates.map(date => {
    const list = entries.filter(e => touchesDay(e, date))
    const timed = list.filter(e => !e.event.allDay)
    return { date, timed, allDay: list.filter(e => e.event.allDay) }
  })
  // Pack overlaps only once the actual column width and hour height are known.
  const columnSizes = `repeat(${dates.length},minmax(78px,1fr))`
  const minimumWidth = 66 + 78 * dates.length
  const hourLabels = Array.from({ length: 25 }, (_, i) =>
    `<span>${String(i).padStart(2,'0') + ':00'}</span>`).join('')
  const todayIncluded = dates.some(isToday)
  const now = todayIncluded ? '<time class="cal-current-time"></time>' : ''
  const header = agenda.map(({date}) => `
      <button class="cal-col-head ${isToday(date) ? 'today' : ''}" data-day="${ymd(date)}" ${isToday(date)?'aria-current="date"':''}>
        <span>周${weekdays[date.getDay()]}</span><b>${date.getDate()}</b>
        <small>${h(lunar(date))}</small>
      </button>`).join('')
  const allDay = agenda.map(({date, allDay}) => {
    const chips = allDay.map(e => chip(e, date))
    const stack = chips.length <= 3 ? chips.join('') : `${chips.slice(0,2).join('')}
      <details><summary title=""><span>另有 ${chips.length-2} 项</span><span>收起日程</span>${icon('chevron-down',12)}</summary>
        ${chips.slice(2).join('')}
      </details>`
    return `<div class="cal-whole" data-allday="${ymd(date)}" title="双击添加全天日程">${stack}</div>`
  }).join('')
  const columns = agenda.map(({date}) => `
      <div class="cal-column ${isToday(date) ? 'today' : ''}" data-time="${ymd(date)}" title="双击添加日程">
        ${isToday(date) ? '<div class="cal-now"></div>' : ''}
      </div>`).join('')
  scaleTimed = (view, step) => {
    const minimum=Math.ceil(16*60/step)
    view.querySelectorAll('.cal-column').forEach((column,i)=>{
      const a=agenda[i]
      const updated=layoutTimes(a.timed,a.date,minimum,Math.max(2,Math.floor(column.clientWidth/41)))
      column.querySelectorAll('.cal-block').forEach(b=>b.remove())
      column.insertAdjacentHTML('afterbegin',updated.map(block=>timeBlock(block,step)).join(''))
    })
  }
  return `<div class="cal-timeview cal-${mode}"
      style="--cal-columns:${columnSizes}; --cal-width:${minimumWidth}px">
      <div class="cal-time-inner">
        <div class="cal-sticky">
          <div class="cal-matrix cal-date-head"><span></span>${header}</div>
          <div class="cal-matrix cal-all-head"><span>全天</span>${allDay}</div>
        </div>
        <div class="cal-track"><div class="cal-matrix cal-times"><div class="cal-hour-labels">${hourLabels}${now}</div>${columns}</div></div>
      </div>
    </div>
    ${zoomBar(mode === 'week' ? '左右滑动切换周，双击空白处或拖选时段添加日程' : '双击空白处或拖选时段即可添加日程')}`
}

function searchView() {
  const text = query.trim().toLocaleLowerCase()
  const results = shown.filter(e =>
    [e.title, e.location, e.note].some(value => value.toLocaleLowerCase().includes(text))
  ).sort((a, b) => b.start.localeCompare(a.start))
  return `<div class="cal-results card">
    <div class="cal-results-head"><h2>搜索结果 <small>${results.length}</small></h2>
      <button class="btn small" data-act="clear">${icon('chevron-left',14)}返回日历</button>
    </div>
    ${results.length ? results.map(event => {
      const item = { event, start: new Date(event.start), end: new Date(event.end) }
      return `<div class="cal-result">
        <button class="cal-result-main" ${eventTag(item)}>
          <span class="cal-swatch">${item.start.getDate()}<small>${item.start.getMonth()+1}月</small></span><div>
          <b>${h(event.title)}</b>
          <span>${datedOccurrence(item,true)}${event.repeat !== 'none' ? ' · ' + repeats[event.repeat] + '重复' : ''}${event.location ? ' · ' + h(event.location) : ''}</span>
          </div>
        </button>
        <button class="btn small" data-day="${ymd(item.start)}">查看当天${icon('chevron-right', 14)}</button>
      </div>`
    }).join('') : `<div class="empty">${icon('search', 26)}<p>没有找到匹配的日程，试试其他标题、地点或备注</p></div>`}
  </div>`
}

// Only the selected date belongs in the Tab order. Arrows move the
// selection; Tab then reaches that day's add button and appointments.
function syncMonthSelection(container) {
  for (const cell of container.querySelectorAll('.cal-cell')) {
    const chosen = cell.classList.contains('chosen')
    for (const button of cell.querySelectorAll('button')) button.tabIndex = chosen ? 0 : -1
    cell.querySelector('[data-day]').setAttribute('aria-pressed',String(chosen))
  }
}

function fitMonth(grid){
  const fit=()=>{
    if(!grid.isConnected)return
    const lines=[...grid.querySelectorAll('.cal-lines')]
    const available=(lines[0]?.clientHeight||0)
    const count=Math.max(1,Math.min(18,Math.floor(available/15)))
    for (const line of lines){
      const hidden=Number(line.dataset.size)-count
      const button=line.parentElement.querySelector('.cal-count')
      button.hidden=hidden<=0
      if(hidden>0){
        button.textContent='+'+hidden+' 个'
        button.title='查看当天全部 '+line.dataset.size+' 个日程'
      }
      Array.from(line.children).forEach((child,i)=>{child.hidden=i>=count})
    }
  }
  const observer=new ResizeObserver(()=>grid.isConnected?fit():observer.disconnect())
  observer.observe(grid)
  fit()
  return ()=>observer.disconnect()
}

function draw(container) {
  calendarCleanup?.()
  if(!container.isConnected)return
  const first=new Date(focus)
  first.setDate(1)
  const from=mode==='month'?weekStart(first):mode==='week'?weekStart(focus):focus
  const to=addDays(from,mode==='month'?44:14)
  loadSystem(from,to,()=>draw(container))
  shown=layerEvents(db.events,from,to,lunar)
  const panel = container.querySelector('.cal-panel')
  const rail = showAgenda && mode !== 'week' && !query.trim()
  panel.classList.toggle('with-rail',rail)
  panel.innerHTML = query.trim() ? searchView() :
    `<div class="cal-main card">${toolbar()}${mode === 'month' ? monthView() : timeView()}</div>${rail ? dayAgenda() : ''}`
  if (mode === 'month') syncMonthSelection(container)
  const view = panel.querySelector('.cal-timeview')
  if (view) updateCurrentTime()
  if (view) calendarCleanup=setupScale(view,timelineScroll,t=>timelineScroll=t,step=>{ scaleTimed(view,step); updateCurrentTime() })
  const grid=panel.querySelector('.cal-month')
  if(grid) calendarCleanup=fitMonth(grid)
}

window.addEventListener('focus',()=>{
  const container=document.getElementById('calendar-page')
  if(!container||document.querySelector('.modal'))return
  invalidateSystem()
  draw(container)
})

function bestTime(date) {
  const next = new Date()
  if (isToday(date)) {
    next.setMinutes(Math.floor(next.getMinutes() / 30) * 30 + 30, 0, 0)
    if (ymd(next) !== ymd(date)) next.setTime(+addDays(midnight(date), 1) - 60000)
  } else {
    next.setTime(date.getTime())
    next.setHours(9, 0, 0, 0)
  }
  return next
}

function action(container, name) {
  const field = container.querySelector('.cal-search input')
  if (name === 'sources') { showSources(()=>draw(container));return }
  if (name === 'search') { field.focus(); field.select(); return }
  if (name === 'add') { openEvent(null, bestTime(focus)); return }
  if (name === 'jump') {
    const panel = container.querySelector('.cal-picker')
    panel.hidden = !panel.hidden
    container.querySelector('.cal-when').setAttribute('aria-expanded', String(!panel.hidden))
    return
  }
  if (name === 'rail') {
    showAgenda = !showAgenda
    draw(container)
    container.querySelector('.cal-rail-toggle')?.focus({preventScroll:true})
    return
  }
  query = field.value = ''
  const pagingWeek = mode === 'week' && (name === 'prev' || name === 'next')
  if (name === 'prev' || name === 'next') advance(name === 'prev' ? -1 : 1)
  if (name === 'today') focus = midnight(new Date())
  if (['month','week','day'].includes(name)) mode = name
  if (!pagingWeek) timelineScroll = null
  draw(container)
  if (pagingWeek) container.querySelector('.cal-week').dataset.slide = name
}

function clickCalendar(container, e) {
  const panel = container.querySelector('.cal-picker')
  if (panel && !e.target.closest('.cal-picker-wrap')) {
    panel.hidden = true
    container.querySelector('.cal-when').setAttribute('aria-expanded', 'false')
  }
  const button = e.target.closest('button')
  if (!button) {
    const cell = e.target.closest('[data-cell]')
    if (cell && !cell.classList.contains('chosen')) {
      // Keep the same DOM node between clicks so a double-click can
      // reliably create an appointment, including a neighboring month's day.
      const date = asDate(cell.dataset.cell)
      if (date.getMonth() !== focus.getMonth()) return
      focus = date
      container.querySelector('.cal-cell.chosen')?.classList.remove('chosen')
      cell.classList.add('chosen')
      syncMonthSelection(container)
      const selected = occurrences(shown, focus, addDays(focus, 1)).sort(sortDay)
      container.querySelector('.cal-summary').outerHTML = daySummary(selected)
      const rail = container.querySelector('.cal-rail')
      if (rail) rail.outerHTML = dayAgenda()
    }
    return
  }
  const data = button.dataset
  if(data.overflow) {
    const d=asDate(data.overflow)
    const items=occurrences(shown,d,addDays(d,1)).sort(sortDay)
    const dlg=modal({title:fullDate(d)+' · '+items.length+' 个日程',width:470,body:'<div class="cal-panel cal-overflow">'+items.map(item=>agendaRow(item,false)).join('')+'</div>',
      footer:'<button class="btn" data-day="'+data.overflow+'">查看当天</button><button class="btn primary" data-add="'+data.overflow+'">添加日程</button>'})
    dlg.el.onclick=evt=>{
      if(!evt.target.closest('[data-add],[data-day],[data-event]'))return
      dlg.close()
      clickCalendar(container,evt)
    }
  } else if (data.event) {
    const event = findShown(data.event)
    if (event?.origin) externalDetails(event,occurrenceText({event,start:new Date(+data.start),end:new Date(+data.end)}))
    else if (event) openEvent(event)
  } else if (data.add) openEvent(null, bestTime(asDate(data.add)))
  else if (data.day) {
    focus = asDate(data.day)
    action(container, 'day')
  } else if (data.act || data.mode) action(container, data.act || data.mode)
  else if (data.year) {
    const year = Math.max(1, Math.min(9999, Number(data.year)))
    panel.innerHTML = picker(year)
  } else if (data.month) {
    const [year, month] = data.month.split('-').map(Number)
    focus = changeMonth(focus, year, month)
    action(container, 'refresh')
  }
}

function createAtPointer(e) {
  if (e.target.closest('button,summary')) return
  const cell = e.target.closest('[data-cell],[data-time],[data-allday]')
  if (!cell) return
  const data = cell.dataset
  const date = asDate(data.cell || data.time || data.allday)
  if (data.cell) openEvent(null, bestTime(date))
  if (data.allday) openEvent(null, date, true)
  if (data.time) {
    const box = cell.getBoundingClientRect()
    // Snap a pointer rounded to the nearest CSS pixel to its half-hour line.
    const y=e.clientY-box.top
    const value=y/box.height*48
    const slot=Math.abs(y-Math.round(value)*box.height/48)<=0.8 ? Math.round(value) : Math.floor(value)
    date.setMinutes(Math.min(slot, 47) * 30)
    openEvent(null, date)
  }
}

// Dragging only proposes a range. As with double-clicking, nothing is
// written until the user has entered a title and confirmed the editor.
function selectRange(e) {
  if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return
  const column = e.target.closest('[data-time]')
  if (!column) return
  const minute = y => {
    const box = column.getBoundingClientRect()
    const slot = Math.round((y - box.top) / box.height * 96)
    return Math.min(96, Math.max(0, slot)) * 15
  }
  const origin = minute(e.clientY)
  const mark = document.createElement('div')
  mark.className = 'cal-draft'
  let from, until
  column.setPointerCapture(e.pointerId)
  column.onpointermove = move => {
    if (!mark.isConnected && Math.abs(move.clientY - e.clientY) < 5) return
    const point = minute(move.clientY)
    from = asDate(column.dataset.time)
    until = new Date(from)
    const low = Math.min(origin, point, 1425)
    const high = Math.max(origin, point, low + 15)
    from.setMinutes(low)
    until.setMinutes(high)
    mark.textContent = `${timeText(from)} – ${timeText(until)}`
    mark.style.top = low / 14.4 + '%'
    mark.style.height = (high - low) / 14.4 + '%'
    if (!mark.isConnected) column.append(mark)
  }
  const cleanup = () => {
    column.onpointermove = column.onpointerup = column.onlostpointercapture = null
    mark.remove()
  }
  column.onlostpointercapture = cleanup
  column.onpointerup = () => {
    cleanup()
    if (from && until > from) openEvent(null, from, false, until)
  }
}

// Show the full details even when an overlap leaves only a sliver of a
// timeline column. Anchor the preview outside the scrolling surface.
function attachPreviews(container) {
  let timer, preview, anchor
  const clear = () => {
    window.clearTimeout(timer)
    preview?.remove()
    anchor = preview = null
  }
  function show(button) {
    if (!button.isConnected || document.querySelector('.modal')) return
    const event = findShown(button.dataset.event)
    if (!event) return
    const start = new Date(+button.dataset.start)
    const end = new Date(+button.dataset.end)
    const details = [
      ['clock', datedOccurrence({event,start,end})],
      ['map-pin', event.location],
      ['repeat', event.repeat !== 'none' ? repeats[event.repeat]+'重复' : ''],
      ['bell', event.reminderMinutes >= 0 ? (reminders[event.reminderMinutes]||'提前 '+Number(event.reminderMinutes)+' 分钟') : ''],
      ['file', event.note]
    ]
    preview = document.createElement('div')
    preview.className = 'cal-preview card'
    preview.dataset.calColor = event.color
    preview.style.cssText=swatch(event)
    preview.setAttribute('aria-hidden','true')
    preview.innerHTML = `<b>${h(event.title)}</b>${details.filter(([,value])=>value).map(([glyph,value])=>
      `<div>${icon(glyph,13)}<span>${h(value)}</span></div>`).join('')}`
    container.querySelector('.cal-panel').append(preview)
    const rect = button.getBoundingClientRect()
    const x = (rect.left+rect.right-preview.offsetWidth)/2
    const y = rect.bottom+8+preview.offsetHeight < window.innerHeight-12 ? rect.bottom+8 : rect.top-preview.offsetHeight-8
    preview.style.left = Math.max(12,Math.min(x,window.innerWidth-preview.offsetWidth-12))+'px'
    preview.style.top = Math.max(12,y)+'px'
  }
  const enter = event=>{
    const button = event.target.closest('[data-event]')
    if (!button || button === anchor) return
    clear()
    anchor=button
    timer=window.setTimeout(()=>show(button),300)
  }
  container.addEventListener('pointerover',enter)
  container.addEventListener('focusin',event=>{if(event.target.matches(':focus-visible'))enter(event)})
  container.addEventListener('pointerout', event => {
    if (anchor && (!(event.relatedTarget instanceof Node) || !anchor.contains(event.relatedTarget))) clear()
  })
  for (const name of ['pointerdown','click','focusout','scroll','wheel','keydown']) {
    container.addEventListener(name,clear,true)
  }
}

export function renderCalendar(root) {
  if (previousDay !== ymd() && ymd(focus) === previousDay) {
    focus = midnight(new Date())
    timelineScroll = null
  }
  previousDay = ymd()
  root.innerHTML = `<section id="calendar-page">
    <header class="page-head">
      <h1>日历</h1>
      <div class="actions">
        ${layerButton()}
        <label class="cal-search">${icon('search', 16)}
          <input type="search" value="${h(query)}" placeholder="搜索日程" aria-label="搜索日程" title="按标题、地点或备注搜索  ⌘F">
          <kbd>⌘F</kbd>
        </label>
        <button class="btn primary" data-act="add" title="添加日程  ⇧⌘N">${icon('plus', 17)}添加日程</button>
      </div>
    </header>
    <section class="cal-panel"></section>
  </section>`
  const container = root.querySelector('#calendar-page')
  container.querySelector('.cal-search input').oninput = e => {
    query = e.target.value
    draw(container)
  }
  container.onclick = e => clickCalendar(container, e)
  container.onpointerdown = selectRange
  container.ondblclick = createAtPointer
  const swipe = createWeekSwipe()
  container.addEventListener('wheel', e => {
    if (mode !== 'week' || !e.target.closest('.cal-week') || e.buttons ||
        document.querySelector('.modal') || container.querySelector('.cal-picker:not([hidden]), .cal-draft')) return
    const delta = swipe(e)
    if (delta === null) return
    e.preventDefault()
    if (delta) action(container, delta > 0 ? 'next' : 'prev')
  }, {passive:false})
  attachPreviews(container)
  draw(container)
}

window.addEventListener('keydown', e => {
  const container = document.getElementById('calendar-page')
  if (!container || document.querySelector('.modal') || e.isComposing || e.defaultPrevented) return
  const source = e.target instanceof Element ? e.target : document.activeElement
  const searching = source.matches('input')
  const cell = source.closest('[data-cell]') || (source.matches('body,main') && container.querySelector('.cal-cell.chosen'))
  const delta = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7}[e.key]
  if (cell && delta && !e.metaKey && !e.altKey && !e.ctrlKey) {
    e.preventDefault()
    const next = addDays(asDate(cell.dataset.cell),delta)
    if (next.getFullYear()<1 || next.getFullYear()>9999) return
    focus=next
    draw(container)
    container.querySelector('.cal-cell.chosen [data-day]')?.focus({preventScroll:true})
    return
  }
  const keys = { '1':'day', '2':'week', '3':'month', f:'search', t:'today', ArrowLeft:'prev', ArrowRight:'next' }
  let target = e.metaKey ? keys[e.key] : null
  if (searching && e.key.startsWith('Arrow')) return
  if (e.key === 'Escape' && (searching || query)) target = 'clear'
  if (e.key === 'Escape' && container.querySelector('.cal-picker:not([hidden])')) target = 'jump'
  if (target) { e.preventDefault(); action(container, target) }
})

// Keep the timeline in sync without replacing the grid or moving scroll.
function updateCurrentTime() {
  const stamp = document.querySelector('#calendar-page .cal-current-time')
  if (!stamp) return
  const current = new Date()
  const minutes = clockMinutes(current)
  stamp.textContent = timeText(current)
  stamp.hidden=[0,420,1440].some(t=>Math.abs(t-minutes)<35)
  stamp.closest('.cal-times').style.setProperty('--cal-now', minutes / 14.4 + '%')
  stamp.parentElement.querySelectorAll('span').forEach((label,hour)=>{
    label.classList.toggle('near-now', hour!==0 && hour!==7 && hour!==24 && Math.abs(hour*60 - minutes) < 16)
  })
}
window.setInterval(updateCurrentTime, 30000)

function optionList(labels, value) {
  return Object.entries(labels).map(([key, label]) =>
    `<option value="${key}"${String(value) === key ? ' selected' : ''}>${label}</option>`
  ).join('')
}

function eventBody(event) {
  const start = new Date(event.start)
  const end = new Date(event.end)
  const shownEnd = event.allDay ? addDays(end, -1) : end
  const dateInput = (key, label, date) => `<div class="cal-date-field">
    <label for="cal-${key}Day">${label}</label>
    <input id="cal-${key}Day" name="${key}Day" type="date" value="${ymd(date)}" min="0001-01-01" max="9999-12-31">
    <input name="${key}Time" type="time" value="${event.allDay ? (key === 'start' ? '09:00' : '10:00') : timeText(date)}" aria-label="${label}时间">
  </div>`
  return `<form id="cal-editor" class="form-grid" novalidate>
    <div class="cal-title-field full" data-cal-color="${h(event.color)}">
      <input name="title" aria-label="日程标题" placeholder="日程标题" value="${h(event.title)}" maxlength="200" autocomplete="off">
    </div>
    <div class="cal-options full">
      <div class="cal-colors" role="radiogroup" aria-label="日程颜色">
        ${Object.entries(colors).map(([key, label]) => `
          <label data-cal-color="${key}" title="${label}"><input type="radio" name="color" value="${key}" aria-label="${label}"${event.color === key ? ' checked' : ''}><span>${icon('check', 15)}</span></label>
        `).join('')}
      </div>
      <label class="cal-toggle">全天<input type="checkbox" name="allDay" role="switch"${event.allDay ? ' checked' : ''}><span></span></label>
    </div>
    <div class="full cal-date-fields">
      ${dateInput('start', '开始', start)}
      ${dateInput('end', '结束', shownEnd)}
      <div class="cal-duration">
        <span>${icon('clock',14)}<output></output></span>
        <div class="cal-lengths">
          <button type="button" data-length="30">30 分钟</button>
          <button type="button" data-length="60">1 小时</button>
          <button type="button" data-length="120">2 小时</button>
        </div>
      </div>
    </div>
    <div class="field">
      <label for="cal-repeat">${icon('repeat', 14)}重复</label>
      <select id="cal-repeat" name="repeat">${optionList(repeats, event.repeat)}</select>
    </div>
    <div class="field">
      <label for="cal-reminder">${icon('bell', 14)}提醒</label>
      <select id="cal-reminder" name="reminderMinutes">${[...new Set(['-1','0','5','15','30','60','1440',String(event.reminderMinutes)])].map(key =>
        `<option value="${key}"${String(event.reminderMinutes) === key ? ' selected' : ''}>${reminders[key]||'提前 '+Number(key)+' 分钟'}</option>`
      ).join('')}</select>
    </div>
    <div class="cal-form-hint full"></div>
    <label class="full cal-optional">${icon('map-pin',16)}<input name="location" aria-label="地点" placeholder="添加地点" value="${h(event.location)}" maxlength="300"></label>
    <label class="full cal-optional">${icon('file',16)}<textarea name="note" aria-label="备注" placeholder="添加备注" maxlength="5000" rows="2">${h(event.note)}</textarea></label>
    <div class="form-error full" role="alert"></div>
  </form>`
}

function readTime(fields, key, allDay) {
  const day = fields.namedItem(key + 'Day').value
  const time = allDay ? '00:00' : fields.namedItem(key + 'Time').value
  if (!day || !time || day.length !== 10) return null
  const str = `${day}T${time}`
  const parsed = new Date(str)
  return Number.isFinite(+parsed) && localTime(parsed) === str ? parsed : null
}

function watchTimes(form, record) {
  const f = form.elements
  let previous = readTime(f, 'start', f.allDay.checked)
  const hint = form.querySelector('.cal-form-hint')
  const length = form.querySelector('.cal-duration output')
  const shortcuts = form.querySelectorAll('[data-length]')
  function updateHint(start) {
    const notes = []
    const lead = Number(f.reminderMinutes.value)
    const repeat = f.repeat.value
    if (start && lead >= 0) {
      const at = new Date(+start - lead*60000)
      if (repeat === 'none') {
        notes.push(at < new Date() ? '提醒时间已过，本次不会发送通知。' : `提醒时间为 ${monthDay(at)} ${timeText(at)}。`)
      } else if (f.allDay.checked) notes.push('全天日程以开始日 00:00 为起点计算提醒。')
    }
    if (record && record.repeat !== 'none') notes.push('此处显示首次日程，编辑或删除会应用到整组重复日程。')
    if (repeat === 'monthly' || repeat === 'yearly') notes.push('没有对应日期时将跳过该次。')
    hint.textContent = notes.join(' ')
  }
  function duration() {
    const allDay = f.allDay.checked
    const start = readTime(f, 'start', allDay)
    const end = readTime(f,'end',allDay)
    const minutes = start && end ? Math.round((end-start)/60000) : null
    updateHint(start)
    shortcuts.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.length)===minutes)))
    length.classList.toggle('invalid',minutes !== null && (allDay?minutes<0:minutes<=0))
    if (minutes===null) length.textContent = '请选择日期和时间'
    else if (minutes<0 || (!allDay && !minutes)) length.textContent = allDay ? '请检查结束日期' : '结束应晚于开始'
    else if (allDay) length.textContent = `共 ${daysBetween(start,end)+1} 天`
    else {
      const days = Math.floor(minutes/1440)
      const hours = Math.floor(minutes/60)%24
      const rest = minutes % 60
      length.textContent = [days && `${days} 天`, hours && `${hours} 小时`, rest && `${rest} 分钟`]
        .filter(Boolean).join(' ')
    }
  }
  shortcuts.forEach(b=>b.onclick=()=>{
    const start = readTime(f,'start',false)
    if (!start) { f.startDay.focus(); return }
    const end = new Date(+start + Number(b.dataset.length)*60000)
    f.endDay.value = ymd(end)
    f.endTime.value = timeText(end)
    duration()
  })
  f.endDay.onchange = f.endTime.onchange = duration
  form.querySelector('.cal-colors').onchange = () => {
    form.querySelector('.cal-title-field').dataset.calColor=f.color.value
  }
  function update() {
    const allDay = f.allDay.checked
    f.startTime.hidden = f.endTime.hidden = allDay
    form.querySelector('.cal-lengths').hidden = allDay
    duration()
  }
  function moveEnd() {
    const start = readTime(f, 'start', f.allDay.checked)
    const end = readTime(f, 'end', f.allDay.checked)
    if (start && previous && end && end >= previous) {
      const shifted = f.allDay.checked
        ? addDays(start, daysBetween(previous, end))
        : new Date(+start + (+end - +previous))
      f.endDay.value = ymd(shifted)
      if (!f.allDay.checked) f.endTime.value = timeText(shifted)
    }
    if (start) previous = start
    duration()
  }
  f.startDay.onchange = f.startTime.onchange = moveEnd
  f.allDay.onchange = () => {
    const checked = f.allDay.checked
    if (f.endTime.value === '00:00' && (f.endDay.value > f.startDay.value || !checked)) {
      f.endDay.value = ymd(addDays(asDate(f.endDay.value), checked ? -1 : 1))
    }
    previous = readTime(f, 'start', checked)
    update()
  }
  f.repeat.onchange = f.reminderMinutes.onchange = update
  update()
}

function eventData(form, record) {
  const f = form.elements
  const title = f.namedItem('title').value.trim()
  const allDay = f.allDay.checked
  const start = readTime(f, 'start', allDay)
  let end = readTime(f, 'end', allDay)
  if (!title) { f.namedItem('title').focus(); throw new Error('请填写日程标题。') }
  if (!start || !end) throw new Error('请填写有效的开始和结束日期、时间。')
  if (allDay) end = addDays(end, 1)
  if (end.getFullYear() > 9999) throw new Error('结束日期超出了支持范围。')
  if (end <= start) throw new Error(allDay ? '结束日期不能早于开始日期。' : '结束时间必须晚于开始时间。')
  return {
    ...(record ? { id: record.id } : {}), title, allDay,
    start: localTime(start), end: localTime(end),
    location: f.namedItem('location').value.trim(), note: f.note.value.trim(),
    color: f.color.value, repeat: f.repeat.value, reminderMinutes: Number(f.reminderMinutes.value),
  }
}

async function allowOverlap(data) {
  const overlaps = conflicts(data, db.events)
  if (!overlaps.length) return true
  const { event, start } = overlaps[0]
  const count = overlaps.length > 1 ? `等 ${overlaps.length} 项日程` : ''
  return confirmDialog({
    title: '日程时间有重叠',
    message: `${fullDate(start)}与「${event.title}」${count}时间重叠，要继续保存吗？`,
    confirmText: '仍然保存', danger: false,
  })
}

export function openEvent(record = null, date = bestTime(document.querySelector('.cal-main') ? focus : new Date()), allDay = false, until = null, draft = null) {
  const event = record || draft?.row || {
    title: '', location: '', note: '', color: 'green', allDay, repeat: 'none', reminderMinutes: -1,
    start: localTime(date), end: localTime(until || (allDay ? addDays(date, 1) : new Date(+date + 3600000))),
  }
  const dialog = modal({
    title: record ? '编辑日程' : '添加日程', body: eventBody(event), width: 510,
    footer: `${record ? `<button type="button" class="btn cal-delete">${icon('trash', 16)}删除</button>` : ''}
      <button type="button" class="btn cal-cancel">取消</button>
      <button type="submit" form="cal-editor" class="btn primary cal-save" title="保存  ⌘↩">${record ? '保存修改' : '保存日程'}</button>`,
  })
  const form = dialog.el.querySelector('#cal-editor')
  const error = form.querySelector('.form-error')
  const save = dialog.el.querySelector('.cal-save')
  const remove = dialog.el.querySelector('.cal-delete')
  const run = async work => {
    if (save.disabled) return
    error.textContent = ''
    save.disabled = true
    if (remove) remove.disabled = true
    try { await work() }
    catch (e) { error.textContent = e.message; error.scrollIntoView({ block: 'nearest' }) }
    finally { save.disabled = false; if (remove) remove.disabled = false }
  }
  watchTimes(form, record)
  form.onkeydown = e => {
    if (e.metaKey && e.key==='Enter' && !e.isComposing) {
      e.preventDefault()
      form.requestSubmit()
    }
  }
  form.onsubmit = e => {
    e.preventDefault()
    run(async () => {
      const data = eventData(form, record)
      if (!(await allowOverlap(data))) return
      const oldFocus = focus
      if (!record || (record.repeat === 'none' && record.start !== data.start)) {
        focus = midnight(new Date(data.start))
        timelineScroll = null
      }
      try { const saved=await mutate({op:'save', entity:'event', data}); draft?.saved(saved) }
      catch (err) { focus = oldFocus; throw err }
      dialog.close()
      toast(record ? '日程已更新' : '日程已添加')
    })
  }
  dialog.el.querySelector('.cal-cancel').onclick = () => dialog.close()
  if (remove) remove.onclick = () => run(async () => {
    const repeat = record.repeat !== 'none'
    const confirmed = await confirmDialog({
      title: repeat ? '删除整组重复日程？' : '删除日程？',
      message: `「${record.title}」${repeat ? '的所有重复日程' : ''}及其提醒将被删除。此操作无法撤销。`,
      confirmText: repeat ? '全部删除' : '删除',
    })
    if (!confirmed) return
    await mutate({ op: 'delete', entity: 'event', id: record.id })
    dialog.close()
    toast('日程已删除')
  })
  requestAnimationFrame(() => form.elements.namedItem('title').focus())
}
