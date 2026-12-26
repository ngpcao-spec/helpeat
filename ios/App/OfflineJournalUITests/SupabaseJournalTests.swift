#if HELPEAT_SYNC_TEST && targetEnvironment(simulator)
import XCTest

final class SupabaseJournalTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.ngpcao.helpeat")
    private var marker: String { ProcessInfo.processInfo.environment["JOURNAL_MARKER"]! }

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCTAssertNotNil(ProcessInfo.processInfo.environment["JOURNAL_MARKER"])
        app.launch()
        // Each fixture account has French preferences in its Supabase profile.
        XCTAssertTrue(app.links["Mes repas"].waitForExistence(timeout: 45), app.debugDescription)
    }

    private func row(_ name: String) -> XCUIElement {
        app.webViews.buttons.containing(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
    }

    private func openJournal() {
        for _ in 0..<3 {
            app.links["Mes repas"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            if app.buttons["Ajouter par photo"].waitForExistence(timeout: 5) { return }
        }
        XCTFail("Journal inaccessible. \(app.debugDescription)")
    }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testWriteFromMealEditor() {
        let add = app.buttons["Ajouter un repas"]
        XCTAssertTrue(add.waitForExistence(timeout: 20), app.debugDescription)
        add.tap()
        let field = app.webViews.descendants(matching: .any).matching(NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND label == %@",
            XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.comboBox.rawValue,
            "Rechercher ou saisir un plat")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText(marker)
        XCTAssertEqual(field.value as? String, marker)
        if app.toolbars.buttons["Done"].exists { app.toolbars.buttons["Done"].tap() }
        app.buttons["Enregistrer"].tap()
        let closed = NSPredicate(format: "exists == false")
        expectation(for: closed, evaluatedWith: field)
        waitForExpectations(timeout: 20)
        openJournal()
        XCTAssertTrue(row(marker).waitForExistence(timeout: 20), app.debugDescription)
        capture("repas-enregistre")
    }

    func testOwnerReadsOnFreshInstall() {
        openJournal()
        XCTAssertTrue(row(marker).waitForExistence(timeout: 20), app.debugDescription)
        capture("seconde-session")
    }

    func testOtherAccountReadsOnlyItsControl() {
        openJournal()
        XCTAssertTrue(row("Temoin B").waitForExistence(timeout: 20), app.debugDescription)
        XCTAssertFalse(row(marker).exists, app.debugDescription)
        capture("autre-compte")
    }
}
#endif
