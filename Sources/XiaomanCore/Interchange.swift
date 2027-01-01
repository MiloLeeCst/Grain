import Foundation

extension Database {
    func snapshot() throws -> Record {
        guard let settings = try query("SELECT theme, revision FROM settings WHERE id=1").first,
              let revision = settings["revision"] as? Int, let theme = settings["theme"] as? String
        else { throw StoreError("找不到本地设置。") }

        var output: Record = [
            "version": 2, "revision": revision, "settings": ["theme": theme],
            "library": try library()
        ]
        for entity in Entity.allCases {
            output[entity.table] = try records(entity)
        }
        return output
    }

    /// Caller wraps the whole import in a single transaction. Even if the last
    /// reminder is invalid, previous rows and the revision remain untouched.
    func restore(_ payload: Any?) throws {
        guard let data = payload as? Record,
              let version = try? data.integer("version", "备份版本", range: 1...2),
              let settings = data["settings"] as? Record else {
            throw StoreError("不是有效的 Grain 备份，或备份版本不兼容。")
        }
        let theme = try settings.theme()
        guard version == 1 || data["library"] != nil else {
            throw StoreError("备份缺少网页收藏，未覆盖现有数据。")
        }
        try resetRecords()
        if let collection = data["library"] { try replaceLibrary(collection) }
        for entity in Entity.allCases {
            guard let rows = data[entity.table] as? [Record] else { throw StoreError("备份缺少 \(entity.table) 列表。") }
            var required = Set(entity.columns + ["id"] + (entity == .event ? ["reminderMinutes"] : []))
            if version == 1 {
                switch entity {
                case .account:
                    required.subtract(["icon", "accountKind", "creditLimitCents", "billDay",
                                       "repaymentDay", "dueDate", "excluded"])
                case .category: required.remove("parentId")
                case .transaction: required.remove("flow")
                case .event: break
                }
            }
            let ordered: [Record]
            switch entity {
            case .category:
                // Backups may list children first. Keep both groups stable
                // so siblings retain their order after the round trip.
                func root(_ row: Record) -> Bool {
                    row["parentId"] == nil || row["parentId"] as? String == ""
                }
                ordered = rows.filter(root) + rows.filter { !root($0) }
            case .transaction:
                // Newer records sort first. Reverse insertion to preserve ties.
                ordered = Array(rows.reversed())
            default: ordered = rows
            }
            for row in ordered {
                guard required.isSubset(of: row.keys) else {
                    throw StoreError("备份中有记录缺少字段，未覆盖现有数据。")
                }
                try write(entity, data: row, importing: true)
            }
        }
        try query("UPDATE settings SET theme=? WHERE id=1", [theme])
    }

    func csv() throws -> String {
        let rows = try query("""
            SELECT t.date, t.type, t.flow, t.amountCents, t.note, t.id,
                   coalesce(p.name,c.name,'') AS topCategory,
                   CASE WHEN p.id IS NULL THEN '' ELSE c.name END AS subcategory,
                   a.name AS account, coalesce(b.name,'') AS destination
            FROM transactions t JOIN accounts a ON t.accountId=a.id
            LEFT JOIN accounts b ON t.toAccountId=b.id
            LEFT JOIN categories c ON t.categoryId=c.id
            LEFT JOIN categories p ON c.parentId=p.id
            ORDER BY t.date DESC, t.rowid DESC
            """)
        let types = ["expense":"支出", "income":"收入", "transfer":"转账"]
        let flows = ["":"普通转账", "borrow":"借入", "repay":"还款", "lend":"借出", "collect":"收回"]
        var csv = "\u{FEFF}日期时间,类型,金额（元）,一级分类,二级分类,流水类型,账户,转入账户,备注,账单编号\r\n"
        for row in rows {
            func field(_ key: String) -> String { row[key] as? String ?? "" }
            let amount = row["amountCents"] as? Int ?? 0
            let yuan = "\(amount / 100)." + String(format: "%02d", amount % 100)
            let values = [
                field("date").replacingOccurrences(of: "T", with: " "),
                types[field("type")] ?? "", yuan, field("topCategory"), field("subcategory"),
                field("type") == "transfer" ? flows[field("flow")] ?? "" : "", field("account"),
                field("destination"), field("note"), field("id")
            ]
            csv += values.map(csvField).joined(separator: ",") + "\r\n"
        }
        return csv
    }
}

private func csvField(_ value: String) -> String {
    // CSV quoting alone doesn't stop Excel from evaluating untrusted notes.
    let first = value.trimmingCharacters(in: .whitespacesAndNewlines).first
    let escaped = value.replacingOccurrences(of: "\"", with: "\"\"")
    let prefix = first.map { "=+-@".contains($0) } == true ? "'" : ""
    return "\"" + prefix + escaped + "\""
}
