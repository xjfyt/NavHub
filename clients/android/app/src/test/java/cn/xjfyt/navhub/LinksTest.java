package cn.xjfyt.navhub;

import static org.junit.Assert.*;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public final class LinksTest {
    @Test public void sharedCases() throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/instances.json")) {
            assertNotNull(in);
            JSONArray cases = new JSONArray(new String(in.readAllBytes(), StandardCharsets.UTF_8));
            for (int i = 0; i < cases.length(); i++) {
                JSONObject row = cases.getJSONObject(i);
                String input = row.getString("input");
                String expected = row.optString("expected", null);
                assertEquals(input, expected, Links.home(input, false));
                assertEquals(input, row.optString("debug", expected), Links.home(input, true));
            }
        }
    }

    @Test public void demoMatchesOnlyItsOwnPath() {
        assertTrue(Links.belongs(Links.DEMO, URI.create("https://XJFYT.github.io:443/NavHub/?q=one")));
        for (String url : new String[] {"https://xjfyt.github.io/other", "https://xjfyt.github.io/NavHub.fake",
                "https://xjfyt.github.io/NavHub/../other", "https://xjfyt.github.io:444/NavHub/",
                "https://xjfyt.github.io.invalid/NavHub/"})
            assertFalse(Links.belongs(Links.DEMO, URI.create(url)));
    }

    @Test public void limitsSelfHostedSubpathsExceptForAuthentication() {
        String home = "https://example.org/sub/";
        assertTrue(Links.belongs(home, URI.create(home + "dashboard")));
        assertTrue(Links.belongs(home, URI.create("https://example.org/auth/login")));
        assertFalse(Links.belongs(home, URI.create("https://example.org/submarine")));
        assertFalse(Links.belongs(home, URI.create("https://example.org/sub/../article")));
        assertFalse(Links.belongs(home, URI.create("https://other.org/auth/login")));
    }

    @Test public void originAndDebugAreExplicit() {
        assertEquals("https://example.org/", Links.home("HTTPS://example.org:443", false));
        assertTrue(Links.belongs("https://example.org/", URI.create("https://example.org/auth/callback")));
        assertFalse(Links.belongs("https://example.org/", URI.create("http://example.org/")));
        assertNull(Links.home("https://example.org:0", true));
        assertNull(Links.home("https://example.org/#", true));
        assertNull(Links.home("http://127.0.0.1.evil.test/", true));
        assertNull(Links.home("https://example.org/" + "a".repeat(2048), false));
        assertEquals("http://[::1]:9000/", Links.home("http://[::1]:9000", true));
    }
}
