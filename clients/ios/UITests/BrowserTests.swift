import XCTest

@MainActor final class BrowserTests: XCTestCase {
    private let app = XCUIApplication()

    private func openFixture(path: String = "") {
        continueAfterFailure = false
        app.launchArguments = ["-NavHubUITests", "-home", "http://127.0.0.1:18765/" + path]
        app.launch()
    }

    private func tap(_ element: XCUIElement) {
        guard element.waitForExistence(timeout: 35) else {
            print(app.debugDescription)
            return XCTFail("Missing \(element)")
        }
        element.tap()
    }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testFirstConnectionAndTabs() {
        continueAfterFailure = false
        app.launchArguments = ["-NavHubUITests", "-home", "invalid"]
        app.launchEnvironment["NAVHUB_DEBUG_URL"] = "http://127.0.0.1:18765/"
        app.launch()
        tap(app.buttons["check"])
        XCTAssertTrue(app.staticTexts["status"].waitForExistence(timeout: 35))
        capture("First connection")
        tap(app.buttons["connect"])
        tap(app.links["图标 · 新窗口"])
        tap(app.links["阅读下一页"])
        XCTAssertTrue(app.staticTexts["请按返回键回到文章"].waitForExistence(timeout: 15))
        tap(app.buttons["home"])
        tap(app.links["普通链接 · 当前页"])
        XCTAssertTrue(app.links["阅读下一页"].waitForExistence(timeout: 35))
        capture("Two open tabs")
        tap(app.buttons["tabs"])
        XCTAssertTrue(app.buttons["closeAll"].waitForExistence(timeout: 10))
        capture("Tab list")
        tap(app.buttons["tab-page"].firstMatch)
        XCTAssertTrue(app.staticTexts["请按返回键回到文章"].waitForExistence(timeout: 15))
        tap(app.buttons["back"])
        XCTAssertTrue(app.links["阅读下一页"].waitForExistence(timeout: 15))
        tap(app.buttons["tabs"])
        tap(app.buttons["closeAll"])
        tap(app.buttons["关闭所有网页"])
        XCTAssertTrue(app.links["图标 · 新窗口"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["close"].exists)
    }

    func testInternalBrowsing() {
        openFixture()
        let web = app
        for link in [web.links["图标 · 新窗口"], web.buttons["搜索 · 弹窗及重定向"],
                     web.links["普通链接 · 当前页"], web.buttons["Dock · 当前页跳转"]] {
            tap(link)
            tap(web.links["阅读下一页"])
            XCTAssertTrue(web.staticTexts["请按返回键回到文章"].waitForExistence(timeout: 15))
            tap(app.buttons["back"])
            XCTAssertTrue(web.links["阅读下一页"].waitForExistence(timeout: 15))
            capture("Internal browser")
            tap(app.buttons["close"])
        }
        tap(web.links["同源新窗口"])
        tap(app.buttons["close"])
        tap(app.buttons["settings"])
        capture("Settings")
        tap(app.buttons["check"])
        XCTAssertTrue(app.staticTexts["status"].waitForExistence(timeout: 35))
        XCTAssertTrue(app.staticTexts["status"].label.contains("连接成功"))
        tap(app.buttons["cancel"])
        XCTAssertTrue(web.links["图标 · 新窗口"].waitForExistence(timeout: 15))
    }

    func testSessionAndServerSelection() {
        openFixture()
        let signIn = app.buttons["建立测试会话"]
        let signOut = app.buttons["注销测试会话"]
        XCTAssertTrue(app.links["图标 · 新窗口"].waitForExistence(timeout: 35))
        if signOut.exists { tap(signOut) }
        tap(signIn)
        XCTAssertTrue(signOut.waitForExistence(timeout: 35))
        tap(app.buttons["settings"])
        tap(app.buttons["save"])
        XCTAssertTrue(signOut.waitForExistence(timeout: 35))
        app.terminate()
        app.launchArguments = ["-NavHubUITests"]
        app.launch()
        XCTAssertTrue(signOut.waitForExistence(timeout: 35))
        tap(app.buttons["settings"])
        tap(app.buttons["clear"])
        tap(app.buttons["确认清除"])
        XCTAssertTrue(signIn.waitForExistence(timeout: 35))
        tap(app.buttons["settings"])
        tap(app.buttons["restore"])
        XCTAssertTrue(app.buttons["address"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["address"].label.contains("演示"))
    }

    func testFailureRecovery() {
        openFixture(path: "unavailable")
        XCTAssertTrue(app.staticTexts["无法打开网页"].waitForExistence(timeout: 35))
        tap(app.buttons["settings"])
        tap(app.buttons["check"])
        XCTAssertTrue(app.staticTexts["status"].waitForExistence(timeout: 35))
        XCTAssertTrue(app.staticTexts["status"].label.contains("503"))
        tap(app.buttons["cancel"])
    }
}
