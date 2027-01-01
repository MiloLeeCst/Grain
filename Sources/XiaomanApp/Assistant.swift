import Foundation
import Security
import WebKit
import XiaomanCore

private struct AssistantKey {
    private var query: Object {
        [kSecClass as String:kSecClassGenericPassword,
         kSecAttrService as String:(Bundle.main.bundleIdentifier ?? "local.milo.Xiaoman") + ".deepseek",
         kSecAttrAccount as String:"Grain DeepSeek API Key"]
    }
    func check(_ status: OSStatus) throws {
        if status == errSecItemNotFound {throw AppError("请先在设置中保存 DeepSeek API Key。")}
        if status != errSecSuccess {throw AppError("无法访问 macOS 钥匙串，请解锁或允许 Grain 访问后重试。")}
    }
    func read() throws -> String {
        var q = query
        q[kSecReturnData as String] = true
        var data: CFTypeRef?
        try check(SecItemCopyMatching(q as CFDictionary, &data))
        guard let bytes = data as? Data, let key = String(data:bytes, encoding:.utf8) else {
            throw AppError("无法读取密钥，请重新保存。")
        }
        return key
    }
    func save(_ key: String) throws {
        let values = [kSecValueData as String:Data(key.utf8)]
        let status = SecItemUpdate(query as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound {
            var q = query
            q[kSecValueData as String] = Data(key.utf8)
            q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            try check(SecItemAdd(q as CFDictionary, nil))
        } else {try check(status)}
    }
    func remove() throws {
        let status = SecItemDelete(query as CFDictionary)
        if status != errSecItemNotFound {try check(status)}
    }
}

private final class DirectOnly: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum DeepSeekClient {
    static func send(data: Data, key: String, update: @escaping (String) async -> Void) async throws -> Object {
        let config = URLSessionConfiguration.ephemeral
        #if DEBUG
        if ProcessInfo.processInfo.environment["XIAOMAN_UI_TEST"]=="1" {
            config.protocolClasses=[AssistantTransportFixture.self]
        }
        #endif
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 40
        config.timeoutIntervalForResource = 150
        let session = URLSession(configuration: config, delegate: DirectOnly(), delegateQueue: nil)
        defer {session.invalidateAndCancel()}
        var request = URLRequest(url: URL(string:"https://api.deepseek.com/chat/completions")!)
        request.httpMethod = "POST"
        request.setValue("Bearer " + key, forHTTPHeaderField:"Authorization")
        request.setValue("application/json", forHTTPHeaderField:"Content-Type")
        request.setValue("text/event-stream", forHTTPHeaderField:"Accept")
        request.httpBody = data
        let (bytes, response) = try await session.bytes(for:request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {throw AppError(DeepSeek.failure(status))}
        var stream = DeepSeek.Stream()
        var last = Date.distantPast
        for try await line in bytes.lines {
            try Task.checkCancellation()
            try stream.consume(line)
            if !stream.text.isEmpty && Date().timeIntervalSince(last) > 0.05 {
                await update(stream.text)
                last = Date()
            }
            if line.hasPrefix("data:") && line.hasSuffix("[DONE]") {break}
        }
        return try stream.result()
    }
}

@MainActor final class Assistant {
    private let key = AssistantKey()
    // Keep the authorized value only in this process. Never cache a test override.
    private var sessionKey: String?

    func clearSessionKey() { sessionKey = nil }

    private func credential(override: String?, enabled: Bool) throws -> String {
        if let override {return try checked(override)}
        if enabled, let sessionKey {return sessionKey}
        let value = try checked(key.read())
        if enabled {sessionKey = value}
        return value
    }
    private var job: Task<Void,Never>?
    private var activeID = ""
    private var defaults = UserDefaults.standard
    private var state: Object {
        ["saved":defaults.bool(forKey:"assistant.hasKey"),
         "enabled":defaults.bool(forKey:"assistant.enabled"),
         "model":defaults.string(forKey:"assistant.model") ?? DeepSeek.models[0]]
    }

    func cancel() {
        activeID = ""
        job?.cancel()
        job = nil
    }

    private func checked(_ key: String) throws -> String {
        guard (12...512).contains(key.utf8.count), key.utf8.allSatisfy({(33...126).contains($0)}) else {
            throw AppError("请粘贴完整的 API Key，不要包含空格或换行。")
        }
        return key
    }

    func handle(_ input: Object, web: WKWebView, reply: @escaping (Any?,String?) -> Void) throws {
        let action = input["action"] as? String
        let supplied = (input["key"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
        #if DEBUG
        if ProcessInfo.processInfo.environment["XIAOMAN_UI_TEST"]=="1" {
            try mockAssistant(input, reply:reply)
            return
        }
        #endif
        switch action {
        case "state": reply(state,nil)
        case "cancel":
            cancel()
            reply(true,nil)
        case "forget":
            cancel()
            clearSessionKey()
            try key.remove()
            defaults.set(false,forKey:"assistant.hasKey")
            defaults.set(false,forKey:"assistant.enabled")
            reply(state,nil)
        case "save":
            guard let model = input["model"] as? String, DeepSeek.models.contains(model) else {throw AppError("请选择模型。")}
            if !supplied.isEmpty {
                let value = try checked(supplied)
                try key.save(value)
                sessionKey = value
                defaults.set(true,forKey:"assistant.hasKey")
            }
            let enabled = input["enabled"] as? Bool ?? false
            if enabled && !defaults.bool(forKey:"assistant.hasKey") {throw AppError("请先填写 API Key。")}
            cancel()
            if !enabled {clearSessionKey()}
            defaults.set(enabled,forKey:"assistant.enabled")
            defaults.set(model,forKey:"assistant.model")
            reply(state,nil)
        case "test", "send":
            let testing = action == "test"
            guard testing || defaults.bool(forKey:"assistant.enabled") else {throw AppError("请在设置中启用 DeepSeek。")}
            guard job == nil else {throw AppError("请等待上一次请求完成。")}
            var options = input
            if !testing {options["model"] = state["model"]}
            let data = try DeepSeek.body(options, test:testing)
            let token = try credential(override: testing && !supplied.isEmpty ? supplied : nil,
                                       enabled: defaults.bool(forKey:"assistant.enabled"))
            let id = UUID().uuidString
            activeID = id
            let turn = input["turn"] as? String ?? ""
            job = Task { [weak web] in
                defer { if self.activeID == id { self.job = nil; self.activeID = "" } }
                do {
                    try Task.checkCancellation()
                    let result = try await DeepSeekClient.send(data:data, key:token) { text in
                        guard !testing, self.activeID == id else {return}
                        web?.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('grainStream',{detail:{turn,text}}))",
                                                arguments:["turn":turn,"text":text],in:nil,in:.page,completionHandler:nil)
                    }
                    try Task.checkCancellation()
                    if testing {reply(true,nil)} else {reply(result,nil)}
                } catch {
                    if Task.isCancelled {reply(nil,"已停止生成。")}
                    else if let error = error as? URLError {
                        reply(nil,error.code == .timedOut ? "请求超时，请重试。" : "无法连接 DeepSeek，请检查网络。")
                    } else if error is AppError || (error is LocalizedError && !(error is DecodingError)) {
                        reply(nil,error.localizedDescription)
                    } else {reply(nil,"无法解析回复，请重试。")}
                }
            }
        default: throw AppError("无效的助手操作。")
        }
    }
}
