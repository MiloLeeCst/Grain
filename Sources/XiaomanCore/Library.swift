import Foundation

extension Database {
    func library() throws -> Record {
        guard let text = try query("SELECT document FROM library WHERE id=1").first?["document"] as? String
        else { return ["folders": [Record](), "links": [Record]()] }
        guard let document = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? Record
        else { throw StoreError("网页收藏数据格式异常。") }
        return document
    }

    /// The UI edits the collection as one document. Store.handle verifies its
    /// revision inside the same write transaction before replacing anything.
    func replaceLibrary(_ data: Any?) throws {
        guard let document = data as? Record, let folders = document["folders"] as? [Record],
              let links = document["links"] as? [Record], document.count == 2,
              JSONSerialization.isValidJSONObject(document)
        else { throw StoreError("网页收藏需要包含文件夹和网页列表。") }
        let encoded = try JSONSerialization.data(withJSONObject: document, options: [.withoutEscapingSlashes])
        guard encoded.count <= 32 * 1024 * 1024 else { throw StoreError("网页收藏超过 32 MB，请减少网页或图标数量。") }

        var identifiers = Set<String>(), folderIDs = Set<String>()
        for folder in folders {
            let canonical = try folder.identifier(label: "文件夹编号")
            guard folder.count == 2, let raw = folder["id"] as? String,
                  identifiers.insert(canonical).inserted else { throw StoreError("文件夹字段无效或编号重复。") }
            folderIDs.insert(raw)
            _ = try folder.text("name", "文件夹名称", limit: 80, trim: true)
        }
        for link in links {
            let canonical = try link.identifier(label: "网页编号")
            guard identifiers.insert(canonical).inserted else { throw StoreError("网页编号重复。") }
            guard link.keys.allSatisfy({ ["id","title","url","note","folderId","icon"].contains($0) }) else {
                throw StoreError("网页包含无法识别的字段。")
            }
            let parent = try link.text("folderId", "所属文件夹编号", limit: 36, fallback: "")
            guard parent.isEmpty || folderIDs.contains(parent) else { throw StoreError("网页引用的文件夹不存在。") }
            _ = try link.text("title", "网页标题", limit: 500, trim: true)
            _ = try link.text("note", "网页备注", limit: 4000, fallback: "")
            let address = try link.text("url", "网址", limit: 8192)
            guard address.rangeOfCharacter(from: .controlCharacters) == nil,
                  let parsed = URLComponents(string: address),
                  ["https", "http"].contains(parsed.scheme?.lowercased()),
                  let host = parsed.host, !host.isEmpty,
                  host.rangeOfCharacter(from: .whitespacesAndNewlines) == nil,
                  parsed.url != nil else { throw StoreError("请输入有效的 http 或 https 网址。") }
            let icon = try link.text("icon", "网页图标", limit: 200_000, fallback: "")
            if !icon.isEmpty {
                let prefix = "data:image/png;base64,"
                guard icon.utf8.count <= 200_000, icon.hasPrefix(prefix),
                      let image = Data(base64Encoded: String(icon.dropFirst(prefix.count))),
                      image.starts(with: [137,80,78,71,13,10,26,10]) else {
                    throw StoreError("网页图标需要是 200 KB 以内的 PNG 数据。")
                }
            }
        }
        try query("INSERT OR REPLACE INTO library (id,document) VALUES (1,?)", [String(decoding: encoded, as: UTF8.self)])
    }
}
