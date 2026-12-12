package cn.xjfyt.navhub;

import android.annotation.SuppressLint;
import android.app.Dialog;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.net.URI;

import static android.view.ViewGroup.LayoutParams.*;

/**
 * The website remains the OIDC client. Its server receives the callback and
 * sets the HttpOnly session in the same WebView profile as the workspace.
 * No native token exchange, JS bridge, injected script or cookie transfer.
 */
final class WebSignIn extends WebViewClient {
    private final MainActivity app;
    private final Page owner;
    private final Dialog dialog;
    private final WebView browser;
    private final TextView origin;
    private final SsoRoute route;
    private boolean finishing;

    @SuppressLint("SetJavaScriptEnabled")
    WebSignIn(MainActivity app, Page owner) {
        this.app = app;
        this.owner = owner;
        this.route = new SsoRoute(app.home, BuildConfig.DEBUG);
        dialog = new Dialog(app);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout body = app.column();
        body.setBackgroundColor(app.surface);
        LinearLayout header = app.row();
        header.setPadding(app.dp(16), 0, app.dp(4), 0);
        LinearLayout title = app.column();
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.addView(app.text("单点登录", 15, app.ink));
        origin = app.text(Links.origin(URI.create(app.home)), 12, app.muted);
        origin.setTextDirection(View.TEXT_DIRECTION_LTR);
        origin.setSingleLine();
        origin.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        title.addView(origin);
        title.setOnClickListener(v -> new android.app.AlertDialog.Builder(app)
                .setTitle("登录站点").setMessage(origin.getText()).setPositiveButton("关闭", null).show());
        header.addView(title, new LinearLayout.LayoutParams(0, app.dp(56), 1));
        app.tool(header, R.drawable.close, "取消登录", dialog::cancel);
        body.addView(header);
        browser = new WebView(app);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE))
            WebViewCompat.setProfile(browser, app.profile());
        WebSettings settings = browser.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        browser.setWebViewClient(this);
        ProgressBar progress = new ProgressBar(app, null, android.R.attr.progressBarStyleHorizontal);
        body.addView(progress, MATCH_PARENT, app.dp(2));
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value == 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });
        body.addView(browser, new LinearLayout.LayoutParams(MATCH_PARENT, 0, 1));
        dialog.setContentView(body);
        Window window = dialog.getWindow();
        window.setBackgroundDrawable(app.rounded(Color.TRANSPARENT, 0));
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d -> {
            finishing = true;
            browser.stopLoading();
            body.removeView(browser);
            browser.destroy();
            owner.signIn = null;
        });
    }

    void show() {
        dialog.show();
        dialog.getWindow().setLayout(MATCH_PARENT, MATCH_PARENT);
        // Always request a fresh, interactive login and return to this workspace.
        URI home = URI.create(app.home);
        browser.loadUrl(Links.origin(home) + "/auth/login?return_to=" + Uri.encode(home.getRawPath()));
    }

    void dismiss() {
        finishing = true;
        dialog.dismiss();
    }

    private void finish(String error) {
        if (finishing) return;
        finishing = true;
        // Do not destroy a WebView from within its navigation callback.
        browser.post(() -> {
            if (!dialog.isShowing()) return;
            dismiss();
            if (app.current() != owner || app.isFinishing() || app.isDestroyed()) return;
            if (error == null) owner.loadHome(false);
            else app.toast(error);
        });
    }

    private boolean handle(Uri url) {
        if (finishing) return true;
        URI dest = Links.web(url.toString());
        switch (route.visit(dest)) {
            case BLOCK:
                finish("登录链接不可用，请检查单点登录配置。");
                return true;
            case RETURN:
                finish(url.getQueryParameter("nh_sso") != null
                        ? "单点登录未完成，请重试或使用账号密码登录。" : null);
                return true;
            default:
                // An outgoing page can initiate a navigation and then cancel it.
                // Only label the new origin after WebView commits its content.
                if (!Links.origin(dest).contentEquals(origin.getText())) origin.setText("正在连接…");
                return false;
        }
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return request.isForMainFrame() && handle(request.getUrl());
    }

    @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
        if (handle(Uri.parse(url))) view.stopLoading();
    }

    @Override public void onPageCommitVisible(WebView view, String url) {
        URI dest = Links.web(url);
        if (!finishing && dest != null) origin.setText(Links.origin(dest));
    }

    @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
        if (req.isForMainFrame()) finish("登录页面加载失败，请检查网络后重试。");
    }

    @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse error) {
        if (req.isForMainFrame()) finish("登录服务返回 HTTP " + error.getStatusCode() + "，请稍后重试。");
    }

    @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
        handler.cancel();
        finish("登录站点证书无效，已停止加载。");
    }
}
