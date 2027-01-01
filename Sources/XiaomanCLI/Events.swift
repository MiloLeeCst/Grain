import Foundation

/// The database uses local wall-clock values without an offset. Keep arithmetic
/// on that civil calendar so a daily event stays at the same displayed hour.
enum Dates {
    static let calendar: Calendar = {
        var value = Calendar(identifier: .gregorian)
        value.timeZone = TimeZone(secondsFromGMT: 0)!
        return value
    }()

    private static let clock: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm"
        formatter.isLenient = false
        return formatter
    }()

    static var now: String {
        let local = clock.copy() as! DateFormatter
        local.timeZone = .current
        return local.string(from: Date())
    }

    static func parse(_ value: String, day: Bool = false) throws -> Date {
        let text = value + (day ? "T00:00" : "")
        guard let date = clock.date(from: text), clock.string(from: date) == text else {
            throw InputError(day ? "日期格式应为 YYYY-MM-DD。" : "日期时间格式应为 YYYY-MM-DDTHH:mm。")
        }
        return date
    }

    static func text(_ date: Date) -> String { clock.string(from: date) }
    static func dayText(_ date: Date) -> String { String(text(date).prefix(10)) }
    static func addDays(_ date: Date, _ count: Int) -> Date { date.addingTimeInterval(Double(count) * 86400) }

    static func event(_ input: Object) throws -> Object {
        let allDay = input["allDay"] as? Bool ?? false
        let start = try parse(input.string("start"), day: allDay)
        let end: Date
        if input["end"] != nil { end = try parse(input.string("end"), day: allDay) }
        else { end = start.addingTimeInterval(allDay ? 86400 : 3600) }
        return [
            "title":input.string("title"), "start":text(start), "end":text(end), "allDay":allDay,
            "note":input.string("note"), "location":input.string("location"),
            "repeat":input.string("repeat", default:"none"), "color":input.string("color", default:"green"),
            "reminderMinutes":input["reminder"] as? Int ?? -1
        ]
    }

    static func range(_ input: Object) throws -> (Date, Date) {
        var from = try input["from"].map { _ in try parse(input.string("from"), day: true) }
        let to = try input["to"].map { _ in try parse(input.string("to"), day: true) }
        if from == nil, let to { from = addDays(to, -30) }
        let start = try from ?? parse(String(now.prefix(10)), day: true)
        let stop = addDays(to ?? addDays(start, 30), 1)
        guard start < stop, stop.timeIntervalSince(start) <= 3660 * 86400 else {
            throw InputError("日程查询的结束日不能早于起始日，且范围不能超过 3660 天。")
        }
        return (start, stop)
    }

    /// Skip invalid monthly/yearly occurrences, e.g. February 31 or a leap
    /// day in a non-leap year, just like the desktop calendar.
    static func occurrences(_ item: Object, from: Date, to: Date, limit: Int) -> [Object] {
        guard let start = try? parse(item.string("start")), let end = try? parse(item.string("end")),
              start < to else { return [] }
        let recurrence = item.string("repeat")
        let duration = end.timeIntervalSince(start)
        let unit: Calendar.Component
        let step: Int
        switch recurrence {
        case "daily": (unit,step) = (.day,1)
        case "weekly": (unit,step) = (.day,7)
        case "monthly": (unit,step) = (.month,1)
        case "yearly": (unit,step) = (.year,1)
        default: return end > from ? [item] : []
        }
        let earliest = from.addingTimeInterval(-duration)
        let delta = calendar.dateComponents([unit], from: start, to: earliest).value(for: unit) ?? 0
        var index = max(0, delta / step - 1)
        var result: [Object] = []
        while result.count < limit, let next = calendar.date(byAdding: unit, value: index * step, to: start), next < to {
            index += 1
            if unit != .day && calendar.component(.day, from: start) != calendar.component(.day, from: next) { continue }
            let finish = next.addingTimeInterval(duration)
            if finish <= from { continue }
            var output = item
            output["seriesStart"] = item["start"]
            output["start"] = text(next)
            output["end"] = text(finish)
            result.append(output)
        }
        return result
    }
}
