import SwiftUI

struct TabList: View {
    @ObservedObject var browser: Browser
    @State private var confirmClose = false
    var body: some View {
        NavigationStack {
            List {
                ForEach(browser.pages) { page in
                    TabLabel(browser: browser, page: page, compact: false)
                }
            }
            .navigationTitle("标签页 · \(browser.pages.count - 1)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭全部", role: .destructive) { confirmClose = true }
                        .disabled(browser.pages.count < 2)
                        .accessibilityIdentifier("closeAll")
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { browser.showingTabs = false }
                }
            }
            .confirmationDialog("关闭除导航首页外的所有标签页？",
                                isPresented: $confirmClose, titleVisibility: .visible) {
                Button("关闭所有网页", role: .destructive) { browser.closeAll() }
            }
        }
    }
}

struct TabStrip: View {
    @ObservedObject var browser: Browser
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 5) {
                    ForEach(browser.pages) { page in
                        TabLabel(browser: browser, page: page, compact: true)
                            .frame(width: page === browser.pages.first ? 132 : 208)
                            .padding(.leading, 12)
                            .background(page === browser.active ? Color.accentColor.opacity(0.14)
                                        : Color.secondary.opacity(0.07), in: .rect(cornerRadius: 12))
                            .id(page.id)
                    }
                }.padding(.horizontal, 12)
            }
            .frame(height: 44)
            .onChange(of: browser.active.id, initial: true) {
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) {
                    proxy.scrollTo(browser.active.id, anchor: .center)
                }
            }
        }
    }
}

private struct TabLabel: View {
    @ObservedObject var browser: Browser
    @ObservedObject var page: Page
    let compact: Bool
    private var home: Bool { page === browser.pages.first }
    var body: some View {
        HStack(spacing: 0) {
            Button {
                browser.select(page)
            } label: {
                HStack(spacing: 10) {
                    if home {
                        Image("Brand").resizable().frame(width: 23, height: 23)
                    } else {
                        Image(systemName: page.web == nil ? "moon.zzz" : "globe").foregroundStyle(.secondary)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text(home ? "导航首页" : (page.title ?? page.url?.server ?? "正在加载"))
                            .font(compact ? .subheadline : .body)
                            .lineLimit(1)
                        if !compact {
                            Text(home ? browser.instance.url.server : (page.url?.server ?? ""))
                                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(minHeight: compact ? 42 : 50)
                .contentShape(Rectangle())
            }
            .foregroundStyle(browser.active === page ? Color.accentColor : Color.primary)
            .accessibilityIdentifier(compact ? (home ? "strip-home" : "strip-page") : (home ? "tab-home" : "tab-page"))
            if !home {
                Button { browser.close(page) } label: {
                    Image(systemName: "xmark").font(.subheadline)
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }.foregroundStyle(.secondary).accessibilityLabel("关闭此标签页")
            }
        }
        .buttonStyle(.plain)
    }
}
