import {assistant,configure,modelName} from './assistant-settings.js'
import {db,h,icon,modal,confirmDialog,toast,request,mutate,refresh,ymd} from './ui.js'
const root=document.querySelector('#main')

function item(glyph,title,subtitle,control,warn=false){
  return `<div class="setting ${warn?'warn':''}"><i class="pref-${glyph}">${icon(glyph,19)}</i>
    <div class="copy"><b>${title}</b><p>${subtitle}</p></div>${control}</div>`
}
const button=(act,title)=>`<button class="btn small" data-act="${act}">${title}</button>`
function themeOption(id,title,glyph){
  const active=db.settings.theme===id
  const sketch=dark=>`<span class="pref-demo ${dark?'night':''}"><span></span><i></i><i></i></span>`
  return `<button data-theme-id="${id}" aria-pressed="${active}">
    <span class="pref-frame">${sketch(id==='dark')}${id==='system'?sketch(true):''}
      ${active?`<span class="pref-tick">${icon('check',14)}</span>`:''}</span>
    <span>${icon(glyph,15)}${title}</span></button>`
}
export async function updateNotificationStatus() {
  const el=root.querySelector('[data-act="notify"]')
  if(!el)return
  const state=await request({op:'notifyStatus'})
  const text={authorized:'已允许通知',denied:'前往系统设置',notDetermined:'允许通知',error:'重新检查'}
  el.title=state==='authorized'?'在系统设置中管理通知':''
  el.textContent=text[state]||'重新检查'
  el.dataset.status=state
}
export function renderSettings() {
  root.innerHTML=`<div class="settings-page"><div class="page-head"><h1>设置</h1>
    <span class="pref-version"><img class="grain-mini" src="grain-avatar.png" alt=""> Grain 2.0.1</span></div>
  <h2>外观</h2><section aria-label="选择外观" class="pref-modes">
    ${themeOption('system','跟随系统','desktop')}${themeOption('light','浅色','sun')}${themeOption('dark','深色','moon')}
  </section>
  <h2>Grain 助手</h2><section class="card">
    ${item('spark','DeepSeek','设置 API Key、对话模型与联网权限',button('ai','配置 API Key'))}
    ${item('terminal','本地 Agent','连接 Muse、GPT 等客户端，查看 MCP 配置与命令示例。',button('agent','接入指南'))}
  </section><h2>通知</h2><section class="card">
    ${item('bell','日程提醒','通过 macOS 通知提醒你，自动安排最近 60 次提醒。',button('notify','检查权限'))}
  </section><h2>数据与隐私</h2><section class="card">
    ${item('folder','本地数据',`仅存本机 · ${db.transactions.length} 笔账单 · ${db.events.length} 条日程 · ${db.library.links.length} 个收藏`,button('dataFolder','打开文件夹'))}
    ${item('download','导出 JSON 备份','备份记录、账户、分类和外观设置，不含密钥与对话。文件未经加密，请妥善保存。',button('json','导出备份'))}
    ${item('upload','从备份恢复','选择 Grain 或旧版小满导出的 JSON，核对记录数量后替换当前数据。',button('import','选择文件'))}
    ${item('file','导出账单 CSV','可用 Excel 或 Numbers 打开全部账单。',button('csv','导出 CSV'))}
  </section><section class="card">
    ${item('trash','清空数据','删除所有记录，重置账户与分类，保留外观偏好。',button('clear','清空数据'),true)}
  </section></div>`
  updateNotificationStatus()
  assistant('state').then(updateAI)
  root.querySelector('.settings-page').onclick=async e=>{
    const b=e.target.closest('button')
    if(!b||b.disabled)return
    b.disabled=true
    try {
      const op=b.dataset.act
      if(b.dataset.themeId)await mutate({op:'theme',theme:b.dataset.themeId})
      if(op==='ai')await configure()
      if(op==='agent')openGuide()
      if(op==='dataFolder')await request({op})
      if(op==='notify'){
        if(['denied','authorized'].includes(b.dataset.status)) await request({op:'notifySettings'})
        else {await request({op:'enableNotifications'});await updateNotificationStatus()}
      }
      if(op==='csv'||op==='json'){
        if(await request({op:'export',format:op}))toast(op==='csv'?'已导出全部账单':'备份已导出')
      }
      if(op==='import'&&await request({op:'import'})){window.dispatchEvent(new Event('clearAssistant'));await refresh();toast('已恢复备份')}
      if(op==='clear'){
        const revision=db.revision
        if(!await confirmDialog({title:'清空 Grain 的数据？',message:'账单、日程、网页收藏和自定义账户及分类都会删除。若要保留记录，请先导出备份。',confirmText:'继续'}))return
        if(!await confirmDialog({title:'最后确认',message:`将永久删除 ${db.transactions.length} 笔账单、${db.events.length} 条日程和 ${db.library.links.length} 个收藏。此操作无法撤销。`,confirmText:'确认永久清空'}))return
        await mutate({op:'clear',confirm:true,revision})
        window.dispatchEvent(new Event('clearAssistant'));toast('Grain 数据已清空')
      }
    } catch(err) {toast(err.message)} finally {b.disabled=false}
  }
}

function updateAI(state){
  const b=root.querySelector('[data-act=ai]')
  if(!b)return
  b.textContent=state.saved?'管理密钥':'配置 API Key'
  b.closest('.setting').querySelector('p').textContent=(state.enabled?modelName(state.model)+' · 已启用':state.saved?'已停用 · 密钥已保存':'未配置 · 默认离线')+'，只在发送消息或测试连接时联网。'
}
window.addEventListener('assistantState',e=>updateAI(e.detail))
function openGuide(){
  const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1)
  const commands=[
    ['查看可用分类和账户','~/.local/bin/xiaoman options'],
    ['记一笔午餐支出','~/.local/bin/xiaoman expense 28.50 --category 餐饮 --account 微信 --note 午饭'],
    ['添加明天的日程',`~/.local/bin/xiaoman event 读书 --start ${ymd(tomorrow)}T19:00 --reminder 15`]
  ]
  const prompt='当我要求用 Grain 记录或查询时，请用这台 Mac 的 ~/.local/bin/xiaoman。先运行 options 确认本地时间、账户与分类，help 查看用法。通过 json 的标准输入传单条 JSON，金额用元。分类可用一级/二级路径。新增账单或日程时带唯一 requestId，重试复用原编号和参数。仅在返回 ok 为 true 后向我确认，告知 warnings。只读取我需要的范围。'
  const d=modal({title:'连接本机 Agent',width:670,body:`<div class="helper-page">
  <section class="card">
  ${item('spark','交给 Muse 或 GPT','将说明粘贴给能在这台 Mac 上执行命令的助手。',button('instruction','复制说明'))}
  ${item('terminal','本地 MCP 服务','适用于支持标准输入输出的客户端，只能查询和新增记录。',button('mcp','复制配置'))}
  ${item('file','接口文档','查看命令参数、JSON 示例和接入步骤。',button('guide','显示文档'))}
  </section>
  <h3>本地命令示例</h3><section class="card">${commands.map(([name,line],i)=>`<div class="setting command-line">
    <div class="copy"><b>${name}</b><code>${h(line)}</code></div><button class="icon-btn" data-command="${i}" title="复制命令" aria-label="复制${name}命令">${icon('copy',16)}</button></div>`).join('')}
  </section><p class="note">${icon('shield',15)}<span>复制不会执行命令。运行新增命令会写入真实记录。外部助手可能将它读取的内容发送到自己的云服务。</span></p></div>`})
  d.el.querySelector('.helper-page').onclick=async e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.dataset.act==='guide'){await request({op:'guide'});return}
    let text=prompt
    if(b.dataset.act==='mcp'){
      const command=await request({op:'agentPath'})
      text=JSON.stringify({mcpServers:{xiaoman:{command,args:['mcp']}}},null,2)
    }else if(b.dataset.command!==undefined)text=commands[Number(b.dataset.command)][1]
    const copied=await request({op:'copy',text})
    toast(copied===false?'未能写入剪贴板，请重试。':'已复制')
  }
}
