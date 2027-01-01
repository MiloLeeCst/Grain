// All badges are local. Never interpolate user-provided names into image paths.
const banks = [
  ["icbc", "工商银行", "中国工商银行", "工行"],
  ["abchina", "农业银行", "农行", "中国农业银行"],
  ["boc", "中国银行", "中行"],
  ["ccb", "建设银行", "建行", "中国建设银行"],
  ["bankcomm", "交通银行", "交行"],
  ["psbc", "邮储银行", "邮政银行", "中国邮政储蓄银行", "邮政储蓄"],
  ["cmbchina", "招商银行", "招行"],
  ["citicbank", "中信银行", "中信"],
  ["pingan", "平安银行", "平安"],
  ["spdb", "浦发银行", "浦发", "浦东发展"],
  ["cebbank", "光大银行", "光大"],
  ["cib", "兴业银行", "兴业"],
  ["cmbc", "民生银行", "民生"],
  ["cgbchina", "广发银行", "广发"],
  ["hxb", "华夏银行", "华夏"],
  ["czbank", "浙商银行", "浙商"],
  ["bankofbeijing", "北京银行"],
  ["bosc", "上海银行"],
  ["jsbchina", "江苏银行"],
  ["hzbank", "杭州银行"],
  ["nbcb", "宁波银行"],
  ["njcb", "南京银行"],
  ["gzcb", "广州银行"],
  ["bocd", "成都银行"],
  ["qdccb", "青岛银行"],
  ["xmbankonline", "厦门银行"],
  ["hsbc", "汇丰银行", "汇丰"],
  ["sc", "渣打银行", "渣打"],
  ["citibank", "花旗银行", "花旗"],
  ["bankofamerica", "美国银行", "美银"],
  ["dbs", "星展银行", "星展"]
]

// Bank logos remain the original local SVGs. Product artwork below is inline.
export const accountKinds = {
  asset: '资金账户', savings: '理财账户', credit: '信用账户', prepaid: '充值账户',
  loan: '贷款账户', receivable: '应收账户（借出）', payable: '应付账户（借入）'
}
export const accountGroups = {
  common: '常用', asset: '资金', banks: '银行', savings: '理财', credit: '信用',
  prepaid: '充值', lending: '借贷往来'
}
const products = [
  ['wallet','钱包','asset','现金钱包','零钱包'],
  ['cash','现金','asset','纸币'],
  ['wechat','微信','asset','微信零钱','微信钱包','微信支付','weixin','wx'],
  ['alipay','支付宝','asset','支付宝余额','zfb'],
  ['jdwallet','京东钱包','asset','京东金融','京东余额','jd'],
  ['unionpay','云闪付','asset','银联'],
  ['bank','银行卡','asset','借记卡','储蓄卡'],
  ['yuebao','余额宝','savings','支付宝余额宝','yeb'],
  ['yulibao','余利宝','savings','支付宝余利宝','ylb'],
  ['xiaohebao','小荷包','savings','支付宝小荷包','支付宝小钱包'],
  ['lingqiantong','零钱通','savings','微信零钱通','lqt'],
  ['licaitong','腾讯理财通','savings','理财通','微信理财通','微信腾讯活期理财','活期理财'],
  ['savings','其他理财','savings','理财账户','投资','基金','股票'],
  ['credit','信用卡','credit','贷记卡','信用账户'],
  ['huabei','花呗','credit','蚂蚁花呗','支付宝花呗'],
  ['baitiao','京东白条','credit','白条','jdbt'],
  ['meituanyuefu','美团月付','credit','美团支付','美团'],
  ['douyinyuefu','抖音月付','credit','抖音支付','抖音'],
  ['mealcard','饭卡','prepaid','食堂','餐卡','校园卡'],
  ['transit','交通卡','prepaid','公交卡','地铁卡','一卡通'],
  ['prepaid','储值卡','prepaid','充值卡','预付卡','购物卡','会员卡'],
  ['borrow','个人借入','payable','借入','向别人借','应付借款'],
  ['lend','个人借出','receivable','借出','借给别人','应收借款'],
  ['deposit','押金','receivable','房租押金','保证金'],
  ['receivable','其他应收','receivable','待收款','应收款','垫付'],
  ['payable','其他应付','payable','待付款','应付款'],
  ['jiebei','借呗','loan','蚂蚁借呗','支付宝借呗'],
  ['jintiao','京东金条','loan','金条'],
  ['weilidai','微粒贷','loan','微信微粒贷'],
  ['wangshangdai','网商贷','loan','网商银行贷款'],
  ['loan','其他贷款','loan','房贷','车贷','网贷','贷款账户']
]
export const bankOptions = [
  ...products.map(([id,name,accountKind,...aliases]) => ({
    id,name,aliases,accountKind,group: ['loan','receivable','payable'].includes(accountKind) ? 'lending' : accountKind
  })),
  ...banks.map(([id,name,...aliases]) => ({id,name,aliases,accountKind:'asset',group:'banks'}))
]
const lookup = new Map(bankOptions.map(b => [b.id,b]))
const defaults = { asset:'bank', savings:'savings', credit:'credit', prepaid:'prepaid',
  loan:'loan', receivable:'receivable', payable:'payable' }
// Match the specific product before the platform, e.g. “支付宝余额宝” or “微信零钱通”.
// Explicit icons on existing records always win. Bank names beat generic “信用卡”.
const keywords = bankOptions.flatMap(({id,name,aliases,group}) =>
  [name,...aliases].map(term => ({term,id,bank:group==='banks'}))
).sort((a,b) => Number(b.bank)-Number(a.bank) || b.term.length-a.term.length)
const badge = (bg,body) => '<rect width="32" height="32" rx="9" fill="'+bg+'"/>'+body
const stroke = (path,color='#fff',w=2) =>
  '<path fill="none" stroke="'+color+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+w+'" d="'+path+'"/>'
const coin = '<circle cx="16" cy="16" r="10" fill="white"/>'+stroke('m12 11 4 5 4-5m-8 5h8m-8 3h8m-4-3v6','#3986db',1.7)
const hand = stroke('M5 19h4l3-2h6a2 2 0 0 1 0 4h-5m7-1 4-3c2-1 4 1 2 3l-8 5H5')
const slip = '<path fill="#fff" d="M8 5h16v22l-4-2-4 2-4-2-4 2Z"/>'
const glyphs = {
  cash: '<rect width="32" height="32" rx="9" fill="#EDAD43"/><rect x="4" y="8" width="24" height="16" rx="3" fill="#FFF6D8"/><circle cx="16" cy="16" r="6" fill="#EAA333"/><path d="m13 12.5 3 3 3-3m-5.2 3.3h4.4M14 18h4m-2-2v4" stroke="white" stroke-linecap="round" stroke-width="1.4" fill="none"/>',
  wechat:'<rect width="32" height="32" rx="8" fill="#08c663"/><path fill="white" d="M7.1 19.1C.4 14.6 4.3 6 12.8 6c4.8 0 8.4 2.9 8.9 6.5-5.8-1.1-11.2 3.3-9.6 8.4a10 10 0 0 1-2.5-.6l-3.5 1.8z"/><path fill="white" d="M25.6 23.7c6.4-4.7.9-11.3-5.2-10.4-4.6.3-7.8 3.4-7.4 6.6.5 4 5.8 6.5 10.2 5l3.1 1.4z"/><g fill="#08bd61"><circle cx="9.4" cy="11.5" r="1.15"/><circle cx="16.2" cy="11.5" r="1.15"/><circle cx="18.2" cy="17.7" r=".92"/><circle cx="23.5" cy="17.7" r=".92"/></g>',
  alipay:'<rect width="32" height="32" rx="8" fill="#0879fe"/><path fill="#fff" fill-rule="evenodd" d="M14.5 4h4v4H26v1.7h-7.5v3h6.2q-.9 4.1-3.3 7.3l10.6 3v3.1q-6.2-1.4-12-4.2C10 33-1 24 5 18.5c3.4-3.1 8.1-1.9 13.2.2l2.1-4.3H7v-1.7h7.5v-3h-9V8h9zM17 20.5Q8.3 16 6 20q-1.2 3.8 3.5 4.2 4 .4 7.5-3.7Z"/>',
  bank:'<rect width="32" height="32" rx="8" fill="#538ad5"/><rect x="4" y="8" width="24" height="17" rx="3" fill="#fff"/><path fill="#6d9adc" d="M4 12h24v3H4zm3 7h7v2H7z"/>',
  wallet: badge('#eda427','<path fill="#ffe395" d="M5 10l17-6v10H5z"/><rect x="5" y="9" width="22" height="16" rx="3" fill="white"/><path fill="#e89b1d" d="M27 14v6h-6a3 3 0 0 1 0-6z"/><circle cx="21" cy="17" r="1.2" fill="white"/>'),
  jdwallet: badge('#e94139','<rect x="4" y="7" width="24" height="18" rx="5" fill="#fff8eb"/>'+stroke('M13 12v6a2.5 2.5 0 0 1-5 0m9-6v9h2a4.5 4.5 0 0 0 0-9z','#d8382c',2.3)),
  unionpay: badge('#cf3545','<path d="M15 0h10L16 32H6Z" fill="#176bac"/><path d="M25 0q7 1 7 9v14q0 9-9 9h-7z" fill="#279c91"/>'+stroke('M8 10v7a4 4 0 0 0 8 0v-7m4 11V10h2a3.25 3.25 0 0 1 0 6.5h-2')),
  yuebao: badge('#fff0df','<circle cx="16" cy="9" r="5" fill="#ff9a13"/><path fill="#f04821" d="M5 22q-2-12 6-9c3 2 4 8 10 6 4-2 1-5 2-9 9 6 5 17-7 17Q8 27 5 22"/><circle fill="#fff" cx="8" cy="17" r="1.25"/>'),
  yulibao: badge('#196dfe','<path fill="#44ceff" d="M9 0h14q9 0 9 9v14q0 7-9 9L8 9Z"/><path d="M10 3c-1 8 3 10 9 10s9 7 3 16c-1-7-2-10-9-10S5 10 10 3Z" fill="white"/>'),
  xiaohebao: badge('#fff1dc','<path fill="#f69226" d="m16 3 2 4 4 2-4 2-2 4-2-4-4-2 4-2z"/><circle cx="16" cy="20" r="3.3" fill="#ef5b2c"/>'+stroke('M8 13a10 10 0 1 0 16 0','#f5a432',4)+stroke('M10 25q6 5 12 0','#f25733',4)),
  lingqiantong: badge('#ffbb23','<path d="m5 13 6-6h10l6 6-11 13z" fill="white"/>'+stroke('M4 13h24M14 7l-3 6 5 13 5-13-3-6','#f0a20e',1.5)),
  licaitong: badge('#3174d4','<path fill="#a8e8ff" d="M3 18q2 8 12 8c7 0 12-6 13-11q4 12-12 14-10 0-13-11Z"/><path fill="white" fill-rule="evenodd" d="M16 3c-4 7-10 8-9 15 2 10 16 10 18 0 1-7-5-8-9-15ZM12 17l4 4 4-4-4-4Z"/>'),
  savings: badge('#18997c',stroke('M6 24h20M8 20v-4m7 4v-7m7 7V9M6 11l7-5 4 3 8-5m-5 0h5v5')),
  credit: badge('#6755bb','<rect x="4" y="7" width="24" height="18" rx="3" fill="white"/><rect x="7" y="11" width="7" height="5" rx="1.3" fill="#f1b244"/><circle cx="20" cy="19" r="3.1" fill="#8274d7"/><circle cx="23" cy="19" r="3.1" fill="#f2a464"/>'+stroke('M8 20h5','#7165ba',1.5)),
  huabei: badge('#e7f8ff',stroke('M9 8C2 14 6 26 16 26c9 0 10-10 4-12L13 11','#0bb1e5',4)+stroke('M21 6q9 4 5 14','#4b9af1',3)+'<circle cx="16" cy="6.5" r="2.5" fill="#3aa2ed"/>'),
  baitiao: badge('#e93035',slip+stroke('M12 11h8m-8 4h8m-8 4h4','#da3038')),
  meituanyuefu: badge('#ffcf35','<path fill="#3c3131" d="M20 5a11 11 0 1 0 7 14c-9 4-16-4-11-12Z"/>'+stroke('M20 10h6l-5 5h6','#413628',1.8)),
  douyinyuefu: badge('#191822',stroke('M17 9v12a4.5 4.5 0 1 1-4.5-4.5M17 9q2 6 8 6','#f33862',4)+stroke('M15 6v12a4.5 4.5 0 1 1-4.5-4.5M15 6q2 6 8 6','#49e7eb',4)+stroke('M16 7v12a4.5 4.5 0 1 1-4.5-4.5M16 7q2 6 8 6','#fff',3)),
  mealcard: badge('#eca226','<path d="M5 16h22q-1 9-11 9T5 16" fill="white"/>'+stroke('M11 26h10M6 13h20M11 10q-3-3 0-5m5 5q-3-3 0-5m5 5q-3-3 0-5','#fff',1.8)),
  transit: badge('#497fbe','<rect x="7" y="5" width="18" height="19" rx="5" fill="white"/><rect x="9.5" y="9" width="13" height="7" rx="2" fill="#497fbe"/>'+stroke('M12 23l-3 4m11-4 3 4')+stroke('M11 20h1m8 0h1','#497fbe',2.4)),
  prepaid: badge('#a06ab8','<rect x="4" y="7" width="24" height="18" rx="3" fill="white"/>'+stroke('M4 12h24M17 18.5h6M20 16v5','#a06ab8')),
  borrow: badge('#df9228',hand+stroke('M15 5v8m-4-4 4 4 4-4')),
  lend: badge('#df5d67',hand+stroke('M15 13V5m-4 4 4-4 4 4')),
  deposit: badge('#d7a435','<rect x="6" y="13" width="20" height="14" rx="4" fill="#fff"/>'+stroke('M10 14v-3a6 6 0 0 1 12 0v3')+stroke('M16 18v4','#cc8521',3)),
  receivable: badge('#329b81',slip+stroke('M21 15h-9m4-4-4 4 4 4','#238972',2.2)),
  payable: badge('#c77354',slip+stroke('M11 15h9m-4-4 4 4-4 4','#c77354',2.2)),
  jiebei: badge('#168ce7',coin),
  jintiao: badge('#cb433b','<path fill="#ffcc54" d="M4 21l4-8h16l4 8v3H4Z"/><path fill="#fff1ae" d="M8 13l5-6h12l-1 6zm0 0h16l4 8H11Z"/>'+stroke('M4 21h24','#f0ac28',1.6)),
  weilidai: badge('#31a981','<circle cx="10" cy="12" r="5" fill="#ffe9a5"/><circle cx="22" cy="12" r="5" fill="white"/><circle cx="16" cy="22" r="5" fill="#abf0c7"/>'),
  wangshangdai: badge('#167cac',stroke('M5 21V10l5 6 6-7 6 7 5-6v11M10 24h12','#fff',2.4)),
  loan: badge('#96745d',stroke('M5 13 16 5l11 8M8 13v12h9M16 10h.1')+'<circle fill="white" cx="22" cy="21" r="6.5"/>'+stroke('m20 18 2 2 2-2m-4.5 3h5m-2.5 0v3','#96745d',1.4))
}
export function bankID(account) {
  const name = typeof account === 'string' ? account : account?.name || ''
  if (lookup.has(account?.icon)) return account.icon
  if (lookup.has(name)) return name
  return keywords.find(({term}) => name.includes(term))?.id ||
    (Object.hasOwn(defaults,account?.accountKind) ? defaults[account.accountKind] : 'bank')
}

export function bankPalette(account) {
  const id = bankID(account)
  if (['cash','wallet','pingan','bocd','nbcb','lingqiantong','meituanyuefu','mealcard','borrow','deposit','loan'].includes(id)) return 'sand'
  if (['wechat','psbc','abchina','cmbc','sc','savings','weilidai','receivable'].includes(id)) return 'mint'
  if (['alipay','ccb','bosc','cib','hzbank','citibank','huabei','jiebei','transit','wangshangdai','licaitong','yulibao'].includes(id)) return 'sky'
  if (['icbc','boc','cmbchina','citicbank','cgbchina','hxb','czbank','bankofbeijing',
      'njcb','gzcb','qdccb','hsbc','bankofamerica','dbs','yuebao','xiaohebao','jdwallet',
      'baitiao','jintiao','lend','payable'].includes(id)) return 'coral'
  if (['cebbank','credit','prepaid'].includes(id)) return 'lilac'
  return 'indigo'
}

export function accountIcon(account,size=28) {
  const id=bankID(account)
  if (!Number.isFinite(size) || size<=0) size=28
  const attrs='width="'+size+'" height="'+size+'" aria-hidden="true" style="display:block;flex:none"'
  return Object.hasOwn(glyphs,id) ? '<svg '+attrs+' viewBox="0 0 32 32">'+glyphs[id]+'</svg>' :
    '<img '+attrs+' src="./banks/'+id+'.svg" alt="">'
}
