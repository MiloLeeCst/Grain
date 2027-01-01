export { icon } from './icons.js'
import { icon } from './icons.js'

export const db = { accounts:[], categories:[], transactions:[], events:[], library:{ folders:[], links:[] }, settings:{} }
export const h = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const pad = x => (''+x).padStart(2,'0')
export const ymd = (date=new Date()) => [String(date.getFullYear()).padStart(4,'0'),pad(date.getMonth()+1),pad(date.getDate())].join('-')
export const localTime = (date=new Date()) => ymd(date)+'T'+pad(date.getHours())+':'+pad(date.getMinutes())
const number = new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
export const money = cents => '¥'+number.format(cents/100)

export async function request(payload) {
  const bridge = window.webkit?.messageHandlers?.xiaoman
  if (!bridge) throw Error('请使用 Grain 桌面应用打开此界面。')
  try { return await bridge.postMessage(payload) }
  catch(e) { throw Error(e.message || String(e)) }
}

export function navigate(page) { window.dispatchEvent(new CustomEvent('navigate',{detail:page})) }
let lastRefresh = 0
export async function refresh() {
  const ticket = ++lastRefresh
  const data = await request({op:'snapshot'})
  if (ticket!==lastRefresh) return
  Object.assign(db,data)
  document.documentElement.dataset.theme = db.settings.theme
  window.dispatchEvent(new Event('refresh'))
}
export async function mutate(payload) {
  const data = await request(payload)
  await refresh()
  return data
}

export function toast(message) {
  const el = document.createElement('div')
  el.textContent = message
  document.getElementById('toasts').replaceChildren(el)
  setTimeout(()=>el.remove(),2600)
}
export function modal({title,body,footer='',width=500,onClose}) {
  const before = document.activeElement
  const stack = document.getElementById('overlays')
  const layer = document.createElement('div')
  layer.className='scrim'
  layer.innerHTML=`<section class="modal" role="dialog" aria-modal="true" aria-label="${h(title)}" style="width:${width}px">
    <div class="modal-head"><h2>${h(title)}</h2><button class="icon-btn" aria-label="关闭" title="关闭 (Esc)">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    ${footer?`<div class="modal-footer">${footer}</div>`:''}</section>`
  const el=layer.firstElementChild
  const close = ()=>{
    if (!layer.isConnected) return
    document.removeEventListener('keydown',onKey)
    layer.remove()
    if (stack.lastElementChild) stack.lastElementChild.inert=false
    else setInert(false)
    if (before?.isConnected) before.focus({preventScroll:true})
    onClose?.()
  }
  const setInert = value=>{ for (const id of ['sidebar','viewport','drag']) document.getElementById(id).inert=value }
  setInert(true)
  if(stack.lastElementChild) stack.lastElementChild.inert=true
  stack.append(layer)
  const dismiss=el.querySelector('.modal-head button')
  dismiss.onclick=close
  // WebKit targets the page after a click on non-focusable dialog content.
  // Let controls (including IME) consume keys before the top sheet handles them.
  function onKey(e){
    if(e.key!=='Escape' && e.key!=='Tab') return
    if(stack.lastElementChild!==layer || e.defaultPrevented || e.isComposing ||
       e.keyCode===229 || document.querySelector('dialog[open]')) return
    if(e.key==='Escape'){
      e.stopPropagation()
      e.preventDefault()
      if(!e.repeat) close()
      return
    }
    const focus=[...el.querySelectorAll('input,select,textarea,button,[tabindex="0"]')].filter(n=>n.offsetWidth&&!n.disabled)
    if(!el.contains(e.target) || e.target===(e.shiftKey?focus[0]:focus.at(-1))){
      e.preventDefault()
      const next=e.shiftKey?focus.at(-1):focus[0]
      next?.focus()
    }
  }
  document.addEventListener('keydown',onKey)
  dismiss.focus({preventScroll:true})
  return {el,close}
}
export function confirmDialog({title,message,confirmText='删除',danger=true}) {
  return new Promise(resolve=>{
    const d=modal({title,width:410,body:`<p class="confirm-message">${h(message)}</p>`,
      footer:`<button class="btn">取消</button><button class="btn ${danger?'danger':'primary'}">${h(confirmText)}</button>`,onClose:()=>resolve(false)})
    const [cancel,ok]=d.el.querySelectorAll('.modal-footer button')
    cancel.onclick=d.close
    ok.onclick=()=>{resolve(true);d.close()}
    cancel.focus()
  })
}
