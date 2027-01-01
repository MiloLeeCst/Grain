# 让本机 Agent 使用 Grain

Grain 提供命令行、JSON 标准输入和 MCP 标准输入输出三种入口，使用同一个本地数据库。Agent 可以查询记录、新增账单和日程、新增账户与分类、收藏网页。修改、删除、恢复备份和清空仍在桌面客户端内完成。

## 接入方式

安装后，命令路径为 `~/.local/bin/xiaoman`。如果 Agent 的环境变量中没有这个目录，直接使用完整路径。第一次可以只读查询选项。

```sh
"$HOME/.local/bin/xiaoman" options
```

返回的 `data` 包含当前时间、账户名、收入和支出分类名、网页分组名。原有名称列表仍可用。`accountOptions` 增补账户类型和图标，`categoryOptions` 提供分类的 `id`、`type`、`parentId`、`name` 和 `path`。一级分类的 `parentId` 为 `""`。这个查询不含余额、流水、日程和网址。请根据用户的任务缩小查询范围，尽量不要把无关个人数据带进对话。

### 给 Muse 或 GPT 的说明

可以把下面这段话交给有本机终端权限的 Agent。

> 当我明确要求用 Grain 记录或查询时，用本机的 `~/.local/bin/xiaoman`。先运行 `options` 获取当前时间、分类与账户的准确名称。通过 `json` 的标准输入传单条 JSON，金额用元，时间用本地时间。每次新增账单或日程生成一个唯一 requestId，重试时复用原参数和编号。结果中 ok 为 true 才能报告成功，向我说明写入的内容和 warnings。不要直接改数据库。查记录只取我要求的日期和关键词。

普通网页聊天无法直接访问这台 Mac。需要能执行本地命令或连接本地 stdio MCP 的宿主。本机接口不监听网络端口。另行启用的 DeepSeek 对话会将消息发送到 DeepSeek。授权某个第三方 Agent 时，交给它的指令和接口返回的数据仍可能由该 Agent 的服务处理。请只连接可信客户端。

### MCP 配置

支持本地标准输入输出的客户端可将下面的条目合并到现有配置中。把路径里的用户名换成当前 Mac 用户名。命令字段使用绝对路径。

```json
{
  "mcpServers": {
    "xiaoman": {
      "command": "/Users/<用户名>/.local/bin/xiaoman",
      "args": ["mcp"]
    }
  }
}
```

四个只读工具为 `xiaoman_options`、`xiaoman_list`、`xiaoman_stats`、`xiaoman_balances`。七个新增工具为 `xiaoman_expense`、`xiaoman_income`、`xiaoman_transfer`、`xiaoman_event`、`xiaoman_bookmark`、`xiaoman_account` 和 `xiaoman_category`。工具参数等于下文 JSON 请求中去掉 `op` 的部分。返回结果是 JSON 文本，写入失败时 `isError` 也为 true。

## 使用示例

以下新增示例会写入当前数据库。如果只想测试，先在一个新终端窗口中运行以下命令，完成后关闭这个窗口。测试目录独立，提醒也不会触发系统通知。

```sh
export XIAOMAN_DATA_DIR="$(mktemp -d)"
export PATH="$HOME/.local/bin:$PATH"
```

### 记账与日程

```sh
xiaoman expense 28.50 --category 餐饮 --account 微信 --note 午饭 --request-id order-158
xiaoman income 5000 --category 工资 --account 银行卡 --date 2027-01-05T09:00
xiaoman transfer 50 --from 微信 --to 支付宝
xiaoman account 储蓄卡 --opening 100 --icon icbc
xiaoman category 运动 --type expense
xiaoman category 工作餐 --type expense --parent 餐饮
xiaoman expense 22.50 --account 微信 --category 餐饮/工作餐
xiaoman event 读书 --start 2027-01-02T19:00 --repeat weekly --reminder 15
xiaoman event 春游 --start 2027-04-03 --all-day --location 植物园
xiaoman bookmark https://example.org --title 阅读材料 --folder 参考
```

### 借还款与往来账户

```sh
xiaoman account 助学贷款 --account-kind loan --opening -3000 --due-date 2028-08-15
xiaoman account 信用卡 --account-kind credit --credit-limit 10000 --bill-day 10 --repayment-day 28
xiaoman account 借给小林 --account-kind receivable
xiaoman account 租房押金 --account-kind receivable --icon deposit
xiaoman transfer 1200 --flow borrow --from 助学贷款 --to 银行卡
xiaoman transfer 300 --flow repay --from 银行卡 --to 助学贷款
xiaoman transfer 100 --flow lend --from 微信 --to 借给小林
xiaoman transfer 50 --flow collect --from 借给小林 --to 微信
```

期初余额使用带符号的元数。上例已有 3000 元欠款，新增借入 1200 元，归还 300 元，助学贷款账户余额为 −3900 元。不要把已经包含在期初余额里的款项重复记一次。支出、收入和普通转账都可沿用已有用法。

| `flow` | 含义 | `from` | `to` |
| --- | --- | --- | --- |
| 省略或空字符串 | 普通转账 | 任一账户 | 不同账户 |
| `borrow` | 借入 | 贷款或应付 | 资金账户 |
| `repay` | 还款 | 资金账户 | 信用、贷款或应付 |
| `lend` | 借出 | 资金账户 | 应收 |
| `collect` | 收回 | 应收 | 资金账户 |

这里的资金账户包括普通资产 `asset`、储蓄 `savings` 和预付 `prepaid`。信用账户用 `credit`，贷款用 `loan`，应付用 `payable`，应收用 `receivable`。个人借出账户默认图标是 `lend`。押金使用 `deposit`，其他应收使用 `receivable` 图标。

还款或收回前先核对目标欠款或应收余额。已保存的还款使目标为正或收回使来源为负时会返回 warnings。写入已经成功，勿重复提交。利息和费用另记收支。

### 查询

```sh
xiaoman list transactions --from 2027-01-01 --to 2027-01-31 --query 午饭
xiaoman list events --from 2027-01-02 --to 2027-01-02
xiaoman list bookmarks --query 阅读 --limit 10
xiaoman stats --from 2027-01-01 --to 2027-01-31
xiaoman stats --account 微信
xiaoman balances --account 助学贷款
xiaoman balances
```

`stats` 汇总所有符合条件的账单，无条数截断。日期按本地自然日，两端都包含，省略任一端表示该端不限。指定账户时转出或转入该账户都匹配。金额字段均为整数分。

- `incomeCents`、`expenseCents` 和 `netCents` 分别是收入、支出和收支结余。转账含借还款，单独合计到 `transferCents`。`flowCents` 按 `ordinary`、`borrow`、`repay`、`lend`、`collect` 返回实际发生金额。
- `categories` 只返回有记录的一级分类。每项 `amountCents` 已包含直接记入一级的 `directCents` 和各 `children` 下的金额。汇总时只取一级合计，避免重复计算。
- `balances` 根据期初余额与完整流水计算各账户余额 `balanceCents`。如果传 `account`，仅返回该账户并按它计算总数。正余额合计为 `assetsCents`，负余额的绝对值合计为 `liabilitiesCents`，两者之差为 `netAssetsCents`。
- `borrowedCents` 汇总贷款和应付的未还金额，不含信用账户。`lentCents` 合计应收账户正余额，排除押金和其他应收图标（deposit、receivable）。排除标记 `excluded` 为真的账户仍可单独查看，余额不参加这些总数，其收支仍计入 `stats`。

### 标准输入

向 `xiaoman json` 发送一个 UTF-8 JSON 对象，最大 1 MB。使用这个方式可以避免把备注放入进程参数。Agent 应通过子进程的 stdin 传入序列化的对象，避免把用户文本拼进 shell 命令。

```sh
xiaoman json <<'JSON'
{"op":"expense","amount":"28.50","category":"餐饮","account":"微信","note":"午饭","requestId":"order-158"}
JSON
```

成功时进程返回 0，并输出 `{"ok":true,"data":{...}}`。出错时进程返回非零值，并输出 `{"ok":false,"error":"中文说明"}`。在重复请求中复用同一个 `requestId` 和完全相同的参数。比如上面的两条午饭命令只会生成一笔。不同交易请使用新的编号，即使金额、分类等内容相同。

## JSON 字段

| op | 必填字段 | 可选字段 |
| --- | --- | --- |
| options | 无 | 无 |
| stats | 无 | from、to、account |
| balances | 无 | account |
| expense、income | amount、account、category 与 categoryId 二选一 | date、note、requestId |
| transfer | amount、from、to | flow、date、note、requestId |
| account | name | opening、icon、accountKind、creditLimit、creditLimitCents、billDay、repaymentDay、dueDate、excluded、requestId |
| category | name、type | parent、parentId、icon、requestId |
| event | title、start | end、allDay、location、note、repeat、color、reminder、requestId |
| bookmark | url、title | folder、note |
| list | entity | from、to、query、limit |

- `amount` 和 `opening` 推荐用十进制字符串表示，单位为元，最多 11 位整数和 2 位小数。账单金额必须大于零，期初余额允许负数。返回的 `amountCents` 和 `openingCents` 使用整数分。
- `accountKind` 默认为 `asset`。`creditLimit` 用元，或改传整数分 `creditLimitCents`，额度不能为负。`billDay` 和 `repaymentDay` 为 1 至 31 的整数，0 表示未设。`dueDate` 为 YYYY-MM-DD，默认空。`excluded` 默认 false，命令行用 `--excluded` 设置为 true。
- 收支使用 `category` 指定唯一名称或完整路径，也可改传 `categoryId`（命令行 `--category-id`）。同名时先查 `options.categoryOptions`。新增分类指定 `type` 为 `expense` 或 `income`。不填父级即新建一级分类，填 `parent`（名称）或 `parentId`（编号）之一即在同类型的一级分类下新建子类。
- 账单的 `date` 使用本地时间 `YYYY-MM-DDTHH:mm`，省略时使用首次写入时刻。重试时如果第一次没有传时间，应继续省略。
- 普通日程使用同样的本地时间格式，默认时长一小时。全天日程传 `allDay: true`，`start` 和 `end` 只填日期。结束日不包含在内，单日活动省略 `end` 即可。首次发生的时间若与已有日程冲突，会在 `warnings` 中提示，仍会写入。
- `repeat` 可选 `none`、`daily`、`weekly`、`monthly`、`yearly`。`color` 可选 `green`、`blue`、`orange`、`purple`、`pink`。`reminder` 以分钟为单位，支持 0 至 1440 的整数，0 表示准时，-1 表示关闭。请先在Grain中允许 macOS 通知。写入日程成功不代表系统已授权通知。
- 网页仅支持 http 和 https。分组不存在时自动新增。相同分组、网址、标题和备注的重复请求只返回已有记录。相同分组和网址但标题或备注不同会提示冲突。
- `list.entity` 为 `transactions`、`events` 或 `bookmarks`。起止日期均含当天，格式为 `YYYY-MM-DD`。账单默认按时间从新到旧。日程默认从今天起 31 天，包含跨天和重复实例，按发生时间升序。每月或每年缺少对应日期时跳过该次。网页不支持日期参数。
- `limit` 默认 20，取值 1 到 200。若返回的 `data.truncated` 为 true，缩小范围或提高限制后再汇总，避免把部分结果当作全部。
- `requestId` 最多 160 个字符，推荐 UUID。相同请求重试会返回已保存记录的当前版本，不会回滚用户在客户端做的修改。相同编号但内容不同会报错，已删除的记录不会被重建。恢复备份或清空后会重置请求历史，避免在操作后重放旧指令。

## 验证

在项目目录运行 `Scripts/test-agent.sh`。脚本使用临时构建目录和隔离测试账本，检查两级分类、借还方向、余额与统计、日历重复规则、收藏、并发重试、错误输入和 MCP 工具调用，退出后清理测试数据。
