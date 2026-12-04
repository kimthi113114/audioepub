// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "KorvaOrt",
    platforms: [.iOS(.v16)],
    products: [
        .library(name: "KorvaOrt", targets: ["KorvaOrtPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor.git", from: "9.0.0"),
        .package(url: "https://github.com/microsoft/onnxruntime-swift-package-manager.git", from: "1.20.0")
    ],
    targets: [
        .target(
            name: "KorvaOrtPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor"),
                .product(name: "onnxruntime", package: "onnxruntime-swift-package-manager")
            ],
            path: "ios/Sources/KorvaOrtPlugin")
    ],
    swiftLanguageVersions: [.v5]
)
