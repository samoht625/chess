import CoreHaptics
import UIKit

/// One designed touch: taps over short, fading rumbles.
struct HapticScore {
    struct Tap { var t: Double; var i: Float; var s: Float }
    struct Hum { var t: Double; var d: Double; var i: Float; var s: Float }

    var taps: [Tap] = []
    var hums: [Hum] = []
    /// Higher ranks interrupt lower ones.
    var rank = 0
    /// How long this touch holds off others of the same or lower rank.
    var hold = 0.0

    var duration: Double {
        max(taps.map(\.t).max() ?? 0, hums.map { $0.t + $0.d }.max() ?? 0)
    }

    mutating func tap(_ t: Double, _ i: Float, _ s: Float) { taps.append(Tap(t: t, i: i, s: s)) }

    /// A rumble that fades out over `d` seconds.
    mutating func hum(_ t: Double, _ d: Double, _ i: Float, _ s: Float) {
        hums.append(Hum(t: t, d: d, i: i, s: s))
    }

    private static let decay: [(Double, Float)] = [(0, 1), (0.25, 0.55), (0.6, 0.2), (1, 0)]

    func pattern(gain: Float) throws -> CHHapticPattern {
        func params(_ i: Float, _ s: Float) -> [CHHapticEventParameter] {
            [CHHapticEventParameter(parameterID: .hapticIntensity, value: min(1, max(0.05, i * gain))),
             CHHapticEventParameter(parameterID: .hapticSharpness, value: min(1, max(0, s)))]
        }
        var events = taps.map { CHHapticEvent(eventType: .hapticTransient, parameters: params($0.i, $0.s), relativeTime: $0.t) }
        var curves: [CHHapticParameterCurve] = []
        for h in hums {
            events.append(CHHapticEvent(eventType: .hapticContinuous, parameters: params(h.i, h.s), relativeTime: h.t, duration: h.d))
            // A curve scales every event after it, so it returns to full level once the rumble ends.
            var points = Self.decay.map { CHHapticParameterCurve.ControlPoint(relativeTime: $0.0 * h.d, value: $0.1) }
            points.append(.init(relativeTime: h.d + 0.005, value: 1))
            curves.append(CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: points, relativeTime: h.t))
        }
        return try CHHapticPattern(events: events, parameterCurves: curves)
    }
}

enum HapticLibrary {
    /// The same list as HAPTICS in src/platform.ts.
    static let kinds = ["pickup", "drop", "capture", "check", "win", "loss", "draw", "lowtime", "step", "found"]

    static func score(_ kind: String) -> HapticScore? {
        var h = HapticScore()
        switch kind {
        case "pickup":
            // A light, crisp lift.
            h.tap(0, 0.3, 0.6)
            h.hold = 0.05
        case "drop":
            // Wood set down on wood.
            h.tap(0, 0.42, 0.35)
            h.hold = 0.05
        case "step":
            // The faintest notch, for stepping through a line.
            h.tap(0, 0.25, 0.5)
            h.hold = 0.06
        case "capture":
            // Two pieces meet: a knock and its echo.
            h.rank = 1
            h.hold = 0.15
            h.tap(0, 0.7, 0.55)
            h.tap(0.075, 0.4, 0.3)
        case "check":
            // One firm blow with weight behind it.
            h.rank = 2
            h.hold = 0.2
            h.tap(0, 1, 0.7)
            h.hum(0.01, 0.08, 0.5, 0.35)
        case "found":
            // Two rising notes for a right answer.
            h.rank = 1
            h.hold = 0.2
            h.tap(0, 0.4, 0.45)
            h.tap(0.09, 0.65, 0.65)
        case "lowtime":
            // A soft tick-tock.
            h.rank = 1
            h.hold = 0.2
            h.tap(0, 0.35, 0.3)
            h.tap(0.16, 0.35, 0.3)
        case "win":
            // A rising run that lands on one full beat and rings out.
            h.rank = 3
            for (t, i) in [(0.0, 0.45), (0.1, 0.55), (0.2, 0.7), (0.36, 1.0), (0.56, 0.6), (0.66, 0.9)] { h.tap(t, Float(i), 0.6) }
            h.hum(0.37, 0.16, 0.45, 0.35)
            h.hum(0.67, 0.4, 0.5, 0.3)
            h.hold = h.duration
        case "loss":
            // Two soft, falling beats.
            h.rank = 3
            h.tap(0, 0.45, 0.2)
            h.tap(0.18, 0.3, 0.1)
            h.hum(0.19, 0.25, 0.22, 0.05)
            h.hold = h.duration
        case "draw":
            // Two even, gentle beats.
            h.rank = 3
            h.tap(0, 0.35, 0.25)
            h.tap(0.16, 0.35, 0.25)
            h.hold = 0.3
        default: return nil
        }
        return h
    }
}

@MainActor
final class Haptics {
    private var engine: CHHapticEngine?
    private var running = false
    private var enabled = true
    private var cache: [String: CHHapticPattern] = [:]
    private var quietUntil = 0.0
    private var quietRank = 0
    let supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics

    private lazy var impact = UIImpactFeedbackGenerator(style: .medium)
    private lazy var notice = UINotificationFeedbackGenerator()

    func setEnabled(_ on: Bool) {
        guard on != enabled else { return }
        enabled = on
        if on { prepare() } else { suspend() }
    }

    func prepare() {
        guard supported, enabled, !running else { return }
        if engine == nil {
            guard let e = try? CHHapticEngine() else { return }
            e.playsHapticsOnly = true
            e.isAutoShutdownEnabled = false
            e.stoppedHandler = { [weak self] _ in
                Task { @MainActor in self?.running = false }
            }
            e.resetHandler = { [weak self] in
                Task { @MainActor in
                    self?.running = false
                    self?.prepare()
                }
            }
            engine = e
        }
        do {
            try engine?.start()
            running = true
        } catch {
            running = false
        }
    }

    func suspend() {
        guard running else { return }
        running = false
        engine?.stop(completionHandler: nil)
    }

    func play(_ kind: String) {
        guard enabled, supported, let score = HapticLibrary.score(kind) else { return }
        let now = CACurrentMediaTime()
        // Touches never pile up, however fast the game sends them.
        if now < quietUntil, score.rank <= quietRank { return }
        quietUntil = now + score.hold
        quietRank = score.rank
        prepare()
        guard running, let engine else { return fallback(kind, score) }
        do {
            let pattern = try cache[kind] ?? score.pattern(gain: 1)
            cache[kind] = pattern
            try engine.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)
        } catch {
            fallback(kind, score)
        }
    }

    private func fallback(_ kind: String, _ score: HapticScore) {
        if kind == "win" { return notice.notificationOccurred(.success) }
        impact.impactOccurred(intensity: CGFloat(score.taps.first?.i ?? 0.5))
    }
}
