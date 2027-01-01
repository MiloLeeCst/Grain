import {mascot,mountMascot} from './mascot.js'
import {h,icon,toast,confirmDialog,request} from './ui.js'
import {assistant,configure,modelName} from './assistant-settings.js'
import {prepare,cardHTML,act} from './assistant-tools.js'

const root=document.querySelector('#main')
const samples=[
  ['wallet','记一笔','午饭 28.5 元，微信付的','午饭 28.5 元，微信付的，帮我记一笔。'],
  ['calendar','排日程','明晚 7 点读书，提前提醒','明晚 7 点读书，提前 15 分钟提醒我。'],
  ['chart','查支出','这个月吃饭花了多少钱？','这个月吃饭花了多少钱？'],
  ['bookmark','找收藏','找找我收藏的设计网站','找找标题包含“设计”的网页收藏。']
]
let state={enabled:false},history=[],draft='',turn='',counter=0,partial=''
const page=()=>root.querySelector('.ai-page')
function replyText(text){
  return h(text).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`\n]+)`/g,'<code>$1</code>')
}
function row(entry,i){
  if(entry.role==='user')return '<div class="ai-question"><p>'+h(entry.text)+'</p></div>'
  return `<article class="ai-answer" data-turn="${i}"><img src="grain-avatar.png" alt="小满" class="ai-avatar"><div>
    ${entry.text?'<div class="ai-text">'+replyText(entry.text)+'</div>':''}
    ${(entry.cards||[]).map(cardHTML).join('')}
    ${entry.error?`<p class="ai-error">${h(entry.error)}</p>${i===history.length-1?'<button data-retry>重试</button>':''}`:''}
    ${entry.text?'<button data-copy title="复制回复">'+icon('copy',14)+'</button>':''}</div></article>`
}
function redraw(follow=true){
  const p=page()
  if(!p)return
  const box=p.querySelector('.ai-log')
  const offset=box.scrollTop
  const busy=turn?`<article class="ai-answer"><img src="grain-avatar.png" alt="小满" class="ai-avatar"><div class="ai-text" data-stream>${partial?h(partial):'<span class="ai-wait">正在思考…</span>'}</div></article>`:''
  p.classList.toggle('ai-empty',!history.length)
  box.firstElementChild.innerHTML=history.map(row).join('')+busy

  const label=state.enabled?modelName(state.model):state.saved?'启用 DeepSeek':'连接 DeepSeek'
  p.querySelector('.ai-model').innerHTML=label+icon('chevron-down',14)
  controls()
  box.scrollTop=follow?box.scrollHeight:offset
}
function controls(){
  const p=page()
  if(!p)return
  const b=p.querySelector('[data-send]')
  b.disabled=state.enabled&&!turn&&!draft.trim()
  b.innerHTML=turn?'<span></span>':icon('arrow-up',20)
  b.title=turn?'停止生成':!state.enabled?'连接 DeepSeek':'发送 (Enter)'
  b.setAttribute('aria-label',b.title)
  const input=p.querySelector('textarea')
  input.style.height='auto'
  input.style.height=Math.min(input.scrollHeight,115)+'px'
}
function reset(){
  if(turn)assistant('cancel').catch(()=>{})
  history=[];draft=turn=partial=''
  if(page()){
    page().querySelector('textarea').value=''
    page().querySelector('textarea').focus()
    redraw()
  }
}
function useState(next){
  state=next
  redraw(false)
}
window.addEventListener('assistantState',e=>useState(e.detail))
window.addEventListener('clearAssistant',reset)
window.addEventListener('grainStream',e=>{
  if(!turn||turn!==e.detail.turn)return
  partial=e.detail.text
  const el=page()?.querySelector('[data-stream]')
  if(!el)return
  const box=el.closest('.ai-log')
  const follow=box.scrollHeight-box.scrollTop-box.clientHeight<65
  el.textContent=partial
  if(follow)box.scrollTop=box.scrollHeight
})

// Local card values and query results never become model context.
function context(){
  return history.filter(x=>!x.error).slice(-15).map(x=>({role:x.role,content:
    x.text?x.text.slice(0,6000):x.cards?.map(c=>c.result?'已在本机展示查询结果':c.cancelled?'用户取消了草稿':
      c.id?'已由用户核对保存':'已展示待确认草稿').join('。')||'已停止'}))
}
async function send(){
  if(turn){
    const active=turn
    await assistant('cancel')
    if(active===turn){history.push({role:'assistant',text:partial||'已停止生成'});turn=partial='';redraw()}
    return
  }
  const message=draft.trim()
  if(!state.enabled)return configure()
  if(!message)return
  if(/\bsk-[\w-]{12,}/.test(message))return toast('消息中可能包含密钥。请移到 DeepSeek 设置中填写。')
  history.push({role:'user',text:message})
  const current=turn=String(++counter)
  draft=partial=''
  const input=page().querySelector('textarea')
  input.value='';input.focus()
  redraw()
  try{
    const result=await assistant('send',{messages:context(),turn})
    if(turn!==current)return
    const cards=result.calls.map(prepare)
    history.push({role:'assistant',text:result.text,cards})
  }catch(e){
    if(turn!==current)return
    history.push({role:'assistant',error:e.message})
  }finally{
    if(turn===current){turn=partial='';redraw()}
  }
}
export function renderHelper(){
  if(page()){redraw(false);return}
  root.innerHTML=`<div class="ai-page ai-empty">
    <button class="ai-new" data-new-chat title="新对话">${icon('pencil',16)}新对话</button>
    <div class="ai-body">
      ${mascot}
      <div class="ai-log" role="log" aria-label="本次对话"><div class="ai-thread"></div></div>
      <div class="ai-composer">
        <textarea rows="1" placeholder="有什么可以帮你的？" maxlength="6000" aria-label="和小满对话" spellcheck="false"></textarea>
        <div class="ai-actions">
          <button data-examples aria-label="对话示例" title="对话示例" aria-expanded="false">${icon('plus',21)}</button>
          <button class="ai-model" data-conf title="模型与 API Key 设置"></button>
          <button data-send></button>
        </div>
        <div class="ai-menu" hidden>${samples.map(([glyph,label,example],i)=>
          `<button data-sample="${i}">${icon(glyph,17)}<span>${label}</span><small>${example}</small></button>`).join('')}</div>
      </div>
    </div></div>`
  const p=page()
  const input=p.querySelector('textarea')
  mountMascot(p,input)
  input.value=draft
  const menu=p.querySelector('.ai-menu')
  function showMenu(open){
    menu.hidden=!open
    p.querySelector('[data-examples]').setAttribute('aria-expanded',String(open))
  }
  p.onkeydown=e=>{
    if(e.key==='Escape'&&!menu.hidden){
      e.preventDefault()
      showMenu(false)
      input.focus()
    }
  }
  p.onpointerdown=e=>{if(!e.target.closest('.ai-menu,[data-examples]'))showMenu(false)}
  input.oninput=()=>{draft=input.value;controls()}
  input.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!turn&&!e.repeat)send()}
    if(e.key==='Escape'&&turn){e.preventDefault();send()}
  }
  p.onclick=async e=>{
    const b=e.target.closest('button')
    if(!b||b.disabled)return
    const attr=b.dataset
    if('examples' in attr)return showMenu(menu.hidden)
    showMenu(false)
    if('conf' in attr)return configure()
    if('newChat' in attr){
      if(!history.length||await confirmDialog({title:'开始新对话？',message:'当前对话和未保存的草稿将清除，已保存的记录不受影响。',confirmText:'新对话',danger:false}))reset()
      return
    }
    if('sample' in attr){
      draft=input.value=samples[+attr.sample][3]
      controls();input.focus();input.select();return
    }
    if('send' in attr)return send()
    const index=Number(b.closest('[data-turn]')?.dataset.turn)
    const entry=history[index]
    if(!entry)return
    if('copy' in attr){await request({op:'copy',text:entry.text});toast('已复制');return}
    if('retry' in attr&&!turn){
      if(!state.enabled)return configure()
      if(draft.trim())return toast('请先发送或清空输入框中的内容。')
      history.pop()
      draft=history.pop().text
      return send()
    }
    if(attr.do)await act(entry.cards[Number(b.closest('[data-card]').dataset.card)],attr.do,()=>redraw(false))
  }
  redraw()
  if(!document.querySelector('.modal'))input.focus({preventScroll:true})
  assistant('state').then(useState)
}
