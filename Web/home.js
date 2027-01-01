import {db, icon, h, money, ymd, localTime, navigate} from './ui.js'
import {openTransaction, transactionRows, showAllTransactions, currentAssets, showAssets} from './ledger.js'
import {openEvent, occurrences, lunar, showCalendarDay} from './calendar.js'
import {addDays, midnight} from './recurrence.js'

let selection = '', hidden = false
let nextUpdate = Infinity
const days = '日一二三四五六'
const dayDate = key=>new Date(key+'T00:00')
const monthDay = date=>`${date.getMonth()+1}月${date.getDate()}日`
const time = date=>localTime(date).slice(11)
const overlaps = (item, date)=>item.end>date && item.start<addDays(date,1)

function overview(today) {
  const total = {expense:[0,0],income:[0,0]}
  for (const t of db.transactions) {
    if (t.type==='transfer'||!t.date.startsWith(today.slice(0,7))) continue
    total[t.type][1]+=t.amountCents
    if (t.date.startsWith(today)) total[t.type][0]+=t.amountCents
  }
  const sum=(type,i)=>{
    const [daily,monthly]=total[type]
    const name=i?'收入':'支出'
    const [integer,fraction]=money(daily).slice(1).split('.')
    const amount=hidden?'••••':`<span>¥</span>${integer}<small>.${fraction}</small>`
    return `<div class="sum">
      <div class="sum-label"><i class="flow-${type}">${icon(i?'arrow-down':'arrow-up',16)}</i>今日${name}</div>
      <div class="sum-value" style="--len:${hidden?4:integer.length}">${amount}</div>
      <div class="sum-month">本月${name}<b>${hidden?'••••':money(monthly)}</b></div>
    </div>`
  }
  return `<section class="overview card" aria-label="收支概览">
    <div class="landscape" aria-hidden="true"></div>
    <div class="totals">${['expense','income'].map(sum).join('')}</div>
    <button id="privacy-eye" class="icon-btn" title="${hidden?'显示金额':'隐藏金额'}" aria-label="隐藏首页金额" aria-pressed="${hidden}">${icon(hidden?'eye-off':'eye',17)}</button>
  </section>`
}

function empty(schedule) {
  const message=schedule?(selection?'这一天还没有安排':'未来七天暂无日程'):'还没有账单，记下第一笔吧'
  return `<div class="home-empty"><img src="art/${schedule?'agenda':'wallet'}.png" alt="" draggable="false"><p>${message}</p>
    <button data-new="${schedule?'event':'transaction'}">${icon('plus',15)}${schedule?'添加日程':'记一笔'}</button></div>`
}

function agenda(now) {
  const start=midnight(now)
  const dates=Array.from({length:7},(_,i)=>addDays(start,i))
  const items=occurrences(db.events,start,addDays(start,7))
  if(!dates.some(date=>ymd(date)===selection))selection=''
  const tag=(date,i)=>{
    const key=ymd(date)
    const colors=[...new Set(items.filter(item=>overlaps(item,date)).map(item=>item.event.color))]
    return `<button class="day-pill ${i===0?'today':''}" data-day="${key}" aria-pressed="${selection===key}"
      title="${monthDay(date)} · ${selection===key?'返回七天安排':'查看当天安排'}">
      <span>${i===0?'今天':'周'+days[date.getDay()]}</span><strong>${date.getDate()}</strong>
      <span class="day-dots">${colors.slice(0,3).map(c=>`<i data-cal-color="${h(c)}"></i>`).join('')}</span></button>`
  }
  const filtered=selection?items.filter(item=>overlaps(item,dayDate(selection))):items
  // A full morning must not displace the rest of today's appointments.
  // Keep the original chronological order after choosing the four most relevant.
  const upcoming=filtered.filter(item=>item.end>now).slice(0,4)
  const previous=upcoming.length<4?filtered.filter(item=>item.end<=now).slice(upcoming.length-4):[]
  const visible=[...upcoming,...previous].sort((a,b)=>a.start-b.start)
  for(const item of visible){
    if(item.start>now)nextUpdate=Math.min(nextUpdate,+item.start)
    if(item.end>now)nextUpdate=Math.min(nextUpdate,+item.end)
  }
  const entry=({event,start:a,end:b})=>{
    const date=selection||ymd(a<start?start:a)
    const index=dates.findIndex(d=>ymd(d)===date)
    const label=['今天','明天','后天'][index]||monthDay(dates[index])
    const when=event.allDay?'全天':ymd(a)<date?'跨天':time(a)
    const period=event.allDay?'全天':`${time(a)} – ${ymd(a)!==ymd(b)?monthDay(b)+' ':''}${time(b)}`
    const live=!event.allDay&&a<=now&&now<b
    const past=b<=now
    const subtitle=[live?'进行中':past?'已结束':'',event.location].filter(Boolean).join(' · ')
    return `<button class="agenda-event ${past?'past':live?'live':''}" data-event-id="${h(event.id)}" data-cal-color="${h(event.color)}"
      title="${h([event.title,monthDay(a),period,event.location].filter(Boolean).join(' · '))}">
      <span class="when"><b>${when}</b><small>${label}</small></span>
      <span class="what"><b>${h(event.title)}</b>
      ${subtitle?`<small>${!live&&!past?icon('map-pin',12):''} ${h(subtitle)}</small>`:''}</span>
      ${event.repeat!=='none'?icon('repeat',14):''}${event.reminderMinutes>=0?icon('bell',15):''}</button>`
  }
  return `<section class="card home-card">
      <div class="panel-title"><h2><i>${icon('calendar',18)}</i>${selection?monthDay(dayDate(selection))+'安排':'近日安排'}</h2>
      ${selection?'<button class="all-days">全部七天</button>':''}
      <button data-go="calendar">${filtered.length>4?`共 ${filtered.length} 项`:'查看日历'} ${icon('chevron-right',14)}</button></div>
      <div class="day-picker">${dates.map(tag).join('')}</div>
      ${visible.length?`<div class="agenda-entries">${visible.map(entry).join('')}</div>`:empty(true)}
    </section>`
}

function recent() {
  const rows=db.transactions.slice(0,5)
  return `<section class="card home-card home-bills">
    <div class="panel-title"><h2><i>${icon('wallet',18)}</i>最近账单</h2><button data-go="ledger">全部账单 ${icon('chevron-right',14)}</button></div>
    ${rows.length?`<div class="latest">${transactionRows(rows)}</div>`:empty(false)}
  </section>`
}

export function renderHome(root) {
  const now=new Date(), hour=now.getHours()
  nextUpdate=new Date(now).setHours(hour+1,0,0,0)
  const greeting=hour<5?'夜深了':hour<11?'早上好':hour<14?'中午好':hour<18?'下午好':'晚上好'
  const label=`${now.getFullYear()}年${monthDay(now)}　星期${days[now.getDay()]}`
  const moon=lunar(now,true)
  root.innerHTML=`<div class="home-page">
    <div class="page-head">
      <div><h1>${greeting}<span class="greet-icon">${icon(hour>=18||hour<5?'moon':'sun',26)}</span></h1>
      <p class="date-label">${label}${moon?`<span>${moon}</span>`:''}</p></div>
      <div class="actions"><button class="btn primary" data-new="transaction" title="记一笔 (⌘N)">${icon('plus',18)}记一笔</button>
      <button class="btn" data-new="event" title="添加日程 (⇧⌘N)">${icon('calendar-plus',18)}添加日程</button></div>
    </div>
    ${overview(ymd(now))}
    ${currentAssets(hidden)}
    <div class="home-grid">${agenda(now)}${recent()}</div>
  </div>`
  if(hidden)for(const el of root.querySelectorAll('.latest .lg-amount'))el.textContent='••••'
  root.querySelector('.home-page').onclick=e=>{
    const b=e.target.closest('button')
    if(!b)return
    const d=b.dataset
    if(b.hasAttribute('data-assets')) {showAssets();navigate('ledger');return}
    if(d.go==='ledger')showAllTransactions()
    if(d.go==='calendar'&&selection)showCalendarDay(dayDate(selection))
    if(d.go)navigate(d.go)
    if(d.new==='transaction')openTransaction()
    if(d.new==='event')selection&&ymd()!==selection?openEvent(null,new Date(selection+'T09:00')):openEvent()
    if(d.eventId)openEvent(db.events.find(evt=>evt.id===d.eventId))
    if(d.transaction)openTransaction(db.transactions.find(t=>t.id===d.transaction))
    if(d.day||b.matches('.all-days')) {
      selection=d.day===selection?'':d.day||''
      renderHome(root)
      root.querySelector(`[data-day="${d.day||ymd()}"]`)?.focus({preventScroll:true})
    }
    if(b.id==='privacy-eye') {
      hidden=!hidden
      renderHome(root)
      root.querySelector('#privacy-eye').focus({preventScroll:true})
    }
  }
}

// Ignore inactive pages and keep keyboard focus when an event changes state.
window.setInterval(()=>{
  const page=document.querySelector('.home-page')
  if(!page||Date.now()<nextUpdate||document.querySelector('.modal')||page.contains(document.activeElement))return
  renderHome(page.parentElement)
},30000)
