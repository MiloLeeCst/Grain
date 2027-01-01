import Foundation
import CoreFoundation

let maxCents = 9_999_999_999_999

extension Dictionary where Key == String, Value == Any {
    func text(_ key: String, _ label: String, limit: Int, fallback: String? = nil,
              trim: Bool = false) throws -> String {
        if self[key] == nil, let fallback { return fallback }
        guard let raw = self[key] as? String, !raw.utf8.contains(0) else {
            throw StoreError("请填写有效的\(label)。")
        }
        let value = trim ? raw.trimmingCharacters(in: .whitespacesAndNewlines) : raw
        guard value.count <= limit else { throw StoreError("\(label)最多可填写 \(limit) 个字。") }
        if fallback == nil && value.isEmpty { throw StoreError("请填写\(label)。") }
        return value
    }

    func choice(_ key: String, _ label: String, _ allowed: [String],
                fallback: String? = nil) throws -> String {
        let value = try text(key, label, limit: 40, fallback: fallback)
        guard allowed.contains(value) else { throw StoreError("\(label)无效，请重新选择。") }
        return value
    }

    func integer(_ key: String, _ label: String, range: ClosedRange<Int>,
                 fallback: Int? = nil) throws -> Int {
        if self[key] == nil, let fallback { return fallback }
        guard let number = self[key] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              range.contains(number.intValue), number.isEqual(to: NSNumber(value: number.intValue))
        else { throw StoreError("\(label)必须是 \(range.lowerBound) 到 \(range.upperBound) 之间的整数。") }
        return number.intValue
    }

    func boolean(_ key: String, _ label: String, fallback: Bool? = nil) throws -> Bool {
        if self[key] == nil, let fallback { return fallback }
        guard let flag = self[key] as? NSNumber, CFGetTypeID(flag) == CFBooleanGetTypeID() else {
            throw StoreError("\(label)必须为 true 或 false。")
        }
        return flag.boolValue
    }

    func identifier(_ key: String = "id", label: String = "记录编号") throws -> String {
        let value = try text(key, label, limit: 36)
        guard let uuid = UUID(uuidString: value) else { throw StoreError("\(label)格式无效。") }
        return uuid.uuidString.lowercased()
    }

    func dateTime(_ key: String, _ label: String) throws -> String {
        let value = try text(key, label, limit: 16)
        guard validWallTime(value) else {
            throw StoreError("\(label)无效，请按 2026-05-21T09:30 的格式填写真实的日期与时间。")
        }
        return value
    }

    func theme() throws -> String { try choice("theme", "主题", ["system", "light", "dark"]) }
}

// Validate the local wall-clock representation, independent of the locale,
// calendar preferences and time zone of the machine restoring a backup.
func validWallTime(_ value: String) -> Bool {
    let bytes = Array(value.utf8)
    guard bytes.count == 16, bytes[4] == 45, bytes[7] == 45,
          bytes[10] == 84, bytes[13] == 58 else { return false }
    func part(_ range: Range<Int>) -> Int {
        var result = 0
        for byte in bytes[range] {
            guard byte >= 48, byte <= 57 else { return -1 }
            result = result * 10 + Int(byte - 48)
        }
        return result
    }
    let year = part(0..<4), month = part(5..<7)
    guard year > 0, (1...12).contains(month) else { return false }
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
    let days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return (1...days[month - 1]).contains(part(8..<10))
        && (0...23).contains(part(11..<13)) && (0...59).contains(part(14..<16))
}
