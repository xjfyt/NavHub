package cn.xjfyt.navhub;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import javax.net.ssl.SSLException;
import org.json.JSONException;
import org.json.JSONObject;

/** Runs outside the UI thread. Never imports the browser's cookies into a probe. */
final class Probe {
    private Probe() {}

    static String check(String home) {
        try {
            String error = request(URI.create(home), false);
            if (error != null || Links.demo(home)) return error;
            return request(URI.create(home).resolve("/auth/status"), true);
        } catch (SSLException e) {
            return "无法建立安全连接，请检查网站证书。";
        } catch (IOException e) {
            return "无法连接，请检查网络和服务器地址。";
        } catch (JSONException | IllegalArgumentException e) {
            return "未检测到 NavHub，请检查服务器地址。";
        }
    }

    private static String request(URI url, boolean status) throws IOException, JSONException {
        HttpURLConnection c = (HttpURLConnection) url.toURL().openConnection();
        try {
            c.setConnectTimeout(7000);
            c.setReadTimeout(7000);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String location = c.getHeaderField("Location");
                URI next = location == null ? null : Links.web(url.resolve(location).toString());
                if (next == null) return "服务器返回了无效跳转。";
                return "服务器要求跳转至 " + Links.origin(next) + next.getRawPath()
                        + "。请确认后填写最终地址。";
            }
            if (code == 401 || code == 403) return "服务器要求额外认证，无法验证 NavHub。";
            if (code != 200) return "服务器返回 HTTP " + code + "，请检查地址。";
            if (!status) {
                String type = c.getContentType();
                return type != null && type.toLowerCase(Locale.ROOT).startsWith("text/html")
                        ? null : "此地址没有返回网页。";
            }
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] chunk = new byte[2048];
                for (int n; (n = in.read(chunk)) != -1;) {
                    if (body.size() + n > 65536) return "登录接口响应异常。";
                    body.write(chunk, 0, n);
                }
                JSONObject json = new JSONObject(body.toString(StandardCharsets.UTF_8.name()));
                return json.opt("authenticated") instanceof Boolean ? null : "未找到 NavHub 登录接口。";
            }
        } finally {
            c.disconnect();
        }
    }
}
