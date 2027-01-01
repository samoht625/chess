import Foundation

/// Games, rating and settings the app keeps between launches, in one file in Application Support.
final class GameStore {
    /// Forty reviewed games take a few megabytes at most.
    static let limit = 32_000_000

    let file: URL
    private(set) var values: [String: String]

    init(file: URL = GameStore.standard) {
        self.file = file
        let data = try? Data(contentsOf: file)
        values = data.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:]
    }

    static var standard: URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return folder.appendingPathComponent("TinyChess", isDirectory: true).appendingPathComponent("store.json")
    }

    static func accepts(_ key: String, _ value: String?) -> Bool {
        key.hasPrefix("chess.") && (value?.utf8.count ?? 0) < limit
    }

    /// A nil value removes the key.
    func set(_ key: String, _ value: String?) {
        guard Self.accepts(key, value) else { return }
        values[key] = value
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(values).write(to: file, options: .atomic)
        } catch {
            NSLog("TinyChess: could not save games: %@", error.localizedDescription)
        }
    }
}
