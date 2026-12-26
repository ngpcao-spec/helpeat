import XCTest

final class OfflineJournalTests: XCTestCase {
    @MainActor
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
        func openTab(_ label: String, showing destination: XCUIElement) {
            let tab = app.links[label]
            XCTAssertTrue(tab.waitForExistence(timeout: 30), app.debugDescription)
            // WebKit can redraw the fixed tab bar during a cold start. Confirm the
            // destination after a real touch and resolve its on-screen frame anew.
            for _ in 0..<3 {
                let center = tab.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                center.tap()
                if destination.waitForExistence(timeout: 5) { return }
            }
            XCTFail("Could not open \(label). \(app.debugDescription)")
        }

        XCTAssertEqual(app.state, .notRunning)
        app.launch()
        XCTAssertTrue(named("CI network blocked").waitForExistence(timeout: 45), app.debugDescription)
        openTab("Tài khoản", showing: named("Français"))
        tap(named("Français"))
        openTab("Mes repas", showing: app.buttons["Ajouter par photo"])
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
        // Paste through the system keyboard in one edit. Character-by-character
        // synthesis can lose focus when WebKit opens the dish suggestions.
        field.tap()
        field.typeKey("v", modifierFlags: .command)
        func hasCompleteName() -> Bool {
            let exact = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", marker), object: field)
            return XCTWaiter.wait(for: [exact], timeout: 8) == .completed
        }
        if !hasCompleteName() {
            field.press(forDuration: 1.2)
            let paste = app.descendants(matching: .any).matching(NSPredicate(format: "label IN %@", ["Paste", "Coller", "Dán"])).firstMatch
            tap(paste)
            XCTAssertTrue(hasCompleteName(), field.debugDescription)
        }
        if app.toolbars.buttons["Done"].exists { app.toolbars.buttons["Done"].tap() }
        tap(app.buttons["Enregistrer"])

        let row = app.webViews.buttons.containing(NSPredicate(format: "label CONTAINS %@", marker)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15))
        // WKWebView exposes the journal's text and frames to VoiceOver/XCTest.
        // Read the closest date heading above this dish, including across midnight.
        func displayedMeal(_ dish: XCUIElement) throws -> (date: String, slot: String) {
            let days = app.webViews.descendants(matching: .any).matching(NSPredicate(
                format: "label MATCHES[c] %@", #"(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+\d{1,2}\s+\p{L}+"#))
            let dishFrame = dish.frame
            let headings = days.allElementsBoundByIndex.filter {
                !$0.frame.isEmpty && $0.frame.maxY <= dishFrame.midY
            }
            let heading = try XCTUnwrap(headings.max { $0.frame.maxY < $1.frame.maxY }, app.debugDescription)
            let slot = try XCTUnwrap(["Petit-déjeuner", "Déjeuner", "Dîner"].first { slot in
                dish.label.contains(slot) || dish.descendants(matching: .any)
                    .matching(NSPredicate(format: "label ==[c] %@", slot)).firstMatch.exists
            }, dish.debugDescription)
            return (heading.label, slot)
        }
        let saved = try displayedMeal(row)
        print("Saved journal: \(saved.date), \(saved.slot), \(marker)")

        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 10))
        app.launchArguments = ["-journal-relaunch"]
        app.launch()
        XCTAssertTrue(named("CI network blocked").waitForExistence(timeout: 45), app.debugDescription)
        openTab("Mes repas", showing: app.buttons["Ajouter par photo"])
        XCTAssertTrue(row.waitForExistence(timeout: 20), app.debugDescription)
        let restored = try displayedMeal(row)
        XCTAssertEqual(restored.date, saved.date)
        XCTAssertEqual(restored.slot, saved.slot)
        XCTAssertTrue(row.isHittable, row.debugDescription)
        print("Restored journal: \(restored.date), \(restored.slot), \(marker)")
        let screenshot = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        screenshot.name = "journal-apres-relance"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
