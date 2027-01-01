import {h,icon,money,ymd,localTime,db,mutate,confirmDialog,toast} from './ui.js'
import {occurrences,addDays,conflicts} from './recurrence.js'
import {openTransaction,balances} from './ledger.js'
import {openEvent} from './calendar.js'
import {editLink,urlOf} from './library.js'

const labels={expense:'支出',income:'收入',transfer:'转账'}
const repeatNames={none:'',daily:'每天',weekly:'每周',monthly:'每月',yearly:'每年'}
const byId=(rows,id)=>rows.find(r=>r.id===id)
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().trim()
const find=(rows,name)=>name&&rows.find(r=>norm(r.name)===norm(name))
const dateText=s=>s.replace('T',' ')
function requireValue(ok,error){if(!ok)throw Error(error)}
function day(s){
  const d=new Date(s+'T00:00')
  requireValue(ymd(d)===s,'没有识别出有效日期，请注明年月日。')
  return d
}
function time(s){
  const d=new Date(s)
  requireValue(s?.length===16&&localTime(d)===s,'请确认日期和时间是否正确。')
  return d
}
function argsOf(raw){
  requireValue(raw&&typeof raw==='object','参数无效，请重新描述。')
  const args=Object.create(null)
  for(const [k,v] of Object.entries(raw)){
    if(v==null)continue
    requireValue(typeof v==='string'||typeof v==='number','无法识别这条指令，请分开描述。')
    args[k]=String(v).trim()
  }
  return args
}
function categoryName(cats,name){
  if(find(cats,name))return name
  const aliases=new Map([['交通','交通出行'],['吃饭','餐饮'],['早餐','日常正餐'],['午餐','日常正餐'],['晚餐','日常正餐'],['房租','租房'],['健身','运动健身']])
  return aliases.get(name)||name
}
function accountName(name){
  return find(db.accounts,name)?name:name==='微信支付'?'微信':name
}
function names(c){
  const parent=byId(db.categories,c.parentId)
  return parent?[parent.name,c.name,parent.name+'/'+c.name]:[c.name]
}
function transaction(a){
  requireValue(Object.hasOwn(labels,a.type),'请指定收入、支出或转账。')
  requireValue(/^\d+(\.\d{1,2})?$/.test(a.amount),'请确认金额，最多保留两位小数。')
  const [yuan,jiao='']=a.amount.split('.')
  const amountCents=Number(yuan)*100+Number(jiao.padEnd(2,'0'))
  requireValue(amountCents>0&&Number.isSafeInteger(amountCents),'金额超出范围。')
  const cats=db.categories.filter(c=>c.type===a.type)
  const cat=find(cats,categoryName(cats,a.category))||cats.find(c=>names(c).at(-1)===a.category)
  const account=find(db.accounts,accountName(a.account))
  const target=find(db.accounts,accountName(a.toAccount))
  return {type:a.type,amountCents,categoryId:cat?.id||'',accountId:account?.id||'',toAccountId:a.type==='transfer'?target?.id||'':'',
    date:a.date?localTime(time(a.date)):localTime(),note:a.note||''}
}
function event(a){
  requireValue(a.title&&a.start,'请补充日程标题和开始时间。')
  const allDay=a.start.length===10
  const parse=allDay?day:time
  const start=parse(a.start),end=a.end?parse(a.end):allDay?addDays(start,1):new Date(+start+3600000)
  requireValue(end>start,'结束时间需要晚于开始时间。')
  const repeat=a.repeat||'none'
  requireValue(Object.hasOwn(repeatNames,repeat),'目前支持每天、每周、每月或每年重复。')
  const reminderMinutes=Number(a.reminder||'-1')
  requireValue(Number.isInteger(reminderMinutes)&&reminderMinutes>=-1&&reminderMinutes<=1440,'提醒时间应在提前一天以内。')
  return {title:a.title,start:localTime(start),end:localTime(end),allDay,repeat,reminderMinutes,
    note:a.note||'',location:a.location||'',color:'green'}
}
function bookmark(a){
  requireValue(a.url,'请提供要收藏的网址。')
  const url=urlOf(a.url)
  return {title:a.title||url.hostname,url:url.href,folderId:find(db.library.folders,a.folder)?.id||'',note:a.note||''}
}
function query(a){
  const word=norm(a.keyword), match=s=>norm(s).includes(word)
  a.account=accountName(a.account)
  a.category=categoryName(db.categories,a.category)
  if(a.entity==='balances'){
    const totals=balances()
    const rows=db.accounts.filter(x=>(!a.account||x.name===a.account)&&match(x.name))
    return ['wallet','当前账户余额',rows.map(x=>[x.name,money(totals.get(x.id))])]
  }
  if(a.entity==='bookmarks'){
    const rows=db.library.links.filter(x=>match(x.title+' '+x.url+' '+x.note))
    return ['bookmark','网页收藏',rows.map(x=>[x.title,x.url])]
  }
  const today=ymd()
  const from=a.from||(a.entity==='finance'?today.slice(0,8)+'01':today), to=a.to||today
  const start=day(from),end=addDays(day(to),1)
  requireValue(start<end&&end-start<367*86400000,'请把查询范围设在一年以内，结束日期不能早于开始日期。')
  const range=from===to?from:from+' 至 '+to
  if(a.entity==='events'){
    const rows=occurrences(db.events.filter(x=>match([x.title,x.location,x.note].join(' '))),start,end)
    return ['calendar','本地日程 · '+range,rows.map(x=>[x.event.title,
      (x.event.allDay?ymd(x.start)+' 全天':dateText(localTime(x.start))+' – '+localTime(x.end).slice(11))+(x.event.location?' · '+x.event.location:'')])]
  }
  requireValue(a.entity==='finance','暂时无法查询这类内容。')
  const totals={expense:0,income:0,transfer:0}, rows=[]
  for(const t of db.transactions){
    const date=t.date.slice(0,10)
    if(date<from||date>to||a.type&&t.type!==a.type)continue
    const acc=byId(db.accounts,t.accountId)?.name
    const other=byId(db.accounts,t.toAccountId)?.name
    if(a.account&&![acc,other].includes(a.account))continue
    const cat=byId(db.categories,t.categoryId)
    const path=cat?names(cat):['转账']
    if(a.category&&!path.includes(a.category)||!match([path.at(-1),t.note,acc,other].join(' ')))continue
    totals[t.type]+=t.amountCents
    rows.push([t.note||path.at(-1),date+' · '+acc+' · '+labels[t.type]+' '+money(t.amountCents)])
  }
  const summary=Object.keys(totals).filter(k=>totals[k]||a.type===k).map(k=>labels[k]+' '+money(totals[k])).join('　')
  return ['chart',[range,a.account,a.category].filter(Boolean).join(' · '),rows,summary]
}

export function prepare(call){
  const args=argsOf(call.args)
  if(call.name==='query')return {result:query(args)}
  const factory={transaction,event,bookmark}
  requireValue(Object.hasOwn(factory,call.name),'暂不支持该操作。')
  return {kind:call.name,data:factory[call.name](args)}
}

function current(card){
  const rows=card.kind==='event'?db.events:card.kind==='transaction'?db.transactions:db.library.links
  return card.id?byId(rows,card.id):card.data
}
function describe(card,row){
  if(card.kind==='transaction'){
    const account=byId(db.accounts,row.accountId)
    const to=row.type==='transfer'?byId(db.accounts,row.toAccountId):byId(db.categories,row.categoryId)
    return ['wallet',labels[row.type]+'  '+money(row.amountCents),
      [account?.name||'请选择账户',to?.name||(row.type==='transfer'?'请选择转入账户':'请选择分类'),dateText(row.date),row.note]]
  }
  if(card.kind==='event'){
    const range=row.allDay?row.start.slice(0,10)+' 全天 · 至 '+ymd(addDays(new Date(row.end),-1)):
      dateText(row.start)+' – '+(row.end.slice(0,10)===row.start.slice(0,10)?row.end.slice(11):dateText(row.end))
    return ['calendar',row.title,[range,row.location,repeatNames[row.repeat],
      row.reminderMinutes===0?'开始时提醒':row.reminderMinutes>0?'提前 '+row.reminderMinutes+' 分钟提醒':'',row.note]]
  }
  return ['bookmark',row.title,[row.url,byId(db.library.folders,row.folderId)?.name||'未分类',row.note]]
}
export function cardHTML(card,index){
  if(card.result){
    const [glyph,title,rows,total]=card.result
    return `<section class="ai-result"><header>${icon(glyph,17)}${h(title)}</header>
      ${total?'<strong>'+h(total)+'</strong>':''}
      ${rows.slice(0,8).map(([name,label])=>'<div><b>'+h(name)+'</b><span>'+h(label)+'</span></div>').join('')}
      <small>${rows.length?'共 '+rows.length+' 条'+(rows.length>8?'，展示前 8 条':''):'没有匹配的记录'} · 本机查询，未发送给模型</small></section>`
  }
  const row=current(card)
  if(card.cancelled||!row)return '<p class="ai-caption">'+(card.cancelled?'已取消':'此记录已移除')+'</p>'
  const [glyph,title,fields]=describe(card,row)
  const conflict=!card.id&&card.kind==='event'&&conflicts(row,db.events).length
  return `<section class="ai-result" data-card="${index}"><header>${icon(glyph,18)}<b>${h(title)}</b>
    <small>${card.id?'已保存':'待确认'}</small></header>
    <p>${fields.filter(Boolean).map(h).join(' · ')}</p>
    ${conflict?'<p class="ai-warning">与已有日程重叠，保存前请核对时间。</p>':''}
    <footer><button data-do="dismiss">${card.id?'撤销新增':'取消'}</button>
    <button class="btn small ${card.id?'':'primary'}" data-do="edit">${card.id?'编辑':'核对并保存'}${icon('chevron-right',14)}</button></footer></section>`
}

export async function act(card,action,redraw){
  const row=current(card)
  if(!row)return toast('记录已被移除')
  if(action==='dismiss'){
    if(!card.id){card.cancelled=true;redraw();return}
    const revision=db.revision
    const [_,title]=describe(card,row)
    if(!await confirmDialog({title:'撤销这条新增记录？',message:'将删除「'+title+'」'+(row.repeat&&row.repeat!=='none'?'及整组重复日程':'')+'。',confirmText:'撤销新增'}))return
    if(card.kind==='bookmark')await mutate({op:'library',revision,data:{...db.library,links:db.library.links.filter(x=>x.id!==card.id)}})
    else await mutate({op:'delete',entity:card.kind,id:card.id,revision})
    toast('已撤销新增')
    return
  }
  if(action!=='edit')return
  const saved=r=>{card.id=r.id;redraw()}
  const original=card.id?row:null
  if(card.kind==='transaction')openTransaction(original,card.id?null:{...row,duplicate:true,assistantDraft:true},saved)
  if(card.kind==='event')openEvent(original,new Date(row.start),row.allDay,null,{row,saved})
  if(card.kind==='bookmark')editLink(original,row.folderId,row.url,{row,saved})
}
