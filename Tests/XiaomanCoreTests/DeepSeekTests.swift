import XCTest
@testable import XiaomanCore

final class DeepSeekTests: XCTestCase {
    func testWhitelistAndTestMessage() throws {
        let input:DeepSeek.JSON=["key":"must-not-leak","model":"deepseek-flash","messages":[
            ["role":"user","content":"我想记一笔","raw":"must-not-leak"]],"db":"must-not-leak"]
        let body=try DeepSeek.body(input)
        XCTAssertFalse(String(decoding:body,as:UTF8.self).contains("must-not-leak"))
        let probe=String(decoding:try DeepSeek.body(input,test:true),as:UTF8.self)
        XCTAssertFalse(probe.contains("记一笔"))
        XCTAssertFalse(probe.contains("must-not-leak"))
        XCTAssertThrowsError(try DeepSeek.body(["model":"deepseek-flash","messages":[["role":"system","content":"x"]]]))
        XCTAssertThrowsError(try DeepSeek.body(["model":"fake"],test:true))
    }

    func testStreamingTextAndTruncation() throws {
        var stream=DeepSeek.Stream()
        try stream.consume(": keep-alive")
        try stream.consume(#"data: {"choices":[{"delta":{"content":"你好"}}]}"#)
        XCTAssertThrowsError(try stream.result())
        try stream.consume(#"data: {"choices":[{"delta":{"content":"。"},"finish_reason":"stop"}]}"#)
        XCTAssertEqual(try stream.result()["text"] as? String,"你好。")
        XCTAssertTrue(DeepSeek.failure(401).contains("API Key"))
        XCTAssertTrue(DeepSeek.failure(402).contains("余额"))
    }

    func testFragmentedToolsAndInvalidTools() throws {
        var stream=DeepSeek.Stream()
        try stream.consume(#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"event","arguments":"{\"title\":"}}]}}]}"#)
        XCTAssertThrowsError(try stream.result())
        try stream.consume(#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"读书\"}"}}]},"finish_reason":"tool_calls"}]}"#)
        let calls=try XCTUnwrap(try stream.result()["calls"] as? [DeepSeek.JSON])
        XCTAssertEqual(calls[0]["args"] as? [String:String],["title":"读书"])
        var bad=DeepSeek.Stream()
        try bad.consume(#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"delete","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}"#)
        XCTAssertThrowsError(try bad.result())
    }
}
