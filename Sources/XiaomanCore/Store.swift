import Foundation
import CryptoKit

/// Shared, network-free API used by the app and command-line clients.
/// Requests and responses are JSON objects, except CSV which is a UTF-8 string.
public final class Store {
    private let db: Database
    private let lock = NSLock()

    public init(directory: URL) throws {
        db = try Database(directory: directory)
        try db.initializeSchema()
    }

    public func handle(_ request: [String: Any]) throws -> Any {
        lock.lock()
        defer { lock.unlock() }

        switch request["op"] as? String {
        case "appearance":
            return try db.query("SELECT theme FROM settings WHERE id=1").first?["theme"] as? String ?? "system"
        case "reminderEvents":
            // Recomputing notifications should not load the entire ledger and all website icons.
            return try db.records(.event).filter { ($0["reminderMinutes"] as? Int ?? -1) >= 0 }
        case "snapshot":
            return try db.transaction(writing: false) { try db.snapshot() }
        case "revision":
            return ["revision": try db.revision()]
        case "csv":
            return try db.csv()
        default:
            return try db.transaction(writing: true) { try mutate(request) }
        }
    }

    private func mutate(_ request: Record) throws -> Record {
        let op = request["op"] as? String
        var result: Record = ["ok": true]
        if (op == "clear" || op == "restore" || op == "delete") && request["revision"] != nil {
            let expected = try request.integer("revision", "数据版本", range: 0...Int.max)
            guard expected == (try db.revision()) else {
                throw StoreError("确认期间助手或其他窗口更新了数据，请核对最新记录后重试。")
            }
        }
        if request["requestId"] != nil && op != "save" {
            throw StoreError("requestId 只用于新增记录。")
        }
        switch op {
        case "save":
            let entity = try Entity(request: request)
            guard let input = request["data"] as? Record else { throw StoreError("缺少要保存的数据。") }
            var data = input
            // An omitted time means "now" only on the first insertion. Retries
            // fingerprint the original input, even if the minute has changed.
            if try request.boolean("useCurrentDate", "使用当前时间", fallback: false) {
                guard entity == .transaction, input["date"] == nil,
                      input["id"] == nil || (input["id"] as? String) == "" else {
                    throw StoreError("只有新增未指定时间的账单才能使用当前时间。")
                }
                let clock = DateFormatter()
                clock.locale = Locale(identifier: "en_US_POSIX")
                clock.calendar = Calendar(identifier: .gregorian)
                clock.dateFormat = "yyyy-MM-dd'T'HH:mm"
                data["date"] = clock.string(from: Date())
            }
            if request["requestId"] != nil {
                let token = try request.text("requestId", "请求编号", limit: 160, trim: true)
                guard data["id"] == nil || (data["id"] as? String) == "",
                      JSONSerialization.isValidJSONObject(data) else {
                    throw StoreError("requestId 只用于新增记录，请检查请求。")
                }
                // Keep a fingerprint rather than a second copy of private notes.
                let bytes = try JSONSerialization.data(withJSONObject: input,
                                                        options: [.sortedKeys,.withoutEscapingSlashes])
                let digest = Data(SHA256.hash(data: bytes)).base64EncodedString()
                if let previous = try db.query("SELECT * FROM agentRequests WHERE requestId=?", [token]).first {
                    guard previous["entity"] as? String == entity.rawValue,
                          previous["digest"] as? String == digest,
                          let id = previous["recordId"] as? String else {
                        throw StoreError("请求编号已被其他内容使用，请核对后更换编号。")
                    }
                    // An exact replay returns the existing record without bumping
                    // the revision. Never re-create a subsequently deleted record.
                    return try db.record(entity, id: id)
                }
                let id = try db.write(entity, data: data)
                try db.query("INSERT INTO agentRequests (requestId,entity,recordId,digest) VALUES (?,?,?,?)",
                             [token, entity.rawValue, id, digest])
                result = try db.record(entity, id: id)
            } else {
                let id = try db.write(entity, data: data)
                result = try db.record(entity, id: id)
            }
        case "delete":
            try db.delete(Entity(request: request), id: request.identifier())
        case "theme":
            try db.query("UPDATE settings SET theme=? WHERE id=1", [try request.theme()])
        case "library":
            let expected = try request.integer("revision", "数据版本", range: 0...Int.max)
            guard expected == (try db.revision()) else {
                throw StoreError("其他窗口或助手已修改数据，请刷新后再保存网页收藏。")
            }
            try db.replaceLibrary(request["data"])
            result["revision"] = expected + 1
        case "clear":
            guard try request.boolean("confirm", "确认清空", fallback: false)
            else { throw StoreError("清空数据前需要再次确认。") }
            try db.resetRecords()
            try db.seed()
        case "restore":
            try db.restore(request["data"])
        default:
            throw StoreError("无法识别这个操作。")
        }
        try db.query("UPDATE settings SET revision=revision+1 WHERE id=1")
        return result
    }
}

extension Database {
    func revision() throws -> Int {
        guard let revision = try query("SELECT revision FROM settings WHERE id=1").first?["revision"] as? Int
        else { throw StoreError("找不到本地数据版本。") }
        return revision
    }
}
