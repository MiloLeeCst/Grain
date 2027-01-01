---
name: xiaoman
description: 当用户要求在 Mac 本地 Grain（小满）中记账、登记转账、安排日程、收藏网页、管理账户分类或查询这些记录时使用。仅处理明确指定给 Grain 的请求。
---

# 小满

优先使用已接入的 `xiaoman_*` 本地 MCP 工具。也可以调用 `"$HOME/.local/bin/xiaoman"`。两种入口共享同一数据库，一次操作只走一种入口。无需启动窗口。

调用 MCP 时将下文的 `op` 转为工具名 `xiaoman_<操作名>`，从参数中移除 `op`。解析 `content[0].text` 里的 JSON，核验 `ok`。

先用 `options` 查询本机时间、账户、收支分类及分组名，必要时运行 `help`。把用户明确交代的记录写入 Grain。根据内容选择已有分类，账户不明确且没有用户指定的默认账户时先询问。借款与退款不能直接当成普通收入。不要自行补录历史数据。

命令行调用时用 `json` 子命令，把单个 UTF-8 JSON 对象写入标准输入。用 JSON 序列化用户的文字，不把备注等内容拼成 shell 命令。下面是字段示例，日期按用户所说的本地时间填写。

```json
{"op":"expense","amount":"28.50","account":"微信","category":"餐饮","note":"午饭","requestId":"<本次请求的 UUID>"}
```

```json
{"op":"event","title":"读书","start":"2027-01-02T19:00","end":"2027-01-02T20:00","repeat":"weekly","reminder":15,"requestId":"<本次请求的 UUID>"}
```

- `income` 与 `expense` 格式一致。金额用元，至多两位小数，返回的 `amountCents` 为分。未指定日期的即时账单可省略 `date`。
- 用 `options` 的 `categoryOptions` 确认收支类型与层级。记账时 `category` 用唯一名称或完整路径，例如 `餐饮/日常正餐`。有重名时明确所属一级分类，也可改传 `categoryId`。新增二级分类时给 `category` 操作指定同类型一级分类的 `parent` 名称或 `parentId`。
- `transfer` 使用 `from` 和 `to` 账户名，不传分类。普通转账省略 `flow`。先查 `accountOptions` 的 `accountKind`。借入 `borrow` 从贷款或应付转至资金账户，还款 `repay` 从资金转至信用、贷款或应付，借出 `lend` 从资金转至应收，收回 `collect` 从应收转至资金。资金包括 `asset`、`savings`、`prepaid`。方向或账户有疑问先确认，不自行降为普通转账。
- 仅在用户要求时新建账户。信用、贷款、应付、应收分别用 `credit`、`loan`、`payable`、`receivable`。应收默认图标 `lend` 是个人借出，押金用 `deposit`、其他应收用 `receivable` 图标。`opening` 欠款用负数，已经包含在期初余额中的流水不重复记。
- 查询收支、分类、借还款发生额用 `stats`，可传 `account`、`from` 和 `to`。一级金额已含子类，转账和借还款发生额在 `flowCents` 单列。查余额或当前未还金额用 `balances`，仅需一个账户时传 `account`。总数排除 `excluded` 账户。`borrowedCents` 合计贷款和应付的欠款，`lentCents` 汇总应收正余额，排除押金与其他应收图标。所有 Cents 金额均为分。
- `allDay: true` 的日期只写年月日。单日活动省略 `end`，多日活动的结束日期不包含当天。系统提醒需在Grain 设置中允许通知。
- `bookmark` 使用 `title`、`url` 和可选的 `folder`、`note`。只在用户要求时新建分组。
- 使用 `list` 并传入 `entity`，取值 `transactions`、`events` 或 `bookmarks`。用 `query`、`from` 和 `to` 限定范围，起止日期都包含。网页不传日期。注意 `truncated`，禁止用部分结果推断总额。
- 每次新增账单或日程生成新的 `requestId`，重试沿用同一编号和参数。仅在 `ok` 为 true 后报告成功，简要核对返回的金额、账户或时间，并说明 `warnings`。
- 只查询用户任务所需信息。编辑、删除和恢复留在 Grain 窗口完成。不要直接写 SQLite。详细参数见 `~/Applications/Grain.app/Contents/Resources/Agent/README.md`。
