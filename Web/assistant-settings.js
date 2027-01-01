import {request,icon,modal,toast,confirmDialog} from './ui.js'

export const assistant = (action,params={}) => request({op:'assistant',action,...params})
export const modelName = model => model==='deepseek-v4-pro'?'DeepSeek V4 Pro':'DeepSeek Flash'

export async function configure(){
  const state=await assistant('state')
  const d=modal({title:'DeepSeek 设置',width:510,body:`
    <section class="ai-setup">
      <label for="ai-secret">API Key</label>
      <div class="ai-secret">
        <input type="password" id="ai-secret" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="512"
          placeholder="${state.saved?'已存入钥匙串 · 留空保留原密钥':'粘贴你的 DeepSeek API Key'}">
        <button class="icon-btn" data-show aria-label="显示密钥">${icon('eye',17)}</button>
      </div>
      <div class="ai-key-note">${icon('lock',14)} 仅存入本机钥匙串，不随备份导出。<button data-keys>获取密钥 ${icon('external',13)}</button></div>
      <label for="ai-model">对话模型</label>
      <select id="ai-model"><option value="deepseek-flash">DeepSeek Flash · 适合日常记录</option>
        <option value="deepseek-v4-pro">DeepSeek V4 Pro · 适合复杂问题</option></select>
      <label class="ai-toggle"><input type="checkbox" ${state.enabled||!state.saved?'checked':''}>启用 DeepSeek 对话</label>
      <p>发送时，DeepSeek 会收到当前消息、近期对话和本地时间。账本、日历与收藏的查询结果仅在本机展示。API 用量由 DeepSeek 计费。</p>
      <div class="ai-check"><button class="btn small" data-test>测试连接</button><span role="status">仅发送一条简短测试消息</span></div>
    </section>`,footer:`
      ${state.saved?'<button data-remove class="ai-remove">移除密钥</button>':''}
      <button class="btn" data-close>取消</button><button class="btn primary" data-store>保存设置</button>`,
      onClose:()=>{if(testing)assistant('cancel').catch(()=>{})}})
  const $=s=>d.el.querySelector(s)
  const field=$('#ai-secret'), model=$('#ai-model'), enabled=$('.ai-toggle input'), status=$('.ai-check span')
  let testing=false
  model.value=state.model
  if(!state.saved)field.focus()
  $('[data-close]').onclick=d.close
  $('[data-show]').onclick=e=>{
    const visible=field.type==='password'
    field.type=visible?'text':'password'
    e.currentTarget.innerHTML=icon(visible?'eye-off':'eye',17)
    e.currentTarget.setAttribute('aria-label',visible?'隐藏密钥':'显示密钥')
  }
  $('[data-keys]').onclick=()=>request({op:'openURL',url:'https://platform.deepseek.com/api_keys'})
  function feedback(text,error=false){status.textContent=text;status.classList.toggle('ai-error',error)}
  field.oninput=model.onchange=()=>feedback('仅发送一条简短测试消息')
  async function perform(action){
    const key=field.value.trim()
    if(action==='forget'&&!await confirmDialog({title:'移除 DeepSeek 密钥？',message:'将从本机钥匙串删除密钥并停止联网对话。已有记录不受影响。',confirmText:'移除'}))return
    if(!state.saved&&!key&&(enabled.checked||action==='test')){
      feedback('请先填写 API Key。',true);field.focus();return
    }
    const controls=d.el.querySelectorAll('.ai-setup input,select,[data-test],[data-store],[data-remove]')
    controls.forEach(b=>b.disabled=true)
    try {
      testing=action==='test'
      if(testing)feedback('正在连接…')
      const next=await assistant(action,action==='forget'?{}:{key,model:model.value,enabled:enabled.checked})
      if(testing){feedback('连接成功，模型可以正常回复。');return}
      field.value=''
      d.close()
      window.dispatchEvent(new CustomEvent('assistantState',{detail:next}))
      toast(action==='forget'?'密钥已移除':next.enabled?'已启用 '+modelName(next.model):'联网对话已关闭')
    } catch(err){feedback(err.message,true)}
    finally{testing=false;controls.forEach(b=>b.disabled=false)}
  }
  $('[data-test]').onclick=()=>perform('test')
  $('[data-store]').onclick=()=>perform('save')
  if(state.saved)$('[data-remove]').onclick=()=>perform('forget')
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!testing)perform('save')}
}
