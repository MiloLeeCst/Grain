"""Offline release acceptance with a synthetic book. Never access the default DB."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

binary = Path(sys.argv[1]).resolve(strict=True)
with tempfile.TemporaryDirectory(prefix="grain-balance-") as root:
    def request(op, **kwargs):
        result = subprocess.run([binary, "json"], input=json.dumps(dict(op=op, **kwargs)),
                                text=True, capture_output=True, timeout=12,
                                env=dict(os.environ, XIAOMAN_DATA_DIR=root))
        reply = json.loads(result.stdout)
        assert result.returncode == 0 and reply["ok"], reply
        return reply["data"]

    def expect_totals(expected):
        names = ("assetsCents", "liabilitiesCents", "netAssetsCents", "borrowedCents", "lentCents")
        current = request("balances")
        values = tuple(current[k] for k in names)
        assert values == expected, (values, expected)
        assert current["netAssetsCents"] == sum(
            a["balanceCents"] for a in current["accounts"] if not a.get("excluded"))
    expect_totals((0, 0, 0, 0, 0))
    request("account", name="测试现金", accountKind="asset", opening="2500")
    request("account", name="余额宝", accountKind="savings", opening="300")
    request("account", name="花呗", accountKind="credit", creditLimit="9999", billDay=31, repaymentDay=14)
    request("account", name="京东白条", accountKind="credit", creditLimit="8000", opening="-210.05")
    request("account", name="饭卡", accountKind="prepaid", opening="123.45", excluded=True)
    request("account", name="测试押金", accountKind="receivable", icon="deposit", opening="100")
    request("account", name="测试应付", accountKind="payable", opening="-500")
    request("account", name="测试应收", accountKind="receivable")
    expect_totals((290000, 71005, 218995, 50000, 0))
    def move(flow, left, right, amount):
        return request("transfer", flow=flow, amount=amount, **{"from":left, "to":right})
    move("borrow", "测试应付", "测试现金", "321.10")
    move("repay", "测试现金", "测试应付", "200")
    move("lend", "测试现金", "测试应收", "150")
    move("collect", "测试应收", "测试现金", "50")
    move("", "测试现金", "余额宝", "12.34")
    expect_totals((302110, 83115, 218995, 62110, 10000))
    request("expense", account="花呗", amount="35", category="教育/书籍资料")
    move("repay", "测试现金", "花呗", "22")
    request("income", account="余额宝", amount="1.01", category="投资")
    expect_totals((300011, 84415, 215596, 62110, 10000))
    stats = request("stats")
    assert (stats["incomeCents"], stats["expenseCents"]) == (101, 3500)
    assert (Path(root) / "xiaoman.sqlite3").exists()
    print("PASS · net assets, opening balances, credit limits, deposits, exclusions, principal and returns")
