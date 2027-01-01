import Foundation
import CoreFoundation

typealias Object = [String: Any]

struct InputError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

let usage = """
Grain · 本地 Agent 接口
  xiaoman options                                查看账户、分类、分组和当前时间
  xiaoman expense 28.50 --category 餐饮 --account 微信 --note 午饭
  xiaoman income 5000 --category 工资 --account 银行卡
  xiaoman transfer 50 --from 微信 --to 支付宝
  xiaoman account 助学贷款 --account-kind loan --opening -3000 --due-date 2028-08-15
  xiaoman transfer 300 --flow repay --from 微信 --to 助学贷款
  xiaoman balances                               余额、资产、负债与借还情况
  xiaoman stats --from 2027-01-01 --to 2027-01-31
  xiaoman event 读书 --start 2027-01-02T19:00 --repeat weekly --reminder 15
  xiaoman event 春游 --start 2027-04-03 --all-day
  xiaoman bookmark https://example.org --title 阅读 --folder 参考
  xiaoman account 储蓄卡 --opening 100 --icon icbc
  xiaoman category 工作餐 --type expense --parent 餐饮
  xiaoman expense 12 --account 微信 --category 餐饮/工作餐
  xiaoman list transactions --from 2026-12-01 --to 2026-12-31 --query 午饭
  xiaoman list events --from 2027-01-01 --to 2027-01-07
  xiaoman list bookmarks --limit 10
  xiaoman json                                   从标准输入读取一条 JSON 请求
  xiaoman mcp                                    通过标准输入输出提供 MCP 工具

金额单位为元，最多两位小数。账单日期 --date 使用 YYYY-MM-DDTHH:mm，默认当前本地时间。
收支分类可用唯一名称、一级/二级路径，或改用 --category-id。新建分类可加 --parent 或 --parent-id。
账户类型 --account-kind 可用 asset、savings、credit、prepaid、loan、receivable、payable。
期初余额 --opening 有正负，欠款填负数。可填 --credit-limit、--bill-day、--repayment-day、
--due-date YYYY-MM-DD 和 --excluded。普通转账不填 --flow，借入 borrow、还款 repay、借出 lend、收回 collect。
日程可用 --end、--location、--note、--color、--repeat、--reminder。全天结束日不含当天。
新增账单、日程、账户和分类可加 --request-id 唯一编号，重试时原样复用，避免重复。
仅支持新增和查询，修改或删除请打开 Grain 。
"""

struct Command {
    let name: String
    let description: String
    let required: [String]
    let optional: [String]
    var keys: [String] { required + optional }

    init(_ name: String, _ description: String, _ required: [String] = [], _ optional: [String] = []) {
        self.name = name
        self.description = description
        self.required = required
        self.optional = optional
    }

    static let all = [
        Command("options", "查看账户名及类型、两级收支分类及编号、网页分组、当前本地时间。"),
        Command("stats", "按日期和账户汇总全部匹配账单。一级分类含子类，转账与借还款独立统计，不计入收支。", [],
                ["from","to","account"]),
        Command("balances", "查询当前账户余额、资产、负债、净资产与未还借款。按账户名查询时仅返回该账户。", [],
                ["account"]),
        Command("list", "按需查询账单、日程或网页。起止日都包含，日程默认从今天起 31 天，包含重复实例。",
                ["entity"], ["from","to","query","limit"]),
        Command("expense", "新增一笔支出。category 和 categoryId 必填其一。金额单位为元。", ["amount","account"],
                ["category","categoryId","date","note","requestId"]),
        Command("income", "新增一笔收入。category 和 categoryId 必填其一。金额单位为元。", ["amount","account"],
                ["category","categoryId","date","note","requestId"]),
        Command("transfer", "在两个已有账户间转账。from 为转出账户名，to 为转入账户名。借还款须指定 flow。", ["amount","from","to"],
                ["flow","date","note","requestId"]),
        Command("event", "新增日程，默认时长 1 小时，全天默认 1 天。重复频率和提前提醒均可选。",
                ["title","start"], ["end","allDay","location","note","color","repeat","reminder","requestId"]),
        Command("bookmark", "收藏 http 或 https 网页。指定的分组不存在时会新建。同一分组内的相同网址不会重复新增。",
                ["url","title"], ["folder","note"]),
        Command("account", "新增账户。期初余额以元为单位，欠款填负数。借出用 receivable 及图标 lend。", ["name"],
                ["opening","icon","accountKind","creditLimit","creditLimitCents","billDay","repaymentDay","dueDate","excluded","requestId"]),
        Command("category", "新增收入或支出分类。创建二级分类用 parent 或 parentId 指定同类型一级分类。", ["name","type"],
                ["parent","parentId","icon","requestId"])
    ]

    static func named(_ name: String) throws -> Command {
        guard let command = all.first(where: { $0.name == name }) else {
            throw InputError("不支持这个操作。运行 xiaoman help 查看可用命令。")
        }
        return command
    }

    func validate(_ body: Object) throws {
        for key in body.keys where !keys.contains(key) && key != "op" {
            throw InputError("这个操作不接受参数 \(key)。")
        }
        for key in required where body[key] == nil { throw InputError("缺少参数 \(key)。") }
        if ["expense","income"].contains(name), (body["category"] == nil) == (body["categoryId"] == nil) {
            throw InputError("请提供 category 或 categoryId，二选一。")
        }
        if body["parent"] != nil && body["parentId"] != nil { throw InputError("parent 和 parentId 只能提供一个。") }
        if body["creditLimit"] != nil && body["creditLimitCents"] != nil {
            throw InputError("creditLimit（元）和 creditLimitCents（分）只能提供一个。")
        }
        for key in keys where body[key] != nil {
            switch key {
            case "allDay", "excluded":
                guard let flag = body[key] as? NSNumber, CFGetTypeID(flag) == CFBooleanGetTypeID() else {
                    throw InputError("\(key) 需要 true 或 false。")
                }
            case "reminder", "limit", "billDay", "repaymentDay", "creditLimitCents":
                guard let n = body[key] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
                      n.isEqual(to: NSNumber(value: n.intValue)) else {
                    throw InputError("\(key) 需要整数。")
                }
            case "amount", "opening", "creditLimit":
                _ = try body.cents(key)
            default:
                guard let value = body[key] as? String, !value.utf8.contains(0),
                      !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || key == "note" || key == "location"
                      || (value.isEmpty && ["flow","parentId","dueDate"].contains(key))
                else { throw InputError("请填写有效的 \(key)。") }
            }
        }
    }

    static func parse(_ args: [String]) throws -> Object {
        guard let first = args.first else { throw InputError("缺少命令。") }
        if first == "json" {
            guard args.count == 1 else { throw InputError("请通过标准输入传递 JSON。") }
            return try decode(FileHandle.standardInput.readDataToEndOfFile())
        }
        let command = try named(first)
        var result: Object = ["op":first]
        var cursor = 1
        if let key = command.required.first, args.count > 1, !args[1].hasPrefix("--") {
            result[key] = args[1]
            cursor += 1
        }
        while cursor < args.count {
            let flag = args[cursor]
            guard flag.hasPrefix("--") else { throw InputError("请用 --参数名 指定参数。") }
            cursor += 1
            let key = ["--all-day":"allDay", "--request-id":"requestId",
                       "--account-kind":"accountKind", "--credit-limit":"creditLimit",
                       "--credit-limit-cents":"creditLimitCents", "--bill-day":"billDay",
                       "--repayment-day":"repaymentDay", "--due-date":"dueDate",
                       "--parent-id":"parentId", "--category-id":"categoryId"][flag] ?? String(flag.dropFirst(2))
            guard command.keys.contains(key), result[key] == nil else {
                throw InputError("不支持或重复的参数 \(flag)。")
            }
            if key == "allDay" || key == "excluded" { result[key] = true; continue }
            guard cursor < args.count else { throw InputError("\(flag) 后缺少值。") }
            let value = args[cursor]
            cursor += 1
            if ["reminder","limit","billDay","repaymentDay","creditLimitCents"].contains(key) {
                guard let integer = Int(value) else { throw InputError("\(key) 需要整数。") }
                result[key] = integer
            } else { result[key] = value }
        }
        return result
    }
}

func decode(_ data: Data) throws -> Object {
    guard data.count <= 1_048_576, let object = try? JSONSerialization.jsonObject(with: data) as? Object
    else { throw InputError("需要一个不超过 1 MB 的 JSON 对象。") }
    return object
}

extension Dictionary where Key == String, Value == Any {
    func string(_ key: String, default fallback: String = "") -> String { self[key] as? String ?? fallback }
    func array(_ key: String) -> [Object] { self[key] as? [Object] ?? [] }

    // Parse the decimal representation directly. No floating-point math on money.
    func cents(_ key: String) throws -> Int {
        let source: String
        if let n = self[key] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() { source = n.stringValue }
        else { source = string(key) }
        let minus = source.hasPrefix("-")
        let amount = minus ? String(source.dropFirst()) : source
        guard amount.range(of: #"^[0-9]{1,11}(\.[0-9]{1,2})?\z"#, options: .regularExpression) != nil else {
            throw InputError("金额以元为单位，请输入最多 11 位整数和 2 位小数。")
        }
        let parts = amount.split(separator: ".")
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        guard let value = Int(String(parts[0]) + (fraction + "00").prefix(2)) else { throw InputError("金额过大。") }
        if key == "creditLimit", minus { throw InputError("信用额度不能是负数。") }
        if key == "amount", minus || value == 0 { throw InputError("账单金额必须大于零。") }
        return minus ? -value : value
    }
}
