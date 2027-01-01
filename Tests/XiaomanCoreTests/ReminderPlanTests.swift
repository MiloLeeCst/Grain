import XCTest
@testable import XiaomanCore

final class ReminderPlanTests: XCTestCase {
    private let shanghai = TimeZone(identifier: "Asia/Shanghai")!
    private let eastern = TimeZone(identifier: "America/New_York")!

    private func at(_ time: String, zone: TimeZone? = nil) -> Date {
        let parser = DateFormatter()
        parser.locale = Locale(identifier: "en_US_POSIX")
        parser.timeZone = zone ?? shanghai
        parser.dateFormat = "yyyy-MM-dd'T'HH:mm"
        return parser.date(from: time)!
    }

    private func event(_ id: String, _ start: String, _ frequency: String = "none", lead: Int = 0,
                       allDay: Bool = false) -> [String: Any] {
        ["id": id, "title": "出门", "start": start, "repeat": frequency, "reminderMinutes": lead, "allDay": allDay]
    }

    func testDisabledExpiredAndFuture() {
        let events = [
            event("disabled", "2026-01-01T11:00", lead: -1),
            event("expired", "2026-01-01T10:05", lead: 15),
            event("exactly-now", "2026-01-01T10:00"),
            event("later", "2026-01-01T12:00", lead: 60),
            event("earliest", "2026-01-01T10:30", lead: 5),
            event("invalid", "2026-02-31T10:00")
        ]
        let plan = ReminderPlan.upcoming(events: events, after: at("2026-01-01T10:00"), timeZone: shanghai)
        XCTAssertEqual(plan.map(\.eventID), ["earliest", "later"])
        XCTAssertEqual(plan.map(\.fire), [at("2026-01-01T10:25"), at("2026-01-01T11:00")])
    }

    func testGlobalQueueAndStableTies() {
        let events = [
            event("daily", "2000-01-01T10:00", "daily"),
            event("weekly", "2000-01-01T10:00", "weekly"),
            event("one", "2026-01-02T08:00"),
            event("far-future", "2200-01-01T09:00")
        ]
        let now = at("2026-01-01T10:01")
        let plan = ReminderPlan.upcoming(events: events, after: now, timeZone: shanghai)
        XCTAssertEqual(plan.count, 60)
        XCTAssertEqual(plan.prefix(4).map(\.eventID), ["one", "daily", "daily", "weekly"])
        XCTAssertFalse(plan.contains { $0.eventID == "far-future" })
        XCTAssertEqual(plan, ReminderPlan.upcoming(events: events.reversed(), after: now, timeZone: shanghai))
    }

    func testShortMonthsAndLeapDayAcrossCentury() {
        let monthly = ReminderPlan.upcoming(events: [event("a", "2024-01-31T23:45", "monthly", lead: 15)],
                                           after: at("2024-02-01T08:00"), timeZone: shanghai, limit: 2)
        XCTAssertEqual(monthly.map(\.fire), [at("2024-03-31T23:30"), at("2024-05-31T23:30")])
        let yearly = ReminderPlan.upcoming(events: [event("b", "2096-02-29T00:00", "yearly", lead: 1440, allDay: true)],
                                          after: at("2096-03-01T00:00"), timeZone: shanghai, limit: 1)
        XCTAssertEqual(yearly.first?.fire, at("2104-02-28T00:00"))
        XCTAssertEqual(yearly.first?.allDay, true)
    }

    func testDailyReminderKeepsLocalTimeAcrossDST() {
        let series = event("meeting", "2024-01-01T10:00", "daily", lead: 1440)
        let plan = ReminderPlan.upcoming(events: [series], after: at("2024-03-09T08:00", zone: eastern),
                                         timeZone: eastern, limit: 2)
        XCTAssertEqual(plan.first?.start, at("2024-03-10T10:00", zone: eastern))
        XCTAssertEqual(plan.first?.fire, at("2024-03-09T10:00", zone: eastern))
        XCTAssertEqual(plan.last?.fire, at("2024-03-10T10:00", zone: eastern))
    }
}
