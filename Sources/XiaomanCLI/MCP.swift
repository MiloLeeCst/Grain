import Foundation

extension Command {
    private func field(_ key: String) -> Object {
        switch key {
        case "entity": return ["type":"string","enum":["transactions","events","bookmarks"]]
        case "type": return ["type":"string","enum":["expense","income"]]
        case "amount","opening","creditLimit": return ["type":"string","description":"以元为单位的十进制字符串，最多两位小数。期初欠款填负值，信用额度非负。"]
        case "creditLimitCents": return ["type":"integer","minimum":0,"description":"以分为单位的信用额度，不能与 creditLimit 同传。"]
        case "accountKind": return ["type":"string","enum":["asset","savings","credit","prepaid","loan","receivable","payable"],"default":"asset"]
        case "flow":
            return ["type":"string","enum":["","borrow","repay","lend","collect"],
                    "description":"普通转账省略。资金账户包括 asset/savings/prepaid。borrow 从 loan/payable 到资金，repay 从资金到 credit/loan/payable，lend 从资金到 receivable，collect 从 receivable 到资金。"]
        case "billDay","repaymentDay": return ["type":"integer","minimum":0,"maximum":31,"description":"每月日期，0 表示未设置。"]
        case "dueDate": return ["type":"string","description":"到期日 YYYY-MM-DD。"]
        case "excluded": return ["type":"boolean","default":false,"description":"从资产、负债、借入借出余额总数中排除该账户。"]
        case "date": return ["type":"string","description":"本地时间 YYYY-MM-DDTHH:mm。省略时使用现在。"]
        case "start","end": return ["type":"string","description":"本地时间 YYYY-MM-DDTHH:mm。全天仅填 YYYY-MM-DD，结束日不含当天。"]
        case "from","to":
            return ["type":"string","description":name == "transfer" ? "账户名，使用 options 查询。" : "边界日期 YYYY-MM-DD（含当天）。"]
        case "account": return ["type":"string","description":"已有账户名，使用 options 查询。"]
        case "category": return ["type":"string","description":"唯一分类名或一级/二级路径，和 categoryId 二选一。"]
        case "categoryId": return ["type":"string","description":"options 中 categoryOptions 的 id，和 category 二选一。"]
        case "parent": return ["type":"string","description":"同一收支类型的一级分类名，不与 parentId 同传。"]
        case "parentId": return ["type":"string","description":"一级分类的 id。不传 parent 和 parentId 时新建一级分类。"]
        case "icon" where name == "account": return ["type":"string","description":"receivable 默认用 lend 表示借出。押金用 deposit，其他应收用 receivable。"]
        case "allDay": return ["type":"boolean","default":false]
        case "color": return ["type":"string","enum":["green","blue","orange","purple","pink"]]
        case "repeat": return ["type":"string","enum":["none","daily","weekly","monthly","yearly"]]
        case "reminder": return ["type":"integer","minimum":-1,"maximum":1440,"description":"提前提醒分钟数，-1 关闭，0 准时。"]
        case "limit": return ["type":"integer","minimum":1,"maximum":200,"default":20]
        case "requestId":
            return ["type":"string","maxLength":160,"description":"每次新记录使用唯一编号。同一请求重试要复用编号和全部原始参数。"]
        default: return ["type":"string"]
        }
    }

    var tool: Object {
        let readOnly = ["list","options","stats","balances"].contains(name)
        let properties = Dictionary(uniqueKeysWithValues: keys.map { ($0, field($0)) })
        let schema: Object = ["type":"object","properties":properties,"required":required,"additionalProperties":false]
        return [
            "name":"xiaoman_" + name, "description":description, "inputSchema":schema,
            "annotations":["readOnlyHint":readOnly, "destructiveHint":false,
                            "idempotentHint":readOnly || name == "bookmark", "openWorldHint":false]
        ]
    }
}

/// Newline-delimited JSON-RPC only, served on the caller's stdin/stdout pipes.
struct MCPServer {
    private let versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]

    func serve() {
        while let line = readLine() {
            autoreleasepool {
                do {
                    let request = try decode(Data(line.utf8))
                    if let response = reply(to: request) { emit(response) }
                } catch {
                    emit(["jsonrpc":"2.0","id":NSNull(),"error":["code":-32700,"message":"Invalid JSON"] as Object])
                }
            }
        }
    }

    private func reply(to request: Object) -> Object? {
        let id: Any = request["id"] ?? NSNull()
        func success(_ result: Object) -> Object { ["jsonrpc":"2.0","id":id,"result":result] }
        func failure(_ code: Int, _ message: String) -> Object {
            ["jsonrpc":"2.0","id":id,"error":["code":code,"message":message] as Object]
        }
        guard request.string("jsonrpc") == "2.0", let method = request["method"] as? String else {
            return failure(-32600, "Invalid request")
        }
        guard request["id"] != nil else { return nil }
        let params = request["params"] as? Object ?? [:]
        switch method {
        case "initialize":
            let proposed = params.string("protocolVersion")
            return success([
                "protocolVersion": versions.contains(proposed) ? proposed : versions[0],
                "capabilities":["tools":["listChanged":false]],
                "serverInfo":["name":"xiaoman", "version":"2.0.1"],
                "instructions":"仅在用户要求时操作。先用 xiaoman_options 查名称。新增使用唯一 requestId，重试复用原始参数。按需查询，避免带出无关的个人数据。"
            ])
        case "ping": return success([:])
        case "tools/list": return success(["tools":Command.all.map(\.tool)])
        case "tools/call":
            guard let command = Command.all.first(where: { "xiaoman_" + $0.name == params.string("name") }),
                  var args = (params["arguments"] ?? Object()) as? Object,
                  args["op"] == nil else { return failure(-32602, "Invalid tool name or arguments") }
            args["op"] = command.name
            let result = execute(args)
            return success(["content":[["type":"text","text":serialized(result)]],"isError":result["ok"] as? Bool != true])
        default: return failure(-32601, "Method not found")
        }
    }
}
