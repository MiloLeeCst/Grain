import Foundation
import SQLite3

typealias Record = [String: Any]

struct StoreError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { self.errorDescription = message }
}

private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

/// A single connection. The owner serializes requests, and each process owns its
/// connection. SQLite handles coordination between the app and the CLI.
final class Database {
    private let db: OpaquePointer

    init(directory: URL) throws {
        let files = FileManager.default
        try files.createDirectory(at: directory, withIntermediateDirectories: true,
                                  attributes: [.posixPermissions: 0o700])
        // /tmp and /var are symlinks on macOS. Resolve only the directory;
        // NOFOLLOW still refuses a symlink in place of the database file.
        guard let root = realpath(directory.path, nil) else { throw StoreError("找不到数据库目录。") }
        defer { free(root) }
        let path = String(cString: root) + "/xiaoman.sqlite3"
        var connection: OpaquePointer?
        let flags = SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_FULLMUTEX | SQLITE_OPEN_NOFOLLOW
        let rc = sqlite3_open_v2(path, &connection, flags, nil)
        guard rc == SQLITE_OK, let connection else {
            sqlite3_close_v2(connection)
            throw StoreError("无法打开 Grain 数据库，请检查数据目录的读写权限。")
        }
        db = connection
        try files.setAttributes([.posixPermissions: 0o600], ofItemAtPath: path)
        sqlite3_busy_timeout(db, 5000)
        try query("PRAGMA foreign_keys = ON")
        try query("PRAGMA trusted_schema = OFF")
        try enableWAL()
        try query("PRAGMA synchronous = FULL")
    }

    deinit { sqlite3_close_v2(db) }

    // SQLite can return SQLITE_BUSY immediately when two brand-new connections
    // both try to upgrade a shared lock to change journal modes. Retry only
    // during initialization and within the normal busy deadline.
    private func enableWAL() throws {
        let deadline = ProcessInfo.processInfo.systemUptime + 5
        while true {
            do {
                try query("PRAGMA journal_mode = WAL")
                return
            } catch {
                guard [SQLITE_BUSY, SQLITE_LOCKED].contains(sqlite3_errcode(db)),
                      ProcessInfo.processInfo.systemUptime < deadline else { throw error }
                Thread.sleep(forTimeInterval: .random(in: 0.01...0.05))
            }
        }
    }

    func transaction<T>(writing: Bool, _ work: () throws -> T) throws -> T {
        try query(writing ? "BEGIN IMMEDIATE" : "BEGIN")
        do {
            let result = try work()
            try query("COMMIT")
            return result
        } catch {
            _ = try? query("ROLLBACK")
            throw error
        }
    }

    @discardableResult
    func query(_ sql: String, _ parameters: [Any] = []) throws -> [Record] {
        var statement: OpaquePointer?
        let rc = sqlite3_prepare_v2(db, sql, -1, &statement, nil)
        guard rc == SQLITE_OK, let statement else { throw dbError(rc) }
        defer { sqlite3_finalize(statement) }
        guard sqlite3_bind_parameter_count(statement) == parameters.count else {
            throw StoreError("数据库字段数量不匹配。")
        }
        for (offset, value) in parameters.enumerated() {
            let index = Int32(offset + 1)
            let status: Int32
            switch value {
            case is NSNull:
                status = sqlite3_bind_null(statement, index)
            case let text as String:
                status = sqlite3_bind_text(statement, index, text, -1, transient)
            case let number as NSNumber:
                status = sqlite3_bind_int64(statement, index, number.int64Value)
            default:
                throw StoreError("无法写入这个数据类型。")
            }
            guard status == SQLITE_OK else { throw dbError(status) }
        }
        var rows: [Record] = []
        while true {
            let status = sqlite3_step(statement)
            if status == SQLITE_DONE { return rows }
            guard status == SQLITE_ROW else { throw dbError(status) }
            var row = Record()
            for column in 0..<sqlite3_column_count(statement) {
                let name = String(cString: sqlite3_column_name(statement, column))
                switch sqlite3_column_type(statement, column) {
                case SQLITE_INTEGER:
                    row[name] = Int(sqlite3_column_int64(statement, column))
                case SQLITE_NULL:
                    row[name] = NSNull()
                default:
                    row[name] = String(cString: sqlite3_column_text(statement, column))
                }
            }
            rows.append(row)
        }
    }

    private func dbError(_ code: Int32) -> StoreError {
        switch code & 0xff {
        case SQLITE_BUSY, SQLITE_LOCKED: return StoreError("数据库正在使用，请稍后重试。")
        case SQLITE_READONLY, SQLITE_PERM: return StoreError("无法写入，请检查数据目录的权限。")
        case SQLITE_FULL: return StoreError("磁盘空间不足，请腾出空间后重试。")
        case SQLITE_CORRUPT, SQLITE_NOTADB: return StoreError("数据库格式异常，请先保留原文件并检查备份。")
        case SQLITE_CONSTRAINT: return StoreError("数据重复或引用了无效的记录，请检查后重试。")
        default: return StoreError("本地数据库操作失败（SQLite \(code)）。")
        }
    }
}
