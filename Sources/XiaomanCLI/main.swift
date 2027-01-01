import Foundation

func serialized(_ object: Object) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes, .sortedKeys])
    else { return #"{"ok":false,"error":"无法输出结果。"}"# }
    return String(decoding: data, as: UTF8.self)
}

func emit(_ object: Object) {
    FileHandle.standardOutput.write(Data((serialized(object) + "\n").utf8))
}

func execute(_ args: Object) -> Object {
    do {
        let data = try AgentAPI().run(args)
        return ["ok":true,"data":data]
    } catch {
        return ["ok":false,"error":error.localizedDescription]
    }
}

let args = Array(CommandLine.arguments.dropFirst())
if args.isEmpty || ["help","--help","-h"].contains(args[0]) {
    print(usage)
} else if args == ["mcp"] {
    MCPServer().serve()
} else {
    do {
        let response = try execute(Command.parse(args))
        emit(response)
        if response["ok"] as? Bool != true { exit(1) }
    } catch {
        emit(["ok":false,"error":error.localizedDescription])
        exit(1)
    }
}
