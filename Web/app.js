import {db,h,icon,toast,mutate,refresh,navigate,request} from './ui.js'
import {renderHome} from './home.js'
import {renderLedger,openTransaction} from './ledger.js'
import {renderCalendar,openEvent,occurrences,showCalendarDay} from './calendar.js'
import {addDays,midnight} from './recurrence.js'
import {renderLibrary,captureURL} from './library.js'
import {renderSettings,updateNotificationStatus} from './preferences.js'
import {renderHelper} from './assistant.js'
import {openSearch} from './search.js'

const root=document.querySelector('#main')
let page='helper'
const tabs = {
  helper:['Grain 助手','spark',renderHelper],
  home:['首页','home',renderHome],ledger:['记账','wallet',renderLedger],
  calendar:['日历','calendar',renderCalendar],library:['网页收藏','bookmark',renderLibrary],
  settings:['设置','settings',renderSettings]
}
function nav(key) {
  const [title,glyph]=tabs[key]
  return `<button class="nav-item" title="${title}" aria-label="${title}" data-page="${key}">${icon(glyph,20)}<span>${title}</span>${key==='calendar'?'<span class="nav-count" hidden></span>':''}</button>`
}
document.querySelector('nav').innerHTML=Object.keys(tabs).filter(k=>k!=='settings').map(nav).join('')
const search=document.querySelector('.side-search')
search.innerHTML=`${icon('search',16)}<span>搜索</span><kbd>⌘ K</kbd>`
search.onclick=openSearch
document.querySelector('.side-end').innerHTML=`<div class="side-settings">${nav('settings')}<button class="side-theme"></button></div>
  <div class="local-tag" title="记录保存在本机，启用 DeepSeek 后对话会发送至其服务">${icon('shield',16)}<span>记录保存在本机</span></div>`
document.querySelectorAll('[data-page]').forEach(n=>n.onclick=()=>navigate(n.dataset.page))

const theme=window.matchMedia('(prefers-color-scheme: dark)')
const toggle=document.querySelector('.side-theme')
toggle.onclick=()=>mutate({op:'theme',theme:document.documentElement.dataset.theme==='dark'?'light':'dark'})
function appearance(){
  document.documentElement.dataset.theme=db.settings.theme==='system'?(theme.matches?'dark':'light'):db.settings.theme
  const dark=document.documentElement.dataset.theme==='dark'
  toggle.title=dark?'切换到浅色模式':'切换到深色模式'
  toggle.setAttribute('aria-label',toggle.title)
  toggle.innerHTML=icon(dark?'sun':'moon',17)
}
theme.addEventListener('change',appearance)
function updateCount(){
  const today=midnight(new Date())
  const count=occurrences(db.events,today,addDays(today,1)).length
  const badge=document.querySelector('.nav-count')
  badge.closest('button').setAttribute('aria-label',count?'日历，今天有 '+count+' 项日程':'日历')
  badge.hidden=!count
  badge.textContent=count>99?'99+':count
  badge.title=`今天有 ${count} 项日程`
}
function render(){
  appearance()
  for(const n of document.querySelectorAll('[data-page]')) {
    const selected=n.dataset.page===page
    n.classList.toggle('active',selected)
    if(selected)n.setAttribute('aria-current','page')
    else n.removeAttribute('aria-current')
  }
  tabs[page][2](root)
  request({op:'windowLayout',assistant:page==='helper'}).catch(()=>{})
}
function update(){updateCount();render()}
window.addEventListener('refresh',update)
let arrival
window.addEventListener('navigate',e=>{
  if(!Object.hasOwn(tabs,e.detail))return
  if(page!==e.detail){
    clearTimeout(arrival)
    root.classList.add('enter')
    arrival=setTimeout(()=>root.classList.remove('enter'),260)
  }
  page=e.detail
  render()
  document.querySelector('#viewport').scrollTop=0
})
window.addEventListener('dataChanged',()=>refresh().catch(e=>toast(e.message)))
window.addEventListener('clockChange',update)
window.addEventListener('bookmarkURL',({detail})=>{
  if(document.querySelector('.modal'))return toast('请先完成当前编辑。')
  navigate('library')
  captureURL(detail)
})
window.addEventListener('notificationIssue',()=>toast('日程已保存。请在设置中检查通知权限，才能收到提醒。'))
window.addEventListener('showReminder',({detail})=>{
  const reveal=()=>{
    const when=new Date(detail.start)
    if(!Number.isFinite(+when))return
    showCalendarDay(when)
    navigate('calendar')
    const matches=[...root.querySelectorAll('.cal-main [data-event]')].filter(n=>n.dataset.event===detail.id)
    const entry=matches.find(n=>+n.dataset.start===+when)||matches[0]
    if(!entry){toast('这项日程可能已变更或删除。');return}
    const details=entry.closest('details')
    if(details)details.open=true
    entry.scrollIntoView({block:'center',inline:'nearest'})
    entry.classList.add('from-reminder')
    setTimeout(()=>entry.classList.remove('from-reminder'),3600)
  }
  if(!document.querySelector('.modal'))return reveal()
  // Keep an unsaved form intact while the user finishes their current action.
  const watch=new MutationObserver(()=>{
    if(document.querySelector('.modal'))return
    watch.disconnect()
    reveal()
  })
  watch.observe(document.querySelector('#overlays'),{childList:true})
  toast('完成当前编辑后将打开日程。')
})
window.addEventListener('shortcut',({detail})=>{
  if(detail==='search')return openSearch()
  if(document.querySelector('.modal'))return
  if(detail==='event')openEvent()
  if(detail==='transaction')openTransaction()
  if(detail==='settings')navigate('settings')
})
window.addEventListener('keydown',e=>{
  if(e.metaKey&&!e.shiftKey&&!e.altKey&&!e.ctrlKey&&!e.isComposing&&e.key.toLowerCase()==='k'){
    e.preventDefault()
    openSearch()
  }
})
window.addEventListener('unhandledrejection',e=>toast(e.reason?.message||'操作未完成，请重试。'))
window.addEventListener('contextmenu',e=>{
  if(!e.target.closest('input,textarea,[contenteditable],code')) e.preventDefault()
})
window.addEventListener('focus',()=>{if(page==='settings')updateNotificationStatus()})

refresh().then(()=>request({op:'ready'}).catch(()=>{})).catch(e=>{
  root.innerHTML=`<div class="empty"><h2>暂时没有打开数据</h2><p>${h(e.message)}</p><button class="btn">重新打开</button></div>`
  root.querySelector('button').onclick=()=>location.reload()
})
