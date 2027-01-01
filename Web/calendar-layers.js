import { h, ymd, request, modal, toast } from './ui.js'
import { addDays } from './recurrence.js'

// Hong Kong Observatory Gregorian–Lunar conversion tables, UTC+8 civil dates.
// https://www.hko.gov.hk/tc/gts/time/calendar/pdf/files/{year}.pdf
const terms='小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至'.split(' ')
const days={
  2025:[5,20,3,18,5,20,4,20,5,21,5,21,7,22,7,23,7,23,8,23,7,22,7,21],
  2026:[5,20,4,18,5,20,5,20,5,21,5,21,7,23,7,23,7,23,8,23,7,22,7,22],
  2027:[5,20,4,19,6,21,5,20,6,21,6,21,7,23,8,23,8,23,8,23,7,22,7,22],
  2028:[6,20,4,19,5,20,4,19,5,20,5,21,6,22,7,22,7,22,8,23,7,22,6,21],
  2029:[5,20,3,18,5,20,4,20,5,21,5,21,7,22,7,23,7,23,8,23,7,22,7,21],
  2030:[5,20,4,18,5,20,5,20,5,21,5,21,7,23,7,23,7,23,8,23,7,22,7,22]
}
const fixed={'01-01':'元旦','05-01':'劳动节','10-01':'国庆节'}
const festivals={'正月初一':'春节','正月十五':'元宵节','五月初五':'端午节','七月初七':'七夕','八月十五':'中秋节','九月初九':'重阳节','腊月初八':'腊八节'}
const layer={local:true, festival:true, system:false, hidden:new Set(), available:[], items:[], key:'', pending:0}

function holidays(from,to,lunar) {
  const events=[]
  for(let d=new Date(from);d<to;d=addDays(d,1)) {
    const date=ymd(d), idx=d.getMonth()*2
    const monthDays=days[d.getFullYear()]?.slice(idx,idx+2)
    const index=monthDays?.indexOf(d.getDate())
    const tomorrow=addDays(d,1)
    const names=[fixed[date.slice(5)],festivals[lunar(d,true).slice(2)],
      lunar(tomorrow,true)==='农历正月初一'?'除夕':'', index>=0?terms[idx+index]:'']
    for(const title of names.filter(Boolean)) events.push({id:'feast:'+date+title,title,
      start:date+'T00:00',end:ymd(tomorrow)+'T00:00',allDay:true,color:'pink',repeat:'none',
      reminderMinutes:-1,location:'',note:'',origin:'节日与节气',holiday:true})
  }
  return events
}

export function layerEvents(local, from, to, lunar) {
  const external=layer.system?layer.items.filter(e=>!layer.hidden.has(e.calendarId)):[]
  const special=layer.festival?holidays(from,to,lunar).filter(e=>!external.some(s=>
    s.allDay&&s.start===e.start&&s.title.trim()===e.title)):[]
  return [...special,...(layer.local?local:[]),...external]
}
export function layerButton(){
  return '<button class="btn small cal-sources" data-act="sources" aria-label="选择日历" title="选择日历来源"><span class="cal-swatch-stack"></span>日历</button>'
}
export function showSources(redraw){
  const check=(value,label,checked,color='')=>`<label><input type="checkbox" value="${h(value)}" ${checked?'checked':''} ${color?'style="accent-color:'+color+'"':''}>${h(label)}</label>`
  const {el,close}=modal({title:'显示日历',width:390,body:`<div class="cal-sources-list">
    ${check('local','Grain 日程',layer.local)}${check('festival','节日与节气',layer.festival)}
    <div class="cal-link-system">${check('system','Mac 系统日历',layer.system)}
    <p>开启后由 macOS 请求日历访问权限。Grain 只展示所选日历的日程，不修改系统日历，也不写入账本或备份。</p></div>
    ${layer.system?layer.available.map(c=>check('id:'+c.id,c.title,!layer.hidden.has(c.id),c.color)).join(''):''}
    </div>`,footer:'<button class="btn primary">完成</button>'})
  el.querySelector('.modal-footer button').onclick=close
  el.onchange=async e=>{
    const target=e.target, key=target.value
    if(key==='system' && target.checked){
      target.disabled=true
      try{
        const calendars=await request({op:'authorizeCalendar'})
        if(!el.isConnected)return
        layer.available=calendars;layer.system=true;layer.key=''
        close();redraw();showSources(redraw)
      }catch(error){target.checked=false;toast(error.message)}
      finally{target.disabled=false}
      return
    }
    if(key.startsWith('id:')) {
      if(target.checked)layer.hidden.delete(key.slice(3));else layer.hidden.add(key.slice(3))
      layer.key=''
    } else layer[key]=target.checked
    if(key==='system'){
      layer.key='';layer.items=[];layer.available=[];layer.pending++
      request({op:'disconnectCalendar'}).catch(()=>{});close();showSources(redraw)
    }
    redraw()
  }
}
export function loadSystem(from,to,redraw){
  if(!layer.system)return
  const ids=layer.available.map(c=>c.id).filter(id=>!layer.hidden.has(id))
  const key=JSON.stringify([ymd(from),ymd(to),ids])
  if(layer.key===key)return
  const ticket=++layer.pending
  layer.key=key
  layer.items=[]
  request({op:'calendarSlice',from:+from,to:+to,ids}).then(rows=>{
    if(layer.pending!==ticket)return
    layer.items=rows;redraw()
  }).catch(error=>{
    if(layer.pending!==ticket)return
    layer.system=false;layer.items=[];layer.key='';toast(error.message);redraw()
  })
}
export function invalidateSystem(){layer.key='';layer.pending++}
export function externalDetails(item,when) {
  modal({title:item.title,width:430,body:`<div class="cal-readonly"><b>${h(item.origin)}</b>
    <p>${h(item.start.slice(0,10))}　${h(when)}</p>${item.location?'<p>'+h(item.location)+'</p>':''}
    <small>${item.holiday?'本地节日与节气提示，不代表调休安排。':'只读日程，可在 Mac 日历中编辑。'}</small></div>`})
}
