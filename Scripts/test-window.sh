#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
Scripts/build.sh --debug
folder=$(mktemp -d "$PWD/.build/xiaoman-ui-XXXXXXXX")
echo "窗口测试结果 $folder"
sqlite3 "$folder/Library.sqlite3" <<'SQL'
CREATE TABLE library(id INTEGER PRIMARY KEY,revision INTEGER,payload BLOB);
INSERT INTO library VALUES (1,5,'{"folder:01":"研究","link:a":{"title":"参考资料","url":"https://example.com/a","folder":"folder:01","time":88},"link:b":{"title":"论文","url":"https://example.com/b","folder":"folder:01","time":55}}');
SQL
XIAOMAN_DATA_DIR="$folder" XIAOMAN_UI_TEST=1 ".build/Grain Debug.app/Contents/MacOS/Xiaoman"
