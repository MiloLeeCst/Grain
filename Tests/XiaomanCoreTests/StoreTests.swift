import XCTest
@testable import XiaomanCore

final class StoreTests: XCTestCase {
    var directory: URL!
    var store: Store!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("xiaoman-\(UUID().uuidString)")
        store = try Store(directory: directory)
    }

    override func tearDownWithError() throws {
        store = nil
        if let directory { try? FileManager.default.removeItem(at: directory) }
    }

    func call(_ request: Record, on alternate: Store? = nil) throws -> Record {
        let result = try (alternate ?? store).handle(request)
        return try XCTUnwrap(result as? Record)
    }

    func snapshot(on alternate: Store? = nil) throws -> Record {
        try call(["op": "snapshot"], on: alternate)
    }

    func rows(_ key: String, on alternate: Store? = nil) throws -> [Record] {
        try XCTUnwrap(try snapshot(on: alternate)[key] as? [Record])
    }

    @discardableResult
    func save(_ entity: String, _ data: Record, token: String? = nil) throws -> Record {
        var request: Record = ["op": "save", "entity": entity, "data": data]
        if let token { request["requestId"] = token }
        return try call(request)
    }

    func expense() throws -> Record {
        let account = try XCTUnwrap(rows("accounts").first?["id"] as? String)
        let category = try XCTUnwrap(rows("categories").first?["id"] as? String)
        return ["type":"expense", "accountId":account, "amountCents":2405,
                "date":"2028-02-29T23:59", "categoryId":category, "note":"宵夜"]
    }

    private var event: Record {
        ["title":"读书", "start":"2026-12-31T19:00", "end":"2026-12-31T20:30",
         "repeat":"weekly", "reminderMinutes":15, "allDay":false]
    }

    func testBuildsUseSeparateDefaultFolders() throws {
        if let override = ProcessInfo.processInfo.environment["XIAOMAN_DATA_DIR"], override.hasPrefix("/") {
            XCTAssertEqual(XiaomanPaths.directory.standardizedFileURL.path, URL(fileURLWithPath:override).standardizedFileURL.path)
            return
        }
        #if DEBUG
        XCTAssertEqual(XiaomanPaths.directory.lastPathComponent, "Grain-Debug")
        #else
        XCTAssertEqual(XiaomanPaths.directory.lastPathComponent, "小满")
        #endif
    }

    func testSchemaSeedsAndPersists() throws {
        XCTAssertEqual(try rows("accounts").compactMap { $0["name"] as? String }, ["现金", "微信", "支付宝", "银行卡"])
        XCTAssertTrue(try rows("categories").contains { $0["name"] as? String == "工资" })
        XCTAssertTrue(try rows("events").isEmpty)
        XCTAssertTrue(try rows("transactions").isEmpty)
        XCTAssertEqual(try snapshot()["revision"] as? Int, 0)

        var saved = try save("transaction", expense())
        XCTAssertEqual(saved["toAccountId"] as? String, "")
        saved["amountCents"] = 1098
        _ = try save("transaction", saved)
        let reopened = try Store(directory: directory)
        XCTAssertEqual(try rows("transactions", on: reopened).first?["amountCents"] as? Int, 1098)
        XCTAssertEqual(try call(["op":"revision"], on: reopened)["revision"] as? Int, 2)
        _ = try call(["op":"delete","entity":"transaction","id":saved["id"]!], on: reopened)
        XCTAssertTrue(try rows("transactions").isEmpty)
        XCTAssertThrowsError(try save("transaction", saved), "Updating a deleted record must fail")
    }

    func testChangesDuringConfirmationCannotBeClearedOrOverwritten() throws {
        let backup = try snapshot()
        let revision = try XCTUnwrap(backup["revision"] as? Int)
        let other = try Store(directory: directory)
        let request: Record = ["op":"save","entity":"transaction","data":try expense()]
        _ = try call(request, on: other)
        XCTAssertThrowsError(try call(["op":"clear","confirm":true,"revision":revision]))
        XCTAssertThrowsError(try call(["op":"restore","data":backup,"revision":revision]))
        XCTAssertEqual(try rows("transactions").count, 1)
        _ = try call(["op":"restore","data":backup,"revision":revision + 1])
        XCTAssertTrue(try rows("transactions").isEmpty)
    }

    func testAppearanceAndReminderReadsDoNotChangeData() throws {
        _ = try call(["op":"theme","theme":"dark"])
        let scheduled = try save("event", event)
        var silent = event
        silent["reminderMinutes"] = -1
        _ = try save("event", silent)
        let before = try snapshot()
        XCTAssertEqual(try store.handle(["op":"appearance"]) as? String, "dark")
        let rows = try XCTUnwrap(store.handle(["op":"reminderEvents"]) as? [Record])
        XCTAssertEqual(rows.count, 1)
        XCTAssertEqual(rows.first?["id"] as? String, scheduled["id"] as? String)
        XCTAssertEqual(try snapshot() as NSDictionary, before as NSDictionary)
    }

    func testTransferAndReferentialIntegrity() throws {
        var data = try expense()
        let categoryId = data["categoryId"]!
        let second = try save("account", ["name":"备用金", "openingCents":-1200])
        let destination = second["id"]!
        XCTAssertEqual(second["openingCents"] as? Int, -1200)
        data["type"] = "transfer"
        data["categoryId"] = ""
        data["toAccountId"] = data["accountId"]
        XCTAssertThrowsError(try save("transaction", data))
        data["toAccountId"] = destination
        let transfer = try save("transaction", data)
        XCTAssertEqual(transfer["categoryId"] as? String, "")
        for id in [destination, data["accountId"]!] {
            XCTAssertThrowsError(try call(["op":"delete","entity":"account","id":id]))
        }
        _ = try call(["op":"delete","entity":"transaction","id":transfer["id"]!])
        _ = try call(["op":"delete","entity":"account","id":destination])
        data["type"] = "income"
        data["toAccountId"] = ""
        data["categoryId"] = categoryId
        XCTAssertThrowsError(try save("transaction", data))
        data["type"] = "expense"
        _ = try save("transaction", data)
        XCTAssertThrowsError(try call(["op":"delete","entity":"category","id":categoryId]))
    }

    func testCategoriesAndValidation() throws {
        var saved = try save("category", ["name":"  慈善  ", "type":"expense"])
        XCTAssertEqual(saved["name"] as? String, "慈善")
        XCTAssertThrowsError(try save("category", ["name":"慈善","type":"expense"]))
        _ = try save("category", ["name":"慈善","type":"income"])
        saved["name"] = "公益"
        XCTAssertEqual(try save("category", saved)["name"] as? String, "公益")
        saved["type"] = "income"
        XCTAssertThrowsError(try save("category", saved))
        _ = try call(["op":"delete","entity":"category","id":saved["id"]!])
        XCTAssertThrowsError(try save("account", ["name":"\n "]))
        XCTAssertThrowsError(try save("account", ["name":"现金"]))
        XCTAssertThrowsError(try save("account", ["name":"可疑\0字符"]))
        var data = try expense()
        for amount: Any in [0,-1,true,23.9,"1.23",10_000_000_000_000,NSNull()] as [Any] {
            data["amountCents"] = amount
            XCTAssertThrowsError(try save("transaction", data))
        }
        data["amountCents"] = 1
        for invalid in ["2026-02-29T10:00","2028-02-29T00:60","2028-02-29T24:00","2028-11-31T09:00",
                        "2028-02-09 09:00","2028-02-09T8:00","2028-02-09T08:00Z","0000-01-01T00:00"] {
            data["date"] = invalid
            XCTAssertThrowsError(try save("transaction", data))
        }
        XCTAssertTrue(try rows("transactions").isEmpty)
    }

    func testUpgradeReminderMinutes() throws {
        var row = try save("event", event)
        store = nil
        do {
            let db = try Database(directory: directory)
            try db.query("ALTER TABLE reminders RENAME TO fixture")
            try db.query("CREATE TABLE reminders(eventId TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,minutes INTEGER NOT NULL CHECK(minutes IN (0,5,15,60,1440))) STRICT")
            try db.query("INSERT INTO reminders SELECT * FROM fixture")
            try db.query("DROP TABLE fixture")
            try db.query("PRAGMA user_version=3")
        }
        store = try Store(directory: directory)
        XCTAssertEqual(try rows("events").first?["reminderMinutes"] as? Int,15)
        for lead in [7,45,30] {
            row["reminderMinutes"] = lead
            _ = try save("event",row)
            store = try Store(directory: directory)
            XCTAssertEqual(try rows("events").first?["reminderMinutes"] as? Int,lead)
        }
    }

    func testEventAndReminderLifecycle() throws {
        var saved = try save("event", event)
        XCTAssertEqual(saved["reminderMinutes"] as? Int, 15)
        XCTAssertEqual(saved["repeat"] as? String, "weekly")
        let revision = try snapshot()["revision"] as? Int
        saved["reminderMinutes"] = 1441
        saved["title"] = "这次修改不能生效"
        XCTAssertThrowsError(try save("event", saved))
        XCTAssertEqual(try rows("events").first?["title"] as? String, "读书")
        XCTAssertEqual(try snapshot()["revision"] as? Int, revision)
        saved["reminderMinutes"] = 0
        saved["allDay"] = true
        XCTAssertThrowsError(try save("event", saved))
        saved["start"] = "2026-12-31T00:00"
        saved["end"] = "2026-12-31T00:00"
        XCTAssertThrowsError(try save("event", saved))
        saved["end"] = "2027-01-01T00:00"
        saved["repeat"] = "yearly"
        saved = try save("event", saved)
        XCTAssertEqual(saved["allDay"] as? Bool, true)
        XCTAssertEqual(saved["reminderMinutes"] as? Int, 0)
        saved["reminderMinutes"] = -1
        XCTAssertEqual(try save("event", saved)["reminderMinutes"] as? Int, -1)
        saved["reminderMinutes"] = 1440
        _ = try save("event", saved)
        _ = try call(["op":"delete","entity":"event","id":saved["id"]!])
        XCTAssertTrue(try rows("events").isEmpty)
        let inspect = try Database(directory: directory)
        XCTAssertTrue(try inspect.query("SELECT * FROM reminders").isEmpty)
    }

    func testJSONBackupRoundTripAndRollback() throws {
        _ = try save("transaction", expense())
        _ = try save("transaction", expense())
        _ = try save("event", event)
        _ = try call(["op":"theme","theme":"dark"])
        let data = try JSONSerialization.data(withJSONObject: snapshot())
        var backup = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? Record)
        XCTAssertThrowsError(try call(["op":"clear"]))
        XCTAssertThrowsError(try call(["op":"clear","confirm":1]))
        _ = try call(["op":"clear","confirm":true])
        _ = try call(["op":"theme","theme":"light"])
        XCTAssertTrue(try rows("transactions").isEmpty)
        _ = try call(["op":"restore","data":backup])
        let final = try snapshot()
        XCTAssertGreaterThan(final["revision"] as! Int, backup["revision"] as! Int)
        backup["revision"] = final["revision"]
        XCTAssertEqual(backup as NSDictionary, final as NSDictionary)

        var broken = try XCTUnwrap(backup["events"] as? [Record])
        broken[0]["reminderMinutes"] = -2
        backup["events"] = broken
        backup["settings"] = ["theme":"light"]
        XCTAssertThrowsError(try call(["op":"restore","data":backup]))
        XCTAssertEqual(try snapshot() as NSDictionary, final as NSDictionary)
        backup["events"] = []
        backup["accounts"] = []
        XCTAssertThrowsError(try call(["op":"restore","data":backup]))
        XCTAssertEqual(try snapshot() as NSDictionary, final as NSDictionary)
    }

    func testRequestReplayFromIndependentConnections() throws {
        let token = UUID().uuidString
        let data = try expense()
        let saved = try save("transaction", data, token: token)
        let second = try Store(directory: directory)
        let request: Record = ["op":"save","entity":"transaction","data":data,"requestId":token]
        XCTAssertEqual(saved as NSDictionary, try call(request, on: second) as NSDictionary)
        XCTAssertEqual(try rows("transactions").count, 1)
        XCTAssertEqual(try snapshot()["revision"] as? Int, 1)
        var conflict = data
        conflict["amountCents"] = 1
        XCTAssertThrowsError(try save("transaction", conflict, token:token))
        _ = try call(["op":"delete","entity":"transaction","id":saved["id"]!])
        XCTAssertThrowsError(try call(request, on:second))
        XCTAssertTrue(try rows("transactions").isEmpty)
    }

    func testCSVQuotingAndFormulaSafety() throws {
        var data = try expense()
        data["note"] = "=测试,\"小满\"\n下一行"
        _ = try save("transaction", data)
        let csv = try XCTUnwrap(store.handle(["op":"csv"]) as? String)
        XCTAssertTrue(csv.hasPrefix("\u{FEFF}日期时间,"))
        XCTAssertTrue(csv.contains("\"24.05\""))
        XCTAssertTrue(csv.contains("\"'=测试,\"\"小满\"\"\n下一行\""))
        XCTAssertTrue(csv.hasSuffix("\r\n"))
    }

    func testLibraryAtomicRevisionAndValidation() throws {
        let folder = ["id":UUID().uuidString, "name":"阅读"]
        var link = ["id":UUID().uuidString, "title":"书架", "url":"https://example.org/books",
                    "note":"", "folderId":folder["id"]!, "icon":""]
        var library: Record = ["folders":[folder],"links":[link]]
        let write: Record = ["op":"library","data":library,"revision":0]
        XCTAssertEqual(try call(write)["revision"] as? Int, 1)
        XCTAssertThrowsError(try call(write))
        let backup = try snapshot()
        XCTAssertEqual(backup["library"] as? NSDictionary, library as NSDictionary)
        var incomplete = backup
        incomplete.removeValue(forKey: "library")
        XCTAssertThrowsError(try call(["op":"restore","data":incomplete]))
        XCTAssertEqual(try snapshot() as NSDictionary, backup as NSDictionary)
        for invalid in ["file:///etc/hosts","javascript:alert(1)","https://"," "] {
            link["url"] = invalid
            library["links"] = [link]
            XCTAssertThrowsError(try call(["op":"library","data":library,"revision":1]))
        }
        link["url"] = "https://example.org/"
        link["folderId"] = UUID().uuidString
        library["links"] = [link]
        XCTAssertThrowsError(try call(["op":"library","data":library,"revision":1]))
        XCTAssertEqual(try snapshot() as NSDictionary, backup as NSDictionary)
        _ = try call(["op":"clear","confirm":true])
        XCTAssertEqual((try snapshot()["library"] as? Record)?["links"] as? [String], [])
        _ = try call(["op":"restore","data":backup])
        XCTAssertEqual(try snapshot()["library"] as? NSDictionary, backup["library"] as? NSDictionary)
    }

    func testSimultaneousFirstLaunchAndRepeatedAgentRequest() throws {
        let newDirectory = directory.appendingPathComponent("cold-start")
        let lock = NSLock()
        var ids = Set<String>()
        var failures: [Error] = []
        let request: Record = ["op":"save", "entity":"event", "data":event, "requestId":"replay"]
        DispatchQueue.concurrentPerform(iterations: 8) { _ in
            do {
                let connection = try Store(directory: newDirectory)
                let result = try connection.handle(request) as? Record
                lock.lock()
                defer { lock.unlock() }
                if let id = result?["id"] as? String { ids.insert(id) }
            } catch {
                lock.lock()
                defer { lock.unlock() }
                failures.append(error)
            }
        }
        XCTAssertTrue(failures.isEmpty, failures.map { $0.localizedDescription }.joined(separator:", "))
        XCTAssertEqual(ids.count, 1)
        let reopened = try Store(directory: newDirectory)
        XCTAssertEqual(try rows("events", on: reopened).count, 1)
        XCTAssertEqual(try rows("accounts", on: reopened).count, 4)
        XCTAssertEqual(try snapshot(on: reopened)["revision"] as? Int, 1)
    }
}
