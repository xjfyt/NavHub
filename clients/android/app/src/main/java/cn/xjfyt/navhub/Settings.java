package cn.xjfyt.navhub;

import android.app.Dialog;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;

import static android.view.ViewGroup.LayoutParams.*;

final class Settings extends Dialog {
    private final MainActivity app;
    private final EditText address;
    private final TextView status;
    private final Button test, save, alternative;
    private final boolean welcome;

    Settings(MainActivity app, boolean welcome) {
        super(app, welcome ? R.style.AppTheme : 0);
        this.app = app;
        this.welcome = welcome;
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        ScrollView scroll = new ScrollView(app);
        scroll.setFillViewport(true);
        LinearLayout stage = app.column();
        stage.setGravity(Gravity.CENTER);
        scroll.addView(stage);
        int gap = app.dp(20);
        LinearLayout content = app.column();
        if (welcome) {
            boolean dark = app.surface == 0xff101623;
            int[] colors = dark ? new int[]{0xff172a48, app.surface, 0xff18253d}
                    : new int[]{0xffe0eeff, app.surface, 0xffe8eaff};
            stage.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR, colors));
            stage.setPadding(gap, gap, gap, gap);
            content.setBackground(app.rounded(dark ? 0xff182134 : 0xffffffff, 28));
            content.setElevation(app.dp(3));
            stage.addView(content);
            stage.addOnLayoutChangeListener((v, l, t, r, b, pl, pt, pr, pb) -> {
                int width = Math.min(app.dp(448), r - l - 2 * gap);
                if (content.getLayoutParams().width != width) {
                    content.getLayoutParams().width = width;
                    content.requestLayout();
                }
            });
            content.setPadding(app.dp(24), app.dp(30), app.dp(24), app.dp(20));
            LinearLayout brand = app.row();
            ImageView logo = new ImageView(app);
            logo.setImageResource(R.mipmap.navigation);
            brand.addView(logo, app.dp(44), app.dp(44));
            TextView name = app.text("NavHub", 23, app.ink);
            name.setTypeface(Typeface.DEFAULT_BOLD);
            name.setPadding(app.dp(10), 0, 0, 0);
            brand.addView(name);
            content.addView(brand);
            TextView greeting = app.text("连接你的导航桌面", 25, app.ink);
            greeting.setPadding(0, app.dp(24), 0, app.dp(8));
            greeting.setTypeface(Typeface.DEFAULT_BOLD);
            content.addView(greeting);
            TextView hint = app.text("输入自建地址，在自己的服务器上登录。也可以先体验公开演示。", 15, app.muted);
            hint.setLineSpacing(app.dp(3), 1);
            content.addView(hint);
        } else {
            stage.addView(content);
            content.setPadding(gap, app.dp(12), gap, gap);
            LinearLayout head = app.row();
            TextView title = app.text("连接 NavHub", 21, app.ink);
            title.setTypeface(Typeface.DEFAULT_BOLD);
            head.addView(title, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
            app.tool(head, R.drawable.close, "关闭设置", this::dismiss);
            content.addView(head);
        }
        TextView label = app.text("服务器地址", 14, app.ink);
        label.setPadding(0, app.dp(welcome ? 24 : 12), 0, app.dp(8));
        content.addView(label);
        address = new EditText(app);
        address.setHint("https://nav.example.com/");
        address.setContentDescription("服务器地址");
        address.setSingleLine();
        address.setTextDirection(View.TEXT_DIRECTION_LTR);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setTextSize(16);
        address.setTextColor(app.ink);
        address.setText(app.home);
        address.setSelectAllOnFocus(true);
        address.setBackground(app.rounded(app.chip, 12));
        address.setPadding(app.dp(12), 0, app.dp(12), 0);
        content.addView(address, MATCH_PARENT, app.dp(52));
        status = app.text("", 13, app.muted);
        status.setPadding(0, app.dp(10), 0, app.dp(18));
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        content.addView(status);
        LinearLayout actions = app.row();
        test = app.button("测试连接", false, () -> probe(false));
        save = app.button("保存设置", true, () -> probe(true));
        actions.addView(test, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        actions.addView(new Space(app), app.dp(10), 1);
        actions.addView(save, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        content.addView(actions);
        content.addView(new Space(app), 1, app.dp(12));
        alternative = app.button("恢复默认演示", false, () -> {
            if (welcome && isDemo()) {
                address.setText("");
                address.requestFocus();
                app.getSystemService(InputMethodManager.class).showSoftInput(address, 0);
                return;
            }
            dismiss();
            app.switchTo(Links.DEMO, false);
        });
        if (welcome) alternative.setBackgroundColor(0);
        content.addView(alternative);
        if (!welcome) {
            content.addView(new Space(app), 1, app.dp(8));
            content.addView(app.button("清除站点数据", false, () -> {
                dismiss();
                app.switchTo(app.home, true);
            }));
        }
        address.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable value) { update(); }
        });
        update();
        setContentView(scroll);
        Window w = getWindow();
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        if (welcome) {
            w.setLayout(MATCH_PARENT, MATCH_PARENT);
            setOnCancelListener(dialog -> app.finish());
        } else {
            w.setBackgroundDrawable(app.rounded(app.surface, 24));
            w.setLayout(Math.min(app.dp(450), app.getResources().getDisplayMetrics().widthPixels - app.dp(32)), WRAP_CONTENT);
        }
    }

    private boolean isDemo() {
        return Links.demo(Links.home(address.getText().toString(), BuildConfig.DEBUG));
    }

    private void update() {
        boolean demo = isDemo();
        status.setText(demo ? "演示数据不会保存，可稍后在设置中更换地址。" : "保存前将验证服务器连接。");
        if (welcome) {
            save.setText(demo ? "体验演示" : "连接并登录");
            alternative.setText(demo ? "连接自己的服务器" : "先体验演示，稍后设置");
        }
    }

    private void probe(boolean connect) {
        String url = Links.home(address.getText().toString(), BuildConfig.DEBUG);
        if (url == null) {
            status.setText(R.string.invalid_server);
            return;
        }
        if (connect && welcome && Links.demo(url)) {
            dismiss();
            app.switchTo(Links.DEMO, false);
            return;
        }
        enabled(false);
        status.setText("正在检查首页和连接状态…");
        app.tests.submit(() -> {
            String error = Probe.check(url);
            app.runOnUiThread(() -> {
                if (!isShowing() || app.isDestroyed() || app.isFinishing()) return;
                enabled(true);
                if (error != null) {
                    status.setText(error);
                } else if (connect) {
                    dismiss();
                    app.switchTo(url, false);
                } else {
                    status.setText("连接正常，可以保存。");
                }
            });
        });
    }

    private void enabled(boolean value) {
        test.setEnabled(value);
        save.setEnabled(value);
        address.setEnabled(value);
        alternative.setEnabled(value);
    }
}
