package cn.xjfyt.navhub;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Message;
import android.os.Bundle;
import android.view.Gravity;
import android.view.animation.DecelerateInterpolator;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.net.URI;

// Created only in MainActivity.push(), never inflated by a layout.
@SuppressLint("ViewConstructor")
final class Page extends FrameLayout {
    final MainActivity app;
    WebView web;
    final boolean isHome;
    private final LinearLayout error;
    private final TextView reason;
    private boolean released;
    int progress;
    private String location;
    private final String statusUrl;
    private CookieManager cookies;
    private Bundle saved;
    WebSignIn signIn;
    private boolean pendingLogin;
    private boolean retriedStartup;
    private int documentId;
    String title = "";

    Page(MainActivity app, boolean isHome) {
        super(app);
        this.app = app;
        this.isHome = isHome;
        this.location = isHome ? app.home : "";
        statusUrl = URI.create(app.home).resolve("/auth/status").toString();
        attachBrowser();
        error = app.column();
        error.setVisibility(GONE);
        error.setGravity(Gravity.CENTER);
        error.setPadding(app.dp(24), 0, app.dp(24), app.dp(24));
        error.setBackgroundColor(app.surface);
        error.addView(app.text("无法打开网页", 22, app.ink));
        reason = app.text("", 15, app.muted);
        reason.setPadding(0, app.dp(10), 0, app.dp(20));
        reason.setGravity(Gravity.CENTER);
        error.addView(reason);
        error.addView(app.button("重新加载", true, this::reload), app.dp(160), app.dp(48));
        addView(error);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void attachBrowser() {
        web = new WebView(app);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            WebViewCompat.setProfile(web, app.profile());
            cookies = WebViewCompat.getProfile(web).getCookieManager();
        } else {
            cookies = CookieManager.getInstance();
        }
        WebSettings s = web.getSettings();
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportMultipleWindows(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        if (isHome) s.setUserAgentString(s.getUserAgentString() + " NavHubClient/1.0 NavHubWebSSO/1");
        web.setWebViewClient(new Navigation());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, disposition, type, size) -> {
            if (app.current() != this) return;
            if (Links.web(url) != null) app.confirmExternal("使用浏览器下载？", url);
            else app.toast("请用系统浏览器访问此网页后下载");
        });
        addView(web, 0);
    }

    void loadHome(boolean login) {
        retriedStartup = false;
        pendingLogin = login && !Links.demo(app.home);
        web.loadUrl(app.home + (pendingLogin ? LoginHint.FRAGMENT : ""));
    }

    void hideTab() {
        animate().cancel();
        setAlpha(1f);
        setVisibility(GONE);
        if (web != null) web.onPause();
    }

    void showTab() {
        if (web == null) {
            attachBrowser();
            if (saved == null || web.restoreState(saved) == null)
                failed("此标签页已休眠，请重新加载。");
            saved = null;
        }
        web.onResume();
        setVisibility(VISIBLE);
        animateTabIn();
    }

    void animateTabIn() {
        if (!ValueAnimator.areAnimatorsEnabled()) return;
        setAlpha(0.82f);
        animate().alpha(1f).setDuration(170)
                .setInterpolator(new DecelerateInterpolator()).start();
    }

    void sleep() {
        if (isHome || web == null || app.current() == this || released) return;
        Bundle state = new Bundle();
        if (web.saveState(state) == null) return;
        saved = state;
        detachBrowser();
    }

    void release() {
        released = true;
        animate().cancel();
        if (signIn != null) signIn.dismiss();
        saved = null;
        if (web != null) detachBrowser();
    }

    private void detachBrowser() {
        WebView old = web;
        web = null;
        removeView(old);
        old.stopLoading();
        old.destroy();
    }

    String domain() {
        URI uri = Links.web(location);
        return uri == null ? "正在打开…" : uri.getRawAuthority();
    }

    private void updateAddress(String next) {
        if (next == null || next.equals(location)) return;
        location = next;
        app.addressChanged(this);
    }

    String url() { return location; }

    void reload() {
        if (error.getVisibility() == VISIBLE && isHome) loadHome(pendingLogin);
        else if (web.getUrl() == null && Links.web(location) != null) web.loadUrl(location);
        else web.reload();
    }

    private void failed(String message) {
        if (released || web == null) return;
        progress = 100;
        reason.setText(message);
        error.setVisibility(VISIBLE);
        app.reflect();
    }

    private final class Navigation extends WebViewClient {
        // The SPA requests status immediately after password login and logout.
        // Flush the updated cookie jar before a possible process kill, even when
        // the main document never reloads. Do not inspect or copy any cookies.
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            if (isHome && statusUrl.equals(req.getUrl().toString())) {
                view.post(() -> {
                    if (!released && !app.tests.isShutdown()) app.tests.execute(cookies::flush);
                });
            }
            return null;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            if (released || web != view) return true;
            if (!req.isForMainFrame()) return false;
            String raw = req.getUrl().toString();
            if (!isHome && "about:blank".equals(raw)) return false;
            URI target = Links.web(raw);
            if (target == null) {
                if (app.current() == Page.this && req.hasGesture()) {
                    String scheme = req.getUrl().getScheme();
                    if ("mailto".equals(scheme) || "tel".equals(scheme))
                        app.confirmExternal("使用系统应用打开？", raw);
                    else app.toast("已阻止不支持的链接");
                }
                return true;
            }
            if (!Links.secure(target, BuildConfig.DEBUG)) {
                if (app.current() == Page.this)
                    app.confirmExternal("此链接未加密，使用系统浏览器打开？", raw);
                return true;
            }
            if (!isHome) {
                // Some providers delay the first onPageStarted until a response
                // arrives. Show the requested host while the new tab is blank.
                if (Links.web(location) == null) {
                    updateAddress(raw);
                    app.reflect();
                }
                return false;
            }
            if (SsoRoute.isLogin(app.home, target)) {
                URI source = Links.web(view.getUrl());
                if (app.current() == Page.this && signIn == null && source != null
                        && Links.belongs(app.home, source) && "GET".equals(req.getMethod())
                        && !req.isRedirect() && !"none".equals(req.getUrl().getQueryParameter("prompt"))) {
                    signIn = new WebSignIn(app, Page.this);
                    signIn.show();
                }
                return true;
            }
            if (Links.belongs(app.home, target)) return false;
            if (app.current() == Page.this && "GET".equals(req.getMethod())) {
                if (req.isRedirect()) {
                    failed("服务器跳转到 " + Links.origin(target) + "。请在设置中确认目标地址。");
                } else {
                    Page child = app.push();
                    if (child != null) {
                        child.updateAddress(raw);
                        child.web.loadUrl(raw);
                    }
                }
            }
            return true;
        }

        @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
            if (released || web != view) return;
            documentId++;
            error.setVisibility(GONE);
            updateAddress(url);
            progress = 0;
            app.reflect();
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (released || web != view) return;
            progress = 100;
            if (view.getUrl() != null) updateAddress(view.getUrl());
            if (isHome && error.getVisibility() != VISIBLE) {
                boolean hint = LoginHint.eligible(app.home, location);
                if (pendingLogin && hint) view.evaluateJavascript(LoginHint.FALLBACK, null);
                if (!hint) pendingLogin = false;
                // The server can return HTTP 200 even when a startup JS bundle fails.
                // Only retry an empty React root at the configured home, once per load.
                if (hint || app.home.equals(location)) {
                    int id = documentId;
                    view.postDelayed(() -> {
                        if (released || web != view || id != documentId || error.getVisibility() == VISIBLE) return;
                        view.evaluateJavascript("!!document.querySelector('#root:empty')", result -> {
                            if (released || web != view || id != documentId || !"true".equals(result)
                                    || error.getVisibility() == VISIBLE) return;
                            if (!app.home.equals(view.getUrl()) && !LoginHint.eligible(app.home, view.getUrl())) return;
                            if (retriedStartup) failed("导航页面未能启动，请检查网络后重试。");
                            else {
                                retriedStartup = true;
                                view.reload();
                            }
                        });
                    }, 6000);
                }
            }
            title = view.getTitle() == null ? "" : view.getTitle();
            app.reflect();
        }

        @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            if (released || web != view) return;
            updateAddress(url);
            app.reflect();
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError e) {
            if (view == web && req.isForMainFrame()) {
                if (!isHome && Links.web(req.getUrl().toString()) != null) updateAddress(req.getUrl().toString());
                failed("请检查网络和地址，或通过底部的设置切换服务器。");
            }
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse r) {
            if (view == web && req.isForMainFrame() && isHome) failed("服务器返回 HTTP " + r.getStatusCode());
        }

        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError e) {
            handler.cancel();
            if (view == web && e.getUrl().equals(location)) failed("网站的安全证书无效，已停止加载。");
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onReceivedTitle(WebView view, String value) {
            if (released || view != web || value == null) return;
            title = value;
            app.reflect();
        }

        @Override public void onProgressChanged(WebView view, int value) {
            if (released || web != view) return;
            progress = value;
            app.reflect();
        }

        @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, Message reply) {
            if (released || web != view || !gesture || app.current() != Page.this) return false;
            Page child = app.push();
            if (child == null) return false;
            ((WebView.WebViewTransport) reply.obj).setWebView(child.web);
            reply.sendToTarget();
            return true;
        }

        @Override public void onCloseWindow(WebView view) {
            if (view == web && !isHome) app.closePage(Page.this);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                     FileChooserParams params) {
            return web == view && app.pick(Page.this, callback, params.getAcceptTypes());
        }
    }
}
