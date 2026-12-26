// Runs in an isolated WKContentWorld. Only the rendered UI is shared with the app.
async function exerciseJournal({ phase, marker, simulatedApple }) {
  const report = window.webkit.messageHandlers.journalEvidence
  report.postMessage({ started: true, phase })
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const visible = element => element && element.getClientRects().length > 0 && !element.disabled
  async function waitFor(description, find) {
    const deadline = Date.now() + 90_000
    do {
      const found = find()
      if (found) return found
      await sleep(250)
    } while (Date.now() < deadline)
    throw new Error('Timed out waiting for ' + description)
  }
  const findVisible = selector => [...document.querySelectorAll(selector)].find(visible)
  const control = selector => waitFor(selector, () => findVisible(selector))
  function click(element) {
    element.scrollIntoView({ block: 'center' })
    element.click()
  }
  function dish(name) {
    return [...document.querySelectorAll('.journal-edit')].find(button =>
      visible(button) && button.querySelector('strong')?.textContent === name)
  }
  try {
    const journalLink = '#nav a[href="#journal"]'
    const login = 'button[data-action="apple"]'
    const stageKey = 'helpeat-ci-apple-reconnect'
    if (simulatedApple) {
      if (sessionStorage.getItem(stageKey) === 'signing-out') {
        const signIn = await control(login)
        if (findVisible(journalLink)) throw new Error('The journal is still open after logout')
        sessionStorage.setItem(stageKey, 'reconnecting')
        click(signIn)
      } else {
        const first = await waitFor('sign-in screen or journal', () => findVisible(login) || findVisible(journalLink))
        if (first.matches(login)) click(first)
      }
    }
    await control(journalLink)
    let recorded
    if (phase === 'write') {
      click(await control('button[data-action="add-current"]'))
      const input = await control('dialog[open] #meal-form input[name="dish"]')
      input.focus()
      input.value = marker
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      const form = input.form
      recorded = { date: form.elements.date.value, slot: form.elements.meal.value }
      input.blur()
      click(await control('#meal-form .dialog-actions button.primary'))
      await waitFor('saved editor to close', () => !document.querySelector('dialog[open] #meal-form'))
    }
    click(await control(journalLink))
    const expected = phase === 'other' ? 'Temoin B' : marker
    let nextRetry = Date.now() + 8000
    const row = await waitFor('journal row ' + expected, () => {
      const retry = findVisible('button[data-action="journal-retry"]')
      if (retry && Date.now() >= nextRetry) {
        nextRetry = Date.now() + 8000
        click(retry)
      }
      return dish(expected)
    })
    const { date, meal: slot } = row.dataset
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !['breakfast', 'lunch', 'dinner'].includes(slot)) {
      throw new Error('Missing journal date or slot')
    }
    if (recorded && (date !== recorded.date || slot !== recorded.slot)) throw new Error('Editor and journal disagree')
    if (phase === 'other' && dish(marker)) throw new Error('Foreign meal visible')
    if (simulatedApple && phase === 'read' && sessionStorage.getItem(stageKey) !== 'reconnecting') {
      click(await control('#nav a[href="#account"]'))
      const logout = await control('button[data-action="logout"]')
      sessionStorage.setItem(stageKey, 'signing-out')
      click(logout)
      // The app navigates to its signed-out screen. The driver resumes there.
      return
    }
    row.scrollIntoView({ block: 'center' })
    await sleep(350)
    report.postMessage({ ok: true, phase, reconnected: simulatedApple && phase === 'read' && sessionStorage.getItem(stageKey) === 'reconnecting', name: expected, date, slot,
      heading: row.closest('.journal-day').querySelector('h2').textContent,
      slotLabel: row.querySelector('.journal-meal-slot').textContent })
  } catch (error) {
    report.postMessage({ ok: false, phase, error: error.message, screen: location.hash,
      notice: document.querySelector('main [role="alert"], #toast')?.textContent || '' })
  }
}
