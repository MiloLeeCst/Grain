#if DEBUG
import Foundation
import XiaomanCore

@MainActor private var connected = false

// Only used by the isolated WKWebView acceptance suite. Never calls the network or Keychain.
@MainActor func mockAssistant(_ input:Object,reply:@escaping (Any?,String?)->Void) throws {
    switch input["action"] as? String {
    case "forget": connected=false
    case "save": connected=true
    case "test":
        let body = try DeepSeek.body(input,test:true)
        Task {
            do {
                let result = try await DeepSeekClient.send(data:body,key:"fixture-only-value",update:{_ in})
                guard result["text"] as? String == "OK" else {throw AppError("unexpected test response")}
                reply(true,nil)
            } catch {reply(nil,error.localizedDescription)}
        }
        return
    case "send":
        guard connected else {throw AppError("未连接")}
        var req = input
        req["model"]="deepseek-flash"
        _ = try DeepSeek.body(req)
        let text = (input["messages"] as? [Object])?.last?["content"] as? String ?? ""
        let name: String
        let args: [String:String]
        if text.contains("查询") {
            name="query";args=["entity":"finance","type":"expense"]
        } else if text.contains("日程") {
            name="event";args=["title":"测试读书","start":"2029-05-21T19:00","reminder":"30"]
        } else if text.contains("网页") {
            name="bookmark";args=["url":"https://example.org/grain-test","title":"测试收藏"]
        } else {
            name="transaction";args=["type":"expense","amount":"28.50","category":"餐饮","account":text.contains("未识别") ? "未知账户" : "微信","note":"午饭"]
        }
        let json=String(decoding:try JSONSerialization.data(withJSONObject:args),as:UTF8.self)
        let call:Object=["index":0,"function":["name":name,"arguments":json]]
        let packet:Object=["choices":[["delta":["tool_calls":[call]],"finish_reason":"tool_calls"] as Object]]
        var stream=DeepSeek.Stream()
        try stream.consume("data: "+String(decoding:try JSONSerialization.data(withJSONObject:packet),as:UTF8.self))
        reply(try stream.result(),nil)
        return
    default:break
    }
    reply(["saved":connected,"enabled":connected,"model":"deepseek-flash"] as Object,nil)
}
/// Exercise URLSession and SSE framing with no outgoing traffic.
final class AssistantTransportFixture: URLProtocol {
    override class func canInit(with request:URLRequest) -> Bool {true}
    override class func canonicalRequest(for request:URLRequest) -> URLRequest {request}
    override func stopLoading() {}
    override func startLoading() {
        guard let url=request.url, url.absoluteString=="https://api.deepseek.com/chat/completions",
              request.httpMethod=="POST",request.value(forHTTPHeaderField:"Authorization")=="Bearer fixture-only-value",
              let response=HTTPURLResponse(url:url,statusCode:200,httpVersion:nil,headerFields:["Content-Type":"text/event-stream"])
        else {client?.urlProtocol(self,didFailWithError:URLError(.badURL));return}
        client?.urlProtocol(self,didReceive:response,cacheStoragePolicy:.notAllowed)
        let stream = """
        : keep-alive

        data: {"choices":[{"delta":{"content":"O"}}]}

        data: {"choices":[{"delta":{"content":"K"},"finish_reason":"stop"}]}

        data: [DONE]

        """
        client?.urlProtocol(self,didLoad:Data(stream.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}
#endif
