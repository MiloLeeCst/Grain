import Foundation

private let accountKinds = ["asset", "savings", "credit", "prepaid", "loan", "receivable", "payable"]
private let cashKinds: Set<String> = ["asset", "savings", "prepaid"]

func validateFlow(_ flow: String, from source: String, to target: String) throws {
    switch flow {
    case "": break // Ordinary transfers, including those recorded before account kinds existed.
    case "borrow":
        guard ["loan","payable"].contains(source), cashKinds.contains(target) else {
            throw StoreError("借入需要从贷款或应付账户转入资金账户。")
        }
    case "repay":
        guard cashKinds.contains(source), ["credit","loan","payable"].contains(target) else {
            throw StoreError("还款需要从资金账户转入信用卡、贷款或应付账户。")
        }
    case "lend":
        guard cashKinds.contains(source), target == "receivable" else {
            throw StoreError("借出需要从资金账户转入应收账户。")
        }
    case "collect":
        guard source == "receivable", cashKinds.contains(target) else {
            throw StoreError("收回需要从应收账户转入资金账户。")
        }
    default: throw StoreError("资金流向无效。")
    }
}

extension Database {
    func accountKind(id: String) throws -> String? {
        try query("SELECT accountKind FROM accounts WHERE id=?", [id]).first?["accountKind"] as? String
    }

    func accountValues(_ data: Record, id: String, old: Record?) throws -> [Any] {
        let name = try data.text("name", "账户名称", limit: 40, trim: true)
        let opening = try data.integer("openingCents", "期初余额（分）", range: -maxCents...maxCents,
                                       fallback: 0)
        guard try query("SELECT 1 FROM accounts WHERE name=? AND id<>?", [name,id]).isEmpty else {
            throw StoreError("已经有同名账户，请换个名称。")
        }
        let icon = try data.text("icon", "账户图标", limit: 40, fallback: "")
        guard icon.utf8.allSatisfy({ (97...122).contains($0) || (65...90).contains($0)
            || (48...57).contains($0) || $0 == 45 }) else { throw StoreError("账户图标无效。") }
        let kind = try data.choice("accountKind", "账户类型", accountKinds, fallback: "asset")
        let limit = try data.integer("creditLimitCents", "信用额度（分）", range: 0...maxCents, fallback: 0)
        let billDay = try data.integer("billDay", "账单日", range: 0...31, fallback: 0)
        let repaymentDay = try data.integer("repaymentDay", "还款日", range: 0...31, fallback: 0)
        let dueDate = try data.text("dueDate", "到期日", limit: 10, fallback: "")
        guard dueDate.isEmpty || validWallTime(dueDate + "T00:00") else {
            throw StoreError("请用 YYYY-MM-DD 填写有效的到期日。")
        }
        let excluded = try data.boolean("excluded", "不计入总资产", fallback: false)

        if let old, old["accountKind"] as? String != kind {
            // Changing a kind must leave existing transfers valid, including
            // when this account is the destination. Otherwise a backup made
            // after this edit could no longer be restored.
            let linked = try query("""
                SELECT DISTINCT t.flow, t.accountId=? AS outgoing,
                       a.accountKind AS sourceKind, b.accountKind AS targetKind
                FROM transactions t JOIN accounts a ON a.id=t.accountId
                JOIN accounts b ON b.id=t.toAccountId
                WHERE t.flow<>'' AND (t.accountId=? OR t.toAccountId=?)
                """, [id,id,id])
            for row in linked {
                let outgoing = row["outgoing"] as? Int == 1
                let source = outgoing ? kind : (row["sourceKind"] as? String ?? "")
                let target = outgoing ? (row["targetKind"] as? String ?? "") : kind
                do {
                    try validateFlow(row["flow"] as? String ?? "", from: source, to: target)
                } catch {
                    throw StoreError("账户类型与已有借还记录冲突。\(error.localizedDescription)")
                }
            }
        }
        return [name, opening, icon, kind, limit, billDay, repaymentDay, dueDate, excluded]
    }

    func categoryValues(_ data: Record, id: String, old: Record?) throws -> [Any] {
        let name = try data.text("name", "分类名称", limit: 40, trim: true)
        let type = try data.choice("type", "收支类型", ["expense", "income"])
        let icon = try data.text("icon", "分类图标", limit: 40, fallback: "other")
        guard !icon.isEmpty, icon.utf8.allSatisfy({ (97...122).contains($0) ||
                (65...90).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95 }) else {
            throw StoreError("分类图标无效。")
        }
        if let old, old["type"] as? String != type { throw StoreError("不能改变已有分类的收支类型。") }

        let raw = try data.text("parentId", "一级分类", limit: 36, fallback: "")
        let parent: Any
        if raw.isEmpty {
            parent = NSNull()
        } else {
            let parentID = try data.identifier("parentId", label: "一级分类")
            guard parentID != id,
                  try !query("SELECT 1 FROM categories WHERE id=? AND type=? AND parentId IS NULL",
                             [parentID,type]).isEmpty else {
                throw StoreError("请选择相同收支类型下的一级分类，不能选择自己或二级分类。")
            }
            if old != nil, try !query("SELECT 1 FROM categories WHERE parentId=? LIMIT 1", [id]).isEmpty {
                throw StoreError("已有二级分类，请先移动这些分类。")
            }
            parent = parentID
        }
        guard try query("SELECT 1 FROM categories WHERE type=? AND parentId IS ? AND name=? AND id<>?",
                        [type,parent,name,id]).isEmpty else {
            throw StoreError("同一级别下已有同名分类，请换个名称。")
        }
        return [name, type, icon, parent]
    }
}
