import Foundation
import Network

// A separate iOS simulator process can exercise the network before the AUT's first launch.
let expectOnline = CommandLine.arguments[1] == "online"
let config = URLSessionConfiguration.ephemeral
config.timeoutIntervalForRequest = 6
config.timeoutIntervalForResource = 10
config.urlCache = nil
config.waitsForConnectivity = false
if !expectOnline {
    guard #available(iOS 17.0, *) else { exit(1) }
    config.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: 18443))]
}
let session = URLSession(configuration: config)
let url = URL(string: "https://example.com/?ios-probe=" + UUID().uuidString)!
let task = session.dataTask(with: url) { _, response, error in
    if let http = response as? HTTPURLResponse {
        print("Simulator received HTTP \(http.statusCode)")
        exit(expectOnline && (200..<300).contains(http.statusCode) ? 0 : 1)
    }
    if let failure = error as? URLError {
        print("Simulator network request failed: \(failure.code.rawValue) \(failure.localizedDescription)")
        exit(expectOnline ? 1 : 0)
    }
    print("Inconclusive network probe: \(String(describing: error))")
    exit(1)
}
task.resume()
dispatchMain()
