import Foundation

// A separate iOS simulator process can exercise the network before the AUT's first launch.
let expectOnline = CommandLine.arguments[1] == "online"
let config = URLSessionConfiguration.ephemeral
config.timeoutIntervalForRequest = 6
config.timeoutIntervalForResource = 10
config.urlCache = nil
config.waitsForConnectivity = false
let session = URLSession(configuration: config)
let url = URL(string: "https://example.com/?ios-probe=" + UUID().uuidString)!
let task = session.dataTask(with: url) { _, response, error in
    if let http = response as? HTTPURLResponse {
        print("Simulator received HTTP \(http.statusCode)")
        exit(expectOnline && (200..<300).contains(http.statusCode) ? 0 : 1)
    }
    let allowed: [URLError.Code] = [.timedOut, .cannotFindHost, .cannotConnectToHost,
                                     .dnsLookupFailed, .notConnectedToInternet, .networkConnectionLost]
    if let failure = error as? URLError, allowed.contains(failure.code) {
        print("Simulator network request failed: \(failure.code.rawValue) \(failure.localizedDescription)")
        exit(expectOnline ? 1 : 0)
    }
    print("Inconclusive network probe: \(String(describing: error))")
    exit(1)
}
task.resume()
dispatchMain()
