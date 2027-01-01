import Foundation

extension Database {
    func initializeSchema() throws {
        try transaction(writing: true) {
            // Read the version *after* acquiring the write lock. The app and
            // the CLI can be the first process to open an older database.
            switch try query("PRAGMA user_version").first?["user_version"] as? Int {
            case 4: return
            case 3: try migrateReminders()
            case 1, 2:
                let columns = try query("PRAGMA table_info(accounts)")
                if !columns.contains(where: { $0["name"] as? String == "icon" }) {
                    try query("ALTER TABLE accounts ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
                }
                try migrateLedger()
                try migrateReminders()
                try query("UPDATE settings SET revision=revision+1 WHERE id=1")
            case 0:
                try query(createAccounts)
                try query(createCategories)
                try query(createTransactions)
                for statement in transactionIndexes + otherTables { try query(statement) }
                try query("INSERT INTO settings (id,theme,revision) VALUES (1,'system',0)")
                try seed()
            default: throw StoreError("数据库版本不兼容，请更新 Grain 后重试。")
            }
            try query("PRAGMA user_version = 4")
        }
    }

    private func migrateReminders() throws {
        try query("ALTER TABLE reminders RENAME TO oldReminders")
        try query(createReminders)
        try query("INSERT INTO reminders(eventId,minutes) SELECT eventId,minutes FROM oldReminders")
        try query("DROP TABLE oldReminders")
    }

    private func migrateLedger() throws {
        for definition in accountFields {
            try query("ALTER TABLE accounts ADD COLUMN \(definition)")
        }

        // Rebuild both tables together to replace UNIQUE(type,name) without
        // disabling foreign keys. The original tables survive until the last
        // transaction has been copied with its old id and category reference.
        try query("ALTER TABLE transactions RENAME TO oldTransactions")
        try query("ALTER TABLE categories RENAME TO oldCategories")
        try query(createCategories)
        try query(createTransactions)
        let old = try query("""
            SELECT c.*, EXISTS(SELECT 1 FROM oldTransactions WHERE categoryId=c.id)
                OR EXISTS(SELECT 1 FROM agentRequests WHERE entity='category' AND recordId=c.id) AS inUse
            FROM oldCategories c ORDER BY c.rowid
            """)
        try seedCategories(reusing: old)
        try query("""
            INSERT INTO transactions (id,type,amountCents,categoryId,accountId,toAccountId,date,note)
            SELECT id,type,amountCents,categoryId,accountId,toAccountId,date,note
            FROM oldTransactions ORDER BY rowid
            """)
        try query("DROP TABLE oldTransactions")
        try query("DROP TABLE oldCategories")
        for statement in transactionIndexes { try query(statement) }
    }

    func seed() throws {
        for (name, icon) in [("现金","cash"), ("微信","wechat"), ("支付宝","alipay"), ("银行卡","bank")] {
            try query("INSERT INTO accounts (id,name,openingCents,icon) VALUES (?,?,0,?)", [newID(), name, icon])
        }
        try seedCategories()
    }

    func resetRecords() throws {
        // Reminders cascade on deletion of their event. Idempotency tokens only
        // refer to the current data set, not to a previous import.
        for table in ["library", "agentRequests", "events", "transactions", "categories", "accounts"] {
            try query("DELETE FROM \(table)")
        }
    }
}

func newID() -> String { UUID().uuidString.lowercased() }

private let accountFields = [
    "accountKind TEXT NOT NULL DEFAULT 'asset' CHECK (accountKind IN ('asset','savings','credit','prepaid','loan','receivable','payable'))",
    "creditLimitCents INTEGER NOT NULL DEFAULT 0 CHECK (creditLimitCents BETWEEN 0 AND 9999999999999)",
    "billDay INTEGER NOT NULL DEFAULT 0 CHECK (billDay BETWEEN 0 AND 31)",
    "repaymentDay INTEGER NOT NULL DEFAULT 0 CHECK (repaymentDay BETWEEN 0 AND 31)",
    "dueDate TEXT NOT NULL DEFAULT ''",
    "excluded INTEGER NOT NULL DEFAULT 0 CHECK (excluded IN (0,1))"
]

private let createAccounts = """
    CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        openingCents INTEGER NOT NULL CHECK (openingCents BETWEEN -9999999999999 AND 9999999999999),
        icon TEXT NOT NULL DEFAULT '',
        \(accountFields.joined(separator: ", "))
    ) STRICT
    """

// SQL NULL denotes a root, exposed as "" like the other optional identifiers.
// The self-reference is checked at statement end so clearing all rows is atomic.
private let createCategories = """
    CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL COLLATE NOCASE,
        type TEXT NOT NULL CHECK (type IN ('expense','income')),
        icon TEXT NOT NULL,
        parentId TEXT CHECK (parentId IS NULL OR parentId <> id),
        UNIQUE(id,type), UNIQUE(type,parentId,name),
        FOREIGN KEY (parentId,type) REFERENCES categories(id,type)
    ) STRICT
    """

private let createTransactions = """
    CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
        amountCents INTEGER NOT NULL CHECK (amountCents BETWEEN 1 AND 9999999999999),
        categoryId TEXT,
        accountId TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
        toAccountId TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
        date TEXT NOT NULL,
        note TEXT NOT NULL,
        flow TEXT NOT NULL DEFAULT '' CHECK (flow='' OR (type='transfer' AND flow IN ('borrow','repay','lend','collect'))),
        FOREIGN KEY (categoryId,type) REFERENCES categories(id,type) ON DELETE RESTRICT,
        CHECK ((type='transfer' AND categoryId IS NULL AND toAccountId IS NOT NULL AND toAccountId != accountId)
            OR (type!='transfer' AND categoryId IS NOT NULL AND toAccountId IS NULL))
    ) STRICT
    """

private let transactionIndexes = [
    "CREATE UNIQUE INDEX category_roots ON categories(type,name) WHERE parentId IS NULL",
    "CREATE INDEX transactions_date ON transactions(date)",
    "CREATE INDEX transactions_category ON transactions(categoryId)",
    "CREATE INDEX transactions_account ON transactions(accountId)",
    "CREATE INDEX transactions_target ON transactions(toAccountId)"
]

private let createReminders = """
    CREATE TABLE reminders (
        eventId TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
        minutes INTEGER NOT NULL CHECK (minutes BETWEEN 0 AND 1440)
    ) STRICT
    """

private let otherTables = [
    """
    CREATE TABLE events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        start TEXT NOT NULL,
        end TEXT NOT NULL CHECK (end > start),
        location TEXT NOT NULL,
        note TEXT NOT NULL,
        color TEXT NOT NULL CHECK (color IN ('green','blue','orange','purple','pink')),
        allDay INTEGER NOT NULL CHECK (allDay IN (0,1)),
        repeat TEXT NOT NULL CHECK (repeat IN ('none','daily','weekly','monthly','yearly'))
    ) STRICT
    """,
    "CREATE INDEX events_start ON events(start)",
    createReminders,
    """
    CREATE TABLE settings (
        id INTEGER PRIMARY KEY CHECK (id=1),
        theme TEXT NOT NULL CHECK (theme IN ('system','light','dark')),
        revision INTEGER NOT NULL CHECK (revision>=0)
    ) STRICT
    """,
    """
    CREATE TABLE library (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        document TEXT NOT NULL
    ) STRICT
    """,
    """
    CREATE TABLE agentRequests (
        requestId TEXT PRIMARY KEY,
        entity TEXT NOT NULL,
        recordId TEXT NOT NULL,
        digest TEXT NOT NULL
    ) STRICT
    """
]
