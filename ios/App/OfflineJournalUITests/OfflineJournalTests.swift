import XCTest

final class OfflineJournalTests: XCTestCase {
    func testJournalSurvivesOfflineRelaunch() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.ngpcao.helpeat")
        let marker = "Repas hors ligne lot iOS"
        func named(_ label: String) -> XCUIElement {
            app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        func tap(_ element: XCUIElement) {
            XCTAssertTrue(element.waitForExistence(timeout: 30), app.debugDescription)
            element.tap()
        }

        XCTAssertEqual(app.state, .notRunning)
        app.launch()
        XCTAssertTrue(named("CI network blocked").waitForExistence(timeout: 45), app.debugDescription)
        tap(app.links["Tài khoản"])
        tap(named("Français"))
        tap(app.links["Mes repas"])
        XCTAssertFalse(app.buttons.containing(NSPredicate(format: "label CONTAINS %@", marker)).firstMatch.exists)
        tap(app.buttons["Ajouter par photo"])
        tap(app.buttons["Utiliser la photo d’exemple"])

        // Keep the first sample dish and replace the second using the visible editor.
        tap(app.buttons.matching(identifier: "Retirer le plat").element(boundBy: 1))
        tap(app.buttons["Ajouter un plat"])
        let fields = app.webViews.descendants(matching: .any).matching(NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND label == %@",
            XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.comboBox.rawValue,
            "Rechercher ou saisir un plat"))
        let field = fields.element(boundBy: 1)
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText(marker)
        XCTAssertEqual(field.value as? String, marker)
        if app.toolbars.buttons["Done"].exists { app.toolbars.buttons["Done"].tap() }
        tap(app.buttons["Enregistrer"])

        let row = app.webViews.buttons.containing(NSPredicate(format: "label CONTAINS %@", marker)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15))
        let savedID = row.identifier
        XCTAssertNotNil(savedID.range(of: #"^journal-\d{4}-\d{2}-\d{2}-(breakfast|lunch|dinner)-1$"#,
                                      options: .regularExpression), savedID)
        let parts = savedID.components(separatedBy: "-")
        let date = parts[1...3].joined(separator: "-")
        let slot = try XCTUnwrap(["breakfast": "Petit-déjeuner", "lunch": "Déjeuner", "dinner": "Dîner"][parts[4]])
        XCTAssertTrue(row.label.contains(slot))
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        let savedDay = try XCTUnwrap(formatter.date(from: date))
        formatter.locale = Locale(identifier: "fr_FR")
        formatter.dateFormat = "EEEE d MMMM"
        let heading = formatter.string(from: savedDay)

        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 10))
        app.launchArguments = ["-journal-relaunch"]
        app.launch()
        XCTAssertTrue(named("CI network blocked").waitForExistence(timeout: 45), app.debugDescription)
        tap(app.links["Mes repas"])
        let restored = app.webViews.buttons[savedID]
        XCTAssertTrue(restored.waitForExistence(timeout: 15))
        XCTAssertTrue(restored.label.contains(marker))
        XCTAssertTrue(restored.label.contains(slot))
        XCTAssertTrue(app.webViews.descendants(matching: .any).matching(
            NSPredicate(format: "label ==[c] %@", heading)).firstMatch.exists, heading)
        XCTAssertTrue(restored.isHittable)
        print("Restored journal: \(date), \(slot), \(marker)")
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = "journal-apres-relance"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
