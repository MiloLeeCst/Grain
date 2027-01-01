import { db, h, icon, modal, confirmDialog, toast, request, mutate } from './ui.js'
import { knownIcons } from './library-icons.js'

const state = { folder: 'all', query: '', view: 'grid', folderScroll: 0 }
const normalize = value => value.trim().normalize('NFKC').toLowerCase()
const baseFolder = id => id === 'all' ? '' : id
const byId = (items, id) => items.find(item => item.id === id)
const insert = (items, item) => [item, ...items]
const update = (items, item) => items.map(current => current.id === item.id ? item : current)
const remove = (items, id) => items.filter(item => item.id !== id)
const write = (revision, data) => mutate({ op: 'library', revision, data })
const tone = key => Array.from(key).reduce((n, ch) => (n * 31 + ch.codePointAt(0)) >>> 0, 0) % 6

// The bundled page can run on a custom WKWebView scheme without crypto.randomUUID.
function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function urlOf(raw) {
  const address = raw.trim()
  if (!address || /[\u0000-\u001f\u007f]/.test(address)) throw Error('请填写有效的网址。')
  const prefix = /^(?:[a-z][a-z0-9+.-]*:)/i.test(address) && !/^[\w.-]+:\d+(?:\/|$)/.test(address)
  let url
  try { url = new URL(prefix ? address : 'https://' + address) } catch { throw Error('网址格式不正确，请检查后再试。') }
  if (!['https:', 'http:'].includes(url.protocol) || !url.hostname) throw Error('仅支持 HTTP 和 HTTPS 网页。')
  if (/[\s%]/.test(url.hostname) || (!prefix && !url.hostname.includes('.') && !url.hostname.includes(':') && url.hostname !== 'localhost'))
    throw Error('网址格式不正确，请填写完整域名或 http(s) 地址。')
  if (url.username || url.password) throw Error('请移除网址里包含的用户名或密码。')
  if (url.href.length > 8192) throw Error('网址太长，最多可保存 8192 个字符。')
  return url
}

function hostOf(raw) {
  try { return urlOf(raw).hostname.replace(/^www\./, '') } catch { return '' }
}

function badge(link) {
  const host = hostOf(link.url)
  let image = link.icon
  if (!image) {
    let part = host
    while (part.includes('.')) {
      if (Object.hasOwn(knownIcons, part)) { image = knownIcons[part]; break }
      part = part.slice(part.indexOf('.') + 1)
    }
  }
  if (image) return `<span class="lib-badge"><img alt="" loading="lazy" draggable="false" src="${h(image)}"></span>`
  const key = host || link.title || ''
  const initial = Array.from(key).find(char => /[\p{L}\d]/u.test(char))
  return `<span class="lib-badge lib-initial lib-tone-${tone(key)}" aria-hidden="true">${initial ? h(initial.toUpperCase()) : icon('bookmark', 22)}</span>`
}

// Keyed by ID so reordering and renaming never change the swatch.
function folderMark(id) {
  if (id === 'all') return icon('grid', 18)
  if (!id) return icon('bookmark', 18)
  return `<svg class="lib-folder-mark lib-tone-${tone(id)}" viewBox="0 0 24 22" width="19" height="18" aria-hidden="true">
    <path fill="currentColor" d="M1 4.3A2.8 2.8 0 0 1 3.8 1.5h5q1.1 0 1.8.8l1.9 2h7.7q2.8 0 2.8 2.8v10q0 3-3 3H4q-3 0-3-3Z"/>
    <rect fill="white" x="3" y="6" width="18" height="7" rx="1.2"/>
    <path fill="currentColor" d="M1 9q0-1.7 2-1.7h18q2 0 2 1.7v8.5q0 2.6-3 2.6H4q-3 0-3-2.6Z"/>
    <path fill="white" opacity=".33" d="M1 9q0-1.7 2-1.7h18q2 0 2 1.7v8.5q0 2.6-3 2.6H4q-3 0-3-2.6Z"/>
  </svg>`
}

// The book, bookmark and sprig are drawn locally. No remote favicons or art.
function emptyArt(searching) {
  return `<svg class="lib-art" viewBox="0 0 264 164" aria-hidden="true">
    <defs>
      <linearGradient id="lib-sky" x1=".5" x2=".5" y2="1"><stop stop-color="#f7e1ae"/><stop offset="1" stop-color="#d3e6c3"/></linearGradient>
      <linearGradient id="lib-cover" x1="0" y1=".2" x2=".9" y2="1"><stop stop-color="#6aa786"/><stop offset="1" stop-color="#2d705f"/></linearGradient>
      <linearGradient id="lib-paper" x1="0" x2="1"><stop stop-color="#fffbee"/><stop offset="1" stop-color="#eee0bd"/></linearGradient>
      <linearGradient id="lib-page" x1="0" x2="1"><stop stop-color="#f6ebcc"/><stop offset=".45" stop-color="#fffbee"/></linearGradient>
    </defs>
    <ellipse cx="133" cy="142" rx="104" ry="7" fill="#57856f" opacity=".14"/>
    <circle cx="131" cy="83" r="73" fill="url(#lib-sky)" opacity=".55"/>
    <g transform="translate(85 34)">
      <path fill="#9bc793" d="M32 57Q3 55 1 12Q23 17 32 57"/>
      <path fill="#589973" d="M44 51Q30 10 57-9Q66 22 44 51"/>
      <path fill="#79b38d" d="M50 55Q58 17 95 13Q83 46 50 55"/>
      <path fill="none" stroke="#437b5e" stroke-width="2.2" stroke-linecap="round" d="M47 66Q42 40 54 8M50 62Q56 40 80 23M42 64 10 27"/>
    </g>
    <g stroke-linejoin="round" stroke-width="1.3">
      <path d="M132 86Q106 68 53 75L32 130Q31 136 36 136Q92 131 124 140Q131 147 140 140Q175 131 228 136Q234 135 232 129L211 74Q159 69 132 86Z" fill="url(#lib-cover)" stroke="#478466"/>
      <path d="M132 90Q104 70 57 75L42 129Q91 124 132 138Q160 126 222 129L207 76Q166 71 132 90Z" fill="#dbca9e" stroke="#ebdfbf"/>
      <path d="M132 83Q90 57 62 69L46 125Q94 119 132 136Z" fill="url(#lib-paper)" stroke="#ddcfac"/>
      <path d="M132 83Q165 57 202 69L218 125Q170 119 132 136Z" fill="url(#lib-page)" stroke="#ddcfac"/>
      <path d="M132 83v52" stroke="#decda2"/>
      <path d="M73 82q24-2 44 8m-47 2q24-1 45 8m-48 2q17 0 29 4m53-16q22-10 42-8m-40 17q22-10 42-8m-40 17q22-10 42-8" stroke-width="3" fill="none" stroke="#dbceaa" stroke-linecap="round" opacity=".75"/>
      <path d="M164 68q5-2 17-2l19 75-11-5-7 10Z" fill="#e7a653"/>
      <path d="M164 68q4-.8 8-1l18 69-8 10Z" fill="#f0b567"/>
    </g>
    ${searching ? `<g transform="rotate(-17 125 91)">
      <path d="m142 109 25 27" stroke="#9a6f3e" stroke-width="10" stroke-linecap="round"/>
      <circle cx="122" cy="87" r="31" fill="#e5f6ed" fill-opacity=".89" stroke="#487b6b" stroke-width="6"/>
      <path d="M103 84a20 20 0 0 1 18-17" fill="none" stroke="white" stroke-width="5" stroke-linecap="round"/>
    </g>` : ''}
    <g fill="#ecaf54"><path d="M65 25q0 11 10 11-10 0-10 11 0-11-10-11 10 0 10-11m139 11q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8"/>
    <circle cx="45" cy="59" r="3"/><circle cx="222" cy="71" r="2.8"/><circle cx="178" cy="28" r="2.2"/></g>
  </svg>`
}

function folderName(folderId, folders) {
  if (folderId === 'all') return '全部收藏'
  return byId(folders, folderId)?.name || '未分类'
}

function folderOptions(folders, value) {
  return [{ id: '', name: '未分类' }, ...folders].map(f =>
    `<option value="${h(f.id)}"${f.id === value ? ' selected' : ''}>${h(f.name)}</option>`
  ).join('')
}

async function safe(action) {
  try { await action() } catch (error) { toast(error.message) }
}

async function copyLink(item) {
  await request({ op: 'copy', text: item.url })
  toast('已复制网址')
}

async function openLink(item) {
  await request({ op: 'openURL', url: urlOf(item.url).href })
}

function editor({ title, content, save, width = 478, button = '保存' }) {
  const formId = 'lib-edit-' + uuid()
  const d = modal({
    title, width,
    body: `<form id="${formId}" class="lib-editor" novalidate>${content}<div class="form-error" role="alert"></div></form>`,
    footer: `<button class="btn" data-cancel>取消</button><button class="btn primary" type="submit" form="${formId}">${button}</button>`
  })
  const $ = selector => d.el.querySelector(selector)
  $('[data-cancel]').onclick = d.close
  $('form').onsubmit = async event => {
    event.preventDefault()
    if ($('[type="submit"]').disabled) return
    $('[type="submit"]').disabled = true
    $('.form-error').textContent = ''
    try {
      await save($)
      d.close()
    } catch (error) {
      $('.form-error').textContent = error.message
      $('.form-error').scrollIntoView({block: 'nearest'})
    } finally {
      $('[type="submit"]').disabled = false
    }
  }
  const first = $('input, select')
  first?.focus()
  if (first?.tagName === 'INPUT') first.select()
  return { ...d, $ }
}

function checkedFolderName(folders, input, exceptId) {
  const name = input.trim()
  if (!name) throw Error('请输入文件夹名称。')
  const key = normalize(name)
  if (['全部收藏', '未分类'].includes(key) ||
      folders.some(f => f.id !== exceptId && normalize(f.name) === key)) {
    throw Error('已有同名文件夹，请换个名称。')
  }
  return name
}

function editFolder(original) {
  const { revision, library } = db
  const id = original?.id || uuid()
  editor({
    title: original ? '重命名文件夹' : '新建文件夹', width: 402,
    content: `<div class="field"><label for="lib-name">文件夹名称</label>
      <div class="lib-name-field">${folderMark(id)}
        <input id="lib-name" maxlength="80" placeholder="例如，灵感收集" value="${h(original?.name)}"></div></div>`,
    save: async $ => {
      const name = checkedFolderName(library.folders, $('#lib-name').value, original?.id)
      const folder = { id, name }
      const folders = original ? update(library.folders, folder) : [...library.folders, folder]
      await write(revision, { ...library, folders })
      toast(original ? '文件夹已重命名' : '文件夹已创建')
    }
  })
}

export function captureURL(raw, folder = state.folder) {
  let url
  try {
    if (raw.length > 8192 || /\s/.test(raw.trim())) throw Error()
    url = urlOf(raw).href
    if (!urlOf(raw).hostname.includes('.') && !/^https?:\/\//i.test(raw)) throw Error()
  } catch { return toast('请先复制一个有效的网页地址。') }
  const existing = db.library.links.find(item => {
    try { return urlOf(item.url).href === url } catch { return false }
  })
  if (existing) {
    toast('这个网页已收藏，可以在这里编辑。')
    return editLink(existing)
  }
  editLink(null,folder,url)
}

// Global search can open an existing bookmark without changing the active page.
export function openLibraryItem(item) {
  const current = byId(db.library.links, item?.id)
  if (!current) return toast('这个收藏已被移除。')
  editLink(current)
}

export function editLink(original, destination = state.folder, initialURL='', draft=null) {
  const { revision, library } = db
  let image = original?.icon || ''
  const newFolderId = uuid()
  const { $ } = editor({
    title: original ? '编辑网页' : '收藏网页', width: 512,
    content: `<div class="lib-icon-tools">
        <div data-preview></div>
        <div class="lib-preview-copy"><strong data-preview-title></strong><small data-preview-host></small></div>
        <div class="lib-icon-actions">
          <button type="button" class="btn small" data-pick>${icon('upload', 15)} 更换图标</button>
          <button type="button" class="lib-action" data-reset>恢复自动图标</button>
        </div>
      </div>
      <div class="field"><label for="lib-url">网址</label>
        <input id="lib-url" type="url" maxlength="8192" spellcheck="false" placeholder="粘贴网址，如 https://example.com" value="${h(original?.url || initialURL)}"></div>
      <div class="field"><label for="lib-title">标题</label>
        <input id="lib-title" maxlength="500" placeholder="留空时使用网站域名" value="${h(original?.title || draft?.row.title)}"></div>
      <div class="field"><div class="lib-folder-label">
          <label for="lib-folder">文件夹</label>
          <button type="button" class="lib-action" data-switch-folder>新建文件夹</button>
        </div>
        <div class="lib-name-field"><span data-folder-mark></span>
          <select id="lib-folder">${folderOptions(library.folders, original?.folderId ?? baseFolder(destination))}</select>
          <input id="lib-new-name" maxlength="80" hidden placeholder="输入新文件夹名称">
          ${icon('chevron-down', 14)}</div></div>
      <div class="field"><label for="lib-note">备注</label>
        <textarea id="lib-note" rows="2" maxlength="4000" placeholder="选填，记下收藏理由">${h(original?.note || draft?.row.note)}</textarea></div>`,
    save: async $ => {
      const url = urlOf($('#lib-url').value).href
      const duplicate = library.links.find(item => {
        if (item.id === original?.id) return false
        try { return urlOf(item.url).href === url } catch { return item.url === url }
      })
      if (duplicate) throw Error('已收藏在「' + folderName(duplicate.folderId, library.folders) + '」，可搜索后编辑。')
      // Save an optional new folder and its first bookmark in the same revision.
      const folders = $('#lib-new-name').hidden ? library.folders : [
        ...library.folders, {id: newFolderId, name: checkedFolderName(library.folders, $('#lib-new-name').value)}
      ]
      const item = {
        id: original?.id || uuid(), url, title: $('#lib-title').value.trim() || hostOf(url),
        folderId: $('#lib-new-name').hidden ? $('#lib-folder').value : newFolderId,
        note: $('#lib-note').value.trim(), icon: image
      }
      const links = original ? update(library.links, item) : insert(library.links, item)
      await write(revision, { folders, links })
      draft?.saved(item)
      toast('已保存至「' + folderName(item.folderId, folders) + '」')
    }
  })
  function preview() {
    const url = $('#lib-url').value, title = $('#lib-title').value.trim()
    const host = hostOf(url)
    $('[data-preview]').innerHTML = badge({ url, title, icon: image })
    $('[data-preview-title]').textContent = title || host || '网页预览'
    $('[data-preview-host]').textContent = host && title ? host : image ? '自定义图标' : '自动匹配本地图标'
    $('[data-folder-mark]').innerHTML = folderMark($('#lib-new-name').hidden ? $('#lib-folder').value : newFolderId)
    $('[data-reset]').hidden = !image
  }
  $('[data-switch-folder]').onclick = event => {
    const select = $('#lib-folder'), input = $('#lib-new-name')
    const create = input.hidden
    select.hidden = create
    input.hidden = !create
    $('.lib-folder-label label').htmlFor = create ? input.id : select.id
    event.currentTarget.textContent = create ? '选择已有文件夹' : '新建文件夹'
    const field = create ? input : select
    field.focus()
    preview()
  }
  $('[data-pick]').onclick = () => safe(async () => {
    const chosen = await request({ op: 'pickIcon' })
    if (chosen) { image = chosen; preview() }
  })
  $('[data-reset]').onclick = () => { image = ''; preview() }
  $('#lib-url').oninput = $('#lib-title').oninput = preview
  $('#lib-folder').onchange = preview
  preview()
  if (initialURL) $('#lib-title').focus()
}

async function deleteLink(item) {
  const { revision, library } = db
  if (!await confirmDialog({ title: '删除收藏', message: `确定从收藏中删除「${item.title}」吗？` })) return
  await write(revision, { ...library, links: remove(library.links, item.id) })
  toast('已删除收藏')
}

async function deleteFolder(item) {
  const { revision, library } = db
  const count = library.links.filter(link => link.folderId === item.id).length
  const message = `确定删除文件夹「${item.name}」吗？` + (count ? `其中 ${count} 个网页将移到「未分类」。` : '')
  if (!await confirmDialog({ title: '删除文件夹', message })) return
  const links = library.links.map(link => link.folderId === item.id ? { ...link, folderId: '' } : link)
  await write(revision, { folders: remove(library.folders, item.id), links })
  toast(count ? '文件夹已删除，网页已移到「未分类」' : '文件夹已删除')
}

// Rebuild IDs on import, matching folders by normalized name and preserving URL fragments.
function mergeLibrary(current, source) {
  const folders = [...current.folders]
  const links = [...current.links]
  const names = new Map(folders.map(f => [normalize(f.name), f.id]))
  const ids = new Map()
  const urls = new Set(links.map(link => {
    try { return urlOf(link.url).href } catch { return link.url }
  }))
  let skipped = 0, invalid = 0
  for (const old of source.folders) {
    let name = old.name.trim()
    if (!name) continue
    if (['未分类', '全部收藏'].includes(name)) name += '（拾页）'
    const key = normalize(name)
    if (!names.has(key)) {
      const id = uuid()
      folders.push({ id, name })
      names.set(key, id)
    }
    ids.set(old.id, names.get(key))
  }
  for (const old of source.links) {
    let url
    try { url = urlOf(old.url).href } catch { invalid++; continue }
    if (urls.has(url)) { skipped++; continue }
    urls.add(url)
    links.push({
      id: uuid(), url, title: old.title?.trim() || hostOf(url),
      folderId: ids.get(old.folderId) || '', note: old.note || '', icon: old.icon || ''
    })
  }
  return { folders, links, skipped, invalid }
}

async function importLibrary() {
  const source = await request({ op: 'readPageShelf' })
  if (!source) return
  const { revision, library } = db
  const { folders, links, skipped, invalid } = mergeLibrary(library, source)
  const added = links.length - library.links.length
  const created = folders.length - library.folders.length
  const summary = `新增 ${added} 个网页、${created} 个文件夹` +
    (skipped ? `，跳过 ${skipped} 个重复网址` : '') + (invalid ? `，跳过 ${invalid} 个无效网址` : '')
  if (!added && !created) return toast('没有新增内容。' + summary)
  const ok = await confirmDialog({
    title: '从拾页导入', message: `将${summary}。同名文件夹会合并，已有收藏和拾页原始数据都将保留。`,
    confirmText: '导入收藏', danger: false
  })
  if (!ok) return
  await write(revision, { folders, links })
  toast('导入完成。' + summary)
}

// A native shortcut can open another sheet while our dialog is in WebKit's top layer.
function dismissContextMenu() {
  document.querySelector('dialog.lib-context[open]')?.close()
}
window.addEventListener('shortcut', dismissContextMenu, true)
window.addEventListener('bookmarkURL', dismissContextMenu, true)

function contextMenu(page, event, target, entries) {
  event.preventDefault()
  const menu = document.createElement('dialog')
  menu.className = 'lib-context'
  menu.setAttribute('aria-label', '收藏操作')
  menu.innerHTML = entries.map(([symbol, label]) =>
    `<button type="button" class="${symbol === 'trash' ? 'lib-remove' : ''}">${icon(symbol, 16)}${label}</button>`
  ).join('')
  page.append(menu)
  const buttons = [...menu.children]
  const box = (event.target.closest('.lib-more') || target).getBoundingClientRect()
  menu.onclose = () => menu.remove()
  menu.onclick = e => { if (e.target === menu) menu.close() }
  menu.onkeydown = e => {
    if (e.metaKey && e.key.toLowerCase() === 'k') return menu.close()
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const next = buttons.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)
    buttons[(next + buttons.length) % buttons.length].focus()
  }
  buttons.forEach((button, i) => button.onclick = () => {
    menu.close()
    safe(entries[i][2])
  })
  menu.showModal()
  const pointer = event.type === 'contextmenu' && (event.clientX || event.clientY)
  const x = pointer ? event.clientX : box.right - menu.offsetWidth
  let y = pointer ? event.clientY : box.bottom + 4
  if (y + menu.offsetHeight > innerHeight - 8) y = (pointer ? event.clientY : box.top - 4) - menu.offsetHeight
  menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px'
}

function foldersPane({ folders, links }) {
  const counts = new Map()
  for (const item of links) counts.set(item.folderId || '', (counts.get(item.folderId || '') || 0) + 1)
  const row = (id, name) => {
    const editable = id && id !== 'all'
    const count = id === 'all' ? links.length : counts.get(id) || 0
    return `<div data-folder="${h(id)}" class="lib-folder ${state.folder === id ? 'active' : ''}"
        draggable="${Boolean(editable)}" title="${h(name)}${editable ? ' · 拖动排序，右键管理' : ''}">
      <button class="lib-choose" aria-pressed="${state.folder === id}">${folderMark(id)}
        <span>${h(name)}</span><small>${count}</small></button>
      ${editable ? `<button class="lib-more" aria-label="管理文件夹 ${h(name)}">${icon('other', 17)}</button>` : ''}
    </div>`
  }
  return `<aside class="lib-side" aria-label="收藏分类">
    ${row('all', '全部收藏')}${row('', '未分类')}
    <div class="lib-side-head"><h2>我的文件夹</h2>
      ${folders.length ? `<button class="icon-btn" title="新建文件夹" aria-label="新建文件夹" data-new-folder>${icon('plus',16)}</button>` : ''}</div>
    <div class="lib-folders">${folders.map(f => row(f.id, f.name)).join('') ||
      `<button class="lib-new-folder" data-new-folder>${icon('folder',17)} 新建文件夹</button>`}</div>
    <div class="lib-side-hint"><kbd>⌘ D</kbd> 收藏剪贴板网址</div>
  </aside>`
}

function linkTile(link, names) {
  const host = hostOf(link.url)
  const title = link.title === link.url ? host || link.title : link.title
  const caption = state.view === 'grid' ? host : link.note
  const folder = names.get(link.folderId) || '未分类'
  const description = [title, folder, link.url, link.note].filter(Boolean).join('\n')
  return `<article data-link="${h(link.id)}" draggable="true" class="lib-web" title="${h(description)}">
    <button class="lib-open" aria-label="打开 ${h(title)}">
      ${badge(link)}<span class="lib-info"><strong>${h(title)}</strong>
      ${caption ? `<small>${h(caption)}</small>` : ''}</span>
      ${state.view === 'list' ? `<span class="lib-host">${h(host)}</span>` : ''}
    </button>
    <button class="lib-quick-copy" aria-label="复制 ${h(title)} 的网址" title="复制网址">${icon('copy', 14)}</button>
    <button class="lib-more" aria-label="管理收藏 ${h(title)}" title="更多操作">${icon('other', 17)}</button>
  </article>`
}

function emptyState(searching) {
  const message = searching ? '没有匹配的网页' : state.folder === 'all' ? '把喜欢的网页收藏起来' : '这里还没有收藏'
  const hint = searching ? '试试标题、网址或备注里的其他关键词。' : state.folder === 'all'
    ? '从浏览器拖入网址，或从「拾页」导入收藏。' : '把网址拖到这里，或复制后按 ⌘D。'
  return `<div class="lib-empty">${emptyArt(searching)}
    <strong>${message}</strong><p>${hint}</p>
    ${searching ? '<button class="lib-soft-btn" data-clear>清除搜索</button>' :
      `<button class="lib-soft-btn" data-new-link>${icon('plus',15)} 收藏网页</button>`}</div>`
}

function setupResults(page, {folders, links}) {
  const body = page.querySelector('[data-body]')
  const names = new Map(folders.map(f => [f.id, f.name]))
  const selected = links.filter(item => state.folder === 'all' || state.folder === (item.folderId || ''))
  const tiles = items => items.map(item => linkTile(item, names)).join('')
  if (state.view === 'grid' || state.folder !== 'all') {
    body.innerHTML = `<div class="lib-${state.view}">${tiles(selected)}</div>`
  } else {
    const groups = new Map([...folders.map(f => [f.id, []]), ['', []]])
    for (const item of selected) groups.get(item.folderId || '')?.push(item)
    body.innerHTML = '<div>' + [...groups].map(([id, items]) => !items.length ? '' :
      `<section class="lib-section" data-group="${h(id)}">
        <h3>${folderMark(id)}<span>${h(names.get(id) || '未分类')}</span><small></small></h3>
        <div class="lib-list">${tiles(items)}</div></section>`
    ).join('') + '</div>'
  }

  // Filter existing elements so typing never rebuilds the grid or reloads local icons.
  const index = new Map(selected.map(item => [item.id, {
    folder: item.folderId || '',
    text: normalize([item.title, item.url, item.note, names.get(item.folderId) || '未分类'].join(' '))
  }]))
  const rows = [...body.querySelectorAll('[data-link]')]
  const sections = body.querySelectorAll('.lib-section')
  function filter() {
    const terms = normalize(state.query).split(/\s+/).filter(Boolean)
    let total = 0
    const counts = new Map()
    for (const row of rows) {
      const {text, folder} = index.get(row.dataset.link)
      const hidden = !terms.every(term => text.includes(term))
      if (row.hidden !== hidden) row.hidden = hidden
      if (hidden) continue
      total++
      counts.set(folder, (counts.get(folder) || 0) + 1)
    }
    for (const section of sections) {
      const count = counts.get(section.dataset.group) || 0
      section.hidden = !count
      section.querySelector('h3 small').textContent = count
    }
    page.querySelector('[data-count]').textContent = terms.length ? `${total} 个结果` : `${total} 个网页`
    body.firstElementChild.hidden = !total
    body.querySelector('.lib-empty')?.remove()
    if (!total) body.insertAdjacentHTML('beforeend', emptyState(terms.length > 0))
  }
  filter()
  const input = page.querySelector('.lib-search input')
  function filterInput(event) {
    if (event.isComposing || state.query === input.value) return
    body.scrollTop = 0
    state.query = input.value
    filter()
  }
  input.addEventListener('input', filterInput)
  input.addEventListener('compositionend', filterInput)
}

function setupDragging(page, library, revision) {
  let drag = null
  function clearMarkers() {
    page.classList.remove('lib-drag-in')
    page.querySelectorAll('[data-drop]').forEach(node => delete node.dataset.drop)
  }
  function stop() {
    drag?.node.classList.remove('lib-dragging')
    drag = null
    clearMarkers()
  }
  function destination(event) {
    if (!drag) return null
    const target = event.target.closest('[data-link],[data-folder]')
    if (!target || target === drag.node) return null
    const folder = target.dataset.folder
    if (folder === 'all' || (drag.kind === 'folders' && !folder)) return null
    if (drag.kind === 'links' && folder !== undefined) {
      return (drag.item.folderId || '') === folder ? null : { target, marker: 'into', folder }
    }
    const box = target.getBoundingClientRect()
    const horizontal = state.view === 'grid' && drag.kind === 'links'
    const after = horizontal ? event.clientX > box.left + box.width / 2 : event.clientY > box.top + box.height / 2
    return { target, marker: after ? 'after' : 'before', after }
  }
  page.addEventListener('dragstart', event => {
    const node = event.target.closest('[draggable="true"]')
    if (!node || !event.dataTransfer) return
    const kind = node.dataset.link ? 'links' : 'folders'
    const item = byId(library[kind], node.dataset.link || node.dataset.folder)
    if (!item) return
    // The private drag payload never exposes stored URLs or notes to other applications.
    event.dataTransfer.setData('text/plain', 'Grain收藏')
    event.dataTransfer.effectAllowed = 'move'
    drag = { node, kind, item }
    requestAnimationFrame(() => { if (drag?.node === node) node.classList.add('lib-dragging') })
  })
  page.addEventListener('dragover', event => {
    if (!drag && event.dataTransfer?.types.some(t => ['text/uri-list','text/plain'].includes(t))) {
      event.preventDefault()
      const folder = event.target.closest('[data-folder]')
      clearMarkers()
      if (folder) folder.dataset.drop = 'into'
      else page.classList.add('lib-drag-in')
      event.dataTransfer.dropEffect='copy'
      return
    }
    const dest = destination(event)
    clearMarkers()
    if (!dest) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    dest.target.dataset.drop = dest.marker
  })
  page.addEventListener('dragleave', event => {
    if (!page.contains(event.relatedTarget)) clearMarkers()
  })
  page.addEventListener('dragend', stop)
  page.addEventListener('drop', event => {
    if (!drag && event.dataTransfer) {
      event.preventDefault()
      clearMarkers()
      const link = event.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line=>line&&!line.startsWith('#'))
      const folder = event.target.closest('[data-folder]')?.dataset.folder
      return captureURL(link || event.dataTransfer.getData('text/plain'),folder)
    }
    const dest = destination(event)
    if (!dest) return stop()
    event.preventDefault()
    const { item, kind } = drag
    stop()
    const items = library[kind]
    let result
    let message = '排列已保存'
    if (dest.marker === 'into') {
      result = update(items, { ...item, folderId: dest.folder })
      message = '已移至「' + folderName(dest.folder, library.folders) + '」'
    } else {
      const id = dest.target.dataset.link || dest.target.dataset.folder
      result = remove(items, item.id)
      const index = result.findIndex(other => other.id === id)
      if (index < 0) return
      const other = result[index]
      const regroup = kind === 'links' && state.view === 'list' && state.folder === 'all' &&
        item.folderId !== other.folderId
      if (regroup) message = '已移至「' + folderName(other.folderId, library.folders) + '」'
      result.splice(index + (dest.after ? 1 : 0), 0, regroup ? { ...item, folderId: other.folderId || '' } : item)
    }
    safe(async () => {
      await write(revision, { ...library, [kind]: result })
      toast(message)
    })
  })
}

// Restrict keyboard shortcuts to the visible library and never intercept text editing.
window.addEventListener('keydown', event => {
  const page = document.querySelector('.lib-page')
  if (!page || event.defaultPrevented || event.isComposing || !(event.target instanceof Element) ||
      document.querySelector('.modal, dialog[open]')) return
  const search = page.querySelector('.lib-search input')
  const editing = event.target.matches('input,select,textarea,[contenteditable]')
  if ((event.metaKey && event.key === 'f') || (!editing && event.key === '/')) {
    event.preventDefault()
    search.focus()
    search.select()
    return
  }
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const key = event.key
  if (event.target === search) {
    if (key === 'Escape') {
      event.preventDefault()
      if (!search.value) return search.blur()
      search.value = ''
      search.dispatchEvent(new Event('input'))
    }
    if (key === 'ArrowDown') {
      event.preventDefault()
      page.querySelector('.lib-web:not([hidden]) .lib-open')?.focus()
    }
    return
  }
  const web = event.target.closest('.lib-open')
  const folder = event.target.closest('.lib-choose')
  if (!web && !folder) return
  const group = page.querySelectorAll(web ? '.lib-web:not([hidden]) .lib-open' : '.lib-choose')
  const start = Array.prototype.indexOf.call(group, web || folder)
  const grid = web?.closest('.lib-grid')
  const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
  const offset = {ArrowUp:-cols, ArrowDown:cols, ArrowRight:1, ArrowLeft:-1}[key]
  if (!offset || (folder && (key === 'ArrowLeft' || key === 'ArrowRight'))) return
  event.preventDefault()
  const next = start + offset
  if (web && next < 0 && key === 'ArrowUp') search.focus()
  else group[Math.max(0, Math.min(group.length - 1, next))].focus()
})

export function renderLibrary(root, resetScroll = false) {
  const { revision, library } = db
  const oldScroll = resetScroll ? 0 : root.querySelector('.lib-results')?.scrollTop || 0
  const oldSearch = !resetScroll && root.querySelector('.lib-search input:focus')
  const caret = oldSearch && [oldSearch.selectionStart, oldSearch.selectionEnd, oldSearch.selectionDirection]
  if (state.folder !== 'all' && state.folder && !byId(library.folders, state.folder)) state.folder = 'all'
  const title = h(folderName(state.folder, library.folders))
  root.innerHTML = `<div class="lib-page">
    <header class="page-head"><h1>网页收藏</h1>
      <div class="actions"><button class="btn" data-import>${icon('download', 17)} 从拾页导入</button>
        <button class="btn primary" data-new-link>${icon('plus')} 收藏网页</button></div>
    </header>
    <div class="lib-layout card">
      ${foldersPane(library)}
      <section class="lib-board" aria-label="${title}">
        <div class="lib-toolbar">
          <div class="lib-heading"><h2 title="${title}">${title}</h2><small aria-live="polite" data-count></small></div>
          <label class="lib-search">${icon('search', 16)}
            <input type="search" value="${h(state.query)}" placeholder="搜索标题、网址、备注" aria-label="搜索网页收藏"
              aria-keyshortcuts="Meta+f /" title="搜索网页收藏 ⌘F"><kbd>⌘ F</kbd></label>
          <div class="seg">${[['grid','网格'], ['list','分组列表']].map(([id, label]) =>
            `<button data-view="${id}" class="${state.view === id ? 'active' : ''}" aria-pressed="${state.view === id}" aria-label="${label}" title="${label}">${icon(id, 17)}</button>`
          ).join('')}</div>
        </div>
        <div class="lib-results" data-body></div>
      </section>
    </div>
  </div>`
  const page = root.querySelector('.lib-page')
  const $ = selector => page.querySelector(selector)
  setupResults(page, library)
  $('.lib-results').scrollTop = oldScroll
  $('.lib-folders').scrollTop = state.folderScroll
  if (caret) {
    const input = $('.lib-search input')
    input.focus({preventScroll:true})
    input.setSelectionRange(...caret)
  }
  $('.lib-folders').onscroll = e => { state.folderScroll = e.target.scrollTop }
  function more(event) {
    const row = event.target.closest('[data-link],[data-folder]')
    if (!row) return
    if (row.dataset.link) {
      const item = byId(library.links, row.dataset.link)
      contextMenu(page, event, row, [
        ['external', '浏览器打开', () => openLink(item)],
        ['copy', '复制网址', () => copyLink(item)],
        ['pencil', '编辑网页', () => editLink(item)],
        ['trash', '删除收藏', () => deleteLink(item)]
      ])
    } else {
      const folder = byId(library.folders, row.dataset.folder)
      const entries = [['plus', '收藏网页', () => editLink(null, row.dataset.folder)]]
      if (folder) entries.push(['pencil', '重命名', () => editFolder(folder)], ['trash', '删除文件夹', () => deleteFolder(folder)])
      contextMenu(page, event, row, entries)
    }
  }
  page.oncontextmenu = more
  page.onkeydown = event => {
    if (event.key === 'F10' && event.shiftKey) more(event)
  }
  page.onclick = event => {
    const button = event.target.closest('button')
    if (!button || button.closest('dialog')) return
    if (button.matches('.lib-more')) return more(event)
    if (button.matches('[data-import]')) return safe(importLibrary)
    if (button.matches('[data-new-folder]')) return editFolder()
    if (button.matches('[data-new-link]')) return editLink()
    if (button.matches('.lib-open,.lib-quick-copy')) {
      const item = byId(library.links, button.closest('[data-link]').dataset.link)
      return safe(() => button.matches('.lib-open') ? openLink(item) : copyLink(item))
    }
    if (button.matches('[data-view]')) state.view = button.dataset.view
    else if (button.matches('.lib-choose')) {
      state.folder = button.closest('[data-folder]').dataset.folder
      state.query = ''
    } else if (button.matches('[data-clear]')) state.query = ''
    else return
    renderLibrary(root, true)
    if (event.detail === 0) {
      const selector = button.matches('[data-view]') ? '[data-view].active' :
        button.matches('.lib-choose') ? '.lib-folder.active .lib-choose' : '.lib-search input'
      root.querySelector(selector)?.focus({preventScroll:true})
    }
    root.scrollIntoView({ block: 'start' })
  }
  setupDragging(page, library, revision)
}
