package cn.xjfyt.navhub;

import java.util.List;
import org.junit.Test;
import static org.junit.Assert.*;

public final class TabSetTest {
    @Test public void homeStaysPinnedAndMRUDoesNotChangeDisplayOrder() {
        TabSet<String> tabs = new TabSet<>();
        tabs.add("home");
        tabs.add("first");
        tabs.add("second");
        assertTrue(tabs.select("first"));
        assertTrue(tabs.select(tabs.home()));
        assertEquals("first", tabs.previous());
        assertTrue(tabs.select(tabs.previous()));
        assertEquals(List.of("home", "first", "second"), tabs.tabs());
        assertFalse(tabs.close(tabs.home()));
        assertFalse(tabs.select("unknown"));
        assertTrue(tabs.close("first"));
        assertEquals("home", tabs.selected());
        assertEquals("second", tabs.previous());
        assertTrue(tabs.close("second"));
        assertEquals("home", tabs.selected());
        assertNull(tabs.previous());
        tabs.clear();
        assertNull(tabs.selected());
        assertNull(tabs.home());
    }

    @Test public void nestedTabsReturnToTheirParentAndSkipClosedItems() {
        TabSet<String> tabs = new TabSet<>();
        tabs.add("home");
        tabs.add("parent");
        tabs.add("child");
        tabs.add("nested");
        assertTrue(tabs.close("child"));
        assertTrue(tabs.close("nested"));
        assertEquals("parent", tabs.selected());
    }

    @Test public void bulkTrimNeverHibernatesHomeOrTheSelectedPage() {
        TabSet<Integer> tabs = new TabSet<>();
        for (int i = 0; i <= 64; i++) tabs.add(i);
        assertEquals(58, tabs.cold(6).size());
        assertTrue(tabs.select(1));
        assertFalse(tabs.cold(0).contains(1));
        assertFalse(tabs.cold(0).contains(0));
        assertTrue(tabs.cold(3).contains(2));
        assertFalse(tabs.cold(3).contains(64));
        assertTrue(tabs.select(0));
        assertEquals(64, tabs.cold(0).size());
    }

    @Test public void loginHintRestrictedToInitialInstanceUrl() {
        String base = "https://example.org/app/";
        assertTrue(LoginHint.eligible(base, base + "#navhub-login"));
        assertFalse(LoginHint.eligible(base, base + "page#navhub-login"));
        assertFalse(LoginHint.eligible(base, "https://another.org/app/#navhub-login"));
        assertFalse(LoginHint.eligible(base, base + "#navhub-login-now"));
        assertFalse(LoginHint.eligible(Links.DEMO, Links.DEMO + "#navhub-login"));
    }
}
