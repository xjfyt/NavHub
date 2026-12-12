import Combine
import WebKit
import UIKit

@MainActor
final class Page: ObservableObject, Identifiable {
    let id = UUID()
    @Published private(set) var web: WKWebView?
    @Published var error: String?
    @Published var url: URL?
    @Published var title: String?
    @Published var back = false
    @Published var forward = false
    @Published var loading = false
    @Published var progress = 0.0
    var lastRequest: URLRequest?
    weak var opener: Page?
    var lastSeen = Date()
    private var state: Any?
    private var bindings = Set<AnyCancellable>()

    func attach(_ view: WKWebView) {
        web = view
        view.allowsBackForwardNavigationGestures = true
        view.allowsLinkPreview = false
        #if DEBUG
        view.isInspectable = true
        #endif
        func bind<T>(_ source: KeyPath<WKWebView, T>, _ detail: ReferenceWritableKeyPath<Page, T>) {
            view.publisher(for: source).receive(on: RunLoop.main)
                .sink { [weak self] value in self?[keyPath: detail] = value }
                .store(in: &bindings)
        }
        bind(\.url, \.url)
        bind(\.title, \.title)
        bind(\.canGoBack, \.back)
        bind(\.canGoForward, \.forward)
        bind(\.isLoading, \.loading)
        bind(\.estimatedProgress, \.progress)
        if let state {
            view.interactionState = state
            self.state = nil
        } else if let url {
            view.load(URLRequest(url: url))
        }
    }

    func retry() {
        error = nil
        if let lastRequest { web?.load(lastRequest) }
        else { web?.reload() }
    }

    func dispose(preserveHistory: Bool = false) {
        if preserveHistory {
            state = web?.interactionState
            if let address = web?.url { url = address }
        }
        bindings.removeAll()
        web?.navigationDelegate = nil
        web?.uiDelegate = nil
        web?.stopLoading()
        web?.pauseAllMediaPlayback()
        web = nil
        lastRequest = nil
        loading = false
    }
}

struct SystemLink: Identifiable {
    let id = UUID()
    let url: URL
    let reason: String
}

@MainActor
final class Browser: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    @Published private(set) var instance = Instance.initial
    @Published private(set) var pages: [Page] = []
    @Published private(set) var active = Page()
    @Published var systemLink: SystemLink?
    @Published var showingSettings = false
    @Published var showingTabs = false
    @Published var tabLimitReached = false
    private var pendingLogin = false
    private let maxTabs = 50

    override init() {
        super.init()
        if Instance.saved != nil { start() }
    }

    func connect(_ next: Instance) {
        let login = next != .demo && (pages.isEmpty || next != instance)
        Instance.preferences.set(next.url.absoluteString, forKey: "home")
        instance = next
        start(login: login)
    }

    func clear() async {
        guard let data = active.web?.configuration.websiteDataStore else { return }
        pages.forEach { $0.dispose() }
        await data.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
        start()
    }

    private func start(login: Bool = false) {
        systemLink = nil
        pages.forEach { $0.dispose() }
        let config = configuration()
        config.applicationNameForUserAgent = "Mobile/15E148 NavHubClient/1.0"
        let home = Page()
        pages = [home]
        active = home
        attach(home, config)
        pendingLogin = login
        var parts = URLComponents(url: instance.url, resolvingAgainstBaseURL: false)
        if login { parts?.fragment = "navhub-login" }
        home.web?.load(URLRequest(url: parts?.url ?? instance.url))
    }

    private func configuration() -> WKWebViewConfiguration {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: instance.profile)
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.allowsInlineMediaPlayback = true
        return config
    }

    private func attach(_ page: Page, _ config: WKWebViewConfiguration) {
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        page.attach(view)
    }

    func select(_ page: Page) {
        guard pages.contains(where: { $0 === page }) else { return }
        if active !== page { active.web?.pauseAllMediaPlayback() }
        if page.web == nil { attach(page, configuration()) }
        page.lastSeen = Date()
        active = page
        showingTabs = false
        trim()
    }

    // The pinned home and visible page stay live. Other tabs keep WebKit's
    // interaction state in memory only; no visited URLs are written to defaults.
    func trim(underPressure: Bool = false) {
        let keep = underPressure ? 0 : (UIDevice.current.userInterfaceIdiom == .pad ? 5 : 3)
        let inactive = pages.dropFirst().filter { $0 !== active && $0.web != nil }
        for page in inactive.sorted(by: { $0.lastSeen > $1.lastSeen }).dropFirst(keep) {
            page.dispose(preserveHistory: true)
        }
    }

    func home() {
        if let page = pages.first { select(page) }
    }

    func close(_ page: Page) {
        guard page !== pages.first, let index = pages.firstIndex(where: { $0 === page }) else { return }
        pages.remove(at: index)
        if page === active {
            let inSwitcher = showingTabs
            let opener = pages.first { $0 === page.opener }
            select(opener ?? pages[max(0, index - 1)])
            showingTabs = inSwitcher && pages.count > 1
        }
        page.dispose()
    }

    func closeAll() {
        home()
        pages.dropFirst().forEach { $0.dispose() }
        pages = [active]
    }

    func goBack() {
        active.error = nil
        if let web = active.web, web.canGoBack { web.goBack() }
        else { close(active) }
    }

    private func newTab(_ config: WKWebViewConfiguration) -> Page? {
        guard pages.count <= maxTabs else {
            tabLimitReached = true
            return nil
        }
        let child = Page()
        child.opener = active
        pages.append(child)
        attach(child, config)
        select(child)
        return child
    }

    private func open(_ request: URLRequest) {
        newTab(configuration())?.web?.load(request)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard pendingLogin, webView === pages.first?.web,
              let url = webView.url, instance.sameOrigin(url),
              instance.url.path == url.path, url.fragment == "navhub-login"
        else { return }
        pendingLogin = false
        // Older deployments render the guest button asynchronously. A current
        // client-aware page consumes the fragment first, which cancels the fallback.
        webView.evaluateJavaScript("""
            (() => {
              const start = location.href;
              let attempts = 0;
              const probe = () => {
                if (location.href !== start || location.hash !== '#navhub-login') return;
                const avatar = document.querySelector('.avatar-btn');
                if (!avatar && ++attempts < 40) return setTimeout(probe, 200);
                history.replaceState(history.state, '', location.pathname + location.search);
                if (avatar?.matches('.avatar-btn[title="点击登录"]') &&
                    !document.querySelector('input[type=password], .login-screen')) avatar.click();
              };
              setTimeout(probe, 250);
            })()
            """, completionHandler: nil)
    }

    private func prompt(_ url: URL, reason: String) {
        guard !showingSettings, systemLink == nil else { return }
        systemLink = SystemLink(url: url, reason: reason)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Let WebKit handle content embedded within the current document.
        guard action.targetFrame?.isMainFrame != false else { return decisionHandler(.allow) }
        guard let page = pages.first(where: { $0.web === webView }),
              let url = action.request.url, url.user == nil, url.password == nil else {
            return decisionHandler(.cancel)
        }
        let popup = action.targetFrame == nil
        let isHome = page === pages.first
        let focused = page === active
        if url.absoluteString == "about:blank" && (popup || !isHome) {
            return decisionHandler(.allow)
        }
        switch url.scheme?.lowercased() {
        case "https", "http": break
        case "mailto", "tel", "sms":
            if focused && action.navigationType == .linkActivated {
                prompt(url, reason: "将通过系统应用打开 \(url.absoluteString.prefix(100))。")
            }
            return decisionHandler(.cancel)
        default: return decisionHandler(.cancel)
        }
        if instance.sameOrigin(url) && url.path == "/auth/login" {
            if focused {
                prompt(url, reason: "单点登录会在系统浏览器中继续，登录状态仅在浏览器中生效。也可返回使用密码登录。")
            }
            return decisionHandler(.cancel)
        }
        if action.shouldPerformDownload {
            if focused { prompt(url, reason: "请在系统浏览器中下载此文件。") }
            return decisionHandler(.cancel)
        }
        if popup {
            guard focused else { return decisionHandler(.cancel) }
            // WebKit will invoke createWebViewWith after enforcing its pop-up policy.
            return decisionHandler(.allow)
        }
        if isHome && !instance.contains(url) {
            if focused && action.request.httpMethod == "GET" { open(action.request) }
            else if focused { page.error = "已停止向其他站点提交表单。" }
            return decisionHandler(.cancel)
        }
        if action.request.httpMethod == "GET" { page.lastRequest = action.request }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard webView === active.web, let url = action.request.url,
              url.user == nil, url.password == nil else { return nil }
        let blank = url.absoluteString == "about:blank"
        guard blank || ["https", "http"].contains(url.scheme?.lowercased()) else { return nil }
        if instance.sameOrigin(url) && url.path == "/auth/login" {
            prompt(url, reason: "单点登录将在系统浏览器中继续。")
            return nil
        }
        if !blank && action.request.httpMethod == "GET" {
            open(action.request)
            return nil
        }
        // A real window is needed for a delayed about:blank destination or POST body.
        return newTab(config)?.web
    }

    func webViewDidClose(_ webView: WKWebView) {
        if let page = pages.first(where: { $0.web === webView }) { close(page) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame else { return decisionHandler(.allow) }
        if let url = response.response.url, !response.canShowMIMEType {
            if webView === active.web && ["http", "https"].contains(url.scheme) {
                prompt(url, reason: "此文件需要通过系统浏览器下载。")
            }
            return decisionHandler(.cancel)
        }
        if webView === pages.first?.web, let http = response.response as? HTTPURLResponse,
           http.statusCode >= 400 {
            pages.first?.error = CheckError.badStatus(http.statusCode).localizedDescription
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        pages.first { $0.web === webView }?.error = nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        guard (error as? URLError)?.code != .cancelled,
              !(error as NSError).domain.hasPrefix("WebKit") || (error as NSError).code != 102
        else { return }
        pages.first { $0.web === webView }?.error = error.localizedDescription
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        self.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pages.first { $0.web === webView }?.error = "网页进程已结束，请重新加载。"
    }
}
