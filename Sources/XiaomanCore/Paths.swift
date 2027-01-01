import Foundation

public enum XiaomanPaths {
    public static var directory: URL {
        if let path = ProcessInfo.processInfo.environment["XIAOMAN_DATA_DIR"], path.hasPrefix("/") {
            return URL(fileURLWithPath: path, isDirectory: true)
        }
        // Launching the debug bundle from Finder or swift run must never
        // migrate or write the installed app's database, even without test flags.
        #if DEBUG
        let folder = "Grain-Debug"
        #else
        let folder = "小满"
        #endif
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent(folder, isDirectory: true)
    }
}
