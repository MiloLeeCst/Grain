#if DEBUG
import WebKit
import XiaomanCore

/// Integration tests operate on a disposable database in their own signed
/// debug app. No test switch, test code or JS execution channel ships in release.
@MainActor
func runWindowTests(_ app:AppDelegate) {
    let directory = XiaomanPaths.directory
    guard directory.lastPathComponent.hasPrefix("xiaoman-ui-"),
          Bundle.main.bundleIdentifier=="local.milo.GrainDebug" else { exit(3) }
    Task { @MainActor in
        func pause(_ ms:UInt64=280) async throws {try await Task.sleep(nanoseconds:ms*1_000_000)}
        func js(_ script:String) async throws {
            _ = try await app.web.evaluateJavaScript(script)
        }
        @MainActor func capture(_ name:String) async throws {
            try await pause()
            try await js("document.querySelector('#toasts')?.replaceChildren()")
            let config = WKSnapshotConfiguration()
            let img=try await app.web.takeSnapshot(configuration:config)
            let bmp=NSBitmapImageRep(data:img.tiffRepresentation!)!
            try bmp.representation(using:.png,properties:[:])!.write(to:directory.appendingPathComponent(name+".png"))
        }
        func agent(_ args:[String]) throws {
            let command=Process()
            command.executableURL=Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/xiaoman-cli")
            command.arguments=args
            command.standardOutput=FileHandle.nullDevice
            try command.run()
            command.waitUntilExit()
            if command.terminationStatus != 0 {throw AppError("Agent 命令失败")}
        }
        do {
            app.window.setContentSize(NSSize(width:1240,height:832))
            try await pause(650)
            try await js("""
            // Hidden test windows have throttled animation clocks. Capture settled layouts.
            const freeze=document.createElement('style');
            freeze.textContent='*,*::before,*::after { animation:none !important;transition:none !important }';
            document.head.appendChild(freeze);
            window.sel=s=>{const el=document.querySelector(s);if(!el)throw Error('Missing '+s);return el};
            window.must=(v,why)=>{if(!v)throw Error(why)};
            window.escapeKey=(options={})=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
              key:'Escape',code:'Escape',bubbles:true,cancelable:true,...options
            }));
            window.click=s=>sel(s).click();
            window.fill=(s,v)=>{sel(s).value=v;sel(s).dispatchEvent(new Event('change'))};
            window.expect=t=>{if(!document.body.innerText.includes(t))throw Error('Missing text '+t)};
            window.save=()=>click('.modal .btn.primary');
            window.go=t=>click('[data-page='+t+']');
            window.closeSheet=()=>click('.modal-head button');
            window.searchFor=t=>{
              window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true}));
              const s=sel('#global-search');s.value=t;s.dispatchEvent(new Event('input'));
            };
            window.chooseFirst=()=>sel('#global-search').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
            true
            """)
            try await js("sel('.ai-empty textarea');must(sel('[data-page=helper]').offsetTop<sel('[data-page=home]').offsetTop,'helper order');go('settings');click('[data-theme-id=light]')")
            try await pause()
            try await js("go('home')")
            try await capture("home")
            try await js("click('.side-theme')")
            try await capture("night")
            try await js("click('.side-theme')")
            try await pause()
            try await js("click('[data-new=transaction]'); fill('#lg-amount','26.8+1.7');fill('#lg-note','午餐');sel('#lg-source').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));click('.lg-pick-list button:nth-child(2)');")
            try await capture("expense")
            try await js("save()")
            try await pause()
            try await js("expect('28.50');click('[data-transaction]');fill('#lg-amount','32.50');save()")
            try await pause()
            try await js("expect('32.50');click('[data-new=event]');fill('[name=title]','阅读计划');fill('#cal-repeat','weekly')")
            try await capture("meeting")
            try await js("save()")
            try await pause()
            try await js("expect('阅读计划');go('ledger');click('[data-segment=manage]');click('[data-account=\"\"]');click('[data-bank=icbc]')")
            try await capture("banks")
            try await js("save()")
            try await pause()
            try await js("expect('工商银行');go('calendar')")
            try await capture("calendar")
            try await js("click('[data-mode=week]')")
            try await capture("week")
            try await js("click('[data-mode=day]');window.dispatchEvent(new CustomEvent('bookmarkURL',{detail:'https://example.com'}));fill('#lib-title','示例网页');save()")
            try await pause()
            try await js("expect('示例网页');go('home')")
            try agent(["income","8000","--category","工资","--account","银行卡"])
            try agent(["expense","12","--category","餐饮/水果","--account","支付宝","--note","拿铁"])
            try agent(["transfer","100","--from","银行卡","--to","微信"])
            try agent(["bookmark","https://github.com","--title","GitHub","--folder","开发"])
            try await pause(2200)
            try await js("expect('8,000.00');expect('44.50')")
            try await capture("written")
            try await js("""
            click('#privacy-eye');
            if(sel('#main').innerText.includes('8,000.00')||sel('#main').innerText.includes('44.50'))throw Error('Amounts not concealed');
            click('#privacy-eye');
            searchFor('拿铁');expect('拿铁');chooseFirst();
            if(sel('#lg-note').value!=='拿铁')throw Error('Incorrect bill');
            closeSheet();
            searchFor('阅读计划');chooseFirst();
            if(sel('[name=title]').value!=='阅读计划')throw Error('Incorrect event');
            closeSheet();searchFor('GitHub');chooseFirst();
            if(sel('#lib-title').value!=='GitHub')throw Error('Incorrect link');
            closeSheet();click('.side-search')
            """)
            try await capture("search")
            try await js("""
            const searchClosed=()=>must(!document.querySelector('.spot')&&!sel('#viewport').inert,'Search still open or page inert')
            sel('#global-search').blur()
            must(!sel('.spot').contains(document.activeElement),'Search should have lost focus')
            escapeKey();searchClosed()
            sel('.side-search').focus()
            searchFor('拿铁')
            escapeKey({isComposing:true})
            must(sel('#global-search').value==='拿铁','IME Escape should not dismiss search')
            escapeKey();searchClosed()
            must(document.activeElement===sel('.side-search'),'Search should return focus to opener')
            click('.side-search');click('.spot-close kbd');searchClosed()
            click('.side-search');click('.spot-bottom');sel('#global-search')
            click('.scrim');searchClosed()
            """)
            print("PASS: search Escape with and without focus, IME, close button, backdrop and focus return")
            try await js("go('library');expect('GitHub')")
            try await capture("library")
            try await js("go('ledger');click('[data-segment=list]')")
            try await capture("ledger")
            try await js("click('[data-segment=stats]')")
            try await capture("stats")
            try await js("go('settings');click('[data-act=agent]');expect('本地命令示例');closeSheet();go('helper');sel('.ai-empty textarea');true")
            try await capture("helper")
            try await js("""
            window.checkPalLayout=()=>{
              const pal=sel('.grain-pal').getBoundingClientRect(), box=sel('.ai-composer').getBoundingClientRect()
              must(pal.width>100&&pal.top>28&&pal.bottom<=box.top,'mascot overlaps editor or title bar')
              must(Math.abs(pal.left+pal.width/2-box.left-box.width/2)<1,'misaligned mascot')
            }
            checkPalLayout()
            const editor=sel('.ai-empty textarea')
            editor.value='保留这行草稿'
            editor.dispatchEvent(new Event('input'))
            editor.focus()
            editor.setSelectionRange(2,4)
            freeze.sheet.disabled=true
            try {
              click('.grain-pal')
              must(sel('.grain-pal').classList.contains('pal-hello'),'no greeting')
              must(document.activeElement===editor && editor.value==='保留这行草稿' && editor.selectionStart===2 && editor.selectionEnd===4,'draft changed')
              if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
                for(const [selector,t] of [['.pal-arm',220],['.pal-wheat',2400],['.pal-breathe',2200],['.pal-eyes',1890]]){
                  const node=sel(selector),anim=node.getAnimations()[0]
                  must(anim,'missing animation '+selector)
                  anim.pause()
                  anim.currentTime=0
                  const first=getComputedStyle(node).transform
                  anim.currentTime=t
                  must(first!==getComputedStyle(node).transform,'static animation '+selector)
                }
                for(const a of sel('.grain-pal').getAnimations({subtree:true})){
                  a.pause()
                  a.currentTime=a.animationName==='pal-arm'?220:400
                }
              }
            } finally {
              editor.value=''
              editor.dispatchEvent(new Event('input'))
            }
            true
            """)
            try await capture("mascot-hello")
            try await js("freeze.sheet.disabled=false;sel('.grain-pal').classList.remove('pal-hello');true")
            print("PASS: assistant mascot centering, SVG animation and editor selection")
            app.window.setContentSize(NSSize(width:900,height:650))
            try await capture("assistant-small")
            try await js("checkPalLayout()")
            try await js("click('[data-examples]');click('[data-sample]:nth-child(2)');must(sel('.ai-composer textarea').value.includes('读书'),'missing sample')")
            try await js("click('.side-theme')")
            try await capture("assistant-dark")
            try await js("click('.side-theme')")
            try await pause()
            app.window.setContentSize(NSSize(width:1240,height:832))
            try await js("go('settings');click('[data-act=ai]')")
            try await capture("assistant-settings")
            try await js("fill('#ai-secret','fixture-only-value'); click('[data-test]')")
            try await pause()
            try await js("expect('连接成功');click('[data-store]')")
            try await pause()
            try await js("""
            go('helper')
            window.ask=text=>{const el=sel('.ai-composer textarea');el.value=text;el.dispatchEvent(new Event('input'));click('[data-send]')}
            ask('午饭 28.5 元，微信付的')
            """)
            try await pause()
            try await js("must(!sel('.grain-pal').offsetWidth,'mascot in chat');expect('待确认');expect('28.50');click('[data-do=edit]');must(sel('#lg-amount').value==='28.50','wrong amount'); save()")
            try await pause()
            try await js("expect('已保存'); ask('查询本月支出')")
            try await capture("assistant-card")
            try await js("""
            const logBox=sel('.ai-log'), thread=sel('.ai-thread'), composer=sel('.ai-composer')
            const spacer=document.createElement('div')
            spacer.style.height='100vh'
            thread.prepend(spacer)
            logBox.scrollTop=logBox.scrollHeight
            must(logBox.scrollTop>0 && Math.abs(logBox.getBoundingClientRect().right-innerWidth)<1,'scrollbar not at right edge')
            must(Math.abs(thread.getBoundingClientRect().left-composer.getBoundingClientRect().left)<10,'message alignment')
            must(logBox.getBoundingClientRect().bottom<=composer.getBoundingClientRect().top,'composer covers log')
            spacer.remove()
            """)
            try await js("expect('本机查询');click('[data-do=dismiss]');click('.modal-footer .danger')")
            try await pause()
            try await js("expect('此记录已移除');ask('安排日程')")
            try await pause()
            try await js("click('[data-do=edit]');must(sel('#cal-reminder').value==='30','lost reminder');closeSheet();click('[data-do=dismiss]');ask('收藏网页')")
            try await pause()
            try await js("click('[data-do=edit]');must(sel('#lib-title').value==='测试收藏','missing bookmark');closeSheet();click('[data-new-chat]');click('.modal-footer .primary')")
            try await pause()
            try await js("checkPalLayout();ask('未识别账户')")
            try await pause()
            try await js("click('[data-do=edit]');must(!sel('#lg-source').value,'silent account fallback');closeSheet();go('settings');click('[data-act=ai]')")
            try await pause()
            try await js("click('[data-remove]');click('.modal-footer .danger')")
            try await pause()
            try await js("expect('配置 API Key')")
            print("PASS: isolated assistant settings, drafts, commit, local query and undo")
            try await js("go('settings');click('[data-theme-id=dark]')")
            try await capture("settings")
            let backup=directory.appendingPathComponent("backup.json")
            let csv=directory.appendingPathComponent("ledger.csv")
            try Files.writeExport(app.store,csv:false,to:backup)
            try Files.writeExport(app.store,csv:true,to:csv)
            guard try String(contentsOf:csv).contains("午餐") else {throw AppError("CSV 缺少账单")}
            let shelf=try Files.readShelf(directory.appendingPathComponent("Library.sqlite3"))
            guard let entries=shelf["links"] as? [Object],entries.count==2,entries[0]["title"] as? String=="参考资料",
                  (shelf["folders"] as? [Object])?.count==1 else {throw AppError("拾页读取或排序失败")}
            try await js("go('home')")
            try await capture("written-dark")
            app.window.setContentSize(NSSize(width:900,height:650))
            try await capture("compact")
            // Grain account/category/zoom regression checks. This database will be
            // cleared and the earlier four-entry fixture restored immediately afterwards.
            try await js("""
            go('settings');click('[data-theme-id=light]')
            """)
            try await pause()
            app.window.setContentSize(NSSize(width:1240,height:832))
            try await js("""
            window.press=(s,t)=>{const n=[...document.querySelectorAll(s)].find(b=>b.textContent.trim()===t);must(n,'Missing '+s+' '+t);n.click()}
            window.pay=(s,t)=>{const a=sel(s),o=[...a.options].find(n=>n.textContent===t);must(o,'Missing account '+t);fill(s,o.value)}
            window.act=(account,action)=>{const row=[...document.querySelectorAll('.lg-asset')].find(r=>r.querySelector('b').textContent===account);must(row,'Missing row '+account);row.querySelector('[data-move='+action+']').click()}
            window.addAcct=(key,name)=>{click('.lg-asset-book [data-account]');click('[data-bank='+key+']');if(name)fill('#lg-account-name',name)}
            window.noForm=()=>must(!document.querySelector('.modal'),document.querySelector('.form-error')?.textContent||'Modal still open')
            window.overview=(selector)=>sel(selector).textContent.replaceAll(',','')
            go('calendar');click('[data-mode=week]')
            window.fitHours=(expected,first=24-expected)=>{
              const grid=sel('.cal-times').getBoundingClientRect(), view=sel('.cal-timeview').getBoundingClientRect(), start=sel('.cal-sticky').getBoundingClientRect().bottom
              const step=grid.height/24
              must(Math.abs(grid.top+first*step-start-8)<2.5 && Math.abs(view.bottom-(grid.top+(first+expected)*step)-9)<3,'Zoom layout '+JSON.stringify({expected,first,start,step,top:grid.top,bottom:view.bottom}))
              must(sel('.cal-timeview').scrollWidth<=sel('.cal-timeview').clientWidth+1,'Columns clipped')
            }
            fitHours(17);click('[data-zoom="24"]');fitHours(24);click('[data-zoom="17"]');fitHours(17)
            go('ledger');click('[data-segment=manage]');click('[data-manage=expense]')
            must(document.querySelectorAll('[data-tree]').length===9 && document.querySelectorAll('.lg-children button').length===12,'expense count')
            click('[data-expand]');expect('水果');expect('书籍资料');expect('外卖')
            """)
            try await capture("category-tree")
            try await js("""
            click('[data-manage=income]')
            must(document.querySelectorAll('[data-tree]').length===5 && document.querySelectorAll('.lg-children button').length===1,'income count')
            click('[data-expand]');expect('工资');expect('奖学金')
            click('.lg-tree .lg-section-head [data-category]');fill('#lg-category-name','模拟收入');save()
            """)
            try await pause()
            try await js("noForm();sel('.lg-tree details:last-of-type [data-parent]').click();fill('#lg-category-name','测试下级');save()")
            try await pause()
            try await js("noForm();press('.lg-children button','测试下级');fill('#lg-category-name','调整下级');save()")
            try await pause()
            try await js("""
            noForm();press('.lg-children button','调整下级');click('[data-delete]')
            must(document.querySelectorAll('.modal').length===2,'Expected delete confirmation over editor')
            document.activeElement.blur();escapeKey();escapeKey({repeat:true})
            click('.scrim')
            must(document.querySelectorAll('.modal').length===1 && !sel('.scrim').inert,'Escape dismissed underlying editor')
            """)
            try await js("click('[data-delete]');click('.scrim:last-child .danger')")
            try await pause()
            try await js("noForm();click('.lg-tree details:last-of-type [data-category]:not([data-parent])');click('[data-delete]');click('.scrim:last-child .danger')")
            try await pause()
            try await js("noForm();click('[data-manage=accounts]');addAcct('baitiao');fill('#lg-credit-limit','2000');fill('#lg-bill-day','12');fill('#lg-repayment-day','25')")
            try await capture("credit-account")
            try await js("save()")
            try await pause()
            try await js("noForm();addAcct('yuebao');save()")
            try await pause()
            try await js("noForm();addAcct('borrow','模拟借入');save()")
            try await pause()
            try await js("noForm();addAcct('lend','模拟借出');save()")
            try await pause()
            try await js("""
            noForm();act('模拟借入','borrow');pay('#lg-target','微信');fill('#lg-amount','1000');sel('#lg-amount').dispatchEvent(new Event('input'))
            """)
            try await capture("borrow")
            try await js("save()")
            try await pause()
            try await js("noForm();act('模拟借入','repay');pay('#lg-source','微信');fill('#lg-amount','200');save()")
            try await pause()
            try await js("noForm();act('模拟借出','lend');pay('#lg-source','微信');fill('#lg-amount','300');save()")
            try await pause()
            try await js("noForm();act('模拟借出','collect');pay('#lg-target','微信');fill('#lg-amount','50');save()")
            try await pause()
            try await js("noForm();act('京东白条','expense');press('[data-choice]','教育');press('[data-sub]','书籍资料');fill('#lg-amount','80')")
            try await capture("subcategories")
            try await js("save()")
            try await pause()
            try await js("noForm();act('京东白条','repay');pay('#lg-source','微信');fill('#lg-amount','30');save()")
            try await pause()
            try await js("noForm();act('余额宝','in');pay('#lg-source','微信');fill('#lg-amount','200');save()")
            try await pause()
            try await js("noForm();act('余额宝','yield');must(sel('[data-chosen-label]').textContent.includes('投资'),'yield classification');fill('#lg-amount','1.80');save()")
            try await pause()
            try await js("""
            noForm()
            for(const n of ['7877.30','8739.30','862.00','800.00','250.00'])must(overview('.lg-worth').includes(n),'Wrong totals '+n)
            expect('1,950.00');expect('201.80')
            """)
            try await capture("accounts")
            try await js("go('home');expect('总资产');expect('8,739.30')")
            try await capture("balance-home")
            try await js("click('#privacy-eye');must(!sel('#main').innerText.includes('8,739.30'),'assets hidden');click('#privacy-eye');click('[data-assets]');expect('个人借入')")
            try await capture("assets-home-link")
            try await js("""
            click('[data-segment=list]');expect('教育 / 书籍资料');expect('8,739.30')
            expect('124.50');expect('8,001.80')
            fill('[data-filter=type]','borrow');must(document.querySelectorAll('[data-transaction]').length===1,'borrow filter');expect('8,739.30')
            click('[data-transaction]');must(sel('.lg-types .active').dataset.segment==='borrow','edit borrow')
            const ends=()=>[sel('#lg-source').value,sel('#lg-target').value].join('/')
            const origEnds=ends()
            click('.lg-types [data-segment=transfer]');must(ends()===origEnds,'transfer kept both accounts')
            click('.lg-types [data-segment=borrow]');must(ends()===origEnds,'borrow kept both accounts')
            click('.lg-types [data-segment=repay]');must(ends()===origEnds.split('/').reverse().join('/'),'repayment reverses the pair')
            click('.lg-types [data-segment=borrow]')
            const fundsSide=sel('#lg-target').value
            click('.lg-types [data-segment=income]')
            must(sel('#lg-source').value===fundsSide,'switch keeps funds account')
            closeSheet()
            click('[data-segment=stats]');expect('教育');expect('转账与借还')
            const row=[...document.querySelectorAll('[data-rank]')].find(r=>r.textContent.includes('教育'))
            row.click();must(row.getAttribute('aria-expanded')==='true','rank breakdown')
            must(row.nextElementSibling.textContent.includes('书籍资料'),'missing nested monthly amount')
            row.nextElementSibling.querySelector('.lg-link').click()
            must(document.querySelectorAll('[data-transaction]').length===1,'parent includes its children')
            """)
            print("PASS: two-level categories, credit, principal flows, savings, zoom and totals")

            // Verify product search, signed opening and excluded balances in the UI.
            try await js("""
            click('[data-segment=manage]');click('[data-manage=accounts]')
            click('.lg-asset-book [data-account]')
            const findAccount=(q,id)=>{
              const field=sel('#lg-bank-search');field.value=q;field.dispatchEvent(new Event('input'))
              must(!sel('[data-bank='+id+']').hidden,'alias missing '+q)
            }
            findAccount('京东白条','baitiao');findAccount('支付宝余额宝','yuebao')
            findAccount('微信理财通','licaitong');findAccount('借呗','jiebei')
            findAccount('支付宝花呗','huabei');click('[data-bank=huabei]')
            must(sel('#lg-account-kind').value==='credit','Huabei should be a credit account')
            must(sel('#lg-opening-type').value==='debt','default debt direction')
            fill('#lg-opening','25.50');fill('#lg-credit-limit','3000')
            fill('#lg-bill-day','31');fill('#lg-repayment-day','10');save()
            """)
            try await pause()
            try await js("""
            noForm();expect('2,974.50')
            must(overview('.lg-worth').includes('887.50'),'signed opening debt')
            addAcct('mealcard','测试饭卡');fill('#lg-opening','125');sel('#lg-excluded').checked=true;save()
            """)
            try await pause()
            try await js("""
            noForm();expect('测试饭卡');expect('不计入')
            must(overview('.lg-worth').includes('8739.30'),'exclude prepaid balance')
            click('[data-segment=list]');click('.lg-month-step button')
            must(overview('.lg-net-strip').includes('8739.30')&&overview('.lg-net-strip').includes('887.50'),'month changed assets')
            go('home');searchFor('总资产');chooseFirst();expect('资产概览')
            """)
            print("PASS: product aliases, Huabei opening debt, excluded prepaid account, previous month and global asset search")

            // Exercise a busy month and the same events at both time scales.
            // The isolated database guard above must remain in effect.
            let day = DateFormatter()
            day.locale = Locale(identifier: "en_US_POSIX")
            day.calendar = Calendar(identifier: .gregorian)
            day.dateFormat = "yyyy-MM-dd"
            let now = Date()
            let demo = [
                ("07:06","07:25","热身","green"), ("07:25","08:15","晨跑 🏃","green"),
                ("08:30","09:00","背单词 📚","orange"),
                ("09:10","10:50","读论文 📄","blue"), ("11:10","11:50","整理笔记","purple"),
                ("12:00","13:10","午餐 🍱","orange"), ("13:30","15:20","编程 💻","blue"),
                ("15:30","16:30","讨论会","purple"), ("17:00","18:00","复习","blue"),
                ("18:25","19:20","晚饭","orange"), ("19:45","20:45","散步","green"),
                ("21:30","22:30","绘画 🎨","pink"), ("23:58","23:59","晚安","purple")
            ]
            for offset in -31...31 {
                let date = day.string(from: Calendar.current.date(byAdding: .day,value: offset,to: now)!)
                for (i, entry) in demo.enumerated() where offset == 0 || (abs(offset) % 5 != 0 && (i + abs(offset) * 2) % 3 == 0) {
                    let fields: Object = ["title":entry.2, "color":entry.3, "start":date+"T"+entry.0, "end":date+"T"+entry.1]
                    _ = try app.store.handle(["op":"save", "entity":"event", "data":fields])
                }
            }
            try await js("window.dispatchEvent(new Event('dataChanged'))")
            try await pause(550)
            try await js("go('calendar');click('[data-mode=month]')")
            try await capture("month-full")
            try await js("""
            window.todayCell=()=>sel('.cal-cell.today')
            const dense=todayCell()
            must(dense.querySelectorAll('.cal-lines time').length>0,'no visible event times')
            const more=dense.querySelector('.cal-count')
            must(!more.hidden,'missing overflow affordance')
            more.click()
            must(document.querySelectorAll('.cal-overflow .cal-entry').length>=12,'incomplete day')
            expect('晚安')
            closeSheet()
            click('[data-mode=week]');click('[data-zoom="17"]');fitHours(17)
            """)
            try await capture("week-full")
            try await js("""
            // Include both a short slot next to another event and the last minute of the day.
            window.checkLabels=()=>{
              const cards=[...document.querySelectorAll('.cal-column .cal-block')]
              const last=cards.find(b=>b.getAttribute('aria-label').includes('晚安'))
              must(last && !last.querySelector('b').getClientRects().length,'Short title visible outside midnight slot')
              must(cards.some(b=>b.querySelector('b').getClientRects().length),'Full-size titles missing')
              for(const card of cards){
                const box=card.getBoundingClientRect()
                const day=card.parentElement.getBoundingClientRect()
                must(box.top>=day.top-.5 && box.bottom<=day.bottom+.5,'Marker escaped timeline')
                for(const line of card.children){
                  if(!line.getClientRects().length)continue
                  const text=line.getBoundingClientRect()
                  must(text.top>=box.top-.5 && text.bottom<=box.bottom+.5 &&
                    text.left>=box.left-.5 && text.right<=box.right+.5,
                    'Calendar label escaped its event '+line.tagName+' '+[box.height,text.height,text.top-box.top])
                }
              }
            }
            checkLabels()
            const weekDay=()=>Date.parse(sel('.cal-week .cal-column').dataset.time)
            const startOfWeek=weekDay(), sevenDays=7*86400000
            const wheel=(deltaX,deltaY,shiftKey=false)=>sel('.cal-column').dispatchEvent(
              new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX,deltaY,shiftKey}))
            must(wheel(10,80)&&weekDay()===startOfWeek,'Vertical scrolling intercepted')
            click('[data-zoom=in]');fitHours(15,8)
            sel('.cal-timeview').scrollTop=sel('.cal-times').offsetHeight/6
            sel('.cal-timeview').dispatchEvent(new Event('scroll'))
            must(!wheel(120,1),'Week swipe did not consume horizontal scroll')
            wheel(120,1);wheel(80,0)
            must(weekDay()===startOfWeek+sevenDays,'Swipe must advance exactly one week')
            fitHours(15,4)
            wheel(-120,0)
            must(weekDay()===startOfWeek,'Reverse swipe did not return')
            fitHours(15,4)
            wheel(0,120,true)
            must(weekDay()===startOfWeek+sevenDays,'Shift-wheel paging')
            click('[data-act=prev]');fitHours(15,4)
            click('[data-zoom="17"]');checkLabels()
            """)
            app.window.setContentSize(NSSize(width:900,height:650))
            try await capture("week-small")
            try await js("""
            fitHours(17);checkLabels();click('[data-zoom="24"]');fitHours(24);checkLabels()
            must(document.querySelectorAll('.cal-column').length===7,'week day count')
            """)
            try await capture("week-24")
            try await js("click('[data-mode=day]');click('[data-zoom=\"24\"]');fitHours(24);checkLabels();must(wheel(120,0),'Day hijacked week swipe')")
            try await capture("day-24")
            try await js("click('[data-zoom=\"17\"]');fitHours(17);click('[data-zoom=in]');fitHours(15,8)")
            app.window.setContentSize(NSSize(width:1240,height:832))
            print("PASS: busy month, horizontal week paging, preserved scroll, confined labels and 17/24/15-hour scales")

            try await js("go('settings');click('[data-act=clear]');click('.modal-footer .danger')")
            try await pause()
            try await js("expect('最后确认');click('.modal-footer .danger')")
            try await pause()
            let snap=try app.store.handle(["op":"snapshot"]) as! Object
            guard (snap["transactions"] as? [Object])?.isEmpty==true && (snap["events"] as? [Object])?.isEmpty==true else {
                throw AppError("清空没有完成")
            }
            _ = try app.store.handle(["op":"restore","data":try JSONSerialization.jsonObject(with:Data(contentsOf:backup))])
            let restored = try Store(directory:directory).handle(["op":"snapshot"]) as! Object
            guard (restored["transactions"] as? [Object])?.count==4, (restored["events"] as? [Object])?.count==1,
                  ((restored["library"] as? Object)?["links"] as? [Object])?.count==2 else {throw AppError("备份未能还原")}
            print("PASS: WKWebView SQLite CRUD, CLI refresh, themes, calendar, bookmarks, two-step clear")
            exit(0)
        } catch {
            try? await capture("failed")
            print("UI FAIL",error,(error as NSError).userInfo)
            print((try? await app.web.evaluateJavaScript("document.body.innerText.slice(-620)")) ?? "WebKit unavailable")
            exit(1)
        }
    }
}
#endif
