import SwiftUI

struct WelcomeScreen: View {
    @ObservedObject var browser: Browser
    @State private var draft = ""
    @State private var checking = false
    @State private var message: String?
    @State private var failure = false
    @FocusState private var editing: Bool
    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    HStack(spacing: 10) {
                        Image("Brand").resizable().frame(width: 44, height: 44)
                        Text("NavHub").font(.system(size: 30, weight: .bold, design: .rounded))
                    }
                    VStack(alignment: .leading, spacing: 10) {
                        Text("连接你的导航页").font(.largeTitle.bold()).minimumScaleFactor(0.75)
                        Text("输入自建服务器地址，或先体验公开演示。")
                            .font(.callout).foregroundStyle(.white.opacity(0.73))
                    }
                    VStack(alignment: .leading, spacing: 16) {
                        HStack {
                            Text("服务器地址").font(.subheadline.weight(.semibold))
                            Spacer()
                            Button("测试连接") { check(saving: false) }
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Color(red: 0.49, green: 0.76, blue: 1))
                                .accessibilityIdentifier("check")
                        }
                        HStack(spacing: 10) {
                            Image(systemName: "globe").foregroundStyle(.secondary)
                            TextField("https://nav.example.com/", text: $draft)
                                .keyboardType(.URL).textInputAutocapitalization(.never)
                                .autocorrectionDisabled().focused($editing)
                                .submitLabel(.go).onSubmit { check(saving: true) }
                                .accessibilityIdentifier("server")
                                .onChange(of: draft) { message = nil }
                            if !draft.isEmpty {
                                Button { draft = ""; editing = true } label: {
                                    Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                                }.accessibilityLabel("清空地址")
                            }
                        }
                        .padding(.horizontal, 14).frame(minHeight: 54)
                        .background(.black.opacity(0.24), in: .rect(cornerRadius: 15))
                        .overlay(RoundedRectangle(cornerRadius: 15)
                            .stroke(.white.opacity(editing ? 0.55 : 0.16), lineWidth: 1))
                        if let message {
                            Label(message, systemImage: failure ? "exclamationmark.triangle" : "checkmark.circle")
                                .font(.footnote).foregroundStyle(failure ? Color.orange : Color.mint)
                                .accessibilityIdentifier("status")
                        }
                        Button { check(saving: true) } label: {
                            HStack {
                                if checking { ProgressView() }
                                else { Text("连接并登录"); Image(systemName: "arrow.right") }
                            }
                            .font(.headline).frame(maxWidth: .infinity, minHeight: 52)
                            .background(Color(red: 0.16, green: 0.4, blue: 0.89), in: .rect(cornerRadius: 15))
                        }
                        .accessibilityIdentifier("connect")
                    }
                    .padding(20)
                    .background(.white.opacity(0.07), in: .rect(cornerRadius: 24))
                    .overlay(RoundedRectangle(cornerRadius: 24).stroke(.white.opacity(0.12)))
                    .disabled(checking)
                    Button {
                        browser.connect(.demo)
                    } label: {
                        VStack(spacing: 6) {
                            Label("直接体验演示", systemImage: "play.circle").font(.headline)
                            Text("无需账号 · 演示数据不保存").font(.caption).foregroundStyle(.secondary)
                        }.frame(maxWidth: .infinity).contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("demo")
                    .disabled(checking)
                }
                .foregroundStyle(.white)
                .frame(maxWidth: 460)
                .padding(.horizontal, sizeClass == .regular ? 40 : 22)
                .padding(.vertical, 38)
                .frame(maxWidth: .infinity, minHeight: geo.size.height)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background {
            ZStack {
                Color(red: 0.04, green: 0.07, blue: 0.14)
                RadialGradient(colors: [.blue.opacity(0.35), .clear], center: .topTrailing,
                               startRadius: 5, endRadius: 490)
                RadialGradient(colors: [.cyan.opacity(0.13), .clear], center: .bottomLeading,
                               startRadius: 0, endRadius: 380)
            }.ignoresSafeArea()
        }
        .preferredColorScheme(.dark)
        .onAppear {
            if browser.instance != .demo { draft = browser.instance.url.absoluteString }
        }
    }

    private func check(saving: Bool) {
        guard !checking else { return }
        editing = false
        guard let next = Instance(draft) else {
            message = "请输入有效的 HTTPS 地址，请勿包含账号、查询参数或锚点。"
            failure = true
            return
        }
        checking = true
        message = nil
        Task {
            defer { checking = false }
            do {
                try await next.check()
                if saving { browser.connect(next) }
                else {
                    failure = false
                    message = "连接成功 · " + next.url.server
                }
            } catch {
                failure = true
                message = error.localizedDescription
            }
        }
    }
}
