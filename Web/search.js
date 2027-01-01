import {db, h, icon, money, modal, navigate} from './ui.js'
import {openTransaction,showAssets} from './ledger.js'
import {openEvent} from './calendar.js'
import {openLibraryItem} from './library.js'
import {categoryGlyph,categoryTone} from './category-art.js'
import {localQuery} from './search-range.js'

const actions = [
  ['记一笔', 'wallet', '⌘ N', () => openTransaction()],
  ['添加日程', 'calendar-plus', '⇧ ⌘ N', () => openEvent()],
  ['网页收藏', 'bookmark', '', () => navigate('library')],
  ['首页', 'home', '', () => navigate('home')],
  ['总资产与负债', 'wallet', '', () => {showAssets();navigate('ledger')}],
  ['记账', 'receipt', '', () => navigate('ledger')],
  ['日历', 'calendar', '', () => navigate('calendar')],
  ['Grain 助手', 'spark', '', () => navigate('helper')],
  ['设置', 'settings', '⌘ ,', () => navigate('settings')]
]
const typeNames={expense:'支出',income:'收入',transfer:'转账',borrow:'借入',lend:'借出',repay:'还款',collect:'收回'}
const repeatNames={daily:'每天',weekly:'每周',monthly:'每月',yearly:'每年'}
const join=(...fields)=>fields.filter(Boolean).join(' · ')
const index=items=>new Map(items.map(i=>[i.id,i]))

// The palette keeps no history. Derive the searchable fields only when needed.
function groupsFor(query) {
  const {matches,literal,includes,eventStart,hasDate}=localQuery(query)
  const commands=actions.filter(([name])=>literal(name)).map(([name,glyph,key,run])=>({name,glyph,key,run}))
  if(!query.trim())return [['快捷操作',commands.slice(0,3)],['前往',commands.slice(3)]]

  const categories=index(db.categories), accounts=index(db.accounts), folders=index(db.library.folders)
  const bills=[], events=[], links=[]
  const hidden=document.querySelector('#privacy-eye')?.getAttribute('aria-pressed')==='true'
  for(const t of db.transactions){
    if(!includes(t.date))continue
    const cat=categories.get(t.categoryId)
    const type=typeNames[t.flow]||typeNames[t.type]
    const title=cat?.name||type
    const account=[accounts.get(t.accountId)?.name,accounts.get(t.toAccountId)?.name].filter(Boolean).join(' → ')
    const date=t.date.replace('T',' ')
    const amount=hidden?'':money(t.amountCents)
    const path=[categories.get(cat?.parentId)?.name,title].filter(Boolean).join('/')
    if(!matches(path,type,t.note,account,date,amount,amount.replaceAll(',','')))continue
    bills.push({name:join(path,t.note),detail:join(date,account),cat,glyph:cat?.icon||'transfer',
      key:join(type,amount),run:()=>openTransaction(t)})
    if(bills.length>12)break
  }
  for(const e of db.events){
    const start=eventStart(e)
    if(!start)continue
    const when=e.allDay?start.slice(0,10)+' 全天':start.replace('T',' ')
    const recurrence=repeatNames[e.repeat]
    if(!matches(e.title,when,e.end,e.location,e.note,recurrence))continue
    events.push({name:e.title,detail:join(when,e.location,e.note),key:recurrence,glyph:'calendar',run:()=>openEvent(e)})
    if(!hasDate&&events.length>12)break
  }
  if(hasDate)events.sort((a,b)=>a.detail.localeCompare(b.detail))
  for(const link of db.library.links){
    const folder=folders.get(link.folderId)?.name||'未分类'
    if(!literal(link.title,link.url,folder,link.note))continue
    links.push({name:link.title,detail:link.url,key:folder,glyph:'globe',run:()=>openLibraryItem(link)})
    if(links.length>12)break
  }
  return [['账单',bills],['日程',events],['网页收藏',links],['快捷操作',commands]]
}

export function openSearch(){
  const existing=document.querySelector('#global-search')
  if(existing){existing.select();return}
  if(document.querySelector('.modal'))return
  const dialog=modal({title:'全局搜索',width:600,body:`
    <div class="spot-field">${icon('search',22)}
      <input id="global-search" type="text" role="combobox" aria-label="全局搜索" aria-controls="spot-list" aria-autocomplete="list" aria-expanded="true"
       autocomplete="off" spellcheck="false" maxlength="200" placeholder="搜索账单、日程、网页收藏…">
      <button type="button" class="spot-close" aria-label="关闭搜索" title="关闭搜索 (Esc)"><kbd>esc</kbd></button>
    </div>
    <div id="spot-list" role="listbox" aria-label="搜索结果"></div>
    <div class="spot-bottom">${icon('lock',13)}仅搜索本机　试试「本月 餐饮」或「明天」
      <span><kbd>↑</kbd><kbd>↓</kbd> 选择　<kbd>${icon('enter',13)}</kbd> 打开</span>
    </div>`,onClose:()=>window.removeEventListener('refresh',render)})
  const {el,close}=dialog
  el.classList.add('spot')
  const input=el.querySelector('input')
  const list=el.querySelector('#spot-list')
  el.querySelector('.spot-close').onclick=close
  // Only search is safe to dismiss by clicking outside. Ignore drags out of the input.
  const backdrop=el.parentElement
  let startedInside=false
  backdrop.onpointerdown=e=>{startedInside=e.target!==backdrop}
  backdrop.onclick=e=>{if(e.target===backdrop&&!startedInside)close()}
  let rows=[], active=-1
  function select(next,scroll=true){
    if(!rows.length)return
    list.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false')
    active=(next+rows.length)%rows.length
    const option=list.querySelector('#spot-'+active)
    option.setAttribute('aria-selected','true')
    input.setAttribute('aria-activedescendant',option.id)
    if(scroll)option.scrollIntoView({block:'nearest'})
  }
  function open(i){
    const item=rows[i]
    if(!item)return
    close()
    item.run()
  }
  function render(){
    const groups=groupsFor(input.value)
    rows=[];active=-1
    input.removeAttribute('aria-activedescendant')
    list.innerHTML=groups.filter(([,options])=>options.length).map(([title,options])=>
      `<div role="group" aria-label="${title}" class="spot-group"><h3>${title}${options.length>12?' · 前 12 项，输入更多关键词缩小范围':''}</h3>${options.slice(0,12).map(option=>{
        const i=rows.push(option)-1
        return `<div id="spot-${i}" role="option" data-index="${i}" aria-selected="false">
          ${option.cat?`<i class="lg-icon lg-${categoryTone(option.cat)}">${categoryGlyph(option.cat,18)}</i>`:`<i>${icon(option.glyph,18)}</i>`}
          <span><b>${h(option.name)}</b>${option.detail?`<small>${h(option.detail)}</small>`:''}</span>
          ${option.key?`<kbd>${h(option.key)}</kbd>`:''}</div>`
      }).join('')}</div>`).join('')||`<div class="empty">${icon('search',28)}<h3>没有找到匹配的记录</h3><p>试试分类、备注、地点或网址</p></div>`
    list.scrollTop=0
    select(0,false)
  }
  input.oninput=e=>{if(!e.isComposing)render()}
  input.oncompositionend=render
  input.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      select(active+(e.key==='ArrowDown'?1:-1))
    }
    if(e.key==='Enter'){e.preventDefault();open(active)}
  }
  list.onmousemove=e=>{
    const item=e.target.closest('[data-index]')
    if(item&&Number(item.dataset.index)!==active)select(Number(item.dataset.index),false)
  }
  list.onmousedown=e=>{if(e.target.closest('[data-index]'))e.preventDefault()}
  list.onclick=e=>{
    const item=e.target.closest('[data-index]')
    if(item)open(Number(item.dataset.index))
  }
  window.addEventListener('refresh',render)
  render()
  input.focus()
}
