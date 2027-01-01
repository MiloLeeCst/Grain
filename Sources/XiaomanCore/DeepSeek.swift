import Foundation

/// Pure wire format. No access to the ledger, Keychain or filesystem.
public enum DeepSeek {
    public typealias JSON = [String: Any]
    public static let models = ["deepseek-flash", "deepseek-v4-pro"]

    static func tool(_ name: String, _ description: String, _ fields: [String:String], _ required: [String]) -> JSON {
        let parameters: JSON = ["type":"object", "properties":fields.mapValues {
            ["type":"string", "description":$0]
        }, "additionalProperties":false, "required":required]
        return ["type":"function", "function":["name":name, "description":description, "parameters":parameters] as JSON]
    }

    static let tools = [
        tool("transaction", "拟一笔收支或转账。每笔单独调用。", [
            "type":"expense、income 或 transfer", "amount":"元，正数，最多两位小数",
            "category":"分类，如餐饮、交通出行、购物、工资", "account":"支付、收款或转出账户名，如微信。未提到则省略",
            "toAccount":"转入账户名", "note":"简短事由", "date":"本地 YYYY-MM-DDTHH:mm，默认现在"
        ], ["amount","type"]),
        tool("event", "拟一条日程。缺少日期或开始时间且非全天时先追问。", [
            "title":"标题", "start":"本地 YYYY-MM-DDTHH:mm，全天用 YYYY-MM-DD",
            "end":"同开始时间格式，全天的结束日不含当天。普通日程默认一小时",
            "location":"地点", "note":"备注", "repeat":"none、daily、weekly、monthly 或 yearly",
            "reminder":"提前分钟数 0 到 1440，默认无提醒"
        ], ["title","start"]),
        tool("bookmark", "拟收藏用户给出的网页，不访问网页。", [
            "url":"完整 http 或 https 网址","title":"标题","folder":"已有分组名","note":"备注"
        ], ["url"]),
        tool("query", "本机查询或统计，结果仅在客户端展示。收支默认本月，日程默认今天。", [
            "entity":"finance 收支、balances 当前账户余额、events 日程或 bookmarks 收藏",
            "from":"开始日期 YYYY-MM-DD", "to":"结束日期 YYYY-MM-DD，含当天",
            "type":"可选 expense、income、transfer", "account":"可选账户名",
            "category":"可选收支分类，如餐饮。不要把分类重复写进关键词",
            "keyword":"可选，事项、收藏或账单关键词"
        ], ["entity"])
    ]

    public static func body(_ input: JSON, now: Date = Date(), test: Bool = false) throws -> Data {
        guard let model = input["model"] as? String, models.contains(model) else { throw StoreError("请选择有效的模型。") }
        var body: JSON = ["model":model, "thinking":["type":"disabled"], "stream":true, "max_tokens":test ? 16 : 4096]
        if test {
            body["messages"] = [["role":"user","content":"Reply OK"]]
        } else {
            guard let rows = input["messages"] as? [JSON], (1...16).contains(rows.count),
                  rows.last?["role"] as? String == "user" else { throw StoreError("请重新输入消息。") }
            let date = DateFormatter()
            date.locale = Locale(identifier:"zh_CN")
            date.calendar = Calendar(identifier:.gregorian)
            date.dateFormat = "yyyy-MM-dd EEEE HH:mm"
            let prompt = """
            你是 Grain 小满，Mac 上的个人助手。现在是本地时间 \(date.string(from:now))，一周从周一开始。
            简明使用中文答复。针对当前指令，需要本地数据时必须调用 query，查询结果会由本机展示，你看不到结果，不要猜数。
            用户要求新增时使用对应工具生成待确认草稿，不得声称已保存、已提醒或已修改。修改和撤销请引导使用卡片按钮。
            仅响应最新请求，不重放前文。不要把查询当成新增。吃饭用餐饮分类，出行用交通出行分类。问账户余额用 balances。信息不够就追问。不可执行系统命令、访问网络或删除数据。
            工具参数用字符串，时间为本地 24 小时制。调用工具时无需额外文本。一般聊天直接回答。
            """
            var messages = [["role":"system","content":prompt]]
            for row in rows {
                guard let role = row["role"] as? String, ["user","assistant"].contains(role),
                      let text = row["content"] as? String, !text.isEmpty, text.utf8.count <= 32000 else {
                    throw StoreError("消息过长或格式无效，请精简后重试。")
                }
                messages.append(["role":role,"content":text])
            }
            body["messages"] = messages
            body["tools"] = tools
        }
        return try JSONSerialization.data(withJSONObject:body)
    }

    public static func failure(_ status: Int) -> String {
        switch status {
        case 401,403: return "API Key 无效或无权限，请在设置中检查密钥。"
        case 402: return "DeepSeek 账户余额不足，请检查用量。"
        case 429: return "请求过于频繁，请稍后再试。"
        case 400,422: return "DeepSeek 未接受请求，请尝试新对话或切换模型。"
        case 500...599: return "DeepSeek 服务暂时不可用，请稍后重试。"
        default: return "连接 DeepSeek 失败（HTTP \(status)）。"
        }
    }

    /// Accept fragmented function arguments, but never run a partial call.
    public struct Stream {
        public init() {}
        public private(set) var text = ""
        private var finish: String?
        private var calls = [Int:(name:String, args:String)]()
        private var bytes = 0

        public mutating func consume(_ line: String) throws {
            guard line.hasPrefix("data:") else { return }
            bytes += line.utf8.count
            guard bytes < 4_000_000 else { throw StoreError("响应过长，请缩小请求范围。") }
            let payload = line.dropFirst(5).trimmingCharacters(in:.whitespaces)
            if payload == "[DONE]" { return }
            guard let json = try JSONSerialization.jsonObject(with:Data(payload.utf8)) as? JSON,
                  let choices = json["choices"] as? [JSON] else { throw StoreError("DeepSeek 响应异常。") }
            guard let item = choices.first else {return}
            if let reason = item["finish_reason"] as? String {finish = reason}
            guard let delta = item["delta"] as? JSON else {return}
            if let part = delta["content"] as? String {text += part}
            for fragment in delta["tool_calls"] as? [JSON] ?? [] {
                guard let index = fragment["index"] as? Int, (0..<12).contains(index),
                      let function = fragment["function"] as? JSON else { throw StoreError("请分批处理这些事项。") }
                var call = calls[index] ?? ("","")
                call.name += function["name"] as? String ?? ""
                call.args += function["arguments"] as? String ?? ""
                calls[index] = call
            }
        }

        public func result() throws -> JSON {
            if finish == "length" {throw StoreError("回复超出长度限制，请分次提问。")}
            guard (finish == "stop" && calls.isEmpty && !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                    || (finish == "tool_calls" && !calls.isEmpty) else {
                throw StoreError("回复未完成，请重试。未执行任何操作。")
            }
            var actions = [JSON]()
            for index in calls.keys.sorted() {
                let call = calls[index]!
                guard ["transaction","event","bookmark","query"].contains(call.name),
                      let args = (try? JSONSerialization.jsonObject(with:Data(call.args.utf8))) as? JSON else {
                    throw StoreError("无法识别操作，请换个说法。")
                }
                actions.append(["name":call.name, "args":args])
            }
            return ["text":calls.isEmpty ? text : "", "calls":actions]
        }
    }
}
