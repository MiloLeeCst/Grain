#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# == 0 ]]; then
    scratch=$(mktemp -d)
    trap 'rm -rf "$scratch"' EXIT
    swift build --scratch-path "$scratch" --product xiaoman-cli
    cli="$scratch/debug/xiaoman-cli"
else
    cli=$1
fi
python3 - "$cli" <<'PY'
"""Exercise real CLI + stdio processes against an isolated database."""
import concurrent.futures
import json
import os
import pathlib
import sqlite3
import subprocess
import sys
import tempfile

executable = pathlib.Path(sys.argv[1]).absolute()

with tempfile.TemporaryDirectory(prefix="xiaoman-agent-tests-") as root:
    env = dict(os.environ, XIAOMAN_DATA_DIR=root)

    def cli(*args, payload=None, fail=False):
        source = json.dumps(payload, ensure_ascii=False) if payload is not None else ""
        process = subprocess.run([executable, *args], env=env, input=source, text=True,
                                 capture_output=True, timeout=10)
        result = json.loads(process.stdout)
        assert process.returncode == int(fail), (args, process.returncode, result)
        assert result["ok"] is (not fail), result
        if fail:
            assert result["error"], result
            return
        return result["data"]

    def request(**fields):
        return cli("json", payload=fields)

    options = cli("options")
    assert "微信" in options["accounts"]
    assert set(options) == {"now","accounts","expenseCategories","incomeCategories","folders",
                            "accountOptions","categoryOptions"}
    assert all(set(a) == {"name","accountKind","icon"} for a in options["accountOptions"])
    by_path = {c["path"]: c for c in options["categoryOptions"]}
    assert by_path["餐饮/日常正餐"]["parentId"] == by_path["餐饮"]["id"]
    assert by_path["奖金/奖学金"]["parentId"] == by_path["奖金"]["id"]
    assert cli("account", "储蓄", "--icon", "icbc", "--opening", "-1.25")["openingCents"] == -125
    assert cli("category", "运动", "--type", "expense")["type"] == "expense"

    amount = cli("expense", "28.50", "--account", "微信", "--category", "餐饮", "--request-id", "meal-1")
    replay = request(op="expense", amount=28.50, account="微信", category="餐饮", requestId="meal-1")
    assert replay["id"] == amount["id"] and amount["amountCents"] == 2850
    cli("json", payload=dict(op="expense", amount=28.51, account="微信", category="餐饮",
                             requestId="meal-1"), fail=True)
    txn = dict(op="income", amount="9999.99", category="工资", account="储蓄", date="2028-02-29T09:01",
               requestId="salary-1", note="二月")
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(lambda _: request(**txn), range(6)))
    assert len({item["id"] for item in results}) == 1
    cli("transfer", "0.01", "--from", "微信", "--to", "支付宝", "--date", "2028-03-01T00:00")
    cli("transfer", "1", "--from", "微信", "--to", "微信", fail=True)
    for bad in ["0","-1","2.345","0.0001","1e4","0x2","NaN","00.00","99999999999999.9"]:
        cli("expense", bad, "--account", "微信", "--category", "餐饮", fail=True)
    cli("expense", "1", "--account", "不存在", "--category", "餐饮", fail=True)
    cli("expense", "1", "--account", "微信", "--category", "工资", fail=True)
    cli("json", payload=dict(op="clear", confirm=True), fail=True)
    cli("json", payload=dict(op="expense", id="123", amount=2, account="微信", category="餐饮"), fail=True)
    txns = cli("list", "transactions", "--from", "2028-02-29", "--to", "2028-02-29", "--query", "二月")
    assert len(txns["items"]) == 1 and txns["items"][0]["amount"] == "9999.99"
    txns = cli("list", "transactions", "--limit", "2")
    assert txns["truncated"] and len(txns["items"]) == 2

    food = cli("category", "工作餐", "--parent", "餐饮", "--type", "expense")
    goods = request(op="category", name="工作餐", parentId=by_path["购物"]["id"], type="expense")
    assert food["parentId"] == by_path["餐饮"]["id"] and food["id"] != goods["id"]
    cli("category", "工作餐", "--parent", "餐饮", "--type", "expense", fail=True)
    cli("category", "层级错误", "--parent-id", food["id"], "--type", "expense", fail=True)
    cli("category", "类型错误", "--parent", "餐饮", "--type", "income", fail=True)
    cli("expense", "1", "--account", "微信", "--category", "工作餐", fail=True)
    cli("expense", "1", "--account", "微信", "--category", "餐饮", "--category-id", food["id"], fail=True)
    cli("income", "1", "--account", "微信", "--category-id", goods["id"], fail=True)
    cli("expense", "1", "--account", "微信", "--category", "餐饮", "--flow", "borrow", fail=True)

    before = cli("balances")
    cli("account", "测试卡", "--account-kind", "savings", "--opening", "1000")
    credit = cli("account", "信用卡", "--account-kind", "credit", "--opening", "-100", "--credit-limit", "9900.50",
                 "--bill-day", "12", "--repayment-day", "28")
    assert (credit["creditLimitCents"],credit["billDay"],credit["repaymentDay"]) == (990050,12,28)
    loan = request(op="account", name="贷款", accountKind="loan", dueDate="2032-02-29", opening="-30")
    assert loan["openingCents"] == -3000 and loan["dueDate"] == "2032-02-29"
    assert cli("account", "借入", "--account-kind", "payable", "--opening", "-20")["icon"] == "borrow"
    assert cli("account", "借出", "--account-kind", "receivable")["icon"] == "lend"
    cli("account", "押金", "--account-kind", "receivable", "--icon", "deposit", "--opening", "80")
    cli("account", "餐卡", "--account-kind", "prepaid", "--opening", "77", "--excluded")
    for bad in [dict(accountKind="unknown"), dict(creditLimit="-1"), dict(creditLimitCents=True),
                dict(creditLimit="12",creditLimitCents=1200), dict(billDay=32), dict(repaymentDay=-1),
                dict(dueDate="2031-02-29"), dict(excluded=1)]:
        cli("json", payload=dict(op="account", name="无效", **bad), fail=True)
    for flow, source, target in [("borrow","测试卡","贷款"), ("repay","借入","测试卡"),
                                 ("lend","借出","测试卡"), ("collect","测试卡","借出"),
                                 ("borrow","信用卡","测试卡"), ("unknown","测试卡","贷款")]:
        cli("transfer", "1", "--from", source, "--to", target, "--flow", flow, fail=True)

    stamp = "2031-02-01T12:34"
    for flow, source, target, amount in [("borrow","贷款","测试卡","200"), ("repay","测试卡","贷款","55"),
                                        ("lend","测试卡","借出","120.06"), ("collect","借出","测试卡","10.01"),
                                        ("repay","测试卡","信用卡","50"), ("borrow","借入","测试卡","60"),
                                        ("","测试卡","押金","15")]:
        row = cli("transfer", amount, "--from", source, "--to", target, "--date", stamp, "--flow", flow)
        assert (row["account"],row["toAccount"],row["flow"]) == (source,target,flow)
    assert len(cli("list", "transactions", "--query", "还款")["items"]) == 2
    cli("expense", "2.50", "--category", "餐饮", "--account", "测试卡", "--date", stamp)
    item = cli("expense", "8.15", "--category", "餐饮/工作餐", "--account", "测试卡", "--date", stamp,
               "--request-id", "meal-branch")
    assert item["categoryPath"] == "餐饮/工作餐" and item["categoryId"] == food["id"]
    replay = request(op="expense", account="测试卡", categoryId=food["id"], date=stamp, amount="8.15",
                     requestId="meal-branch")
    assert replay["id"] == item["id"]
    cli("expense", "6.75", "--category-id", goods["id"], "--account", "测试卡", "--date", stamp)
    cli("income", "28.00", "--category", "奖学金", "--account", "测试卡", "--date", stamp)
    assert len(cli("list", "transactions", "--query", "餐饮/工作餐")["items"]) == 1
    stats = cli("stats", "--from", "2031-02-01", "--to", "2031-02-01", "--account", "测试卡")
    assert (stats["count"],stats["incomeCents"],stats["expenseCents"],stats["netCents"]) == (11,2800,1740,1060)
    assert stats["transferCents"] == 51007
    assert stats["flowCents"] == dict(ordinary=1500,borrow=26000,repay=10500,lend=12006,collect=1001)
    groups = {c["name"]: c for c in stats["categories"]}
    assert groups["餐饮"]["amountCents"] == 1065 and groups["餐饮"]["directCents"] == 250
    assert groups["餐饮"]["children"][0]["amountCents"] == 815
    assert groups["购物"]["amountCents"] == 675 and groups["奖金"]["amountCents"] == 2800
    cli("stats", "--to", "2027-02-29", fail=True)
    cli("stats", "--from", "2031-02-02", "--to", "2031-02-01", fail=True)
    cli("balances", "--account", "无效", fail=True)
    balances = cli("balances")
    assert balances["assetsCents"] == before["assetsCents"] + 124560
    assert balances["liabilitiesCents"] == before["liabilitiesCents"] + 30500
    assert balances["borrowedCents"] == 25500 and balances["lentCents"] == 11005
    assert balances["netAssetsCents"] == balances["assetsCents"] - balances["liabilitiesCents"]
    skipped = cli("balances", "--account", "餐卡")
    assert skipped["assetsCents"] == 0 and skipped["accounts"][0]["balanceCents"] == 7700
    assert len(skipped["accounts"]) == 1 and skipped["accounts"][0]["excluded"] is True

    meeting = cli("event", "月末复盘", "--start", "2027-01-31T23:40", "--repeat", "monthly", "--reminder", "30")
    assert meeting["end"] == "2027-02-01T00:40" and meeting["reminderMinutes"] == 30
    other = request(op="event", title="春游", start="2027-03-31", allDay=True)
    assert other["end"] == "2027-04-01T00:00" and other["warnings"]
    cli("event", "无效日程", "--start", "2027-02-29T00:00", fail=True)
    cli("event", "错误提醒", "--start", "2027-01-31T12:00", "--reminder", "1441", fail=True)
    events = cli("list", "events", "--from", "2027-02-01", "--to", "2027-04-30", "--query", "复盘")
    assert [e["start"] for e in events["items"]] == ["2027-01-31T23:40","2027-03-31T23:40"]
    cli("event", "闰日", "--start", "2028-02-29", "--all-day", "--repeat", "yearly")
    leap = cli("list", "events", "--from", "2028-01-01", "--to", "2032-12-31", "--query", "闰日")
    assert [e["start"] for e in leap["items"]] == ["2028-02-29T00:00","2032-02-29T00:00"]

    page = ["bookmark", "https://example.org/", "--title", "阅读材料", "--folder", "学习"]
    assert cli(*page)["id"] == cli(*page)["id"]
    cli("bookmark", "javascript:alert(1)", "--title", "无效", fail=True)
    pages = cli("list", "bookmarks", "--query", "学习")
    assert len(pages["items"]) == 1 and "icon" not in pages["items"][0]

    messages = [
        dict(id=1, method="initialize", params=dict(protocolVersion="2025-06-18")),
        dict(method="notifications/initialized"),
        dict(id=2, method="tools/list"),
        dict(id=3, method="tools/call", params=dict(name="xiaoman_expense", arguments=dict(
            amount="3.29", account="现金", category="餐饮", note="MCP 测试", requestId="meal-2"))),
        dict(id=4, method="tools/call", params=dict(name="xiaoman_list",
            arguments=dict(entity="transactions", query="MCP"))),
        dict(id=5, method="tools/call", params=dict(name="xiaoman_delete", arguments={})),
        dict(id=6, method="tools/call", params=dict(name="xiaoman_expense", arguments={})),
        dict(id=7, method="tools/call", params=dict(name="xiaoman_transfer", arguments=dict(
            amount="1.23", flow="collect", **{"from":"借出","to":"测试卡"}, requestId="return-1"))),
        dict(id=8, method="tools/call", params=dict(name="xiaoman_balances", arguments=dict(account="借出"))),
        dict(id=9, method="tools/call", params=dict(name="xiaoman_stats", arguments=dict(account="借出"))),
        dict(id=10, method="tools/call", params=dict(name="xiaoman_expense", arguments=dict(
            account="测试卡", category="工作餐", amount="13.50"))),
    ]
    transcript = "".join(json.dumps(dict(m, jsonrpc="2.0")) + "\n" for m in messages)
    process = subprocess.run([executable, "mcp"], input=transcript, text=True, capture_output=True,
                             env=env, check=True, timeout=10)
    replies = [json.loads(line) for line in process.stdout.splitlines()]
    assert [r["id"] for r in replies] == list(range(1,11))
    assert replies[0]["result"]["protocolVersion"] == "2025-06-18"
    tools = {t["name"]:t for t in replies[1]["result"]["tools"]}
    assert len(tools) == 11
    assert tools["xiaoman_stats"]["annotations"]["readOnlyHint"] and tools["xiaoman_balances"]["annotations"]["readOnlyHint"]
    assert "categoryId" in tools["xiaoman_expense"]["inputSchema"]["properties"]
    assert "borrow" in tools["xiaoman_transfer"]["inputSchema"]["properties"]["flow"]["enum"]
    assert not replies[2]["result"]["isError"]
    data = json.loads(replies[3]["result"]["content"][0]["text"])["data"]
    assert len(data["items"]) == 1 and data["items"][0]["amountCents"] == 329
    assert replies[4]["error"]["code"] == -32602 and replies[5]["result"]["isError"]
    assert not replies[6]["result"]["isError"] and replies[9]["result"]["isError"]
    assert json.loads(replies[7]["result"]["content"][0]["text"])["data"]["lentCents"] == 10882
    assert json.loads(replies[8]["result"]["content"][0]["text"])["data"]["flowCents"]["collect"] == 1124
    db_path = pathlib.Path(root) / "xiaoman.sqlite3"
    assert db_path.stat().st_mode & 0o077 == 0
    with sqlite3.connect(db_path) as database:
        assert database.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert database.execute("PRAGMA foreign_key_check").fetchall() == []
        assert database.execute("SELECT COUNT(*) FROM transactions").fetchone() == (16,)
        assert database.execute("SELECT COUNT(*) FROM reminders").fetchone() == (1,)
    database.close()
    for key, src, dst in [("repay", "测试卡", "贷款"), ("collect", "借出", "测试卡")]:
        args = ["transfer", "300", "--from", src, "--to", dst, "--flow", key, "--request-id", "warn-"+key]
        first = cli(*args)
        assert first["warnings"] and cli(*args)["id"] == first["id"]
print("PASS · CLI, two-level categories, debt flows, balances, statistics, JSON, retries, concurrency, recurrence, bookmarks, MCP and SQLite")
PY
