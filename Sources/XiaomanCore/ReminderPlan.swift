import Foundation

/// One notification per occurrence, so the scheduler can skip nonexistent
/// dates and remove a single series without disturbing other events.
public struct PlannedReminder: Equatable {
    public let eventID: String
    public let title: String
    public let allDay: Bool
    public let start: Date
    public let fire: Date

    fileprivate func precedes(_ other: PlannedReminder) -> Bool {
        fire == other.fire ? eventID < other.eventID : fire < other.fire
    }
}

public enum ReminderPlan {
    /// Select the next notifications globally, not a separate quota per series.
    /// Start at the period containing "now", even for years-old daily series.
    public static func upcoming(events: [[String: Any]], after now: Date = Date(),
                                timeZone: TimeZone = .current, limit: Int = 60) -> [PlannedReminder] {
        guard limit > 0 else { return [] }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        var result = [PlannedReminder]()
        for event in events {
            guard let series = Series(event, calendar: calendar) else { continue }
            var index = series.index(containing: now, calendar: calendar)
            while let date = series.next(from: &index, calendar: calendar) {
                let fire: Date
                if series.lead == 1440 {
                    // “一天前” keeps the local clock time through DST changes.
                    guard let prior = calendar.date(byAdding: .day, value: -1, to: date) else { continue }
                    fire = prior
                } else {
                    fire = date.addingTimeInterval(-60 * Double(series.lead))
                }
                if fire <= now { continue }
                let reminder = PlannedReminder(eventID: series.id, title: series.title, allDay: series.allDay,
                                               start: date, fire: fire)
                if result.count == limit, let last = result.last, !reminder.precedes(last) { break }
                let position = result.firstIndex(where: { reminder.precedes($0) }) ?? result.count
                result.insert(reminder, at: position)
                if result.count > limit { result.removeLast() }
            }
        }
        return result
    }
}

private struct Series {
    let id, title, frequency: String
    let allDay: Bool
    let lead: Int
    let first: Date
    let parts: DateComponents

    init?(_ event: [String: Any], calendar: Calendar) {
        guard let lead = event["reminderMinutes"] as? Int, (0...1440).contains(lead),
              let id = event["id"] as? String, let title = event["title"] as? String,
              let value = try? event.dateTime("start", "开始时间") else { return nil }
        let numbers = value.split { "-T:".contains($0) }.compactMap { Int($0) }
        guard numbers.count == 5 else { return nil }
        let parts = DateComponents(year: numbers[0], month: numbers[1], day: numbers[2],
                                   hour: numbers[3], minute: numbers[4])
        guard let first = calendar.date(from: parts) else { return nil }
        self.id = id
        self.title = title
        self.frequency = event["repeat"] as? String ?? "none"
        self.allDay = event["allDay"] as? Bool ?? false
        self.lead = lead
        self.first = first
        self.parts = parts
    }

    func index(containing now: Date, calendar: Calendar) -> Int {
        guard now > first else { return 0 }
        switch frequency {
        case "daily", "weekly":
            let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: first),
                                               to: calendar.startOfDay(for: now)).day ?? 0
            return frequency == "daily" ? days : days / 7
        case "monthly", "yearly":
            let years = calendar.component(.year, from: now) - (parts.year ?? 0)
            let months = calendar.component(.month, from: now) - (parts.month ?? 0)
            return frequency == "yearly" ? years : years * 12 + months
        default: return 0
        }
    }

    func next(from index: inout Int, calendar: Calendar) -> Date? {
        // A leap-day series may wait eight years across a century exception.
        for _ in 0...8 {
            let current = index
            index += 1
            if current == 0 { return first }
            var date = parts
            switch frequency {
            case "daily", "weekly":
                let step = frequency == "weekly" ? 7 : 1
                guard let next = calendar.date(byAdding: .day, value: current * step, to: first),
                      calendar.component(.year, from: next) <= 9999 else { return nil }
                return next
            case "monthly":
                let month = (parts.month ?? 1) - 1 + current
                date.year = (parts.year ?? 0) + month / 12
                date.month = month % 12 + 1
            case "yearly":
                date.year = (parts.year ?? 0) + current
            default: return nil
            }
            guard (date.year ?? 0) <= 9999 else { return nil }
            // Never let Foundation normalize 31 February into early March.
            if let next = calendar.date(from: date), calendar.component(.day, from: next) == date.day {
                return next
            }
        }
        return nil
    }
}
