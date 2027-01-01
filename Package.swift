// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "Xiaoman",
    platforms: [.macOS(.v13)],
    products: [
        .library(name: "XiaomanCore", targets: ["XiaomanCore"]),
        .executable(name: "Xiaoman", targets: ["XiaomanApp"]),
        .executable(name: "xiaoman-cli", targets: ["XiaomanCLI"])
    ],
    targets: [
        .target(name: "XiaomanCore", linkerSettings: [.linkedLibrary("sqlite3")]),
        .executableTarget(name: "XiaomanApp", dependencies: ["XiaomanCore"]),
        .executableTarget(name: "XiaomanCLI", dependencies: ["XiaomanCore"]),
        .testTarget(name: "XiaomanCoreTests", dependencies: ["XiaomanCore"])
    ]
)
