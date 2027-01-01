import UIKit
import WebKit
import XCTest
@testable import TinyChess

final class GameBundleTests: XCTestCase {
    private var root: URL { Bundle.main.resourceURL!.appendingPathComponent("Game", isDirectory: true) }

    func testBundledGameIsOffline() throws {
        let bundle = GameBundle(root: root)
        let page = try XCTUnwrap(bundle.file(for: GameBundle.start))
        let html = try String(contentsOf: page, encoding: .utf8)
        XCTAssertFalse(html.contains("https://"))

        let assets = try FileManager.default.contentsOfDirectory(at: root.appendingPathComponent("assets"), includingPropertiesForKeys: nil)
        for kind in ["js", "css", "woff2"] {
            let file = try XCTUnwrap(assets.first { $0.pathExtension == kind }, kind)
            XCTAssertNotEqual(GameBundle.mime(for: file), "application/octet-stream", kind)
        }
    }

    func testEngineAndLicencesAreBundled() throws {
        let bundle = GameBundle(root: root)
        for path in ["assets/engine/stockfish-19-lite-single.js", "assets/engine/stockfish-19-lite-single.wasm",
                     "assets/engine/COPYING.txt", "licenses/licenses.txt"] {
            let file = try XCTUnwrap(bundle.file(for: URL(string: "tinychess://app/\(path)")!))
            XCTAssertTrue(FileManager.default.fileExists(atPath: file.path), path)
            XCTAssertNotEqual(GameBundle.mime(for: file), "application/octet-stream", path)
        }
    }

    func testBundleRejectsEscapingPaths() {
        let bundle = GameBundle(root: root)
        XCTAssertNil(bundle.file(for: URL(string: "tinychess://app/../Info.plist")!))
    }

    func testOnlyKnownPagesOpenOutside() {
        XCTAssertEqual(Set(GameBundle.pages.keys), ["privacy", "support", "source"])
        XCTAssertEqual(GameBundle.pages["privacy"]?.absoluteString, "https://chess.tido.site/privacy/")
        XCTAssertEqual(GameBundle.pages["support"]?.absoluteString, "https://chess.tido.site/support/")
        XCTAssertTrue(GameBundle.pages.values.allSatisfy { $0.scheme == "https" })
    }

    func testStoreKeepsGames() {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appendingPathComponent("store.json")
        let store = GameStore(file: file)
        let large = String(repeating: "x", count: 2_000_000)
        store.set("chess.v1", large)
        store.set("chess.other", "[]")
        store.set("other", "x")
        store.set("chess.other", nil)
        XCTAssertEqual(GameStore(file: file).values, ["chess.v1": large])
    }
}

/// Boots the bundled game in the real web view and lets the engine answer.
@MainActor
final class GameSmokeTests: XCTestCase {
    private func wait(_ web: WKWebView, for script: String, seconds: Double = 60) async throws {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if (try? await web.evaluateJavaScript(script)) as? Bool == true { return }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        let why = (try? await web.evaluateJavaScript("document.body.innerText")) as? String ?? ""
        XCTFail("Timed out waiting for \(script)\n\(why.prefix(600))")
        throw CancellationError()
    }

    private func run(_ web: WKWebView, _ script: String) async throws {
        _ = try await web.evaluateJavaScript("(() => { \(script); return true; })()")
    }

    /// A game out of the opening book, with the computer to move.
    private let seed = #"{"sound":false,"active":{"id":"smoke","color":"b","elo":1200,"opponent":"smoke","moves":[{"san":"h4","uci":"h2h4","fen":"rnbqkbnr/pppppppp/8/8/7P/8/PPPPPPP1/RNBQKBNR b KQkq - 0 1","clock":590000,"spent":1000},{"san":"a5","uci":"a7a5","fen":"rnbqkbnr/1ppppppp/8/p7/7P/8/PPPPPPP1/RNBQKBNR w KQkq - 0 2","clock":590000,"spent":1000},{"san":"Rh3","uci":"h1h3","fen":"rnbqkbnr/1ppppppp/8/p7/7P/7R/PPPPPPP1/RNBQKBN1 b Qkq - 1 2","clock":590000,"spent":1000},{"san":"Ra6","uci":"a8a6","fen":"1nbqkbnr/1ppppppp/r7/p7/7P/7R/PPPPPPP1/RNBQKBN1 w Qk - 2 3","clock":590000,"spent":1000},{"san":"Rb3","uci":"h3b3","fen":"1nbqkbnr/1ppppppp/r7/p7/7P/1R6/PPPPPPP1/RNBQKBN1 b Qk - 3 3","clock":590000,"spent":1000},{"san":"Rg6","uci":"a6g6","fen":"1nbqkbnr/1ppppppp/6r1/p7/7P/1R6/PPPPPPP1/RNBQKBN1 w Qk - 4 4","clock":590000,"spent":1000},{"san":"h5","uci":"h4h5","fen":"1nbqkbnr/1ppppppp/6r1/p6P/8/1R6/PPPPPPP1/RNBQKBN1 b Qk - 0 4","clock":590000,"spent":1000},{"san":"Rg4","uci":"g6g4","fen":"1nbqkbnr/1ppppppp/8/p6P/6r1/1R6/PPPPPPP1/RNBQKBN1 w Qk - 1 5","clock":590000,"spent":1000}],"clocks":{"w":590000,"b":590000}}}"#

    func testGameBootsAndEngineMoves() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let host = try XCTUnwrap(scene.windows.first?.rootViewController as? GameViewController)
        let web = try XCTUnwrap(host.view.subviews.compactMap { $0 as? WKWebView }.first)
        try await wait(web, for: "!!window.__tinychessShell && !!document.querySelector('.screen')")
        host.setActive(true)

        // Save through the bridge, as the app does.
        let message = GameViewController.json(["t": "store", "key": "chess.v1", "value": seed])
        try await run(web, "window.webkit.messageHandlers.tinychess.postMessage(\(message))")
        for _ in 0..<40 where GameStore().values["chess.v1"] != seed { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertEqual(GameStore().values["chess.v1"], seed)

        try await run(web, "window.__old = true")
        host.load()
        try await wait(web, for: "!window.__old && !!document.querySelector('.game')")
        try await wait(web, for: "document.documentElement.dataset.engine === 'searched' && document.querySelector('.game').dataset.turn === 'user'")

        // The move reached the native store.
        for _ in 0..<40 where GameStore().values["chess.v1"] == seed { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertNotEqual(GameStore().values["chess.v1"], seed)

        // Leaving the app stops the clock.
        host.setActive(false)
        let before = try await web.evaluateJavaScript("document.querySelector('.clock.running').textContent") as? String
        try await Task.sleep(nanoseconds: 2_200_000_000)
        let after = try await web.evaluateJavaScript("document.querySelector('.clock.running').textContent") as? String
        XCTAssertNotNil(before)
        XCTAssertEqual(before, after)
        host.setActive(true)

        if UIDevice.current.userInterfaceIdiom == .pad {
            try await checkWindows(host, web)
        }

        try await run(web, "document.querySelector('.actions [aria-label=Settings]').click()")
        try await wait(web, for: "!!document.querySelector('.settings[open] [role=switch]')")
        try await run(web, "document.querySelector('[aria-label=\"Close settings\"]').click(); window.webkit.messageHandlers.tinychess.postMessage({ t: 'store', key: 'chess.v1', value: null })")
        for _ in 0..<40 where GameStore().values["chess.v1"] != nil { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertNil(GameStore().values["chess.v1"])
    }

    private func seconds(_ web: WKWebView) async throws -> Int {
        let text = try await web.evaluateJavaScript("document.querySelector('.clock.running').textContent") as? String ?? ""
        let parts = text.split(separator: ":").compactMap { Int($0) }
        XCTAssertEqual(parts.count, 2, text)
        return parts.count == 2 ? parts[0] * 60 + parts[1] : 0
    }

    /// An iPad window changes shape mid-game, as in Split View and Stage Manager, and the game carries on.
    private func checkWindows(_ host: GameViewController, _ web: WKWebView) async throws {
        XCTAssertNotEqual(Bundle.main.object(forInfoDictionaryKey: "UIRequiresFullScreen") as? Bool, true)
        XCTAssertEqual(host.supportedInterfaceOrientations, .all)
        XCTAssertFalse(host.keyCommands?.isEmpty ?? true)

        // The keyboard reaches the page through the shell.
        host.sendKey(",", command: true)
        try await wait(web, for: "!!document.querySelector('.settings[open]')")
        host.sendKey("Escape", command: false)
        try await wait(web, for: "!document.querySelector('.settings')")

        try await run(web, "window.__same = document.querySelector('.game')")
        let start = try await seconds(web)
        let whole = web.frame
        web.autoresizingMask = []
        defer {
            web.frame = whole
            web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        }
        let sizes: [(Int, Int)] = [(1180, 820), (820, 1180), (678, 1024), (320, 700), (900, 640), (700, 500)]
        for (w, h) in sizes {
            web.frame = CGRect(x: 0, y: 0, width: w, height: h)
            let beside = w > h ? "panel.left >= board.right - 1" : "panel.top >= board.bottom - 1"
            try await wait(web, for: """
            (() => {
              if (innerWidth !== \(w) || innerHeight !== \(h)) return false;
              const board = document.querySelector('.board').getBoundingClientRect();
              const panel = document.querySelector('.area-moves').getBoundingClientRect();
              return board.width >= 200 && board.right <= innerWidth + 1 && board.bottom <= innerHeight + 1
                && panel.right <= innerWidth + 1 && panel.bottom <= innerHeight + 1 && \(beside);
            })()
            """, seconds: 15)
        }
        let kept = try await web.evaluateJavaScript("window.__same === document.querySelector('.game') && document.querySelectorAll('.moves button').length === 9") as? Bool
        XCTAssertEqual(kept, true)
        let end = try await seconds(web)
        XCTAssertLessThanOrEqual(end, start)
        XCTAssertGreaterThan(end, start - 120)
    }
}

final class HapticsTests: XCTestCase {
    func testEveryPatternBuilds() throws {
        for kind in HapticLibrary.kinds {
            let score = try XCTUnwrap(HapticLibrary.score(kind), kind)
            XCTAssertFalse(score.taps.isEmpty, kind)
            XCTAssertNoThrow(try score.pattern(gain: 1), kind)
        }
        XCTAssertNil(HapticLibrary.score("unknown"))
    }

    func testStrengthsAreOrdered() throws {
        func peak(_ kind: String) throws -> Float { try XCTUnwrap(HapticLibrary.score(kind)?.taps.map(\.i).max()) }
        XCTAssertLessThan(try peak("pickup"), try peak("capture"))
        XCTAssertLessThan(try peak("drop"), try peak("capture"))
        XCTAssertLessThan(try peak("capture"), try peak("check"))
        XCTAssertLessThan(try peak("loss"), try peak("capture"))
        XCTAssertLessThan(try peak("draw"), try peak("capture"))
        XCTAssertLessThan(try peak("lowtime"), try peak("capture"))
        let win = try XCTUnwrap(HapticLibrary.score("win"))
        let check = try XCTUnwrap(HapticLibrary.score("check"))
        XCTAssertGreaterThan(win.rank, check.rank)
        XCTAssertGreaterThan(win.taps.count, 3)
    }
}
