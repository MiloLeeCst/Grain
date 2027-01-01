import Foundation
import UserNotifications
import XiaomanCore

/// The app owns one notification center delegate. All calls and completions
/// are on the main queue. A sync already in progress finishes before the
/// latest snapshot is applied, so an older batch cannot resurrect deletions.
final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    private typealias Completion = (String) -> Void
    private struct Update {
        var events: [[String: Any]]
        var requestPermission: Bool
        var completions: [Completion]
    }

    private let prefix = "xiaoman.event."
    var onOpen: ((String, TimeInterval) -> Void)?
    private let center: UNUserNotificationCenter?
    private var busy = false
    private var pending: Update?

    override init() {
        // A developer launching the unbundled SwiftPM binary has no app ID.
        center = Bundle.main.bundleIdentifier == nil ? nil : UNUserNotificationCenter.current()
        super.init()
        center?.delegate = self
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        let key = response.notification.request.identifier
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier, key.hasPrefix(prefix) else {
            done()
            return
        }
        // The existing identifier carries both the series id and occurrence start.
        let parts = key.dropFirst(prefix.count).split(separator: ".")
        guard parts.count == 2, UUID(uuidString: String(parts[0])) != nil, let start = Int(parts[1]) else {
            done()
            return
        }
        DispatchQueue.main.async {
            self.onOpen?(String(parts[0]), TimeInterval(start))
            done()
        }
    }

    func status(completion: @escaping (String) -> Void) {
        guard let center else { completion("error"); return }
        center.getNotificationSettings { settings in
            DispatchQueue.main.async {
                switch settings.authorizationStatus {
                case .authorized, .provisional: completion("authorized")
                case .notDetermined: completion("notDetermined")
                case .denied: completion("denied")
                default: completion("error")
                }
            }
        }
    }

    func sync(events: [[String: Any]], requestPermission: Bool, completion: @escaping (String) -> Void) {
        if pending == nil {
            pending = Update(events: events, requestPermission: requestPermission, completions: [completion])
        } else {
            pending?.events = events
            if requestPermission { pending?.requestPermission = true }
            pending?.completions.append(completion)
        }
        runNext()
    }

    private func runNext() {
        guard !busy, let update = pending else { return }
        busy = true
        pending = nil
        let finish: Completion = { result in
            update.completions.forEach { $0(result) }
            self.busy = false
            self.runNext()
        }
        status { state in
            guard let center = self.center else { finish("error"); return }
            if state == "notDetermined" && update.requestPermission {
                center.requestAuthorization(options: [.alert, .sound]) { granted, error in
                    DispatchQueue.main.async {
                        if error != nil { finish("error") }
                        else if granted { self.apply(update.events, center: center, finish: finish) }
                        else { finish("denied") }
                    }
                }
            } else if state == "authorized" {
                self.apply(update.events, center: center, finish: finish)
            } else {
                if state == "denied" {
                    center.removeAllPendingNotificationRequests()
                    center.removeAllDeliveredNotifications()
                }
                finish(state)
            }
        }
    }

    private func request(for reminder: PlannedReminder) -> UNNotificationRequest {
        let calendar = Calendar(identifier: .gregorian)
        let components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: reminder.fire)
        let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
        let label = calendar.dateComponents([.month, .day, .hour, .minute], from: reminder.start)
        let day = "\(label.month ?? 0)月\(label.day ?? 0)日"
        let time = String(format: "%02d:%02d", label.hour ?? 0, label.minute ?? 0)
        let content = UNMutableNotificationContent()
        content.title = reminder.title
        content.body = reminder.allDay ? "\(day) · 全天" : "\(day) \(time) 开始"
        content.sound = .default
        let key = prefix + reminder.eventID + "." + String(Int(reminder.start.timeIntervalSince1970))
        return UNNotificationRequest(identifier: key, content: content, trigger: trigger)
    }

    private func apply(_ events: [[String: Any]], center: UNUserNotificationCenter, finish: @escaping Completion) {
        // Never include notes or location in lock-screen previews. Purge old
        // delivered alerts if an event is deleted or its reminder is disabled.
        let active = Set(events.compactMap { item -> String? in
            guard let lead = item["reminderMinutes"] as? Int, lead >= 0 else { return nil }
            return item["id"] as? String
        })
        let planned = ReminderPlan.upcoming(events: events).map(request)
        let identifiers = Set(planned.map(\.identifier))
        center.getDeliveredNotifications { delivered in
            let removed = delivered.compactMap { alert -> String? in
                let key = alert.request.identifier
                guard key.hasPrefix(self.prefix) else { return nil }
                let id = key.dropFirst(self.prefix.count).prefix(while: { $0 != "." })
                return active.contains(String(id)) ? nil : key
            }
            if !removed.isEmpty { center.removeDeliveredNotifications(withIdentifiers: removed) }
            center.getPendingNotificationRequests { existing in
                let old = Dictionary(uniqueKeysWithValues: existing.map { ($0.identifier, $0) })
                let obsolete = old.keys.filter { $0.hasPrefix(self.prefix) && !identifiers.contains($0) }
                if !obsolete.isEmpty { center.removePendingNotificationRequests(withIdentifiers: obsolete) }
                // Adding a request with the same identifier replaces it. Avoid
                // resubmitting unchanged alerts on every activation.
                let changed = planned.filter { new in
                    guard let previous = old[new.identifier],
                          let oldTrigger = previous.trigger as? UNCalendarNotificationTrigger,
                          let newTrigger = new.trigger as? UNCalendarNotificationTrigger else { return true }
                    return previous.content.title != new.content.title ||
                        previous.content.body != new.content.body ||
                        oldTrigger.dateComponents != newTrigger.dateComponents
                }
                DispatchQueue.main.async {
                    self.schedule(changed, center: center, finish: finish)
                }
            }
        }
    }

    private func schedule(_ requests: [UNNotificationRequest], center: UNUserNotificationCenter,
                          finish: @escaping Completion) {
        guard !requests.isEmpty else { finish("authorized"); return }
        var remaining = requests.count
        var failed = false
        for request in requests {
            center.add(request) { error in
                DispatchQueue.main.async {
                    remaining -= 1
                    if error != nil { failed = true }
                    if remaining == 0 { finish(failed ? "error" : "authorized") }
                }
            }
        }
    }
}
