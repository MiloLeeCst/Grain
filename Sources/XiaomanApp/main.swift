import AppKit
import WebKit
import XiaomanCore

// WKWebView covers the transparent title bar and would otherwise consume the drag.
final class GrainWindow: NSWindow {
    var assistantVisible = false

    override func sendEvent(_ event: NSEvent) {
        if event.type == .leftMouseDown, !styleMask.contains(.fullScreen), attachedSheet == nil {
            let point = event.locationInWindow
            let top = frame.height - point.y
            let inTitle = top >= 3 && top < 28 && point.x > 80 && point.x < frame.width - 6
            let inAssistant = assistantVisible && top >= 28 && top < 56 &&
                point.x > 80 && point.x < frame.width - 146
            if inTitle || inAssistant {
                if event.clickCount == 2 {performZoom(nil)}
                else {performDrag(with:event)}
                return
            }
        }
        super.sendEvent(event)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    var window: NSWindow!
    var web: WKWebView!
    var store: Store!
    let systemCalendars = SystemCalendars()
    let reminders = Reminders()
    let assistant = Assistant()
    private let background = CommandLine.arguments.contains("--schedule-only")
    private var currentRevision = -1
    private var lastDay = Calendar.current.startOfDay(for:Date())
    private var timer: Timer?
    private var ready = false
    private var pendingReminder: (id: String, start: TimeInterval)?

    func applicationDidFinishLaunching(_ notification: Notification) {
        do {
            store = try Store(directory: XiaomanPaths.directory)
            if background {
                schedule { _ in NSApp.terminate(nil) }
                return
            }
            appearance(try store.handle(["op":"appearance"]) as? String)
            reminders.onOpen = { [weak self] id, start in
                self?.pendingReminder = (id,start)
                self?.showPendingReminder()
            }
            setUpMenus()
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.userContentController.addUserScript(WKUserScript(source:
                "document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'",
                injectionTime:.atDocumentStart,forMainFrameOnly:true))
            config.setURLSchemeHandler(LocalFiles(), forURLScheme:"xiaoman")
            config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"xiaoman")
            let width = min(1240, (NSScreen.main?.visibleFrame.width ?? 1330)-60)
            let height = min(832, (NSScreen.main?.visibleFrame.height ?? 900)-48)
            let frame = NSRect(x:0,y:0,width:max(900,width),height:max(650,height))
            window = GrainWindow(contentRect:frame,styleMask:[.titled,.closable,.miniaturizable,.resizable,.fullSizeContentView],
                              backing:.buffered,defer:false)
            window.title = Bundle.main.object(forInfoDictionaryKey:"CFBundleDisplayName") as? String ?? "Grain"
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
            window.isReleasedWhenClosed = false
            window.minSize = NSSize(width:900,height:650)
            window.center()
            window.setFrameAutosaveName("XiaomanWindow")
            web = WKWebView(frame:frame,configuration:config)
            web.navigationDelegate = self
            web.setValue(false,forKey:"drawsBackground")
            web.underPageBackgroundColor = .clear
            web.allowsLinkPreview = false
            window.contentView = web
            web.load(URLRequest(url:URL(string:"xiaoman://app/index.html")!))
            #if DEBUG
            if ProcessInfo.processInfo.environment["XIAOMAN_UI_TEST"]=="1" {
                window.orderBack(nil)
            } else { presentWindow() }
            #else
            presentWindow()
            #endif
            for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
                NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(clearCredential),name:name,object:nil)
            }
            timer = Timer.scheduledTimer(withTimeInterval:1.5,repeats:true) { [weak self] _ in self?.poll() }
            timer?.tolerance = 0.35
            NotificationCenter.default.addObserver(self,selector:#selector(clockChanged),name:.NSSystemTimeZoneDidChange,object:nil)
            NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(clockChanged),name:NSWorkspace.didWakeNotification,object:nil)
        } catch {
            if !background { NSAlert(error:error).runModal() }
            NSApp.terminate(nil)
        }
    }

    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {
        if !flag { window?.makeKeyAndOrderFront(nil) }
        return true
    }

    func applicationDidBecomeActive(_ notification:Notification) {
        if web != nil {poll(reschedule:true)}
    }

    private func presentWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }

    private func showPendingReminder() {
        guard ready, let requested = pendingReminder else {return}
        pendingReminder = nil
        presentWindow()
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('showReminder',{detail:{id,start}}))",
                                arguments:["id":requested.id, "start":requested.start * 1000],
                                in:nil,in:.page,completionHandler:nil)
    }

    @objc private func clearCredential() { assistant.clearSessionKey() }

    @objc func clockChanged() {
        guard web != nil else { return }
        schedule()
        web.evaluateJavaScript("window.dispatchEvent(new Event('clockChange'))")
    }

    private func poll(reschedule: Bool = false) {
        let day = Calendar.current.startOfDay(for:Date())
        let crossedMidnight = day != lastDay
        if crossedMidnight { lastDay = day; clockChanged() }
        guard let row=try? store.handle(["op":"revision"]) as? Object, let revision=row["revision"] as? Int else {return}
        if !crossedMidnight && (reschedule || revision != currentRevision) { schedule() }
        if revision != currentRevision { web.evaluateJavaScript("window.dispatchEvent(new Event('dataChanged'))") }
    }

    private func schedule(asking:Bool=false, completion:@escaping (String)->Void = {_ in}) {
        guard let events=try? store.handle(["op":"reminderEvents"]) as? [Object] else {
            completion("error"); return
        }
        reminders.sync(events:events,requestPermission:asking,completion:completion)
    }

    func applicationDockMenu(_ sender:NSApplication) -> NSMenu? {
        let menu=NSMenu()
        for (title,key,symbol) in [("记一笔","n","plus.circle"),("添加日程","N","calendar.badge.plus"),
                                   ("收藏剪贴板网址…","d","bookmark"),("全局搜索…","k","magnifyingglass")] {
            let item=menu.addItem(withTitle:title,action:#selector(action(_:)),keyEquivalent:"")
            item.target=self
            item.representedObject=key
            item.image=NSImage(systemSymbolName:symbol,accessibilityDescription:nil)
        }
        return menu
    }

    private func setUpMenus() {
        let main = NSMenu()
        func menu(_ title:String,_ entries:[(String,String,String)]) {
            let m=NSMenu(title:title)
            for (text,sel,key) in entries {
                if text.isEmpty {m.addItem(.separator());continue}
                let item=m.addItem(withTitle:text,action:NSSelectorFromString(sel),keyEquivalent:key)
                if sel=="action:" {item.target=self}
                if key=="N" {item.keyEquivalentModifierMask=[.command,.shift]}
            }
            let parent=NSMenuItem()
            parent.submenu=m
            main.addItem(parent)
        }
        menu("Grain",[("关于 Grain","orderFrontStandardAboutPanel:",""),("设置…","action:",","),("","",""),
                   ("隐藏 Grain","hide:","h"),("退出 Grain","terminate:","q")])
        menu("文件",[("记一笔","action:","n"),("添加日程","action:","N"),("收藏剪贴板网址…","action:","d"),("","",""),("关闭窗口","performClose:","w")])
        menu("编辑",[("撤销","undo:","z"),("重做","redo:","Z"),("","",""),("剪切","cut:","x"),
                   ("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a"),("","",""),("全局搜索…","action:","k")])
        menu("窗口",[("最小化","performMiniaturize:","m"),("缩放","performZoom:",""),("显示 Grain","action:","0")])
        NSApp.mainMenu=main
    }

    @objc func action(_ item:NSMenuItem) {
        presentWindow()
        let key = item.representedObject as? String ?? item.keyEquivalent
        if key=="d" {
            // Access the pasteboard only after the user selects this command.
            let board = NSPasteboard.general
            let address = board.string(forType:.URL) ?? board.string(forType:.string) ?? ""
            web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('bookmarkURL',{detail:address}))",
                                    arguments:["address":String(address.prefix(8193))],in:nil,in:.page,completionHandler:nil)
            return
        }
        let kind = ["n":"transaction","N":"event",",":"settings","k":"search"][key] ?? "show"
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('shortcut',{detail:'\(kind)'}))")
    }

    private func appearance(_ theme:String?) {
        NSApp.appearance = theme=="dark" ? NSAppearance(named:.darkAqua) : theme=="light" ? NSAppearance(named:.aqua) : nil
    }

    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler reply:@escaping (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme=="xiaoman",
              let req=message.body as? Object, let op=req["op"] as? String else {reply(nil,"请求来源不正确。");return}
        do {
            switch op {
            case "windowLayout":
                (window as? GrainWindow)?.assistantVisible = req["assistant"] as? Bool == true
                reply(true,nil)
            case "assistant": try assistant.handle(req, web:web, reply:reply)
            case "ready":
                ready = true
                reply(true,nil)
                showPendingReminder()
            case "authorizeCalendar": systemCalendars.enable(reply)
            case "calendarSlice": systemCalendars.fetch(req,reply)
            case "disconnectCalendar": systemCalendars.disable();reply(true,nil)
            case "snapshot":
                let snap = try store.handle(req) as! Object
                currentRevision = snap["revision"] as? Int ?? -1
                appearance((snap["settings"] as? Object)?["theme"] as? String)
                reply(snap,nil)
            case "save","delete","theme","clear","library":
                let result = try store.handle(req)
                let event = req["entity"] as? String == "event"
                let ask = event && ((req["data"] as? Object)?["reminderMinutes"] as? Int ?? -1) >= 0
                if event || op=="clear" {
                    schedule(asking:ask) { [weak self] state in
                        if ask && state != "authorized" {
                            self?.web.evaluateJavaScript("window.dispatchEvent(new Event('notificationIssue'))")
                        }
                    }
                }
                reply(result,nil)
            case "export": reply(try Files.export(store,csv:req["format"] as? String=="csv"),nil)
            case "import":
                let done = try Files.restore(store)
                if done {schedule()}
                reply(done,nil)
            case "notifyStatus": reminders.status{reply($0,nil)}
            case "enableNotifications": schedule(asking:true){reply($0,nil)}
            case "notifySettings":
                if let url=URL(string:"x-apple.systempreferences:com.apple.Notifications-Settings.extension") {NSWorkspace.shared.open(url)}
                reply(true,nil)
            case "copy":
                guard let value=req["text"] as? String else {throw AppError("复制内容无效。")}
                NSPasteboard.general.clearContents()
                reply(NSPasteboard.general.setString(value,forType:.string),nil)
            case "openURL":
                guard let raw=req["url"] as? String,let url=URL(string:raw),url.host?.isEmpty==false,
                      ["https","http"].contains(url.scheme?.lowercased()),NSWorkspace.shared.open(url)
                else {throw AppError("无法在浏览器中打开这个网址。")}
                reply(true,nil)
            case "pickIcon":
                guard let url=Files.pick("选择网页图标",[.png,.jpeg,.heic,.webP]) else {reply("",nil);return}
                guard let image=NSImage(contentsOf:url) else {throw AppError("无法加载图片。")}
                reply(try Files.icon(image),nil)
            case "readPageShelf": reply(try Files.pageShelf(),nil)
            case "dataFolder": NSWorkspace.shared.open(XiaomanPaths.directory);reply(true,nil)
            case "agentPath":
                reply(Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/xiaoman-cli").path,nil)
            case "guide":
                if let url=Bundle.main.url(forResource:"README",withExtension:"md",subdirectory:"Agent") {
                    NSWorkspace.shared.activateFileViewerSelecting([url])
                }
                reply(true,nil)
            default: throw AppError("未知操作。")
            }
        } catch {reply(nil,error.localizedDescription)}
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.absoluteString=="xiaoman://app/index.html" ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { assistant.cancel(); ready=false; webView.reload() }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        #if DEBUG
        if ProcessInfo.processInfo.environment["XIAOMAN_UI_TEST"]=="1" {runWindowTests(self)}
        #endif
    }
}

let app=NSApplication.shared
app.setActivationPolicy(CommandLine.arguments.contains("--schedule-only") ? .accessory : .regular)
let delegate=AppDelegate()
app.delegate=delegate
app.run()
