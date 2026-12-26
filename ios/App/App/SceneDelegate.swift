import UIKit
import Capacitor
#if HELPEAT_SYNC_TEST && targetEnvironment(simulator)
import WebKit

private final class JournalTestController: CAPBridgeViewController, WKScriptMessageHandler {
    private let library = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library")

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let scripts = webView?.configuration.userContentController else { return }
        let loginFile = library.appendingPathComponent("journal-test.json")
        let scriptFile = library.appendingPathComponent("journal-interface.js")
        guard let login = try? String(contentsOf: loginFile, encoding: .utf8),
              let driver = try? String(contentsOf: scriptFile, encoding: .utf8) else { return }
        try? FileManager.default.removeItem(at: loginFile)
        try? FileManager.default.removeItem(at: scriptFile)
        let local = "location.protocol === 'capacitor:' && location.hostname === 'localhost'"
        scripts.addUserScript(WKUserScript(source: "if (\(local)) globalThis.helpeatTestIdentity = \(login);",
                                           injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let world = WKContentWorld.world(name: "JournalUITest")
        scripts.add(self, contentWorld: world, name: "journalEvidence")
        scripts.addUserScript(WKUserScript(source: "if (\(local)) {\n" + driver + "\n}",
                                           injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: world))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let result = message.body as? [String: Any],
              let data = try? JSONSerialization.data(withJSONObject: result) else { return }
        let name = result["started"] as? Bool == true ? "journal-started.json" : "journal-result.json"
        try? data.write(to: library.appendingPathComponent(name), options: .atomic)
    }
}
#endif
#if HELPEAT_OFFLINE_TEST && targetEnvironment(simulator)
import WebKit

// Exercise the real WebKit transport in each fresh process before the first tap.
private final class OfflineProbeController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        let host = ProcessInfo.processInfo.arguments.contains("-journal-relaunch") ? "example.net" : "example.org"
        let probe = """
        (async () => {
          const outcome = await fetch('https://\(host)/?nonce=' + Date.now(), {mode:'no-cors', cache:'no-store'})
            .then(() => 'reachable', () => 'blocked')
          const status = document.createElement('span')
          status.style.cssText = 'position:fixed;top:0;right:0;z-index:9999;pointer-events:none'
          status.textContent = 'CI network ' + outcome
          document.body.append(status)
          document.addEventListener('click', () => status.remove(), {once:true})
        })()
        """
        webView?.configuration.userContentController.addUserScript(WKUserScript(source: probe, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
}
#endif

#if DEBUG
private final class AppleDevelopmentController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(AppleJournalPlugin())
    }
}
#endif

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        #if HELPEAT_OFFLINE_TEST && targetEnvironment(simulator)
        window?.rootViewController = OfflineProbeController()
        #elseif HELPEAT_SYNC_TEST && targetEnvironment(simulator)
        window?.rootViewController = JournalTestController()
        #elseif DEBUG
        window?.rootViewController = AppleDevelopmentController()
        #else
        window?.rootViewController = CAPBridgeViewController()
        #endif
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
