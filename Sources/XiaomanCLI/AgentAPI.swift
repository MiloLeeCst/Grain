import AppKit
import XiaomanCore

/// Deliberately narrower than the window's Store API: no raw SQL, editing,
/// deletion, whole-database export, restore, or internal settings.
struct AgentAPI {
    let store: Store

    init() throws {
        if let path = ProcessInfo.processInfo.environment["XIAOMAN_DATA_DIR"], !path.hasPrefix("/") {
            throw InputError("XIAOMAN_DATA_DIR 必须是绝对路径。")
        }
        store = try Store(directory: XiaomanPaths.directory)
    }

    private func call(_ request: Object) throws -> Object {
        guard let data = try store.handle(request) as? Object else { throw InputError("数据库返回值无效。") }
        return data
    }

    func run(_ input: Object) throws -> Object {
        let command = try Command.named(input.string("op"))
        try command.validate(input)
        let snapshot = try call(["op":"snapshot"])
        let accounts = snapshot.array("accounts")
        let categories = snapshot.array("categories")
        let ledger = Ledger(snapshot)
        let library = snapshot["library"] as? Object ?? [:]
        let op = command.name
        let entity: String
        let data: Object

        switch op {
        case "options":
            return [
                "now":Dates.now,
                "accounts":accounts.map { $0.string("name") },
                "accountOptions":accounts.map {
                    ["name":$0.string("name"),"accountKind":$0.string("accountKind"),"icon":$0.string("icon")]
                },
                "categoryOptions":ledger.categoryOptions,
                "expenseCategories":categories.filter { $0.string("type") == "expense" }.map { $0.string("name") },
                "incomeCategories":categories.filter { $0.string("type") == "income" }.map { $0.string("name") },
                "folders":library.array("folders").map { $0.string("name") }
            ]
        case "balances", "stats":
            let accountID = try input["account"].map { _ in try lookup(input.string("account"), in: accounts, label:"账户") }
            if op == "balances" { return try ledger.balances(accountID: accountID) }
            return try ledger.stats(input, accountID: accountID)
        case "list":
            return try list(input, snapshot: snapshot, library: library, ledger: ledger)
        case "bookmark":
            return try bookmark(input, library: library, revision: snapshot["revision"] as? Int ?? -1)
        case "account":
            entity = "account"
            let kind = input.string("accountKind", default:"asset")
            let defaultIcon = ["receivable":"lend", "payable":"borrow", "asset":""][kind] ?? kind
            // Omitted options must not change the request fingerprint of pre-upgrade retries.
            var account: Object = ["name":input.string("name"), "icon":input.string("icon",default:defaultIcon),
                                   "openingCents":try input["opening"] == nil ? 0 : input.cents("opening")]
            for key in ["accountKind","creditLimitCents","billDay","repaymentDay","dueDate","excluded"] {
                account[key] = input[key]
            }
            if input["creditLimit"] != nil { account["creditLimitCents"] = try input.cents("creditLimit") }
            data = account
        case "category":
            entity = "category"
            var category: Object = ["name":input.string("name"), "type":input.string("type"), "icon":input.string("icon",default:"other")]
            if input["parent"] != nil || !input.string("parentId").isEmpty {
                category["parentId"] = try ledger.categoryID(input, type: input.string("type"), parent: true)
            }
            data = category
        case "event":
            entity = "event"
            data = try Dates.event(input)
        case "expense", "income", "transfer":
            entity = "transaction"
            let transfer = op == "transfer"
            var details: Object = [
                "type":op, "amountCents":try input.cents("amount"), "note":input.string("note"),
                "accountId":try lookup(input.string(transfer ? "from" : "account"), in: accounts, label:"账户")
            ]
            if transfer {
                details["toAccountId"] = try lookup(input.string("to"), in: accounts, label:"转入账户")
                if !input.string("flow").isEmpty { details["flow"] = input["flow"] }
            } else {
                details["categoryId"] = try ledger.categoryID(input, type: op)
            }
            details["date"] = input["date"]
            data = details
        default: throw InputError("不支持这个操作。")
        }

        var request: Object = ["op":"save", "entity":entity, "data":data]
        request["requestId"] = input["requestId"]
        if entity == "transaction" && input["date"] == nil { request["useCurrentDate"] = true }
        var saved = try call(request)
        if entity == "transaction" {
            var result = ledger.namedTransaction(saved)
            let flow = saved.string("flow")
            // Re-read the resulting balance, including in the case of a retry.
            // A failure after a successful save must never look like a failed write.
            if flow == "repay" || flow == "collect" {
                let id = saved.string(flow == "repay" ? "toAccountId" : "accountId")
                if let current = try? call(["op":"snapshot"]),
                   let totals = try? Ledger(current).balances(accountID: id),
                   let balance = totals.array("accounts").first?["balanceCents"] as? Int {
                    if flow == "repay", balance > 0 {
                        result["warnings"] = ["还款已记录，该账户当前有正余额，请核对是否多还。"]
                    } else if flow == "collect", balance < 0 {
                        result["warnings"] = ["收回已记录，该应收账户当前为负余额，请核对是否多收。"]
                    }
                } else {
                    result["warnings"] = ["已保存，暂时无法复核余额，请用 balances 核对。"]
                }
            }
            return result
        }
        if entity == "event" {
            var warnings: [String] = []
            if let start = try? Dates.parse(saved.string("start")), let end = try? Dates.parse(saved.string("end")) {
                let overlaps = snapshot.array("events").contains { other in
                    other.string("id") != saved.string("id")
                        && !Dates.occurrences(other, from: start, to: end, limit: 1).isEmpty
                }
                if overlaps { warnings.append("首次日程与已有安排重叠，已按要求保存。") }
            }
            if (saved["reminderMinutes"] as? Int ?? -1) >= 0, let warning = scheduleNotification() {
                warnings.append(warning)
            }
            if !warnings.isEmpty { saved["warnings"] = warnings }
        }
        return saved
    }

    private func lookup(_ name: String, in records: [Object], label: String) throws -> String {
        guard let found = records.first(where: { $0.string("name") == name }) else {
            throw InputError("没有找到\(label)，请先用 options 查询可用名称。")
        }
        return found.string("id")
    }

    private func list(_ input: Object, snapshot: Object, library: Object, ledger: Ledger) throws -> Object {
        let limit = input["limit"] as? Int ?? 20
        guard (1...200).contains(limit) else { throw InputError("limit 必须介于 1 和 200 之间。") }
        let term = input.string("query")
        func matches(_ row: Object, _ keys: [String]) -> Bool {
            term.isEmpty || keys.contains { row.string($0).localizedCaseInsensitiveContains(term) }
        }

        var result: Object = [:]
        var items: [Object] = []
        switch input.string("entity") {
        case "transactions":
            for row in try ledger.transactions(input) {
                let named = ledger.namedTransaction(row)
                if matches(named, ["note","account","toAccount","categoryPath","amount","type","flow","flowName"]) { items.append(named) }
                if items.count > limit { break }
            }
        case "events":
            let (from,to) = try Dates.range(input)
            result["from"] = Dates.dayText(from)
            result["to"] = Dates.dayText(Dates.addDays(to, -1))
            for row in snapshot.array("events") where matches(row, ["title","note","location"]) {
                items += Dates.occurrences(row, from: from, to: to, limit: limit + 1)
                if items.count > limit + 1 {
                    items.sort { $0.string("start") < $1.string("start") }
                    items.removeLast(items.count - limit - 1)
                }
            }
            items.sort { $0.string("start") < $1.string("start") }
        case "bookmarks":
            guard input["from"] == nil && input["to"] == nil else { throw InputError("网页查询不支持日期参数。") }
            let folders = library.array("folders")
            for row in library.array("links") {
                let named = namedLink(row, folders: folders)
                if matches(named, ["title","folder","url","note"]) { items.append(named) }
                if items.count > limit { break }
            }
        default: throw InputError("entity 请选择 transactions、events 或 bookmarks。")
        }
        result["items"] = Array(items.prefix(limit))
        result["truncated"] = items.count > limit
        return result
    }

    private func namedLink(_ link: Object, folders: [Object]) -> Object {
        var output = link
        output["folder"] = folders.first { $0.string("id") == link.string("folderId") }?.string("name") ?? ""
        output.removeValue(forKey: "folderId")
        output.removeValue(forKey: "icon")
        return output
    }

    private func bookmark(_ input: Object, library: Object, revision: Int) throws -> Object {
        let name = input.string("folder").trimmingCharacters(in: .whitespacesAndNewlines)
        var folders = library.array("folders"), links = library.array("links")
        var destination = ""
        if !name.isEmpty {
            let matches = folders.filter { $0.string("name") == name }
            if matches.count > 1 { throw InputError("存在多个同名分组，请先在 Grain 里区分名称。") }
            if let match = matches.first { destination = match.string("id") }
            else {
                destination = UUID().uuidString.lowercased()
                folders.append(["id":destination,"name":name])
            }
        }
        let address = input.string("url")
        if let existing = links.first(where: { $0.string("url") == address && $0.string("folderId") == destination }) {
            guard existing.string("title") == input.string("title"), existing.string("note") == input.string("note")
            else { throw InputError("这个分组中已有相同网址，标题或备注不同，请在 Grain 里编辑。") }
            return namedLink(existing, folders: folders)
        }
        let link: Object = [
            "id":UUID().uuidString.lowercased(),"title":input.string("title"),"url":address,
            "note":input.string("note"),"folderId":destination,"icon":""
        ]
        links.insert(link, at: 0)
        _ = try call(["op":"library","data":["folders":folders,"links":links],"revision":revision])
        return namedLink(link, folders: folders)
    }
}

private func scheduleNotification() -> String? {
    #if DEBUG
    // A development command must not launch the user's release app.
    return nil
    #else
    guard ProcessInfo.processInfo.environment["XIAOMAN_DATA_DIR"] == nil,
          NSRunningApplication.runningApplications(withBundleIdentifier: "local.milo.Xiaoman").isEmpty
    else { return nil }
    let url = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications/Grain.app")
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = false
    configuration.hides = true
    configuration.arguments = ["--schedule-only"]
    var finished = false
    var launched = false
    NSWorkspace.shared.openApplication(at: url, configuration: configuration) { app, _ in
        DispatchQueue.main.async {
            launched = app != nil
            finished = true
        }
    }
    let deadline = Date().addingTimeInterval(5)
    while !finished && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    return launched ? nil : "日程已保存，请打开 Grain 并确认系统通知权限以启用提醒。"
    #endif
}
