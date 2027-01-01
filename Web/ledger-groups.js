import {db,h,money,ymd,icon} from './ui.js'
import {accountIcon,bankOptions} from './banks.js'

export const flows={borrow:'借入',repay:'还款',lend:'借出',collect:'收回'}
const funds=['asset','savings','prepaid']
export const routes={
  borrow:[['payable','loan'],funds,'出借人或借款平台','收款账户','收款账户增加同额资金，借入本金不计收入。'],
  repay:[funds,['credit','payable','loan'],'付款账户','还款至','本金冲减欠款，不重复计入支出。利息、手续费请另记支出。'],
  lend:[funds,['receivable'],'付款账户','借款人或应收账户','付款账户减少同额资金，借出本金不计支出。'],
  collect:[['receivable'],funds,'借款人或应收账户','收款账户','收回本金冲减应收，不计收入。利息请另记收入。']
}
const signed=n=>n<0?'−'+money(-n):money(n)
const kinds=[['asset','资金账户'],['savings','理财账户'],['credit','信用账户'],['prepaid','充值账户'],['loan','贷款账户'],['receivable','应收账户'],['payable','应付账户']]
export function categoryPath(c) {
  if(!c)return ''
  const parent=c.parentId && db.categories.find(p=>p.id===c.parentId)
  return parent?parent.name+' / '+c.name:c.name
}
export function children(id){return db.categories.filter(c=>c.parentId===id)}
export function roots(type){return db.categories.filter(c=>!c.parentId&&c.type===type)}
export const kindOf=a=>a?.accountKind||'asset'
export function categoryRows(type,badge,opened) {
  const parents=roots(type),kids=db.categories.filter(c=>c.type===type&&c.parentId)
  const label=type==='expense'?'支出':'收入'
  return `<section class="card lg-report lg-tree">
    <div class="lg-section-head"><h2>${label}分类</h2><span class="muted">${parents.length} 个一级 · ${kids.length} 个二级</span>
    <button class="lg-link" data-expand>${parents.every(c=>opened.has(c.id)||!children(c.id).length)?'全部收起':'全部展开'}</button>
    <button class="lg-link" data-kind="${type}" data-category="">${icon('plus',16)} 新增一级分类</button></div>
    ${parents.map(c=>{
      const sub=children(c.id),id=h(c.id)
      return `<details data-tree="${id}" ${opened.has(c.id)?'open':''}>
        <summary><span class="lg-tree-arrow">${icon('chevron-right',14)}</span>${badge(c)}
          <strong>${h(c.name)}</strong><small>${sub.length?sub.length+' 个二级':''}</small>
          <button data-category="" data-parent="${id}" data-kind="${type}" title="在${h(c.name)}下添加分类">${icon('plus',14)} 新增二级</button>
          <button data-category="${id}" data-kind="${type}" aria-label="编辑${h(c.name)}">${icon('pencil',15)} 编辑</button>
        </summary>
        <div class="lg-children">${sub.map(child=>`<button data-category="${h(child.id)}" data-kind="${type}" title="编辑${h(child.name)}">${badge(child,15)}${h(child.name)}${icon('pencil',12)}</button>`).join('')||'<small>暂无二级分类，可直接使用一级分类记账。</small>'}</div>
      </details>`
    }).join('')||'<p class="muted">还没有分类。</p>'}</section>`
}
function nextDay(day) {
  const now=new Date(),y=now.getFullYear(),m=now.getMonth()
  const pick=n=>new Date(y,n,Math.min(day,new Date(y,n+1,0).getDate()))
  let d=pick(m)
  if(d.getDate()<now.getDate())d=pick(m+1)
  const num=Math.round((d-new Date(y,m,now.getDate()))/86400000)
  return num===0?'今天':num===1?'明天':num+' 天后'
}
function accountRow(a,value){
  const kind=kindOf(a),debt=['credit','payable','loan'].includes(kind)
  const id=h(a.id), hint=[],attrs=[]
  if(a.excluded)attrs.push('不计入')
  const product=bankOptions.find(o=>o.id===a.icon)?.name
  if(product&&product!==a.name)attrs.push(product)
  if(a.billDay)attrs.push(nextDay(a.billDay)+'出账')
  if(a.repaymentDay)attrs.push('每月 '+a.repaymentDay+' 日还款')
  if(a.dueDate)attrs.push(a.dueDate+(a.dueDate<ymd()&&(debt?value<0:value>0)?' 已过约定日':' 到期'))
  if(a.creditLimitCents){
    const available=a.creditLimitCents+Math.min(value,0)
    hint.push(available<0?'已超额 '+money(-available):'可用额度 '+money(available))
  }
  if(!hint.length&&debt)hint.push(value<0?'待还':value>0?'溢缴':'已结清')
  if(!hint.length&&kind==='receivable')hint.push(value>0?'待收':value<0?'超收待退':'已结清')
  const actions=({credit:[['expense','消费'],['repay','还款']],payable:[['borrow','借入'],['repay','还款']],
    loan:[['borrow','借入'],['repay','还款']],receivable:[['lend','借出'],['collect','收回']],
    savings:[['in','转入'],['out','转出'],['yield','收益']],prepaid:[['in','充值'],['expense','消费']],
    asset:[['expense','支出'],['out','转账']]})[kind]
  return `<div class="lg-asset">
    <button class="lg-asset-info" data-account="${id}" title="编辑${h(a.name)}">
      ${accountIcon(a,34)}<span><b>${h(a.name)}</b>${attrs.length?`<small>${h(attrs.join(' · '))}</small>`:''}</span>
      ${icon('pencil',14)}</button>
    <div class="lg-asset-actions">${actions.map(([action,label])=>`<button data-move="${action}" data-id="${id}">${label}</button>`).join('')}</div>
    <button class="lg-asset-amount" data-history="${id}" title="查看全部账单">
      <strong>${signed(value)}</strong>${hint.length?`<small>${h(hint.join(' · '))}</small>`:''}</button>
    <button data-history="${id}" title="查看账单" aria-label="查看${h(a.name)}的账单">${icon('chevron-right',15)}</button></div>`
}
function worth(amounts){
  let assets=0,debts=0,owed=0,lent=0
  for(const a of db.accounts) {
    if(a.excluded)continue
    const n=amounts.get(a.id)
    assets+=Math.max(0,n)
    debts+=Math.max(0,-n)
    if(['loan','payable'].includes(kindOf(a)))owed+=Math.max(0,-n)
    if(kindOf(a)==='receivable'&&!['deposit','receivable'].includes(a.icon))lent+=Math.max(0,n)
  }
  return {assets,debts,net:assets-debts,owed,lent}
}
export function assetStrip(amounts,hidden=false){
  const {assets,debts,net}=worth(amounts)
  const tile=(label,num)=>`<span><small>${label}</small><b>${hidden?'••••':signed(num)}</b></span>`
  return `<button class="lg-net-strip card" data-assets title="查看资产账户和负债明细">
    ${tile('总资产',assets)}${tile('总负债',debts)}${tile('净资产',net)}
    <span class="lg-net-more">资产明细 ${icon('chevron-right',15)}</span>
  </button>`
}
export function accountRows(amounts){
  const {assets,debts,owed,lent}=worth(amounts)
  return `<section class="card lg-report lg-asset-book">
    <div class="lg-section-head"><h2>资产概览</h2>
      <span class="muted">${db.accounts.length} 个账户</span>
      <button class="lg-link" data-account="">${icon('plus',16)} 新增账户</button></div>
    <div class="lg-worth">${[['总资产',assets],['总负债',debts],['净资产',assets-debts],['总借入',owed],['总借出',lent]].map(([label,num])=>`<div><small>${label}</small><strong>${signed(num)}</strong></div>`).join('')}</div>
    <div class="lg-loan-links">${Object.entries(flows).map(([key,label])=>`<button data-move="${key}">${label}</button>`).join('')}<span>借入、借出显示未结清本金</span></div>
    ${kinds.map(([kind,title])=>{
      const list=db.accounts.filter(a=>kindOf(a)===kind)
      if(!list.length)return ''
      const sum=list.reduce((s,a)=>s+amounts.get(a.id),0)
      return `<details open class="lg-account-group">
        <summary><span class="lg-tree-arrow">${icon('chevron-right',14)}</span>${title}<small>${list.length}</small>
        <span>${sum<0?'欠款 '+money(-sum):'余额 '+money(sum)}</span></summary>
        ${list.map(a=>accountRow(a,amounts.get(a.id))).join('')}</details>`
    }).join('')||'<p>请先添加一个账户。</p>'}
    <p class="muted lg-balance-note">分组小计含组内全部账户。标有「不计入」的账户不参与顶部汇总。信用额度不计入资产。</p>
  </section>`
}
