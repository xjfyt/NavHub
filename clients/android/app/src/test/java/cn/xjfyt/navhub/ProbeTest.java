package cn.xjfyt.navhub;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import static org.junit.Assert.*;

public final class ProbeTest {
    private ServerSocket site;
    private String base;
    private final AtomicInteger checks = new AtomicInteger();
    private volatile String status = "{\"authenticated\":false}";

    @Before public void start() throws Exception {
        site = new ServerSocket();
        site.bind(new InetSocketAddress("127.0.0.1", 0));
        base = "http://127.0.0.1:" + site.getLocalPort();
        Thread thread = new Thread(this::serve);
        thread.setDaemon(true);
        thread.start();
    }

    private void serve() {
        while (!site.isClosed()) {
            try (Socket client = site.accept()) {
                client.setSoTimeout(2000);
                var input = new BufferedReader(new InputStreamReader(client.getInputStream()));
                String path = input.readLine().split(" ")[1];
                while (!input.readLine().isEmpty()) { /* consume headers */ }
                int code = 200;
                String body = "<title>NavHub</title>";
                String header = "Content-Type: text/html";
                switch (path) {
                    case "/auth/status":
                        checks.incrementAndGet();
                        header = "Content-Type: application/json";
                        body = status;
                        break;
                    case "/private": code = 401; break;
                    case "/error": code = 503; break;
                    case "/away":
                        code = 302;
                        header = "Location: https://example.org/next?token=secret";
                        break;
                }
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                String response = "HTTP/1.1 " + code + " Test\r\n" + header + "\r\nContent-Length: "
                        + bytes.length + "\r\nConnection: close\r\n\r\n";
                client.getOutputStream().write(response.getBytes(StandardCharsets.US_ASCII));
                client.getOutputStream().write(bytes);
            } catch (IOException e) {
                if (!site.isClosed()) throw new AssertionError(e);
            }
        }
    }

    @After public void stop() throws IOException { site.close(); }

    @Test public void checksOriginStatusForSubpathAndRejectsUnrelatedSite() {
        assertNull(Probe.check(base + "/app/"));
        status = "{\"unrelated\":true}";
        assertNotNull(Probe.check(base + "/"));
        status = "not-json";
        assertNotNull(Probe.check(base + "/"));
        status = "x".repeat(65537);
        assertNotNull(Probe.check(base + "/"));
        assertEquals(4, checks.get());
    }

    @Test public void stopsBeforeProbingStatusOnErrorOrRedirect() {
        assertTrue(Probe.check(base + "/private").contains("认证"));
        assertTrue(Probe.check(base + "/error").contains("503"));
        String message = Probe.check(base + "/away");
        assertTrue(message.contains("https://example.org/next"));
        assertFalse(message.contains("secret"));
        assertEquals(0, checks.get());
    }
}
