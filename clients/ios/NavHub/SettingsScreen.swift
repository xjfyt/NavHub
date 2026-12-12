import SwiftUI

struct SettingsScreen: View {
    @ObservedObject var browser: Browser
    @Environment(\.dismiss) private var dismiss
    @State private var draft = ""
    @State private var busy = false
    @State private var message: String?
    @State private var failure = false
    @State private var confirmClear = false
    @FocusState private var editing: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 14) {
                        Image("Brand").resizable().frame(width: 38, height: 38)
                            .padding(8).background(Color(red: 0.06, green: 0.09, blue: 0.15),
                                                   in: .rect(cornerRadius: 13))
                        VStack(alignment: .leading, spacing: 4) {
                            Text("NavHub").font(.title2.bold())
                            Text(browser.instance == .demo ? "演示 · 数据不保存" : browser.instance.url.server)
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 6)
                }
                Section {
                    TextField("https://nav.example.com/", text: $draft, axis: .vertical)
                        .lineLimit(1...4).keyboardType(.URL).autocorrectionDisabled()
                        .textInputAutocapitalization(.never).focused($editing)
                        .accessibilityIdentifier("server")
                        .onChange(of: draft) { message = nil }
                    Button { check(saving: false) } label: {
                        HStack {
                            Label("测试连接", systemImage: "network")
                            Spacer()
                            if busy { ProgressView() }
                        }
                    }
                    .accessibilityIdentifier("check")
                    if let message {
                        Label(message, systemImage: failure ? "exclamationmark.triangle" : "checkmark.circle")
                            .font(.callout).foregroundStyle(failure ? Color.orange : Color.green)
                            .accessibilityIdentifier("status")
                    }
                } header: {
                    Text("服务器地址")
                } footer: {
                    Text("填写可信的 NavHub HTTPS 地址。保存前会验证连接，切换服务器时将关闭已打开的网页。")
                }
                Section {
                    Button {
                        browser.connect(.demo)
                        dismiss()
                    } label: {
                        Label("恢复默认演示站", systemImage: "arrow.counterclockwise")
                    }
                    .accessibilityIdentifier("restore")
                    Button(role: .destructive) {
                        confirmClear = true
                    } label: {
                        Label("清除网站数据", systemImage: "trash")
                    }
                    .accessibilityIdentifier("clear")
                } footer: {
                    Text("各服务器独立保存网站数据。清除后会退出当前服务器及其内置浏览器中的网站。")
                }
            }
            .scrollDismissesKeyboard(.immediately)
            .disabled(busy)
            .navigationTitle("设置").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }.disabled(busy).accessibilityIdentifier("cancel")
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { check(saving: true) }.disabled(busy).accessibilityIdentifier("save")
                }
            }
            .confirmationDialog("清除当前服务器及其浏览记录、登录与缓存？",
                                isPresented: $confirmClear, titleVisibility: .visible) {
                Button("确认清除", role: .destructive) {
                    busy = true
                    Task {
                        await browser.clear()
                        dismiss()
                    }
                }
            }
        }
        .interactiveDismissDisabled(busy)
        .onAppear { draft = browser.instance.url.absoluteString }
    }

    private func check(saving: Bool) {
        editing = false
        guard let next = Instance(draft) else {
            message = "请输入完整的 HTTPS 地址，不要包含账号、查询参数或锚点。"
            failure = true
            return
        }
        busy = true
        message = nil
        Task {
            defer { busy = false }
            do {
                try await next.check()
                if saving {
                    browser.connect(next)
                    dismiss()
                } else {
                    message = "连接成功 · " + next.url.server
                    failure = false
                }
            } catch {
                message = error.localizedDescription
                failure = true
            }
        }
    }
}
