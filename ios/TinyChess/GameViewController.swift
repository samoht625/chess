import AVFoundation
import UIKit
import WebKit

/// A web view without the keyboard's form toolbar.
private final class GameWebView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
}

/// Forwards script messages without retaining the view controller.
private final class MessageRelay: NSObject, WKScriptMessageHandler {
    weak var target: GameViewController?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        target?.receive(body)
    }
}

final class GameViewController: UIViewController, WKNavigationDelegate, UIScrollViewDelegate {
    private let store = GameStore()
    private let haptics = Haptics()
    private var webView: WKWebView!
    private let cover = UIView()
    #if DEBUG
    private let stage = GameBundle.stage
    #endif
    private var inMatch = false
    private var active = true
    private var sentInsets: NSDictionary?
    private var saving = UIBackgroundTaskIdentifier.invalid
    private var typing = false

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { inMatch }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { inMatch ? .bottom : [] }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .all }

    override var canBecomeFirstResponder: Bool { true }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        takeKeyboard()
        #if DEBUG
        // `-landscape YES` turns a staged launch on its side for screenshots.
        if stage != nil, UserDefaults.standard.bool(forKey: "landscape") {
            view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: .landscapeRight)) { error in
                NSLog("TinyChess: could not rotate: %@", error.localizedDescription)
            }
        }
        #endif
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .launch

        let config = WKWebViewConfiguration()
        let root = Bundle.main.resourceURL!.appendingPathComponent("Game", isDirectory: true)
        config.setURLSchemeHandler(GameBundle(root: root), forURLScheme: GameBundle.scheme)
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.dataDetectorTypes = []
        config.preferences.isTextInteractionEnabled = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        let relay = MessageRelay()
        relay.target = self
        config.userContentController.add(relay, name: "tinychess")

        let web = GameWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .launch
        web.underPageBackgroundColor = .launch
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        web.navigationDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif

        let scroll = web.scrollView
        scroll.backgroundColor = .launch
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.isScrollEnabled = false
        scroll.bounces = false
        scroll.alwaysBounceVertical = false
        scroll.alwaysBounceHorizontal = false
        scroll.bouncesZoom = false
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 1
        scroll.pinchGestureRecognizer?.isEnabled = false
        scroll.showsVerticalScrollIndicator = false
        scroll.showsHorizontalScrollIndicator = false
        scroll.delaysContentTouches = false
        scroll.canCancelContentTouches = false
        scroll.delegate = self
        view.addSubview(web)
        webView = web

        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = .launch
        let logo = UIImageView(image: UIImage(named: "LaunchLogo"))
        logo.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(logo)
        NSLayoutConstraint.activate([
            logo.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            logo.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
        ])
        view.addSubview(cover)

        if #available(iOS 27.1, *) {
            view.addInteraction(UIHingeInteraction { [weak self] _, _ in
                DispatchQueue.main.async { self?.sendInsets() }
                // The regions can settle a moment after the hinge does.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self?.sendInsets() }
            })
        }

        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboard(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboard(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
        load()
    }

    func load() {
        let boot: [String: Any] = [
            "store": store.values,
            "insets": insets(),
            "haptics": haptics.supported,
            "tablet": UIDevice.current.userInterfaceIdiom == .pad,
        ]
        setInMatch(false)
        typing = false
        let controller = webView.configuration.userContentController
        controller.removeAllUserScripts()
        var script = "window.__tinychessBoot = \(Self.json(boot));"
        #if DEBUG
        if let stage {
            script += "\n" + stage
            watchStagedLaunch()
        }
        #endif
        controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        sentInsets = nil
        webView.load(URLRequest(url: GameBundle.start))
        // Never leave the launch cover up if the page fails to report in.
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.reveal() }
    }

    #if DEBUG
    /// Tells scripts/ios-screenshots.sh when the requested screen is up, through a file in the app's tmp folder.
    private func watchStagedLaunch() {
        let file = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("staged")
        try? FileManager.default.removeItem(at: file)
        let began = Date()
        let probe = "window.__staged ? (window.__staged === 'ready' ? innerWidth + 'x' + innerHeight : String(window.__staged)) : ''"
        Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] timer in
            self?.webView.evaluateJavaScript(probe) { value, _ in
                guard let text = value as? String, !text.isEmpty, timer.isValid else { return }
                timer.invalidate()
                let i = self?.view.safeAreaInsets ?? .zero
                var line = "\(text) after \(Int(Date().timeIntervalSince(began)))s, safe area \(Int(i.top)) \(Int(i.right)) \(Int(i.bottom)) \(Int(i.left))"
                let all = self?.insets() ?? [:]
                if let top = all["top"] as? CGFloat, top > i.top { line += ", below window controls \(Int(top))" }
                if let fold = all["fold"] { line += ", fold \(Self.json(fold))" }
                if let covered = all["occlusions"] { line += ", covered \(Self.json(covered))" }
                try? line.write(to: file, atomically: true, encoding: .utf8)
            }
        }
    }
    #endif

    private func reveal() {
        guard cover.superview != nil, cover.alpha == 1 else { return }
        UIView.animate(withDuration: 0.25, animations: { self.cover.alpha = 0 }, completion: { _ in self.cover.removeFromSuperview() })
    }

    // MARK: Layout

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        sendInsets()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        sendInsets()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.sendInsets() }
    }

    private func insets() -> [String: Any] {
        let i = view.safeAreaInsets
        var out: [String: Any] = ["top": i.top, "right": i.right, "bottom": i.bottom, "left": i.left]
        if #available(iOS 26.0, *), traitCollection.userInterfaceIdiom == .pad {
            // The controls of an iPad window that does not fill the screen sit in one top corner.
            let below = view.edgeInsets(for: .safeArea(cornerAdaptation: .vertical))
            let beside = view.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
            if below.top > i.top + 1, abs((beside.left - i.left) - (beside.right - i.right)) > 1 { out["top"] = below.top }
        }
        if #available(iOS 27.1, *) {
            if let hinge = view.reservedRegions(kind: .division, options: .includeInactive).first {
                let f = hinge.frame
                let fold: [String: Any] = ["x": f.midX, "y": f.midY, "size": min(f.width, f.height), "active": hinge.isActive]
                out["fold"] = fold
            }
            let covered: [[String: CGFloat]] = view.reservedRegions(kind: .occlusion, options: .includeInactive).filter { $0.isActive }.map { region in
                let f = region.frame
                return ["x": f.minX, "y": f.minY, "width": f.width, "height": f.height]
            }
            if !covered.isEmpty { out["occlusions"] = covered }
        }
        return out
    }

    private func sendInsets() {
        guard webView != nil, !webView.isLoading else { return }
        let next = insets()
        let dict = next as NSDictionary
        if let sentInsets, sentInsets.isEqual(dict) { return }
        sentInsets = dict
        webView.evaluateJavaScript("window.__tinychessShell && window.__tinychessShell.insets(\(Self.json(next)))")
    }

    // MARK: Lifecycle

    func setActive(_ on: Bool) {
        active = on
        UIApplication.shared.isIdleTimerDisabled = on && inMatch
        guard let webView else { return }
        if on {
            takeKeyboard()
            try? AVAudioSession.sharedInstance().setActive(true)
            haptics.prepare()
        } else {
            haptics.suspend()
        }
        webView.evaluateJavaScript("window.__tinychessShell && window.__tinychessShell.pause(\(!on))")
        if !on { stayAwakeToSave() }
        if !on {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    // MARK: Keyboard

    /// WebKit can ignore a hardware keyboard until the page is touched, so the shell catches the game's keys itself.
    private static let keys: [(input: String, key: String, title: String?)] = [
        (UIKeyCommand.inputLeftArrow, "ArrowLeft", "Back"),
        (UIKeyCommand.inputRightArrow, "ArrowRight", "Forward"),
        (UIKeyCommand.inputUpArrow, "ArrowUp", nil),
        (UIKeyCommand.inputDownArrow, "ArrowDown", nil),
        ("\r", "Enter", "Continue"),
        (UIKeyCommand.inputEscape, "Escape", nil),
        ("\u{8}", "Backspace", nil),
        (UIKeyCommand.inputHome, "Home", nil),
        ("m", "m", "Move with the Keyboard"),
        ("f", "f", "Flip Board"),
        ("h", "h", "Hint"),
        ("s", "s", "Show Me"),
        ("g", "g", "Whole Game"),
        ("r", "r", "Recap"),
        ("1", "1", nil), ("2", "2", nil), ("3", "3", nil),
        ("q", "q", nil), ("n", "n", nil), ("b", "b", nil),
    ]

    private static let commands: [UIKeyCommand] = {
        let settings = UIKeyCommand(title: "Settings", action: #selector(GameViewController.pressed(_:)), input: ",", modifierFlags: .command)
        settings.wantsPriorityOverSystemBehavior = true
        return [settings] + keys.map { entry in
            let command = UIKeyCommand(title: entry.title ?? "", action: #selector(GameViewController.pressed(_:)), input: entry.input, modifierFlags: [])
            command.wantsPriorityOverSystemBehavior = true
            return command
        }
    }()

    override var keyCommands: [UIKeyCommand]? {
        // A text field or slider keeps its keys, and so does VoiceOver.
        typing || UIAccessibility.isVoiceOverRunning ? nil : Self.commands
    }

    private func takeKeyboard() {
        guard let webView, webView.window != nil, !typing else { return }
        if !webView.becomeFirstResponder() { becomeFirstResponder() }
    }

    @objc private func pressed(_ command: UIKeyCommand) {
        if command.modifierFlags.contains(.command) { return sendKey(",", command: true) }
        if let entry = Self.keys.first(where: { $0.input == command.input }) { sendKey(entry.key, command: false) }
    }

    func sendKey(_ key: String, command: Bool) {
        webView?.evaluateJavaScript("window.__tinychessShell && window.__tinychessShell.key(\(Self.json([key]))[0], \(command))")
    }

    /// Keeps the app running briefly, so the save the page sends on pausing reaches the disk.
    private func stayAwakeToSave() {
        endSaving()
        saving = UIApplication.shared.beginBackgroundTask(withName: "Save game") { [weak self] in self?.endSaving() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.endSaving() }
    }

    private func endSaving() {
        guard saving != .invalid else { return }
        UIApplication.shared.endBackgroundTask(saving)
        saving = .invalid
    }

    @objc private func keyboard(_ note: Notification) {
        var height: CGFloat = 0
        if note.name != UIResponder.keyboardWillHideNotification,
           let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
           let screen = view.window?.windowScene?.screen {
            let local = view.convert(frame, from: screen.coordinateSpace)
            // A floating iPad keyboard covers no whole edge.
            if local.maxY >= view.bounds.maxY - 1 { height = max(0, view.bounds.maxY - local.minY) }
        }
        webView.evaluateJavaScript("window.__tinychessShell && window.__tinychessShell.keyboard(\(height))")
    }

    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        if type == .ended, active {
            try? AVAudioSession.sharedInstance().setActive(true)
            webView.evaluateJavaScript("window.__tinychessShell && window.__tinychessShell.audio()")
        }
    }

    // MARK: Bridge

    fileprivate func receive(_ body: [String: Any]) {
        switch body["t"] as? String {
        case "ready":
            reveal()
            sentInsets = nil
            sendInsets()
            if !active { setActive(false) }
        case "store":
            #if DEBUG
            // Sample games for screenshots are never kept.
            if stage != nil { return }
            #endif
            if let key = body["key"] as? String { store.set(key, body["value"] as? String) }
        case "haptic":
            if active, let kind = body["kind"] as? String { haptics.play(kind) }
        case "hapticsOn":
            haptics.setEnabled(body["on"] as? Bool ?? true)
        case "typing":
            typing = body["on"] as? Bool ?? false
        case "match":
            setInMatch(body["on"] as? Bool ?? false)
        case "open":
            if let page = body["page"] as? String, let url = GameBundle.pages[page] {
                UIApplication.shared.open(url)
            }
        case "log":
            NSLog("TinyChess: %@", body["text"] as? String ?? "")
        default:
            break
        }
    }

    private func setInMatch(_ on: Bool) {
        inMatch = on
        UIApplication.shared.isIdleTimerDisabled = active && on
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        if on && active { haptics.prepare() }
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == GameBundle.scheme ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        sendInsets()
        takeKeyboard()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // The game is saved after every move, so it comes back where it was.
        load()
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if scrollView.contentOffset != .zero { scrollView.contentOffset = .zero }
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { nil }

    static func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value), let s = String(data: data, encoding: .utf8) else { return "{}" }
        return s
    }
}
