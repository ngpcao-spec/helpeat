#if HELPEAT_SYNC_TEST && targetEnvironment(simulator)
import XCTest

final class SupabaseJournalTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.ngpcao.helpeat")
    private var marker: String { ProcessInfo.processInfo.environment["JOURNAL_MARKER"]! }

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCTAssertNotNil(ProcessInfo.processInfo.environment["JOURNAL_MARKER"])
        app.launch()
        XCTAssertTrue(app.links["Bữa ăn của tôi"].waitForExistence(timeout: 45), app.debugDescription)
    }

    private func row(_ name: String) -> XCUIElement {
        app.webViews.buttons.containing(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
    }

    private func openJournal() {
        for _ in 0..<3 {
            app.links["Bữa ăn của tôi"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            if app.buttons["Thêm bằng ảnh"].waitForExistence(timeout: 5) { return }
        }
        XCTFail("Journal inaccessible. \(app.debugDescription)")
    }

    private func expectDish(_ name: String) {
        let dish = row(name)
        for _ in 0..<3 {
            if dish.waitForExistence(timeout: 20) { return }
            let retry = app.buttons["Thử lại"].firstMatch
            if retry.exists && retry.isHittable { retry.tap() }
        }
        XCTFail("Repas introuvable. \(app.debugDescription)")
    }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testWriteFromMealEditor() {
        let add = app.buttons["Thêm bữa ăn"]
        XCTAssertTrue(add.waitForExistence(timeout: 20), app.debugDescription)
        if add.frame.midY > app.frame.maxY - 140 { app.swipeUp() }
        add.tap()
        let field = app.webViews.descendants(matching: .any).matching(NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND label == %@",
            XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.comboBox.rawValue,
            "Tìm hoặc nhập tên món")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.enterJournalName(marker)
        if app.toolbars.buttons["Done"].exists { app.toolbars.buttons["Done"].tap() }
        app.buttons["Lưu"].tap()
        let closed = NSPredicate(format: "exists == false")
        expectation(for: closed, evaluatedWith: field)
        waitForExpectations(timeout: 20)
        openJournal()
        expectDish(marker)
        capture("repas-enregistre")
    }

    func testOwnerReadsOnFreshInstall() {
        openJournal()
        expectDish(marker)
        capture("seconde-session")
    }

    func testOtherAccountReadsOnlyItsControl() {
        openJournal()
        expectDish("Temoin B")
        XCTAssertFalse(row(marker).exists, app.debugDescription)
        capture("autre-compte")
    }
}
#endif
