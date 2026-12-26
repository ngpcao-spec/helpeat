import UIKit
import Capacitor
#if HELPEAT_SYNC_TEST && targetEnvironment(simulator)
import WebKit

private final class JournalTestController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        let file = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/journal-test.json")
        guard let data = try? Data(contentsOf: file), let json = String(data: data, encoding: .utf8) else { return }
        try? FileManager.default.removeItem(at: file)
        let source = "if (location.protocol === 'capacitor:' && location.hostname === 'localhost') globalThis.helpeatTestIdentity = \(json);"
        webView?.configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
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

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        #if HELPEAT_OFFLINE_TEST && targetEnvironment(simulator)
        window?.rootViewController = OfflineProbeController()
        #elseif HELPEAT_SYNC_TEST && targetEnvironment(simulator)
        window?.rootViewController = JournalTestController()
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
