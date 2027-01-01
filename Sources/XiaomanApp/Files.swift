import AppKit
import SQLite3
import UniformTypeIdentifiers
import WebKit
import XiaomanCore

typealias Object = [String: Any]
struct AppError: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

/// The web view has no remote origin. Only the files shipped in the application
/// can be served. No folder in the user's home is exposed to WebKit.
final class LocalFiles: NSObject, WKURLSchemeHandler {
    let root = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true).standardizedFileURL.resolvingSymlinksInPath()
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let types = ["js":"text/javascript", "html":"text/html", "css":"text/css", "svg":"image/svg+xml", "png":"image/png"]
        guard let url = task.request.url, url.host == "app", let type = types[url.pathExtension],
              !url.pathComponents.contains("..") else {
            task.didFailWithError(URLError(.unsupportedURL)); return
        }
        let file = root.appendingPathComponent(url.path).standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.path + "/"), let bytes = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        task.didReceive(URLResponse(url: url, mimeType: type, expectedContentLength: bytes.count,
                                    textEncodingName: type=="image/png" ? nil : "utf-8"))
        task.didReceive(bytes)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

enum Files {
    static func pick(_ title: String, _ types: [UTType], directory: URL? = nil) -> URL? {
        let panel = NSOpenPanel()
        panel.title = title
        panel.message = title
        panel.allowedContentTypes = types
        panel.directoryURL = directory
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        return panel.runModal() == .OK ? panel.url : nil
    }

    static func export(_ store: Store, csv: Bool) throws -> Bool {
        let panel = NSSavePanel()
        panel.allowedContentTypes = [csv ? .commaSeparatedText : .json]
        let date = DateFormatter()
        date.dateFormat = "yyyyMMdd-HHmmss"
        panel.nameFieldStringValue = "Grain-\(csv ? "账单" : "备份")-\(date.string(from: Date())).\(csv ? "csv" : "json")"
        guard panel.runModal() == .OK, let url = panel.url else { return false }
        try writeExport(store, csv:csv, to:url)
        return true
    }

    static func writeExport(_ store: Store, csv: Bool, to url: URL) throws {
        let data: Data
        if csv, let value = try store.handle(["op":"csv"]) as? String {
            data = Data(value.utf8)
        } else {
            data = try JSONSerialization.data(withJSONObject: store.handle(["op":"snapshot"]),
                                              options: [.prettyPrinted,.sortedKeys,.withoutEscapingSlashes])
        }
        try data.write(to: url, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions:0o600], ofItemAtPath:url.path)
    }

    static func restore(_ store: Store) throws -> Bool {
        guard let url = pick("选择 Grain 或旧版小满导出的 JSON 备份", [.json]) else { return false }
        let data = try JSONSerialization.jsonObject(with: Data(contentsOf: url, options:.mappedIfSafe))
        guard let snapshot = data as? Object, let items = snapshot["transactions"] as? [Object],
              let events = snapshot["events"] as? [Object] else { throw AppError("文件不是有效的 Grain 备份。") }
        let links = (snapshot["library"] as? Object)?["links"] as? [Object] ?? []
        let alert = NSAlert()
        alert.messageText = "用备份替换本机数据？"
        alert.informativeText = "这份备份含 \(items.count) 笔账单、\(events.count) 条日程和 \(links.count) 个网页。恢复将覆盖 Grain 现有数据，请先导出需要保留的内容。"
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "替换并恢复").hasDestructiveAction = true
        guard alert.runModal() == .alertSecondButtonReturn else { return false }
        _ = try store.handle(["op":"restore","data":snapshot])
        return true
    }

    static func icon(_ image: NSImage) throws -> String {
        let side = 128
        guard let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:side,pixelsHigh:side,bitsPerSample:8,
              samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0),
              let ctx = NSGraphicsContext(bitmapImageRep:bitmap), image.size.width>0, image.size.height>0
        else { throw AppError("无法读取图片。") }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = ctx
        ctx.imageInterpolation = .high
        let ratio = CGFloat(side) / max(image.size.width, image.size.height)
        let w = image.size.width * ratio, h = image.size.height * ratio
        image.draw(in:NSRect(x:(128-w)/2,y:(128-h)/2,width:w,height:h))
        NSGraphicsContext.restoreGraphicsState()
        guard let png = bitmap.representation(using:.png,properties:[:]) else { throw AppError("图片转换失败。") }
        return "data:image/png;base64," + png.base64EncodedString()
    }

    // PageShelf owns the shared store. Read one consistent committed snapshot,
    // convert into new IDs, and let the user preview before writing to Xiaoman.
    static func pageShelf() throws -> Any {
        let home = FileManager.default.homeDirectoryForCurrentUser
        let group = Bundle(url:home.appendingPathComponent("Applications/PageShelf.app"))?
            .object(forInfoDictionaryKey:"PageShelfGroup") as? String
        let directory = home.appendingPathComponent("Library/Group Containers/" + (group ?? ""),isDirectory:true)
        guard let url = pick("选择拾页的 Library.sqlite3 或迁移备份 JSON（只读）",
                             [UTType(filenameExtension:"sqlite3") ?? .data,.json],directory:directory) else { return NSNull() }
        return try readShelf(url)
    }

    static func readShelf(_ url: URL) throws -> Object {
        let bytes: Data
        if url.pathExtension.lowercased()=="json" { bytes = try Data(contentsOf:url) }
        else {
            var db: OpaquePointer?, stmt: OpaquePointer?
            defer { sqlite3_finalize(stmt); sqlite3_close(db) }
            guard sqlite3_open_v2(url.path,&db,SQLITE_OPEN_READONLY,nil)==SQLITE_OK,
                  sqlite3_prepare_v2(db,"SELECT payload FROM library WHERE id=1",-1,&stmt,nil)==SQLITE_OK,
                  sqlite3_step(stmt)==SQLITE_ROW, let blob=sqlite3_column_blob(stmt,0) else {
                throw AppError("无法读取拾页收藏。请在拾页完成首次同步，或选择迁移备份 JSON。")
            }
            bytes = Data(bytes:blob,count:Int(sqlite3_column_bytes(stmt,0)))
        }
        guard let raw = try JSONSerialization.jsonObject(with:bytes) as? Object else { throw AppError("拾页文件格式有误。") }
        let data = raw["data"] as? Object ?? raw
        var folders = [Object](), links = [Object](), keys = [String:String]()
        let order = (data["folderOrder"] as? [String] ?? []) + data.keys.sorted()
        for key in order where key.hasPrefix("folder:") && keys[key] == nil {
            guard let name=data[key] as? String, !name.isEmpty else {continue}
            let id=UUID().uuidString.lowercased()
            keys[key]=id
            folders.append(["id":id,"name":String(name.prefix(80))])
        }
        let grid = data["gridOrder"] as? [String] ?? []
        var rank = [String:Int](), times = [String:Double]()
        for (i,address) in grid.enumerated() {rank[address]=i}
        for (key,value) in data where key.hasPrefix("link:") {
            guard let item=value as? Object, let address=item["url"] as? String,
                  let parsed=URL(string:address), let host=parsed.host, ["http","https"].contains(parsed.scheme?.lowercased()) else { continue }
            var badge = ""
            if let custom = item["customIcon"] as? String,custom.hasPrefix("data:image/"),custom.count<3_000_000,
               let payload=custom.split(separator:",").last,let data=Data(base64Encoded:String(payload)),
               let image=NSImage(data:data) {badge=(try? icon(image)) ?? ""}
            let title=(item["title"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
            times[address] = item["time"] as? Double ?? 0
            links.append(["id":UUID().uuidString.lowercased(),"url":address,
                         "title":String((title.isEmpty ? host : title).prefix(500)),
                         "folderId":keys[item["folder"] as? String ?? ""] ?? "",
                         "note":String((item["note"] as? String ?? "").prefix(4000)),"icon":badge])
        }
        guard !folders.isEmpty || !links.isEmpty else { throw AppError("文件里没有可用的拾页收藏。") }
        links.sort {
            let lhs=$0["url"] as! String, rhs=$1["url"] as! String
            return (rank[lhs] ?? -1, -(times[lhs] ?? 0), lhs) < (rank[rhs] ?? -1, -(times[rhs] ?? 0), rhs)
        }
        return ["folders":folders,"links":links]
    }
}
