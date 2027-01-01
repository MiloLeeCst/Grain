import XCTest
@testable import XiaomanCore

extension StoreTests {
    private func assertPresets(file: StaticString = #filePath, line: UInt = #line) throws {
        let expected = [
            ("expense", """
                餐饮 日常正餐 外卖 水果
                交通出行 公交 地铁 打车
                购物 日用百货 服饰鞋帽
                租房 房租 水电费
                医疗 门诊
                教育 书籍资料
                娱乐
                运动健身
                汽车
                """),
            ("income", """
                工资
                奖金 奖学金
                投资
                兼职
                其他
                """)
        ]
        var entries = try rows("categories").makeIterator()
        for (type, groups) in expected {
            for group in groups.split(separator: "\n") {
                var parentID = ""
                for name in group.split(separator: " ") {
                    let row = try XCTUnwrap(entries.next(), file: file, line: line)
                    XCTAssertEqual(row["name"] as? String, String(name), file: file, line: line)
                    XCTAssertEqual(row["type"] as? String, type, file: file, line: line)
                    XCTAssertEqual(row["parentId"] as? String, parentID, file: file, line: line)
                    if parentID.isEmpty { parentID = try XCTUnwrap(row["id"] as? String) }
                }
            }
        }
        XCTAssertNil(entries.next(), file: file, line: line)
    }

    func category(_ name: String) throws -> Record {
        try XCTUnwrap(rows("categories").first { $0["name"] as? String == name })
    }

    func testCategoryOrderHierarchyAndPersistence() throws {
        try assertPresets()
        let food = try category("餐饮"), fruit = try category("水果"), car = try category("汽车")
        let income = try category("工资")
        let foodID = try XCTUnwrap(food["id"] as? String)
        let carID = try XCTUnwrap(car["id"] as? String)
        let fruitID = try XCTUnwrap(fruit["id"] as? String)
        let child = try save("category", ["type":"expense", "name":"水果", "parentId":carID])
        XCTAssertThrowsError(try save("category", ["type":"expense", "name":"水果", "parentId":carID]))
        XCTAssertThrowsError(try save("category", ["type":"expense", "name":"水果", "parentId":foodID]))
        XCTAssertThrowsError(try save("category", ["type":"expense", "name":"三级", "parentId":fruitID]))
        XCTAssertThrowsError(try save("category", ["type":"expense", "name":"跨组", "parentId":income["id"]!]))
        XCTAssertThrowsError(try save("category", ["type":"expense", "name":"孤立", "parentId":newID()]))
        XCTAssertThrowsError(try save("category", ["id":foodID, "parentId":foodID]))
        XCTAssertThrowsError(try save("category", ["id":foodID, "parentId":carID]))
        XCTAssertThrowsError(try save("category", ["id":fruitID, "parentId":carID]))
        XCTAssertThrowsError(try call(["op":"delete", "entity":"category", "id":carID]))
        let renamed = try save("category", ["id":fruitID, "name":"新鲜水果"])
        XCTAssertEqual(renamed["parentId"] as? String, foodID)
        _ = try call(["op":"delete", "entity":"category", "id":child["id"]!])
        _ = try call(["op":"delete", "entity":"category", "id":carID])
        let before = try snapshot()
        store = try Store(directory: directory)
        XCTAssertEqual(try snapshot() as NSDictionary, before as NSDictionary)
        XCTAssertEqual(try category("新鲜水果")["id"] as? String, fruitID)
        XCTAssertFalse(try rows("categories").contains { $0["name"] as? String == "汽车" })
        _ = try call(["op":"clear","confirm":true])
        try assertPresets()
    }

    func testAccountMetadataAndValidation() throws {
        let cash = try XCTUnwrap(rows("accounts").first)
        XCTAssertEqual(cash["accountKind"] as? String, "asset")
        XCTAssertEqual(cash["excluded"] as? Bool, false)
        XCTAssertEqual(cash["dueDate"] as? String, "")
        for field in ["creditLimitCents","billDay","repaymentDay"] {
            XCTAssertEqual(cash[field] as? Int, 0)
        }
        let card: Record = ["name":"测试卡", "accountKind":"credit", "openingCents":-732,
                            "creditLimitCents":100000, "billDay":31, "repaymentDay":1,
                            "dueDate":"2028-02-29", "excluded":true]
        let saved = try save("account", card)
        let id = try XCTUnwrap(saved["id"] as? String)
        let updated = try save("account", ["id":id, "name":"信用卡"])
        for key in card.keys where key != "name" {
            XCTAssertEqual(updated[key] as? NSObject, card[key] as? NSObject, key)
        }
        let invalid: [Record] = [
            ["accountKind":"other"], ["creditLimitCents":-1], ["creditLimitCents":true],
            ["creditLimitCents":1.9], ["billDay":32], ["repaymentDay":-1], ["billDay":true],
            ["dueDate":"2027-02-29"], ["dueDate":"2027-5-21"], ["dueDate":"2027-05-01T00:00"],
            ["excluded":1], ["excluded":"false"]
        ]
        for bad in invalid {
            XCTAssertThrowsError(try save("account", bad.merging(["id":id]) { a, _ in a }))
        }
        store = try Store(directory: directory)
        XCTAssertEqual(try rows("accounts").last as NSDictionary?, updated as NSDictionary)
    }

    func testFlowDirectionsAndAccountKindEdits() throws {
        let kinds = ["asset","savings","prepaid","credit","loan","payable","receivable"]
        var ids = [String:String]()
        for kind in kinds {
            let account = try save("account", ["name":kind,"accountKind":kind])
            ids[kind] = try XCTUnwrap(account["id"] as? String)
        }
        let cash = Set(["asset","savings","prepaid"])
        let allowed: [(String, Set<String>, Set<String>)] = [
            ("borrow", ["loan","payable"], cash),
            ("repay", cash, ["credit","loan","payable"]),
            ("lend", cash, ["receivable"]),
            ("collect", ["receivable"], cash)
        ]
        var transfer: Record = ["type":"transfer","amountCents":500,"date":"2027-01-01T12:30"]
        for (flow, source, target) in allowed {
            transfer["flow"] = flow
            for a in kinds {
                transfer["accountId"] = ids[a]
                for b in kinds {
                    transfer["toAccountId"] = ids[b]
                    if source.contains(a) && target.contains(b) {
                        XCTAssertEqual(try save("transaction", transfer)["flow"] as? String, flow)
                    } else {
                        XCTAssertThrowsError(try save("transaction", transfer), "\(flow) \(a) -> \(b)")
                    }
                }
            }
        }
        XCTAssertEqual(try rows("transactions").count, 21)
        var invalid = try expense()
        invalid["flow"] = "borrow"
        XCTAssertThrowsError(try save("transaction", invalid))
        transfer["accountId"] = ids["loan"]
        transfer["toAccountId"] = ids["credit"]
        transfer["flow"] = "unknown"
        XCTAssertThrowsError(try save("transaction", transfer))
        transfer.removeValue(forKey: "flow")
        XCTAssertEqual(try save("transaction", transfer)["flow"] as? String, "")
        XCTAssertThrowsError(try save("account", ["id":ids["asset"]!, "accountKind":"credit"]))
        XCTAssertThrowsError(try save("account", ["id":ids["credit"]!, "accountKind":"asset"]))
        _ = try save("account", ["id":ids["loan"]!, "accountKind":"payable"])
        let snap = try snapshot()
        _ = try call(["op":"restore","data":snap])
        XCTAssertEqual(try rows("transactions") as NSArray, snap["transactions"] as? NSArray)
        let csv = try XCTUnwrap(store.handle(["op":"csv"]) as? String)
        for name in ["借入", "还款", "借出", "收回", "普通转账"] {
            XCTAssertTrue(csv.contains("\"\(name)\""))
        }
    }

    func testUnorderedCategoryRestoreAndCSV() throws {
        _ = try save("transaction", expense())
        var childBill = try expense()
        childBill["categoryId"] = try category("外卖")["id"]
        _ = try save("transaction", childBill)
        let card = try save("account", ["name":"卡", "accountKind":"credit","creditLimitCents":9876,
                                        "excluded":true,"billDay":4,"repaymentDay":23,"dueDate":"2027-03-04"])
        _ = try save("transaction", ["type":"transfer","flow":"repay","amountCents":500,
                                     "accountId":childBill["accountId"]!,"toAccountId":card["id"]!,
                                     "date":"2027-01-01T12:30"])
        let csv = try XCTUnwrap(store.handle(["op":"csv"]) as? String)
        XCTAssertTrue(csv.contains("一级分类,二级分类,流水类型"))
        XCTAssertTrue(csv.contains("\"餐饮\",\"外卖\",\"\""))
        XCTAssertTrue(csv.contains("\"餐饮\",\"\",\"\""))
        XCTAssertTrue(csv.contains("\"还款\""))
        let original = try snapshot()
        XCTAssertEqual(original["version"] as? Int, 2)
        let json = try JSONSerialization.data(withJSONObject: original)
        var shuffled = try XCTUnwrap(JSONSerialization.jsonObject(with: json) as? Record)
        let categories = try XCTUnwrap(shuffled["categories"] as? [Record])
        let roots = categories.filter { $0["parentId"] as? String == "" }
        let leaves = categories.filter { $0["parentId"] as? String != "" }
        shuffled["categories"] = leaves + roots
        _ = try call(["op":"restore","data":shuffled])
        try assertPresets()
        var result = try snapshot()
        result["revision"] = original["revision"]
        XCTAssertEqual(result as NSDictionary, original as NSDictionary)
        let stable = try snapshot()
        var bad = leaves + roots
        bad[0]["parentId"] = newID()
        shuffled["categories"] = bad
        XCTAssertThrowsError(try call(["op":"restore","data":shuffled]))
        bad[0]["parentId"] = bad[1]["id"]
        shuffled["categories"] = bad
        XCTAssertThrowsError(try call(["op":"restore","data":shuffled]))
        shuffled["categories"] = categories
        var bills = try XCTUnwrap(shuffled["transactions"] as? [Record])
        bills[0].removeValue(forKey: "flow")
        shuffled["transactions"] = bills
        XCTAssertThrowsError(try call(["op":"restore","data":shuffled]))
        XCTAssertEqual(try snapshot() as NSDictionary, stable as NSDictionary)
    }

    func testRestoreBackupV1WithFlatCategories() throws {
        let oldAccount = newID(), oldCategory = newID(), oldBill = newID()
        let transaction: Record = ["id":oldBill,"type":"expense","amountCents":800,
                                   "categoryId":oldCategory,"accountId":oldAccount,
                                   "toAccountId":"","date":"2026-12-01T00:00","note":"保留"]
        let backup: Record = [
            "version":1, "settings":["theme":"dark"], "events":[],
            "accounts":[["id":oldAccount,"name":"旧账户","openingCents":-800] as Record],
            "categories":[["id":oldCategory,"name":"旧分类","type":"expense","icon":"other"]],
            "transactions":[transaction]
        ]
        _ = try call(["op":"restore","data":backup])
        store = try Store(directory: directory)
        XCTAssertEqual(try rows("accounts").first?["accountKind"] as? String, "asset")
        XCTAssertEqual(try rows("accounts").first?["openingCents"] as? Int, -800)
        XCTAssertEqual(try rows("categories").count, 1)
        XCTAssertEqual(try rows("categories").first?["parentId"] as? String, "")
        XCTAssertEqual(try rows("transactions").first?["categoryId"] as? String, oldCategory)
        XCTAssertEqual(try rows("transactions").first?["flow"] as? String, "")
    }
}
