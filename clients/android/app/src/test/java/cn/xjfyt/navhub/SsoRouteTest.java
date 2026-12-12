package cn.xjfyt.navhub;

import static org.junit.Assert.*;
import static cn.xjfyt.navhub.SsoRoute.Step.*;
import java.net.URI;
import org.junit.Test;

public final class SsoRouteTest {
    private static final String HOME = "https://nav.test/site/";
    private final SsoRoute route = new SsoRoute(HOME, false);

    @Test public void onlyStartFromConfiguredServer() {
        assertTrue(SsoRoute.isLogin(HOME, URI.create("https://NAV.test:443/auth/login?return_to=/")));
        assertFalse(SsoRoute.isLogin(HOME, URI.create("https://nav.test.example/auth/login")));
        assertFalse(SsoRoute.isLogin(HOME, URI.create("https://nav.test:8443/auth/login")));
        assertFalse(SsoRoute.isLogin(Links.DEMO, URI.create("https://xjfyt.github.io/auth/login")));
    }

    @Test public void onlyReturnAfterExactServerCallback() {
        assertEquals(CONTINUE, route.visit(URI.create("https://id.test/auth/callback")));
        assertEquals(CONTINUE, route.visit(URI.create("https://nav.test/auth%2fcallback")));
        assertEquals(CONTINUE, route.visit(URI.create(HOME)));
        assertEquals(CONTINUE, route.visit(URI.create("https://nav.test/auth/callback?code=example")));
        assertEquals(CONTINUE, route.visit(URI.create("https://nav.test:444/")));
        assertEquals(CONTINUE, route.visit(URI.create(HOME + "other")));
        assertEquals(RETURN, route.visit(URI.create(HOME)));
        assertEquals(RETURN, route.visit(URI.create("https://nav.test/?nh_sso=error")));
    }

    @Test public void prohibitInsecureOrNonWebNavigation() {
        assertEquals(BLOCK, route.visit(Links.web("intent://login")));
        assertEquals(BLOCK, route.visit(Links.web("http://nav.test/")));
        assertEquals(BLOCK, route.visit(Links.web("https://nav.test@id.test/")));
        assertEquals(BLOCK, route.visit(Links.web("http://127.0.0.1/")));
    }
}
