import Foundation

/// Index one consistent Store snapshot. No separate SQL or reads across revisions.
struct Ledger {
    private let accounts: [Object]
    private let rows: [Object]
    private let accountNames: [String:String]
    let categoryOptions: [Object]
    private let categories: [String:Object]

    init(_ snapshot: Object) {
        accounts = snapshot.array("accounts")
        rows = snapshot.array("transactions")
        accountNames = Dictionary(uniqueKeysWithValues: accounts.map { ($0.string("id"), $0.string("name")) })
        let raw = snapshot.array("categories")
        let names = Dictionary(uniqueKeysWithValues: raw.map { ($0.string("id"), $0.string("name")) })
        categoryOptions = raw.map { category in
            let name = category.string("name"), parent = category.string("parentId")
            let path = (names[parent].map { $0 + "/" } ?? "") + name
            return ["id":category.string("id"),"type":category.string("type"),
                    "parentId":parent,"name":name,"path":path]
        }
        categories = Dictionary(uniqueKeysWithValues: categoryOptions.map { ($0.string("id"), $0) })
    }

    func categoryID(_ input: Object, type: String, parent: Bool = false) throws -> String {
        let field = parent ? "parent" : "category"
        let id = input.string(field + "Id").lowercased()
        let name = input.string(field)
        let matches = categoryOptions.filter { option in
            guard option.string("type") == type, !parent || option.string("parentId").isEmpty else { return false }
            if !id.isEmpty { return option.string("id") == id }
            // Never pick the first of two same-named children, even if a literal
            // category name containing "/" also matches a path.
            return option.string("name") == name || option.string("path") == name
        }
        guard let option = matches.first else {
            throw InputError(parent ? "请选择同一收支类型下已有的一级分类。" : "未找到对应收支分类，请用 options 查看 categoryOptions。")
        }
        guard matches.count == 1 else {
            throw InputError("分类名不唯一，请用 options 查看 categoryOptions，指定一级/二级路径或 categoryId。")
        }
        return option.string("id")
    }

    func namedTransaction(_ row: Object) -> Object {
        var result = row
        result["account"] = accountNames[row.string("accountId")]
        result["toAccount"] = accountNames[row.string("toAccountId")]
        result.removeValue(forKey: "accountId")
        result.removeValue(forKey: "toAccountId")
        if let category = categories[row.string("categoryId")] {
            result["category"] = category["name"]
            result["categoryPath"] = category["path"]
        } else {
            result.removeValue(forKey: "categoryId")
        }
        if row.string("type") == "transfer" {
            result["flowName"] = ["borrow":"借入","repay":"还款","lend":"借出","collect":"收回"][row.string("flow")] ?? "转账"
        }
        let cents = row["amountCents"] as? Int ?? 0
        result["amount"] = "\(cents / 100)." + String(format: "%02d", cents % 100)
        return result
    }

    func transactions(_ input: Object) throws -> LazyFilterSequence<[Object]> {
        let from = input.string("from"), to = input.string("to")
        if !from.isEmpty { _ = try Dates.parse(from, day: true) }
        if !to.isEmpty { _ = try Dates.parse(to, day: true) }
        if !to.isEmpty && !from.isEmpty && to < from { throw InputError("结束日不能早于起始日。") }
        return rows.lazy.filter { row in
            let day = String(row.string("date").prefix(10))
            return (from.isEmpty || day >= from) && (to.isEmpty || day <= to)
        }
    }

    /// Statistics count each matching transaction once. Parent totals include all
    /// child amounts plus transactions assigned directly to the parent.
    func stats(_ input: Object, accountID: String?) throws -> Object {
        var count = 0, income = 0, expense = 0, transfer = 0
        var amounts = [String:Int]()
        var flows = ["ordinary":0, "borrow":0, "repay":0, "lend":0, "collect":0]
        for row in try transactions(input) {
            if let accountID, row.string("accountId") != accountID && row.string("toAccountId") != accountID { continue }
            let amount = row["amountCents"] as? Int ?? 0
            count += 1
            if row.string("type") == "transfer" {
                let flow = row.string("flow")
                try add(amount, to: &transfer)
                try add(amount, to: &flows[flow.isEmpty ? "ordinary" : flow, default:0])
                continue
            }
            if row.string("type") == "expense" { try add(amount, to: &expense) }
            else { try add(amount, to: &income) }
            try add(amount, to: &amounts[row.string("categoryId"), default:0])
        }
        let children = Dictionary(grouping: categoryOptions, by: { $0.string("parentId") })
        var groups: [Object] = []
        for var group in children[""] ?? [] {
            let id = group.string("id")
            let direct = amounts[id] ?? 0
            var total = direct
            var items: [Object] = []
            for var item in children[id] ?? [] {
                guard let amount = amounts[item.string("id")] else { continue }
                try add(amount, to: &total)
                item["amountCents"] = amount
                items.append(item)
            }
            if total == 0 { continue }
            group["amountCents"] = total
            group["directCents"] = direct
            group["children"] = items
            groups.append(group)
        }
        var result: Object = ["count":count, "incomeCents":income, "expenseCents":expense, "netCents":income-expense,
                              "transferCents":transfer,"flowCents":flows,"categories":groups]
        for key in ["from","to","account"] { result[key] = input[key] }
        return result
    }

    /// Debt is a negative balance. The transfer destination always receives
    /// exactly what leaves the source, irrespective of the optional flow label.
    func balances(accountID: String?) throws -> Object {
        var balances = Dictionary(uniqueKeysWithValues: accounts.map { ($0.string("id"), $0["openingCents"] as? Int ?? 0) })
        for row in rows {
            let amount = row["amountCents"] as? Int ?? 0
            let type = row.string("type")
            try add(type == "income" ? amount : -amount, to: &balances[row.string("accountId"), default:0])
            if type == "transfer" { try add(amount, to: &balances[row.string("toAccountId"), default:0]) }
        }
        var items: [Object] = []
        var assets = 0, liabilities = 0, borrowed = 0, lent = 0
        for var account in accounts {
            let id = account.string("id")
            if let accountID, id != accountID { continue }
            let balance = balances[id] ?? 0
            account.removeValue(forKey: "id")
            account["balanceCents"] = balance
            items.append(account)
            if account["excluded"] as? Bool == true { continue }
            let kind = account.string("accountKind")
            if balance >= 0 {
                try add(balance, to: &assets)
                if kind == "receivable", !["deposit", "receivable"].contains(account.string("icon")) { try add(balance, to: &lent) }
            } else {
                try add(-balance, to: &liabilities)
                if kind == "loan" || kind == "payable" { try add(-balance, to: &borrowed) }
            }
        }
        return ["accounts":items, "assetsCents":assets, "liabilitiesCents":liabilities, "netAssetsCents":assets-liabilities,
                "borrowedCents":borrowed, "lentCents":lent]
    }

    private func add(_ amount: Int, to total: inout Int) throws {
        let (value, overflow) = total.addingReportingOverflow(amount)
        guard !overflow && value != Int.min else { throw InputError("账本合计超出可表示的范围。") }
        total = value
    }
}
