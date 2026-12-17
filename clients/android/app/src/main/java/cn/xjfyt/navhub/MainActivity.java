package cn.xjfyt.navhub;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.PixelCopy;
import android.view.View;
import android.view.WindowInsetsController;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.widget.*;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.WebStorageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static android.view.ViewGroup.LayoutParams.*;

public final class MainActivity extends Activity {
    final ExecutorService tests = Executors.newSingleThreadExecutor();
    final TabSet<Page> tabs = new TabSet<>();
    int ink, muted, accent, surface, chip;
    String home;
    private SharedPreferences prefs;
    private FrameLayout stage, viewport;
    private ImageView sky, ground;
    private int insetLeft, insetTop, insetRight, insetBottom;
    private Page lastVisible;
    private int lastProgress;
    private final Runnable sample = this::matchWallpaper;
    private final Runnable resample = new Runnable() {
        @Override public void run() {
            if (!hasWindowFocus() || keyboard || current() == null || !current().isHome) return;
            matchWallpaper();
            // A remote background can finish long after the page or change on a timer.
            stage.postDelayed(this, 3500);
        }
    };
    private NavigationBar bar;
    private int warmTabs;
    private boolean keyboard;
    private ProgressBar loading;
    private boolean clearing;
    private ValueCallback<Uri[]> selection;
    private Page picking;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        prefs = getSharedPreferences("settings", MODE_PRIVATE);
        String savedHome = Links.home(prefs.getString("home", ""), BuildConfig.DEBUG);
        home = savedHome != null ? savedHome : Links.home(BuildConfig.DEFAULT_URL, BuildConfig.DEBUG);
        if (home == null) home = Links.DEMO;
        warmTabs = getSystemService(ActivityManager.class).isLowRamDevice() ? 3 : 6;
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        ink = night ? 0xffedf3ff : 0xff14223d;
        muted = night ? 0xffa7b7d0 : 0xff516583;
        accent = night ? 0xff92baff : 0xff225bcc;
        surface = night ? 0xff101623 : 0xfff8faff;
        chip = night ? 0xff212c42 : 0xffe8effc;
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::navigateBack);

        stage = new FrameLayout(this);
        stage.setBackgroundColor(0xff172035);
        viewport = new FrameLayout(this);
        stage.addView(viewport, MATCH_PARENT, MATCH_PARENT);
        sky = edge(Gravity.TOP, 0x9409162c, 0x7009162c, 0x0009162c);
        ground = edge(Gravity.BOTTOM, 0x00101b30, 0x2b101b30, 0x68101b30);
        loading = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        loading.setProgressTintList(ColorStateList.valueOf(0xff83baff));
        loading.setVisibility(View.GONE);
        stage.addView(loading, new FrameLayout.LayoutParams(MATCH_PARENT, dp(2), Gravity.BOTTOM));
        bar = new NavigationBar(this, prefs);
        stage.addView(bar.root, new FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
        setContentView(stage);
        configureWindow();
        stage.addOnLayoutChangeListener((v, l, t, r, b, pl, pt, pr, pb) -> {
            if (r - l != pr - pl || b - t != pb - pt) layoutChrome();
        });
        if (savedHome != null) push().loadHome(false);
        else new Settings(this, true).show();
    }

    @SuppressWarnings("deprecation")
    private void configureWindow() {
        var window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            stage.post(() -> {
                var controller = window.getInsetsController();
                if (controller != null) controller.setSystemBarsAppearance(0,
                        WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            });
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        stage.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                var padding = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                insetLeft = padding.left;
                insetRight = padding.right;
                insetTop = padding.top;
                insetBottom = padding.bottom;
                keyboard = insets.isVisible(WindowInsets.Type.ime());
            } else {
                insetLeft = insets.getSystemWindowInsetLeft();
                insetRight = insets.getSystemWindowInsetRight();
                insetTop = insets.getSystemWindowInsetTop();
                insetBottom = insets.getSystemWindowInsetBottom();
                keyboard = insetBottom > dp(120);
            }
            layoutChrome();
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
    }

    private ImageView edge(int gravity, int... gradient) {
        var image = new ImageView(this);
        image.setScaleType(ImageView.ScaleType.FIT_XY);
        image.setForeground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, gradient));
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        stage.addView(image, new FrameLayout.LayoutParams(MATCH_PARENT, 0, gravity));
        return image;
    }

    private static void place(View v, int width, int height, int left, int top, int right, int bottom) {
        var lp = (FrameLayout.LayoutParams) v.getLayoutParams();
        if (lp.width == width && lp.height == height && lp.leftMargin == left && lp.topMargin == top
                && lp.rightMargin == right && lp.bottomMargin == bottom) return;
        lp.width = width;
        lp.height = height;
        lp.setMargins(left, top, right, bottom);
        v.setLayoutParams(lp);
    }

    void layoutChrome() {
        int width = stage.getWidth() - insetLeft - insetRight;
        if (width <= 0) return;
        boolean visible = !keyboard && current() != null;
        bar.root.setVisibility(visible ? View.VISIBLE : View.GONE);
        int gap = visible ? bar.height() + dp(10) : 0;
        int reserved = insetBottom + gap;
        place(viewport, MATCH_PARENT, MATCH_PARENT, insetLeft, insetTop, insetRight, reserved);
        place(loading, MATCH_PARENT, dp(2), insetLeft, 0, insetRight, reserved);
        place(sky, MATCH_PARENT, insetTop, 0, 0, 0, 0);
        place(ground, MATCH_PARENT, reserved, 0, 0, 0, 0);
        place(bar.root, bar.width(width), bar.height(), insetLeft, 0, insetRight, insetBottom + dp(6));
        scheduleMatch();
    }

    // The WebView itself stays inside the safe bounds even for pre-client servers.
    // Stretch only two edge pixel rows under the system UI. Never read an
    // external tab or keep a screenshot, and skip sampling while editing.
    private void matchWallpaper() {
        Page p = current();
        if (p == null || !p.isHome || keyboard || !hasWindowFocus()
                || !viewport.isAttachedToWindow() || viewport.getHeight() < dp(4)) return;
        int[] xy = new int[2];
        viewport.getLocationInWindow(xy);
        sampleEdge(p, sky, xy[0], xy[1] + 1);
        // Never stretch the 2 dp progress indicator or its antialiased edge.
        sampleEdge(p, ground, xy[0], xy[1] + viewport.getHeight() - dp(3) - 1);
    }

    private void sampleEdge(Page page, ImageView edge, int x, int y) {
        if (edge.getHeight() <= 0 || viewport.getWidth() <= 0) return;
        var strip = Bitmap.createBitmap(144, 1, Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(getWindow(), new Rect(x, y, x + viewport.getWidth(), y + 1), strip,
                    result -> {
                        if (result != PixelCopy.SUCCESS || page != current() || isDestroyed()
                                || !hasWindowFocus() || keyboard) return;
                        // Smooth high-contrast textures before extending the wallpaper.
                        // Stretching individual pixels produces visible vertical streaks.
                        int[] colors = new int[18];
                        for (int i = 0; i < colors.length; i++) {
                            int r = 0, g = 0, b = 0;
                            for (int j = 0; j < 8; j++) {
                                int pixel = strip.getPixel(i * 8 + j, 0);
                                r += Color.red(pixel);
                                g += Color.green(pixel);
                                b += Color.blue(pixel);
                            }
                            colors[i] = Color.rgb(r / 8, g / 8, b / 8);
                        }
                        edge.setImageBitmap(Bitmap.createBitmap(colors, colors.length, 1, Bitmap.Config.ARGB_8888));
                    }, stage.getHandler());
        } catch (IllegalArgumentException ignored) {
            // A window may lose its surface between the layout and the GPU copy.
        }
    }

    private void scheduleMatch() {
        stage.removeCallbacks(sample);
        stage.removeCallbacks(resample);
        if (current() == null || !current().isHome || keyboard) return;
        stage.postDelayed(sample, 120);
        stage.postDelayed(resample, 1700);
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (stage == null) return;
        if (focus) scheduleMatch();
        else {
            stage.removeCallbacks(sample);
            stage.removeCallbacks(resample);
        }
    }

    @Override public void onUserInteraction() {
        super.onUserInteraction();
        if (current() != null && current().isHome && !keyboard) {
            stage.removeCallbacks(resample);
            stage.postDelayed(resample, 900);
        }
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (bar != null) bar.update(true);
    }

    void settings() {
        if (!clearing) new Settings(this, false).show();
    }

    Page current() { return tabs.selected(); }

    Page push() {
        if (tabs.size() >= 65) {
            toast("已打开 64 个网页，请先关闭部分标签页");
            return null;
        }
        Page previous = current();
        if (previous != null) previous.hideTab();
        Page page = new Page(this, previous == null);
        tabs.add(page);
        viewport.addView(page, MATCH_PARENT, MATCH_PARENT);
        if (previous != null) page.animateTabIn();
        changedTab();
        return page;
    }

    void select(Page target) {
        Page previous = current();
        if (tabs.select(target)) {
            previous.hideTab();
            current().showTab();
            changedTab();
        }
    }

    void closePage(Page page) {
        boolean foreground = page == current();
        if (!tabs.close(page)) return;
        remove(page);
        if (foreground) current().showTab();
        changedTab();
    }

    void closeOthers() {
        select(tabs.home());
        for (Page p : new ArrayList<>(tabs.tabs())) {
            if (tabs.close(p)) remove(p);
        }
        changedTab();
    }

    private void remove(Page page) {
        if (page == picking) finishPick(null);
        viewport.removeView(page);
        page.release();
    }

    private void releaseAll() {
        var old = new ArrayList<>(tabs.tabs());
        tabs.clear();
        lastVisible = null;
        lastProgress = 0;
        stage.removeCallbacks(sample);
        stage.removeCallbacks(resample);
        sky.setImageDrawable(null);
        ground.setImageDrawable(null);
        for (Page p : old) remove(p);
        loading.setVisibility(View.GONE);
        layoutChrome();
    }

    private void changedTab() {
        bar.update(true);
        reflect();
        viewport.post(() -> trimTabs(warmTabs));
    }

    private void trimTabs(int keep) {
        for (Page page : tabs.cold(keep)) if (page != picking) page.sleep();
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW) trimTabs(level >= TRIM_MEMORY_UI_HIDDEN ? 2 : 1);
    }

    void navigateBack() {
        Page p = current();
        if (p == null) return;
        if (p.web.canGoBack()) p.web.goBack();
        else if (!p.isHome) closePage(p);
        else moveTaskToBack(true);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { navigateBack(); }

    void addressChanged(Page page) { bar.addressChanged(page); }

    void reflect() {
        Page p = current();
        if (p == null || p.web == null) return;
        bar.update(false);
        if (lastVisible != p) {
            lastVisible = p;
            sky.setImageDrawable(null);
            ground.setImageDrawable(null);
            layoutChrome();
        }
        if (lastProgress != p.progress && p.progress == 100) scheduleMatch();
        lastProgress = p.progress;
        loading.setProgress(p.progress);
        loading.setVisibility(p.progress < 100 ? View.VISIBLE : View.INVISIBLE);
    }

    void copy(String url) {
        getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("URL", url));
        if (Build.VERSION.SDK_INT < 33) toast("链接已复制");
    }

    void switchTo(String next, boolean clear) {
        if (clearing) return;
        boolean isolated = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        if (!clear && (tabs.size() == 0 || isolated || next.equals(home))) {
            releaseAll();
            open(next, !Links.demo(next));
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle(clear ? "清除站点数据？" : "切换服务器？")
                .setMessage("将清除此应用中当前服务器及所打开网站的登录状态、缓存和网页数据。")
                .setNegativeButton("取消", null).setPositiveButton("确认", (d, i) -> {
                    clearing = true;
                    WebView web = tabs.home().web;
                    WebStorage storage;
                    CookieManager cookies;
                    if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                        var profile = WebViewCompat.getProfile(web);
                        storage = profile.getWebStorage();
                        cookies = profile.getCookieManager();
                    } else {
                        storage = WebStorage.getInstance();
                        cookies = CookieManager.getInstance();
                    }
                    web.clearCache(true);
                    releaseAll();
                    if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
                        WebStorageCompat.deleteBrowsingData(storage, () -> open(next, !clear && !Links.demo(next)));
                    } else {
                        storage.deleteAllData();
                        cookies.removeAllCookies(removed -> open(next, !clear && !Links.demo(next)));
                    }
                }).show();
    }

    String profile() {
        return UUID.nameUUIDFromBytes(home.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private void open(String next, boolean login) {
        if (isDestroyed() || isFinishing()) return;
        clearing = false;
        home = next;
        prefs.edit().putString("home", home).apply();
        push().loadHome(login);
    }

    void confirmExternal(String title, String url) {
        new AlertDialog.Builder(this).setTitle(title).setMessage(url)
                .setNegativeButton("取消", null)
                .setPositiveButton("继续", (dialog, which) -> external(url)).show();
    }

    void external(String url) {
        Uri uri = Uri.parse(url);
        if (Links.web(url) == null && !"mailto".equals(uri.getScheme()) && !"tel".equals(uri.getScheme())) {
            toast("不支持此链接");
            return;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException e) {
            toast("没有应用可以打开此链接");
        }
    }

    boolean pick(Page owner, ValueCallback<Uri[]> callback, String[] accept) {
        if (owner != current() || selection != null) return false;
        selection = callback;
        picking = owner;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*");
        if (accept.length > 0 && accept[0].contains("/")) intent.putExtra(Intent.EXTRA_MIME_TYPES, accept);
        try {
            startActivityForResult(intent, 1);
        } catch (ActivityNotFoundException e) {
            finishPick(null);
        }
        return true;
    }

    private void finishPick(Uri result) {
        ValueCallback<Uri[]> callback = selection;
        selection = null;
        picking = null;
        if (callback != null) callback.onReceiveValue(result == null ? null : new Uri[]{result});
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != 1) return;
        Uri uri = data != null && result == RESULT_OK ? data.getData() : null;
        finishPick(uri != null && "content".equals(uri.getScheme()) && current() == picking ? uri : null);
    }

    @Override protected void onStop() {
        super.onStop();
        if (current() != null) {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE))
                WebViewCompat.getProfile(current().web).getCookieManager().flush();
            else CookieManager.getInstance().flush();
        }
    }

    @Override protected void onDestroy() {
        tests.shutdownNow();
        releaseAll();
        super.onDestroy();
    }

    void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_SHORT).show(); }
    int dp(int size) { return Math.round(getResources().getDisplayMetrics().density * size); }

    LinearLayout column() {
        LinearLayout v = new LinearLayout(this);
        v.setOrientation(LinearLayout.VERTICAL);
        return v;
    }

    LinearLayout row() {
        LinearLayout v = new LinearLayout(this);
        v.setGravity(Gravity.CENTER_VERTICAL);
        return v;
    }

    TextView text(String label, int size, int color) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(size);
        t.setTextColor(color);
        return t;
    }

    GradientDrawable rounded(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(radius));
        shape.setColor(color);
        return shape;
    }

    Button button(String label, boolean primary, Runnable action) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextColor(primary ? Color.WHITE : accent);
        b.setTextSize(15);
        b.setAllCaps(false);
        b.setMinHeight(dp(48));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x332c7df0),
                rounded(primary ? 0xff235ccc : chip, 14), null));
        b.setOnClickListener(v -> action.run());
        return b;
    }

    ImageButton tool(LinearLayout parent, int icon, String label, Runnable action) {
        ImageButton b = new ImageButton(this);
        b.setContentDescription(label);
        b.setTooltipText(label);
        b.setImageResource(icon);
        b.setColorFilter(ink);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(chip), null, rounded(ink, 24)));
        b.setOnClickListener(v -> action.run());
        parent.addView(b, dp(48), dp(48));
        return b;
    }
}
