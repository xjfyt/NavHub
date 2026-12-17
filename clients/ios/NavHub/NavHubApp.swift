import SwiftUI
import WebKit

@main
struct NavHubApp: App {
    @StateObject private var browser = Browser()

    var body: some Scene {
        WindowGroup {
            if browser.pages.isEmpty { WelcomeScreen(browser: browser) }
            else { BrowserScreen(browser: browser) }
        }
    }
}

struct WebSurface: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

struct BrowserScreen: View {
    @ObservedObject var browser: Browser

    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                if let web = browser.active.web {
                    WebSurface(web: web)
                        .id(browser.active.id)
                        .transition(.asymmetric(insertion: .opacity, removal: .identity))
                }
                PageStatus(page: browser.active, browser: browser)
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: browser.active.id)
            if sizeClass == .regular && browser.pages.count > 1 {
                TabStrip(browser: browser)
            }
            BrowserBar(page: browser.active, browser: browser)
        }
        .sheet(isPresented: $browser.showingSettings) { SettingsScreen(browser: browser) }
        .sheet(isPresented: $browser.showingTabs) {
            TabList(browser: browser).presentationDetents([.medium, .large])
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in
            browser.trim(underPressure: true)
        }
        .alert("已打开 50 个网页", isPresented: $browser.tabLimitReached) {
            Button("管理标签页") { browser.showingTabs = true }
            Button("取消", role: .cancel) {}
        }
        .alert(item: $browser.systemLink) { link in
            Alert(title: Text("在应用外打开？"), message: Text(link.reason), primaryButton: .default(Text("继续")) {
                UIApplication.shared.open(link.url)
            }, secondaryButton: .cancel(Text("取消")))
        }
    }
}

private struct PageStatus: View {
    @ObservedObject var page: Page
    @ObservedObject var browser: Browser
    var body: some View {
        if let error = page.error {
            ContentUnavailableView {
                Label("无法打开网页", systemImage: "network.slash")
            } description: {
                Text(error)
            } actions: {
                Button("重新加载") { page.retry() }.buttonStyle(.borderedProminent)
                if page !== browser.pages.first, let url = page.lastRequest?.url {
                    Link("用系统浏览器打开", destination: url)
                } else {
                    Button("更改服务器") { browser.showingSettings = true }
                }
            }
            .background(Color(uiColor: .systemBackground))
        } else if page.loading && page.url == nil {
            ProgressView("正在连接…").padding().background(.thinMaterial, in: .rect(cornerRadius: 16))
        }
    }
}

private struct BrowserBar: View {
    @ObservedObject var page: Page
    @ObservedObject var browser: Browser
    private var home: Bool { page === browser.pages.first }

    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        HStack(spacing: 0) {
            if !home {
                control("导航首页", "house", "home") { browser.home() }
            }
            if !home || page.back || page.forward {
                control("后退", "chevron.backward", "back") { browser.goBack() }
                    .disabled(home && !page.back)
                    .opacity(home && !page.back ? 0.35 : 1)
                if sizeClass == .regular {
                    control("前进", "chevron.forward", "forward") { page.web?.goForward() }
                        .disabled(!page.forward)
                        .opacity(page.forward ? 1 : 0.35)
                }
            }
            Menu {
                if let url = page.url, ["https", "http"].contains(url.scheme) {
                    Text(url.server)
                    Button("复制链接", systemImage: "doc.on.doc") { UIPasteboard.general.url = url }
                    ShareLink(item: url) { Label("分享", systemImage: "square.and.arrow.up") }
                    Link(destination: url) { Label("在系统浏览器中打开", systemImage: "safari") }
                }
                if sizeClass == .compact {
                    if page.forward { Button("前进", systemImage: "chevron.forward") { page.web?.goForward() } }
                    Button("刷新", systemImage: "arrow.clockwise") { page.web?.reload() }
                }
                Button("服务器设置", systemImage: "gearshape") { browser.showingSettings = true }
            } label: {
                HStack(spacing: 6) {
                    if home {
                        Image("Brand").resizable().frame(width: 23, height: 23)
                        if browser.instance == .demo {
                            Text("演示 · 数据不保存").font(.subheadline.weight(.medium))
                        } else {
                            Text(browser.instance.url.server).font(.subheadline.weight(.medium))
                        }
                    } else {
                        Image(systemName: page.url?.scheme == "https" ? "lock.fill" : "globe").font(.caption)
                        Text(page.url?.server ?? "正在加载").font(.subheadline)
                    }
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(.secondary)
                }
                .lineLimit(1).truncationMode(.middle)
                .frame(maxWidth: .infinity, minHeight: 36)
                .background(Color.secondary.opacity(0.1), in: Capsule())
            }
            .accessibilityIdentifier("address")
            if sizeClass == .regular {
                control("刷新", "arrow.clockwise", "reload") {
                    if page.error != nil { page.retry() } else { page.web?.reload() }
                }
            }
            Button { browser.showingTabs = true } label: {
                Text(String(browser.pages.count - 1)).font(.caption.weight(.semibold)).monospacedDigit()
                    .frame(width: 24, height: 22)
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(lineWidth: 1.7))
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("标签页").accessibilityIdentifier("tabs")
            if home || sizeClass == .regular {
                control("设置", "gearshape", "settings") { browser.showingSettings = true }
            }
            if !home {
                control("关闭网页", "xmark", "close") { browser.close(page) }
            }
        }
        .foregroundStyle(.primary)
        .frame(maxWidth: 720)
        .padding(.horizontal, 12).padding(.vertical, 2)
        .frame(maxWidth: .infinity)
        .background(.regularMaterial)
        .overlay(alignment: .top) {
            if page.loading { ProgressView(value: page.progress).progressViewStyle(.linear) }
            else { Divider() }
        }
    }

    private func control(_ label: String, _ symbol: String, _ id: String,
                         action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.body.weight(.medium))
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(label)
        .accessibilityIdentifier(id)
    }
}
