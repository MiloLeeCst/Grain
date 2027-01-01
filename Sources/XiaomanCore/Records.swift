import Foundation

/// Only these names and fixed column lists ever enter SQL identifiers.
enum Entity: String, CaseIterable {
    // Restore parents before child rows.
    case account, category, transaction, event

    init(request: Record) throws {
        guard let name = request["entity"] as? String, let entity = Entity(rawValue: name)
        else { throw StoreError("请选择账户、分类、账单或日程。") }
        self = entity
    }

    var table: String {
        switch self {
        case .account: return "accounts"
        case .category: return "categories"
        case .transaction: return "transactions"
        case .event: return "events"
        }
    }

    var columns: [String] {
        switch self {
        case .account: return ["name", "openingCents", "icon", "accountKind", "creditLimitCents",
                               "billDay", "repaymentDay", "dueDate", "excluded"]
        case .category: return ["name", "type", "icon", "parentId"]
        case .transaction: return ["type", "amountCents", "categoryId", "accountId", "toAccountId", "date", "note", "flow"]
        case .event: return ["title", "start", "end", "location", "note", "color", "allDay", "repeat"]
        }
    }

    var orderBy: String {
        switch self {
        case .transaction: return "date DESC,transactions.rowid DESC"
        case .event: return "start,events.rowid"
        case .category:
            // Keep siblings in insertion order and each group together even
            // after adding children to an earlier group or restoring a backup.
            return """
            type, (SELECT p.rowid FROM categories p WHERE p.id=coalesce(categories.parentId,categories.id)),
            parentId IS NOT NULL, rowid
            """
        case .account: return "rowid"
        }
    }
}

extension Database {
    func records(_ entity: Entity, id: String? = nil) throws -> [Record] {
        var sql: String
        switch entity {
        case .event:
            sql = """
            SELECT events.*,coalesce(reminders.minutes,-1) AS reminderMinutes
            FROM events LEFT JOIN reminders ON events.id=reminders.eventId
            """
        case .transaction:
            sql = """
            SELECT id,type,amountCents,coalesce(categoryId,'') AS categoryId,
                   accountId,coalesce(toAccountId,'') AS toAccountId,date,note,flow
            FROM transactions
            """
        case .category:
            sql = "SELECT id,name,type,icon,coalesce(parentId,'') AS parentId FROM categories"
        case .account:
            sql = "SELECT * FROM accounts"
        }
        let parameters: [String]
        if let id {
            sql += " WHERE id=?"
            parameters = [id]
        } else {
            sql += " ORDER BY \(entity.orderBy)"
            parameters = []
        }
        var rows = try query(sql, parameters)
        if entity == .event || entity == .account {
            let key = entity == .event ? "allDay" : "excluded"
            for index in rows.indices {
                rows[index][key] = rows[index][key] as? Int == 1
            }
        }
        return rows
    }

    func record(_ entity: Entity, id: String) throws -> Record {
        guard let row = try records(entity, id: id).first else {
            throw StoreError("这条记录已不存在，请刷新后重试。")
        }
        return row
    }

    func delete(_ entity: Entity, id: String) throws {
        _ = try record(entity, id: id)
        switch entity {
        case .account:
            guard try query("SELECT 1 FROM transactions WHERE accountId=? OR toAccountId=? LIMIT 1",
                            [id, id]).isEmpty else {
                throw StoreError("这个账户还有关联账单，请先将账单改到其他账户。")
            }
        case .category:
            guard try query("SELECT 1 FROM categories WHERE parentId=? LIMIT 1", [id]).isEmpty else {
                throw StoreError("这个分类还有二级分类，请先移动或删除二级分类。")
            }
            guard try query("SELECT 1 FROM transactions WHERE categoryId=? LIMIT 1", [id]).isEmpty else {
                throw StoreError("这个分类还有关联账单，请先将账单改到其他分类。")
            }
        default: break
        }
        try query("DELETE FROM \(entity.table) WHERE id=?", [id])
    }

    @discardableResult
    func write(_ entity: Entity, data: Record, importing: Bool = false) throws -> String {
        let create = data["id"] == nil || (data["id"] as? String) == ""
        let id = (create && !importing) ? newID() : try data.identifier()
        let editing = !create && !importing
        let old = editing ? try record(entity, id: id) : nil
        let values: [Any]
        switch entity {
        case .account:
            let merged = (old ?? [:]).merging(data) { _, new in new }
            values = try accountValues(merged, id: id, old: old)
        case .category:
            let merged = (old ?? [:]).merging(data) { _, new in new }
            values = try categoryValues(merged, id: id, old: old)
        case .transaction:
            values = try transactionValues(data, old: old)
        case .event: values = try eventValues(data)
        }

        if editing {
            let assignments = entity.columns.map { "\($0)=?" }.joined(separator: ",")
            try query("UPDATE \(entity.table) SET \(assignments) WHERE id=?", values + [id])
        } else {
            let columns = entity.columns.joined(separator: ",")
            let params = Array(repeating: "?", count: values.count).joined(separator: ",")
            try query("INSERT INTO \(entity.table) (id,\(columns)) VALUES (?,\(params))", [id] + values)
        }
        if entity == .event {
            let minutes = try data.integer("reminderMinutes", "提醒分钟数", range: -1...1440, fallback: -1)
            try query("DELETE FROM reminders WHERE eventId=?", [id])
            if minutes >= 0 { try query("INSERT INTO reminders (eventId,minutes) VALUES (?,?)", [id,minutes]) }
        }
        return id
    }

    private func transactionValues(_ data: Record, old: Record?) throws -> [Any] {
        let type = try data.choice("type", "账单类型", ["expense", "income", "transfer"])
        let amount = try data.integer("amountCents", "金额（分）", range: 1...maxCents)
        let source = try data.identifier("accountId", label: "资金账户")
        let date = try data.dateTime("date", "账单时间")
        let note = try data.text("note", "备注", limit: 5000, fallback: "")
        let defaultFlow = type == "transfer" ? old?["flow"] as? String ?? "" : ""
        let flow = try data.choice("flow", "资金流向", ["","borrow","repay","lend","collect"],
                                   fallback: defaultFlow)
        guard let sourceKind = try accountKind(id: source) else {
            throw StoreError("资金账户不存在，请重新选择。")
        }
        if type == "transfer" {
            let target = try data.identifier("toAccountId", label: "转入账户")
            guard target != source else { throw StoreError("转出和转入账户不能相同。") }
            guard let targetKind = try accountKind(id: target) else {
                throw StoreError("转入账户不存在，请重新选择。")
            }
            guard data["categoryId"] == nil || data["categoryId"] as? String == "" else {
                throw StoreError("转账不能指定收支分类。")
            }
            try validateFlow(flow, from: sourceKind, to: targetKind)
            return [type, amount, NSNull(), source, target, date, note, flow]
        }
        guard flow.isEmpty else { throw StoreError("借入、还款、借出和收回只能登记为转账。") }
        guard data["toAccountId"] == nil || data["toAccountId"] as? String == "" else {
            throw StoreError("仅转账可以指定转入账户。")
        }
        let category = try data.identifier("categoryId", label: "收支分类")
        guard try !query("SELECT 1 FROM categories WHERE id=? AND type=?", [category,type]).isEmpty else {
            throw StoreError("分类不存在或与收支类型不匹配，请重新选择。")
        }
        return [type, amount, category, source, NSNull(), date, note, flow]
    }

    private func eventValues(_ data: Record) throws -> [Any] {
        let title = try data.text("title", "日程标题", limit: 200, trim: true)
        let start = try data.dateTime("start", "开始时间")
        let end = try data.dateTime("end", "结束时间")
        guard end > start else { throw StoreError("结束时间需要晚于开始时间。") }
        let allDay = try data.boolean("allDay", "全天选项", fallback: false)
        if allDay && !(start.hasSuffix("T00:00") && end.hasSuffix("T00:00")) {
            throw StoreError("全天日程请从当天零点开始，并在结束日次日零点结束。")
        }
        let location = try data.text("location", "地点", limit: 300, fallback: "")
        let note = try data.text("note", "备注", limit: 5000, fallback: "")
        let color = try data.choice("color", "日程颜色", ["green","blue","orange","purple","pink"],
                                    fallback: "green")
        let recurrence = try data.choice("repeat", "重复频率", ["none","daily","weekly","monthly","yearly"],
                                         fallback: "none")
        return [title, start, end, location, note, color, allDay, recurrence]
    }
}
