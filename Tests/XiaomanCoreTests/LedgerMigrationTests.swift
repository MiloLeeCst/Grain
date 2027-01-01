import XCTest
@testable import XiaomanCore

extension StoreTests {
    // Recreate the pre-upgrade ledger inside a disposable test store. Retain
    // unrelated application tables so a migration also has to preserve them.
    private func makeOldLedger(_ version: Int) throws {
        store = nil
        let db = try Database(directory: directory)
        try db.transaction(writing: true) {
            for name in ["transactions", "categories", "accounts"] {
                try db.query("DROP TABLE \(name)")
            }
            let icon = version == 1 ? "" : ", icon TEXT NOT NULL DEFAULT ''"
            try db.query("""
                CREATE TABLE accounts (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
                    openingCents INTEGER NOT NULL CHECK (openingCents BETWEEN -9999999999999 AND 9999999999999)
                    \(icon)
                ) STRICT
                """)
            try db.query("""
                CREATE TABLE categories (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE,
                    type TEXT NOT NULL CHECK(type IN ('expense','income')), icon TEXT NOT NULL,
                    UNIQUE(type,name), UNIQUE(id,type)
                ) STRICT
                """)
            try db.query("""
                CREATE TABLE transactions (
                    id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('expense','income','transfer')),
                    amountCents INTEGER NOT NULL CHECK(amountCents BETWEEN 1 AND 9999999999999),
                    categoryId TEXT, accountId TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
                    toAccountId TEXT REFERENCES accounts(id) ON DELETE RESTRICT, date TEXT NOT NULL, note TEXT NOT NULL,
                    FOREIGN KEY (categoryId,type) REFERENCES categories(id,type) ON DELETE RESTRICT,
                    CHECK ((type='transfer' AND categoryId IS NULL AND toAccountId IS NOT NULL AND toAccountId != accountId)
                        OR (type!='transfer' AND categoryId IS NOT NULL AND toAccountId IS NULL))
                ) STRICT
                """)
            try db.query("CREATE INDEX transactions_date ON transactions(date)")
            try db.query("CREATE INDEX transactions_category ON transactions(categoryId)")
            try db.query("CREATE INDEX transactions_account ON transactions(accountId)")
            try db.query("CREATE INDEX transactions_target ON transactions(toAccountId)")
            try db.query("UPDATE settings SET revision=23, theme='dark'")
            let source = newID(), target = newID()
            try db.query("INSERT INTO accounts(id,name,openingCents) VALUES (?, '旧卡', -2500),(?, '现金', 100)",
                         [source, target])
            if version == 2 {
                try db.query("UPDATE accounts SET icon='bank' WHERE id=?", [source])
            }
            let old = [
                ("餐饮","expense","coffee"), ("交通","expense","car"), ("居住","expense","home"),
                ("购物","expense","bag"), ("工作","expense","game"), ("咖啡","expense","coffee"),
                ("工资","income","wallet"), ("水果","expense","cart"), ("自创分类","income","chart"),
                ("icloud","expense","phone")
            ]
            for (name,type,icon) in old {
                let id = newID()
                try db.query("INSERT INTO categories VALUES (?,?,?,?)", [id,name,type,icon])
                if ["餐饮","交通","水果","工资"].contains(name) {
                    try db.query("INSERT INTO transactions VALUES (?,?,130,?,?,NULL,'2026-10-30T18:30',?)",
                                 [newID(),type,id,source,"旧账-" + name])
                }
                if name == "咖啡" {
                    try db.query("INSERT INTO agentRequests VALUES ('custom','category',?,'example')", [id])
                }
            }
            try db.query("INSERT INTO transactions VALUES (?,'transfer',100,NULL,?,?,'2026-10-30T18:30','历史转账')",
                         [newID(),source,target])
            try db.query("PRAGMA user_version=\(version)")
        }
    }

    func testUpgradeFromV1KeepsOldLedger() throws { try checkUpgrade(1) }
    func testUpgradeFromV2KeepsOldLedger() throws { try checkUpgrade(2) }

    private func checkUpgrade(_ version: Int) throws {
        try makeOldLedger(version)
        let inspect = try Database(directory: directory)
        let oldCategories = try inspect.query("SELECT * FROM categories ORDER BY rowid")
        let bills = try inspect.query("""
            SELECT id,type,amountCents,coalesce(categoryId,'') AS categoryId,accountId,
                   coalesce(toAccountId,'') AS toAccountId,date,note,'' AS flow
            FROM transactions ORDER BY date DESC,rowid DESC
            """)
        store = try Store(directory: directory)
        XCTAssertEqual(try inspect.query("PRAGMA user_version").first?["user_version"] as? Int, 4)
        XCTAssertTrue(try inspect.query("PRAGMA foreign_key_check").isEmpty)
        XCTAssertEqual(try snapshot()["revision"] as? Int, 24)
        XCTAssertEqual((try snapshot()["settings"] as? Record)?["theme"] as? String, "dark")
        XCTAssertEqual(try rows("transactions") as NSArray, bills as NSArray)
        let accounts = try rows("accounts")
        XCTAssertEqual(accounts.count, 2)
        XCTAssertEqual(accounts.first?["openingCents"] as? Int, -2500)
        XCTAssertEqual(accounts.first?["icon"] as? String, version == 1 ? "" : "bank")
        XCTAssertEqual(accounts.first?["accountKind"] as? String, "asset")
        XCTAssertEqual(accounts.first?["excluded"] as? Bool, false)
        let categories = try rows("categories")
        XCTAssertFalse(categories.contains { $0["name"] as? String == "居住" })
        for row in oldCategories where row["name"] as? String != "居住" {
            let migrated = try XCTUnwrap(categories.first { $0["id"] as? String == row["id"] as? String })
            for field in ["name","icon","type"] {
                XCTAssertEqual(migrated[field] as? String, row[field] as? String)
            }
        }
        let food = try XCTUnwrap(categories.first?["id"] as? String)
        XCTAssertEqual(try category("水果")["parentId"] as? String, food)
        XCTAssertEqual(try category("交通")["parentId"] as? String, "")
        XCTAssertNotEqual(try category("交通出行")["id"] as? String, try category("交通")["id"] as? String)
        XCTAssertEqual(try category("咖啡")["id"] as? String,
                       try inspect.query("SELECT recordId FROM agentRequests").first?["recordId"] as? String)
        XCTAssertThrowsError(try call(["op":"delete","entity":"category","id":try category("交通")["id"]!]))
        _ = try call(["op":"delete","entity":"category","id":try category("汽车")["id"]!])
        _ = try save("category",["id":food, "name":"饮食"])
        let afterEdits = try snapshot()
        store = try Store(directory: directory)
        XCTAssertEqual(try snapshot() as NSDictionary, afterEdits as NSDictionary)
        _ = try call(["op":"restore","data":afterEdits])
        XCTAssertEqual(try rows("transactions") as NSArray, bills as NSArray)
    }

    func testMigrationFailureRollsBackSchemaRowsAndRevision() throws {
        try makeOldLedger(1)
        let db = try Database(directory: directory)
        let oldBills = try db.query("SELECT * FROM transactions ORDER BY rowid")
        let oldCategories = try db.query("SELECT * FROM categories ORDER BY rowid")
        // Fail the last schema step after copying the rows.
        try db.query("CREATE INDEX category_roots ON settings(revision)")
        XCTAssertThrowsError(try Store(directory: directory))
        XCTAssertEqual(try db.query("PRAGMA user_version").first?["user_version"] as? Int, 1)
        XCTAssertEqual(try db.revision(), 23)
        XCTAssertEqual(try db.query("SELECT * FROM transactions ORDER BY rowid") as NSArray, oldBills as NSArray)
        XCTAssertEqual(try db.query("SELECT * FROM categories ORDER BY rowid") as NSArray, oldCategories as NSArray)
        let accountColumns = try db.query("PRAGMA table_info(accounts)").compactMap { $0["name"] as? String }
        XCTAssertEqual(accountColumns, ["id","name","openingCents"])
        try db.query("DROP INDEX category_roots")
        store = try Store(directory: directory)
        XCTAssertEqual(try rows("transactions").count, oldBills.count)
    }
}
