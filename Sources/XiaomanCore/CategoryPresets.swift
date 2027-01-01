import Foundation

private typealias CategoryGroup = (name: String, icon: String, children: [String])

// This order is shared by a new database, a reset, and the one-time upgrade.
private let expenses: [CategoryGroup] = [
    ("餐饮", "utensils", ["日常正餐", "外卖", "水果"]),
    ("交通出行", "car", ["公交", "地铁", "打车"]),
    ("购物", "bag", ["日用百货", "服饰鞋帽"]),
    ("租房", "home", ["房租", "水电费"]),
    ("医疗", "heart", ["门诊"]),
    ("教育", "book", ["书籍资料"]),
    ("娱乐", "game", []),
    ("运动健身", "heart", []),
    ("汽车", "car", []),
]

private let income: [CategoryGroup] = [
    ("工资", "wallet", []),
    ("奖金", "gift", ["奖学金"]),
    ("投资", "chart", []),
    ("兼职", "briefcase", []),
    ("其他", "other", []),
]

// Old versions stored no preset flag. Only drop unreferenced, superseded
// expense presets whose original name and icon both remain unchanged.
private let retiredExpenses = [
    "交通":"car", "居住":"home", "学习":"book", "工作":"briefcase", "咖啡":"coffee",
    "日用":"cart", "旅行":"plane", "宠物":"pet", "服饰":"shirt", "其他":"other"
]

extension Database {
    func seedCategories(reusing old: [Record] = []) throws {
        var remaining = old
        func insert(_ name: String, _ icon: String, _ type: String, parent: String = "") throws -> String {
            let index = remaining.firstIndex {
                $0["type"] as? String == type && ($0["name"] as? String)?.lowercased() == name.lowercased()
            }
            let existing = index.map { remaining.remove(at: $0) }
            let id = existing?["id"] as? String ?? newID()
            // Preserve category spelling across retries.
            let storedName = existing?["name"] as? String ?? name
            let symbol = existing?["icon"] as? String ?? icon
            try query("INSERT INTO categories (id,name,type,icon,parentId) VALUES (?,?,?,?,nullif(?,''))",
                      [id, storedName, type, symbol, parent])
            return id
        }

        for (type, groups) in [("expense", expenses), ("income", income)] {
            for group in groups {
                let parent = try insert(group.name, group.icon, type)
                for child in group.children {
                    _ = try insert(child, group.icon, type, parent: parent)
                }
            }
        }
        for row in remaining {
            guard let id = row["id"] as? String, let type = row["type"] as? String,
                  let name = row["name"] as? String, let icon = row["icon"] as? String
            else { throw StoreError("原分类数据格式异常，未迁移账本。") }
            if type == "expense", row["inUse"] as? Int == 0, retiredExpenses[name] == icon { continue }
            try query("INSERT INTO categories (id,name,type,icon) VALUES (?,?,?,?)", [id, name, type, icon])
        }
    }
}
