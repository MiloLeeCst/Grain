#!/bin/bash
# In-place upgrade for Grain (formerly 小满). Never copy personal data to the repo.
set -euo pipefail
cd "$(dirname "$0")/.."
app="$HOME/Applications/Grain.app"
old="$HOME/Applications/小满.app"
cli="$HOME/.local/bin/xiaoman"
skill="${CODEX_HOME:-$HOME/.codex}/skills/xiaoman"
binary=Contents/MacOS/xiaoman-cli
source_skill=Contents/Resources/Agent/xiaoman
check_link() {
  if [[ -e "$1" || -L "$1" ]]; then
    if [[ ! -L "$1" ]] || [[ "$(readlink "$1")" != "$app/$2" && "$(readlink "$1")" != "$old/$2" ]]; then
      echo "发现其他同名文件，未更新 $1" >&2; exit 1
    fi
  fi
}
check_link "$cli" "$binary"
check_link "$skill" "$source_skill"
prior=''
for candidate in "$app" "$old"; do
  if [[ -L "$candidate" ]]; then echo "应用路径是符号链接，已停止。" >&2; exit 1; fi
  [[ -e "$candidate" ]] || continue
  if [[ -n "$prior" || "$(plutil -extract CFBundleIdentifier raw "$candidate/Contents/Info.plist")" != local.milo.Xiaoman ]]; then
    echo "找到两个安装版本或其他同名应用，未覆盖。" >&2; exit 1
  fi
  prior="$candidate"
done
ensure_closed() {
  if pgrep -x Xiaoman >/dev/null; then echo '请先用 ⌘Q 退出 Grain、旧版小满和调试版再更新。' >&2; exit 1; fi
}
ensure_closed
Scripts/build.sh
mkdir -p "$HOME/Applications" "$(dirname "$cli")" "$(dirname "$skill")"
work=$(mktemp -d "$HOME/Applications/.grain.XXXXXXXX")
# A failure before the swap cannot affect the current application.
trap 'rm -rf "$work"' EXIT
ditto "dist/Grain.app" "$work/Grain.app"
codesign --verify --deep --strict "$work/Grain.app"
"$work/Grain.app/$binary" help >/dev/null
test -f "$work/Grain.app/$source_skill/SKILL.md"
data="$HOME/Library/Application Support/小满"
if [[ -n "$prior" || -f "$data/xiaoman.sqlite3" ]]; then
  (
    umask 077
    mkdir -p "$data/Backups"
    backup=$(mktemp -d "$data/Backups/Grain-$(date +%Y%m%d-%H%M%S).XXXXXXXX")
    if [[ -f "$data/xiaoman.sqlite3" ]]; then
      (cd "$backup"; sqlite3 -readonly "$data/xiaoman.sqlite3" ".backup pre-upgrade.sqlite3"
       # The completed .backup file contains its entire snapshot. On macOS
       # a readonly WAL header without sidecar files can otherwise fail to open.
       # Never use immutable on the live database, whose WAL is significant.
       [[ "$(sqlite3 -readonly 'file:pre-upgrade.sqlite3?immutable=1' 'PRAGMA integrity_check; PRAGMA foreign_key_check;')" == ok ]])
    fi
    if [[ -n "$prior" ]]; then
      ditto -c -k --sequesterRsrc --keepParent "$prior" "$backup/previous.zip"
      unzip -tq "$backup/previous.zip" >/dev/null
    fi
    printf '备份目录 %s\n' "$backup"
  )
fi
ensure_closed
prev_cli=$(readlink "$cli" || true)
prev_skill=$(readlink "$skill" || true)
restore_link() {
  if [[ -n "$1" ]]; then ln -sfn "$1" "$2"
  elif [[ -L "$2" && "$(readlink "$2")" == "$app/$3" ]]; then unlink "$2"; fi
}
rollback() {
  local code=$?
  trap - EXIT
  set +e
  if [[ ! -e "$work/Grain.app" && -d "$app" ]]; then mv "$app" "$work/Grain.app"; fi
  if [[ -n "$prior" && -d "$work/previous.app" ]]; then mv "$work/previous.app" "$prior"; fi
  restore_link "$prev_cli" "$cli" "$binary"
  restore_link "$prev_skill" "$skill" "$source_skill"
  echo "未完成安装，已尝试恢复原应用和入口。暂存目录 $work" >&2
  exit "$code"
}
trap rollback EXIT
if [[ -n "$prior" ]]; then mv "$prior" "$work/previous.app"; fi
mv "$work/Grain.app" "$app"
ln -sfn "$app/$binary" "$cli"
ln -sfn "$app/$source_skill" "$skill"
"$cli" help >/dev/null
test -f "$skill/SKILL.md"
codesign --verify --deep --strict "$app"
trap - EXIT
rm -rf "$work"
printf '安装完成 %s\n本机接口 %s\nAgent 技能 %s\n' "$app" "$cli" "$skill"
