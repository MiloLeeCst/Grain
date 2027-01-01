import { h, icon } from './ui.js'
import { accountGroups, accountIcon, accountKinds, bankID, bankOptions } from './banks.js'

const common = [
  'wallet', 'wechat', 'alipay', 'cash', 'bank',
  'icbc', 'cmbchina', 'yuebao', 'lingqiantong', 'jdwallet',
  'credit', 'huabei', 'baitiao', 'mealcard', 'borrow'
]
const initialGroup = { asset: 'common', savings: 'savings', credit: 'credit', prepaid: 'prepaid',
  loan: 'lending', receivable: 'lending', payable: 'lending' }
const debt = k => ['credit', 'loan', 'payable'].includes(k)
const hasDue = k => ['loan', 'receivable', 'payable'].includes(k)
const bank = id => bankOptions.find(item => item.id === id)
const dayOptions = selected => '<option value="0">未设置</option>' +
  Array.from({ length: 31 }, (_, i) =>
    `<option value="${i + 1}"${selected === i + 1 ? ' selected' : ''}>每月 ${i + 1} 日</option>`).join('')
const format = cents => (cents / 100).toFixed(2)
const clean = value => value.normalize('NFKC').toLowerCase().replace(/\s/g, '')
const bankCard = item => item?.group === 'banks' || item?.id === 'bank'
const presetName = (item, kind) => bankCard(item) && kind === 'credit'
  ? (item.id === 'bank' ? '信用卡' : item.name + '信用卡') : item.name

function matches(item, query) {
  const names = [item.name, item.id, ...item.aliases]
  if (bankCard(item)) {
    for (const word of names.slice()) {
      names.push(word + '信用卡', word + '储蓄卡', word + '借记卡')
    }
  }
  return names.some(s => clean(s).includes(query))
}

function openingHelp(kind) {
  if (kind === 'loan' || kind === 'payable')
    return '期初只填已有欠款。新借的钱请在「借入」里记录，避免重复计算。'
  if (kind === 'receivable') return '期初只填尚未收回的款项。新借给别人的钱请在「借出」里记录。'
  if (kind === 'credit') return '已有欠款填正数，记作负余额。卡内有余款时请选择「余额」。'
  return '当前余额由初始余额和后续账单计算。初始余额可以为负数。'
}

// Reuse the ledger's validation and modal lifecycle, including nested forms.
export function makeAccountEditor({ editor, readCents, validateName }) {
  return function editAccount(record, saved, detail, defaultKind = 'asset', allowedKinds = null) {
    let kind = record?.accountKind || (Object.hasOwn(accountKinds, defaultKind) ? defaultKind : 'asset')
    const automaticIcon = type=>({receivable:'lend',payable:'borrow',loan:'loan',savings:'savings',prepaid:'prepaid',credit:'credit'})[type]||''
    let symbol = record?.icon || automaticIcon(kind)
    const initial = record?.openingCents ?? 0
    const originalKind = kind
    // An imported account can carry optional fields outside its usual group.
    const hasCreditTerms = () => kind === 'credit' || (kind === originalKind &&
      Boolean(record?.creditLimitCents || record?.billDay || record?.repaymentDay))
    const hasDueDate = () => hasDue(kind) || (kind === originalKind && Boolean(record?.dueDate))
    const item = bank(symbol || bankID(record))
    let group = record && item ? item.group : initialGroup[kind]
    let suggested = item && record?.name === presetName(item, kind) ? record.name : ''
    const d = editor({
      title: record ? '编辑账户' : '新增账户', entity: 'account', width: 606, record, saved, detail,
      body: `<div class="form-grid ac-main">
        <div class="field"><label for="lg-account-name">账户名称</label>
          <div class="lg-bank-field"><span data-preview-icon></span>
            <input id="lg-account-name" maxlength="40" placeholder="自定义名称，可加尾号" value="${h(record?.name)}">
          </div>
        </div>
        <div class="field"><label for="lg-account-kind">账户类型</label>
          <select id="lg-account-kind">${Object.entries(accountKinds).map(([k, label]) =>
            `<option value="${k}"${kind === k ? ' selected' : ''}>${label}</option>`).join('')}</select>
        </div>
        <div class="field"><label for="lg-opening" data-opening-label>初始余额（元）</label>
          <div class="ac-amount">
            <select id="lg-opening-type" aria-label="初始金额方向" hidden>
              <option value="debt">欠款</option><option value="balance">余额</option>
            </select>
            <input id="lg-opening" inputmode="decimal" maxlength="30" placeholder="0.00"
              value="${format(debt(kind) ? Math.abs(initial) : initial)}" aria-describedby="lg-opening-hint">
          </div>
        </div>
        <div class="field" data-due hidden><label for="lg-due-date">到期日（选填）</label>
          <input id="lg-due-date" type="date" min="0001-01-01" max="9999-12-31" value="${h(record?.dueDate)}">
        </div>
        <div class="field" data-limit hidden><label for="lg-credit-limit">信用额度（元）</label>
          <input id="lg-credit-limit" inputmode="decimal" placeholder="未设置" maxlength="30"
            value="${record?.creditLimitCents ? h(format(record.creditLimitCents)) : ''}">
        </div>
        <div class="ac-days" data-credit-days hidden>
          <div class="field"><label for="lg-bill-day">账单日</label>
            <select id="lg-bill-day">${dayOptions(record?.billDay)}</select>
          </div>
          <div class="field"><label for="lg-repayment-day">还款日</label>
            <select id="lg-repayment-day">${dayOptions(record?.repaymentDay)}</select>
          </div>
        </div>
        <label class="ac-exclude"><input id="lg-excluded" type="checkbox"${record?.excluded ? ' checked' : ''}>不计入资产统计</label>
      </div>
      <small id="lg-opening-hint" class="muted lg-balance-hint"></small>
      <div class="field ac-picker">
        <div class="lg-bank-heading">
          <span>选择账户图标</span>
          <label class="lg-search">${icon('search', 15)}
            <input type="search" id="lg-bank-search" aria-label="查找银行或账户" placeholder="查找银行或账户">
          </label>
        </div>
        <div class="ac-groups" role="group" aria-label="账户图标分组">${Object.entries(accountGroups).map(([id, text]) =>
          `<button type="button" data-bank-group="${id}">${text}</button>`).join('')}
        </div>
        <div class="lg-banks" role="group" aria-label="账户图标">${bankOptions.map(({ id, name }) =>
          `<button type="button" data-bank="${id}" title="${name}">${accountIcon(id, 30)}<span>${name}</span></button>`
        ).join('')}
          <small class="muted" data-no-bank hidden>没有匹配的图标，仍可使用自定义账户名称。</small>
        </div>
      </div>`,
      collect: $ => {
        if(allowedKinds && !allowedKinds.includes(kind))
          throw new Error('当前操作需要选择'+allowedKinds.map(k=>accountKinds[k]).join('、')+'。')
        const name = validateName($('#lg-account-name').value)
        const amount = readCents($('#lg-opening').value || '0', true)
        if (debt(kind) && amount < 0) throw new Error('请填正数，并选择「欠款」或「余额」。')
        const owing = debt(kind) && $('#lg-opening-type').value === 'debt'
        const credit = hasCreditTerms()
        const limit = $('#lg-credit-limit').value.trim()
        const creditLimitCents = credit && limit ? readCents(limit, true) : 0
        if (creditLimitCents < 0) throw new Error('信用额度不能为负数。')
        const due = $('#lg-due-date')
        if (hasDueDate() && !due.validity.valid) throw new Error('请选择有效的到期日。')
        return {
          name, icon: symbol || automaticIcon(kind), accountKind: kind, openingCents: owing && amount ? -amount : amount,
          creditLimitCents, billDay: credit ? Number($('#lg-bill-day').value) : 0,
          repaymentDay: credit ? Number($('#lg-repayment-day').value) : 0,
          dueDate: hasDueDate() ? due.value : '', excluded: $('#lg-excluded').checked
        }
      }
    })
    const { $ } = d
    const name = $('#lg-account-name')
    const search = $('#lg-bank-search')
    const mode = $('#lg-opening-type')
    const amount = $('#lg-opening')
    const buttons = [...d.el.querySelectorAll('[data-bank]')]
    const tabs = [...d.el.querySelectorAll('[data-bank-group]')]
    if (debt(kind) && initial > 0) mode.value = 'balance'

    function preview() {
      $('[data-preview-icon]').innerHTML = accountIcon({ name: name.value, icon: symbol || automaticIcon(kind), accountKind: kind }, 23)
      buttons.forEach(n => {
        const selected = n.dataset.bank === symbol
        n.classList.toggle('selected', selected)
        n.setAttribute('aria-pressed', String(selected))
      })
    }
    function filter() {
      const q = clean(search.value)
      tabs.forEach(t => t.setAttribute('aria-pressed', String(!q && group === t.dataset.bankGroup)))
      for (const btn of buttons) {
        const item = bank(btn.dataset.bank)
        const index = common.indexOf(item.id)
        btn.style.order = !q && group === 'common' ? index : 0
        btn.hidden = q ? !matches(item, q) : group === 'common' ? index < 0 : item.group !== group
      }
      $('[data-no-bank]').hidden = buttons.some(n => !n.hidden)
      $('.lg-banks').scrollTop = 0
    }
    function chooseGroup(id) {
      group = id
      search.value = ''
      filter()
    }
    function setKind(next) {
      // An existing signed opening must survive changes of kind and back.
      if (debt(next) !== debt(kind)) {
        try {
          const value = readCents(amount.value || '0', true)
          if (debt(next)) {
            mode.value = record && value > 0 ? 'balance' : 'debt'
            amount.value = format(Math.abs(value))
          } else {
            amount.value = format(mode.value === 'debt' ? -value : value)
          }
        } catch { /* Keep the text and let the form show the validation error on save. */ }
      }
      kind = next
      $('#lg-account-kind').value = kind
      mode.hidden = !debt(kind)
      $('[data-opening-label]').textContent = debt(kind) ? '初始金额（元）' : '初始余额（元）'
      $('#lg-opening-hint').textContent = openingHelp(kind)
      $('[data-limit]').hidden = $('[data-credit-days]').hidden = !hasCreditTerms()
      $('[data-due]').hidden = !hasDueDate()
      preview()
    }
    function suggest(item) {
      if (!name.value.trim() || name.value === suggested) {
        suggested = presetName(item, kind)
        name.value = suggested
      }
    }
    function selectPreset(item) {
      const issuer = bankCard(item) && (kind === 'credit' || clean(search.value).includes('信用卡'))
      symbol = item.id
      setKind(issuer ? 'credit' : item.accountKind)
      suggest(item)
      if (item.id === 'credit') chooseGroup('banks')
      else if (search.value) chooseGroup(item.group)
      preview()
      if (document.activeElement?.hidden) name.focus({ preventScroll: true })
    }
    $('#lg-account-kind').onchange = e => {
      const next = e.target.value
      const choice = bank(symbol)
      const issuer = bankCard(choice) && ['credit', 'asset'].includes(next)
      if (choice && !issuer && choice.accountKind !== next) {
        symbol = automaticIcon(next)
        if (!record && name.value === suggested) name.value = suggested = ''
      }
      if(!symbol)symbol=automaticIcon(next)
      setKind(next)
      if (issuer) suggest(choice)
      chooseGroup(issuer ? 'banks' : initialGroup[next])
      preview()
    }
    for (const tab of tabs) tab.onclick = () => chooseGroup(tab.dataset.bankGroup)
    for (const btn of buttons) btn.onclick = () => selectPreset(bank(btn.dataset.bank))
    name.oninput = preview
    search.oninput = filter
    setKind(kind)
    filter()
    $('.lg-banks .selected:not([hidden])')?.scrollIntoView({ block: 'nearest' })
    return d
  }
}
