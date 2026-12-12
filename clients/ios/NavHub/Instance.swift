import CryptoKit
import Foundation

struct Instance: Equatable {
    static let demo = Instance("https://xjfyt.github.io/NavHub/")!
    let url: URL

    init?(_ input: String) {
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.contains("\\"), !text.contains(where: \.isWhitespace),
              var parts = URLComponents(string: text),
              let host = parts.host?.lowercased(), !host.isEmpty,
              let scheme = parts.scheme?.lowercased(),
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              (1...65535).contains(parts.port ?? 443)
        else { return nil }

        #if DEBUG
        let loopback = scheme == "http" && ["127.0.0.1", "localhost", "[::1]"].contains(host)
        #else
        let loopback = false
        #endif
        guard scheme == "https" || loopback else { return nil }
        parts.scheme = scheme
        parts.host = host
        if parts.port == (scheme == "https" ? 443 : 80) { parts.port = nil }
        if parts.path.isEmpty { parts.path = "/" }
        guard let parsed = parts.url, parsed.absoluteString.utf8.count <= 2048 else { return nil }
        url = parsed.standardized
    }

    static var preferences: UserDefaults {
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-NavHubUITests"),
           let prefs = UserDefaults(suiteName: "cn.xjfyt.navhub.uitests.local") {
            return prefs
        }
        #endif
        return .standard
    }

    static var saved: Instance? {
        preferences.string(forKey: "home").flatMap(Instance.init)
    }

    static var initial: Instance {
        if let saved { return saved }
        #if DEBUG
        if let raw = ProcessInfo.processInfo.environment["NAVHUB_DEBUG_URL"], let local = Instance(raw) {
            return local
        }
        #endif
        return .demo
    }

    // WebKit profiles are scoped to the full entry URL, including path and port.
    var profile: UUID {
        let data = Array(SHA256.hash(data: Data(url.absoluteString.utf8)).prefix(16))
        return data.withUnsafeBytes { UUID(uuid: $0.loadUnaligned(as: uuid_t.self)) }
    }

    func sameOrigin(_ other: URL) -> Bool {
        url.scheme == other.scheme?.lowercased() &&
        url.host?.lowercased() == other.host?.lowercased() &&
        (url.port ?? defaultPort) == (other.port ?? defaultPort)
    }

    private var defaultPort: Int { url.scheme == "https" ? 443 : 80 }

    func contains(_ other: URL) -> Bool {
        guard sameOrigin(other) else { return false }
        let root = url.path
        return root == "/" || other.path == root || other.path.hasPrefix(root + "/")
    }
}

extension URL {
    var server: String {
        guard let host else { return "空白页" }
        return port.map { "\(host):\($0)" } ?? host
    }
}

private final class RedirectGuard: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        guard let original = task.originalRequest?.url, let next = request.url,
              let instance = Instance(original.absoluteString), instance.sameOrigin(next),
              next.user == nil, next.password == nil else {
            completionHandler(nil)
            return
        }
        completionHandler(request)
    }
}

enum CheckError: LocalizedError {
    case redirect(String), badStatus(Int), unexpected
    var errorDescription: String? {
        switch self {
        case .redirect(let target): return "服务器跳转至 \(target)，请确认后手动填写目标地址。"
        case .badStatus(401), .badStatus(403): return "服务器要求额外身份验证，请检查访问权限。"
        case .badStatus(let status): return "服务器返回 HTTP \(status)，请检查地址与服务状态。"
        case .unexpected: return "未识别到 NavHub，请核对服务器地址。"
        }
    }
}

extension Instance {
    func check() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForResource = 12
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        let session = URLSession(configuration: config, delegate: RedirectGuard(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }

        func fetch(_ address: URL) async throws -> (Data, HTTPURLResponse) {
            let (data, response) = try await session.data(from: address)
            guard let http = response as? HTTPURLResponse else { throw CheckError.unexpected }
            if (300..<400).contains(http.statusCode),
               let location = http.value(forHTTPHeaderField: "Location"),
               let target = URL(string: location, relativeTo: address) {
                throw CheckError.redirect(target.server)
            }
            guard (200..<300).contains(http.statusCode) else { throw CheckError.badStatus(http.statusCode) }
            return (data, http)
        }
        let (_, home) = try await fetch(url)
        guard home.mimeType == "text/html" else { throw CheckError.unexpected }
        if self == .demo { return }
        let (data, _) = try await fetch(URL(string: "/auth/status", relativeTo: url)!.absoluteURL)
        struct Status: Decodable { let authenticated: Bool }
        guard (try? JSONDecoder().decode(Status.self, from: data)) != nil else { throw CheckError.unexpected }
    }
}
