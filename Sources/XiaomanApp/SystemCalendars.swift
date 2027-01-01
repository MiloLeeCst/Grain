import EventKit
import AppKit

/// User-initiated, ephemeral overlay. No EventKit object reaches SQLite or the CLI.
final class SystemCalendars {
    private lazy var store = EKEventStore()
    private var enabled = false
    private let worker = DispatchQueue(label: "local.milo.Xiaoman.calendar", qos: .userInitiated)
    private var readable: Bool {
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(macOS 14, *) { return status == .fullAccess }
        return status == .authorized
    }
    private func color(_ calendar: EKCalendar) -> String {
        guard let c = calendar.color.usingColorSpace(.sRGB) else { return "#458bc5" }
        return String(format:"#%02x%02x%02x", Int(c.redComponent*255), Int(c.greenComponent*255), Int(c.blueComponent*255))
    }

    func enable(_ reply: @escaping (Any?,String?) -> Void) {
        let finish: (Bool, Error?) -> Void = { ok,_ in
            DispatchQueue.main.async {
                guard ok && self.readable else {
                    reply(nil,"请在「系统设置 → 隐私与安全性 → 日历」中允许 Grain 访问日历。")
                    return
                }
                self.enabled = true
                let list = self.store.calendars(for: .event).map { c in
                    ["title": c.title, "id": c.calendarIdentifier, "color": self.color(c)]
                }
                reply(list,nil)
            }
        }
        if readable { finish(true,nil) }
        else if #available(macOS 14, *) { store.requestFullAccessToEvents(completion:finish) }
        else { store.requestAccess(to:.event, completion:finish) }
    }
    func disable() { enabled = false }
    func fetch(_ req: Object, _ reply: @escaping (Any?,String?) -> Void) {
        guard enabled, readable, let lower=req["from"] as? Double, let upper=req["to"] as? Double,
              lower.isFinite, upper.isFinite, upper > lower, upper-lower <= 63*86400000,
              let ids=req["ids"] as? [String] else { reply(nil,"无法读取系统日历，请重新选择日历。");return }
        let begin=Date(timeIntervalSince1970: lower/1000), end=Date(timeIntervalSince1970: upper/1000)
        let allowed=Set(ids)
        worker.async {
            let calendars=self.store.calendars(for:.event).filter { allowed.contains($0.calendarIdentifier) }
            var rows=[Object]()
            if !calendars.isEmpty {
                let predicate=self.store.predicateForEvents(withStart:begin,end:end,calendars:calendars)
                let fmt=DateFormatter()
                fmt.locale=Locale(identifier:"en_US_POSIX")
                fmt.calendar=Calendar(identifier:.gregorian)
                fmt.timeZone = .current
                fmt.dateFormat="yyyy-MM-dd'T'HH:mm"
                for event in self.store.events(matching:predicate) {
                    guard let cal=event.calendar,let start=event.startDate,let finish=event.endDate else {continue}
                    let until=max(start.addingTimeInterval(60),finish)
                    rows.append(["id":"system-\(rows.count)","calendarId":cal.calendarIdentifier,
                        "origin":cal.title,"title":event.title ?? "无标题日程",
                        "start":fmt.string(from:start),"end":fmt.string(from:until),
                        "color":"blue","swatch":self.color(cal),"repeat":"none","reminderMinutes":-1,
                        "allDay":event.isAllDay,"location":event.location ?? "","note":""])
                }
            }
            DispatchQueue.main.async { reply(self.enabled && self.readable ? rows : [],nil) }
        }
    }
}
