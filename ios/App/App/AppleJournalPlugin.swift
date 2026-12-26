#if DEBUG
import AuthenticationServices
import Capacitor
import CryptoKit
import Security

/// Only registered by the development bridge. Supabase validates the Apple ID
/// token and nonce before the web client receives an authenticated session.
@objc(AppleJournalPlugin)
final class AppleJournalPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    let identifier = "AppleJournalPlugin"
    let jsName = "AppleJournal"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)]

    private struct Request {
        let controller: ASAuthorizationController
        let call: CAPPluginCall
        let nonce: String
        let state: String
        let window: UIWindow
    }
    private var pending: Request?

    @objc func authorize(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pending == nil, let window = self.bridge?.viewController?.view.window else {
                call.reject("Apple sign-in is unavailable")
                return
            }
            var bytes = [UInt8](repeating: 0, count: 32)
            let result = bytes.withUnsafeMutableBytes { buffer in
                SecRandomCopyBytes(kSecRandomDefault, buffer.count, buffer.baseAddress!)
            }
            guard result == errSecSuccess else {
                call.reject("Unable to start Apple sign-in")
                return
            }
            let nonce = Data(bytes).base64EncodedString()
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.email]
            request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            let state = UUID().uuidString
            request.state = state
            let controller = ASAuthorizationController(authorizationRequests: [request])
            self.pending = Request(controller: controller, call: call, nonce: nonce, state: state, window: window)
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        pending?.window ?? ASPresentationAnchor()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let request = pending, request.controller === controller else { return }
        pending = nil
        guard let identity = authorization.credential as? ASAuthorizationAppleIDCredential,
              identity.state == request.state, let data = identity.identityToken,
              let token = String(data: data, encoding: .utf8), !token.isEmpty else {
            request.call.reject("Apple did not return the requested credential")
            return
        }
        // Email may be a relay address, or absent on subsequent authorizations.
        request.call.resolve(["token": token, "nonce": request.nonce])
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let request = pending, request.controller === controller else { return }
        pending = nil
        if (error as NSError).domain == ASAuthorizationError.errorDomain,
           (error as NSError).code == ASAuthorizationError.canceled.rawValue {
            request.call.resolve(["cancelled": true])
        } else {
            request.call.reject("Apple sign-in failed")
        }
    }
}
#endif
