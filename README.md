<p align="center">
  <img src="Docs/grain.svg" width="100%" alt="Grain — a personal assistant for macOS">
</p>

<p align="center">
  <a href="https://github.com/MiloLeeCst/Grain/releases/latest"><strong>Download for Mac</strong></a> ·
  <a href="#get-started">Installation</a> ·
  <a href="#whats-in-grain-today">Features</a> ·
  <a href="#bring-your-own-ai">AI &amp; MCP</a> ·
  <a href="Docs/使用指南.md">Chinese guide</a> ·
  <a href="https://github.com/MiloLeeCst/Grain/issues">Issues</a> ·
  <a href="LICENSE">0BSD</a>
</p>

**Grain 2.0.1** brings your ledger, calendar, and bookmarks together on your Mac. Use all three offline, or connect DeepSeek and ask Xiaoman to help in conversation.

<img align="right" src="Docs/grain-hello.gif" width="132" alt="Xiaoman, a little grain of rice, waving">

### Meet Xiaoman

> “I spent ¥28.50 on lunch. I paid with WeChat.”
>
> “Schedule reading for 7 tomorrow evening. Remind me 30 minutes before.”
>
> “How much did I spend on food this month?”

Review each draft before saving it. You can edit or undo a new entry right from the conversation. Grain calculates totals on your Mac and displays the result alongside your question.

<br clear="right">

![Grain Assistant showing a saved expense and local spending totals with sample data](Docs/assistant.png)

<details>
<summary>See the home dashboard</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="Docs/深色.png">
  <img src="Docs/首页.png" width="100%" alt="Grain home with sample balances, upcoming events, and recent transactions">
</picture>

</details>

<p align="center"><sub>macOS 13+ · Simplified Chinese interface · Light and dark themes · Sample data shown</sub></p>

## What we’re building

We want a personal assistant that can help with everyday decisions while you stay in control of your data. Imagine asking, “When can I fit in a run this week?” and having Grain find a free hour, add it to your calendar, and remind you before you leave.

**Finance, calendars, and bookmarks work offline without an account.** Grain 2.0 adds optional conversations with DeepSeek using your own API key. Health, fitness and smart home controls are still on the roadmap.

## What’s in Grain today

| Personal finance | Calendar |
| :--- | :--- |
| ![Ledger with sample transactions](Docs/账单.png) | ![A week of sample events](Docs/周视图.png) |
| Record income, expenses, loans, and transfers in CNY. Track balances across accounts and explore spending by category. | Switch between month, week, and day. Swipe sideways to change weeks, drag to create events, and set recurring reminders. |
| **Bookmarks** | **Search** |
| ![Grouped bookmarks](Docs/bookmarks.png) | ![Keyboard search and quick actions](Docs/search.png) |
| Save links, group them into folders, and drag to reorder. Open a page in your default browser. | Search all three collections with <kbd>⌘ K</kbd>. Add a transaction with <kbd>⌘ N</kbd> or an event with <kbd>⇧ ⌘ N</kbd>. |

Grain stores your records in local SQLite. Export a JSON backup to restore your records later, or open a CSV of transactions in a spreadsheet. Keep backups private. Grain does not add its own encryption. If you opt in, Grain can also show selected Mac calendars as a read-only layer.

## Get started

New ledgers start with general-purpose categories. Add your own groups and subcategories under **记账 → 账户与分类**.

**Apple Silicon · macOS 13 or later.** Download the ZIP and SHA-256 checksum from [Releases](https://github.com/MiloLeeCst/Grain/releases/latest). Unzip and move Grain.app to your Applications folder. The build is ad-hoc signed and has not been notarized by Apple. You can also build from source below.

**Upgrading from 1.x?** Export a JSON backup first. On first launch, Grain upgrades the reminder table to support any whole number of minutes from 0 to 1,440, including 30. Older builds cannot open the upgraded database.

### Build from source

On a Mac with Xcode and Swift 5.9 or later, run the following in Terminal. The debug app uses a separate database so you can explore safely.

```sh
git clone https://github.com/MiloLeeCst/Grain.git
cd Grain
./Scripts/build.sh --debug
open ".build/Grain Debug.app"
```

For everyday use, quit Grain and Grain Debug first. The installer backs up your existing app and database, then sets up the command-line tool and local integrations.

```sh
./Scripts/install.sh
open "$HOME/Applications/Grain.app"
```

## Bring your own AI

For in-app chat, open **设置 → Grain 助手 → DeepSeek**. Choose DeepSeek Flash or V4 Pro, enter your own API key, test the connection and save. The key stays in the macOS Keychain and is used to authenticate requests to DeepSeek. Testing sends a fixed short prompt. Chat sends up to 15 recent messages including your current input, local time and tool definitions. The provider charges for API usage. Query results stay on your Mac. Check drafts before saving. Quitting the app clears the conversation. JSON backups exclude chats and credentials. You can disable chat or remove the key in Settings.

For an external client, go to **设置 → 本地 Agent → 接入指南** and copy the instructions or MCP configuration into a client that can run local commands. The CLI, JSON interface, and stdio MCP server share the same database. An agent can query or add records. Editing, deletion, and restore stay in the app.

The source installer creates a CLI shortcut. Try a read-only check after running it.

```sh
"$HOME/.local/bin/xiaoman" options
```

The command keeps Grain’s original name for compatibility. A connected AI provider may process the data its client reads. Share only what you intend to disclose. [Agent setup and examples](Agent/README.md)

## Make it yours

**Every feature is open.** Anyone can fork Grain, change it, and publish their own version under the [Zero-Clause BSD license](LICENSE). If you build on Grain, I’d appreciate a credit and a link back. Credit is optional for Grain’s original work. [Third-party assets](Resources/ThirdPartyNotices.txt) retain their own terms.

> Based on [Grain](https://github.com/MiloLeeCst/Grain) by [MiloLeeCst](https://github.com/MiloLeeCst).

To test a change, run `./Scripts/check.sh` on macOS with Node.js and Python 3 installed. The test suite uses sample records in temporary databases.

**Found a bug?** [Open an issue](https://github.com/MiloLeeCst/Grain/issues/new/choose) with your macOS version, steps to reproduce, and what you expected. Please leave private records and backups out of public reports.

**Interested in collaborating or sharing your version?** Reach me at [miloleecst@gmail.com](mailto:miloleecst@gmail.com).
