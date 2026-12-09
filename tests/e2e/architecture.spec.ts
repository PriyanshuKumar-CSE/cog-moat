import { expect, test } from '@playwright/test'

test('architecture scene: one byte from camera to lab, two-person grant, every decision recorded, holdout refusal', async ({ page }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  // Enter from the Loop with the keyboard, as a presenter would.
  await page.goto('/#loop')
  await expect(page.getByTestId('loop-steps')).toBeVisible()
  await page.waitForTimeout(1000)
  await page.keyboard.press('1')
  await expect(page).toHaveURL(/#architecture$/)
  await page.waitForTimeout(1400)
  await page.screenshot({ path: 'tests/e2e/shots/architecture-transition.png' })

  const layers = page.getByTestId('arch-layers')
  const path = page.getByTestId('arch-path')
  const detail = page.getByTestId('arch-detail')
  const records = page.getByTestId('arch-records')
  await expect(layers.locator('.arch__layer')).toHaveCount(8)
  await expect(layers).toContainText('Who allowed that, on what basis?')
  await expect(layers).toContainText('2 of 7 calls')
  await expect(path.locator('.arch__step.is-active')).toContainText('Enrol')
  await expect(path).toContainText('EVALUATION')
  await expect(detail).toContainText('The world')
  // phyOS is a name only, never described as an operating system.
  await expect(page.locator('body')).not.toContainText(/operating system/i)

  // Seal shows a real SHA-256 digest; admit assigns log and material positions.
  await expect(path.locator('.arch__step.is-active')).toContainText('Seal', { timeout: 12_000 })
  await expect(path).toContainText(/sha256\s*[0-9a-f]{28}/i)
  await expect(path.locator('.arch__step.is-active')).toContainText('Admit', { timeout: 6_000 })
  await expect(detail).toContainText('Base layer')

  // Grant: nothing is exported until a second person approves.
  const card = page.getByTestId('approval-card')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card).toContainText('Approve export grant')
  await expect(card).toContainText('The maker cannot approve their own grant')
  await expect(records.locator('.arch__record').first()).toContainText('PROPOSED')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-grant.png' })
  await card.getByRole('button', { name: 'Accept', exact: true }).click()

  // Extract: Pauli permits, records first, then mints links.
  await expect(path).toContainText(/dec_\w+ · 200 permit · 2 links/, { timeout: 6_000 })
  await expect(records.locator('.arch__record').first()).toContainText('200 PERMIT')
  await expect(records.locator('.arch__record').first()).toContainText('EXPORT')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-extract.png' })

  // Verify: the lab re-hashes offline.
  const verify = page.getByTestId('arch-verify')
  await expect(verify.locator('.check--pass')).toHaveCount(4, { timeout: 8_000 })
  await expect(verify.locator('.check--fail')).toHaveCount(0)
  await page.screenshot({ path: 'tests/e2e/shots/architecture-verify.png' })

  // Any record opens with its chain re-checked.
  await records.locator('.arch__record').first().click()
  const inspect = page.getByTestId('inspect-panel')
  await expect(inspect).toContainText('Ed25519 signature valid')
  await expect(inspect).toContainText('result_digest')
  await expect(inspect).toContainText('policy_version')
  await expect(inspect.locator('.check--fail')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Pin a layer, then hand the detail back to the walkthrough.
  await layers.getByRole('button', { name: /Pauli/ }).click()
  await expect(detail).toContainText('Reference monitor')
  await expect(detail).toContainText('Only the monitor mints a link')
  await expect(detail).toContainText('read_projection')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-pauli.png' })
  await detail.getByRole('button', { name: 'follow walkthrough' }).click()
  await expect(detail.getByRole('button', { name: 'follow walkthrough' })).toHaveCount(0)

  // Next cycle: the lab asks for training on the same road. Holdout rule refuses the grant; the attempt is still recorded.
  await expect(path).toContainText('TRAINING', { timeout: 15_000 })
  await expect(records.locator('.arch__record').filter({ hasText: 'REFUSED' })).toHaveCount(1, { timeout: 30_000 })
  await expect(card).toHaveCount(0)
  await expect(records.locator('.arch__record').first()).toContainText('403 UNAUTHORIZED', { timeout: 8_000 })
  await expect(path).toContainText(/403 · no links/, { timeout: 4_000 })
  await page.screenshot({ path: 'tests/e2e/shots/architecture-refused.png' })

  // Build status can be hidden from the presenter panel.
  await page.keyboard.press('`')
  await page.getByText('Architecture: build status chips').click()
  await page.keyboard.press('`')
  await expect(layers).not.toContainText('2 of 7 calls')

  const fps = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let n = 0
        const t0 = performance.now()
        const f = () => {
          n++
          if (performance.now() - t0 < 2000) requestAnimationFrame(f)
          else resolve((n * 1000) / (performance.now() - t0))
        }
        requestAnimationFrame(f)
      }),
  )
  console.log('fps', fps.toFixed(1))
  expect(errors).toEqual([])
})

test('architecture opens the model and shows data flow', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.topbar__index')).toHaveText('01')
  await expect(page.locator('.topbar__title')).toHaveText('ARCHITECTURE')
  await expect(page.locator('.rail__item').first()).toContainText('ARCHITECTURE')
  await expect(page.getByTestId('arch-legend')).toContainText('facts up')
  await expect(page.getByTestId('arch-legend')).toContainText('requests')
})

test('architecture: what if it breaks, each failure runs live checks', async ({ page }) => {
  test.setTimeout(200_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.goto('/#architecture')
  const path = page.getByTestId('arch-path')
  const records = page.getByTestId('arch-records')
  const verdict = page.getByTestId('arch-verdict')
  await path.getByRole('tab', { name: 'What if it breaks?' }).click()
  const whatif = page.getByTestId('arch-whatif')
  await expect(whatif.locator('.arch__drill')).toHaveCount(9)

  const run = async (label: string, status: string | RegExp) => {
    await whatif.getByRole('button', { name: label, exact: true }).click()
    await expect(verdict).toContainText(status, { timeout: 12_000 })
    await expect(verdict.getByRole('button', { name: 'back to data flow' })).toBeVisible({ timeout: 6_000 })
  }
  const count = async () => Number((await records.locator('.panel__tag').innerText()).split(' ')[0])

  // No permission: refused and recorded like a permit.
  let before = await count()
  await run('No permission', '403 UNAUTHORIZED')
  expect(await count()).toBe(before + 1)
  await expect(records.locator('.arch__record').first()).toContainText('403 UNAUTHORIZED')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-whatif-permission.png' })
  await verdict.getByRole('button', { name: 'inspect' }).click()
  await expect(page.getByTestId('inspect-panel')).toContainText('Ed25519 signature valid')
  await expect(page.getByTestId('inspect-panel').locator('.check--fail')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Permission service down: fails closed, writes nothing.
  before = await count()
  await run('Permissions down', '503')
  expect(await count()).toBe(before)
  await expect(verdict).toContainText('Links minted: none')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-whatif-down.png' })

  await run('Self-approval', 'REFUSED')
  await run('Side door', 'NO SUCH PATH')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-whatif-sidedoor.png' })

  // Fake device: real Ed25519 check against the enrolled key fails.
  await run('Fake device', 'REJECTED AT INGEST')
  await expect(verdict.locator('.check--fail')).toContainText('Signature matches enrolled key')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-whatif-forged.png' })

  // Tampered file: the segment fails its hash, observations still match.
  await run('Tampered file', 'EXIT 3')
  await expect(verdict.locator('.check--fail')).toContainText('Segment re-hashed')
  await expect(verdict.locator('.check--pass', { hasText: 'Observations re-hashed' })).toHaveCount(1)

  await run('Edited history', /EXIT 3 AT #\d+/)
  await expect(verdict.locator('.check--pass', { hasText: 'Untouched ledger verifies' })).toHaveCount(1)

  await run('Camera goes dark', 'DARK, RECORDED')
  await expect(verdict).toContainText('at least 6 passes, over 70% of operating time')
  await page.screenshot({ path: 'tests/e2e/shots/architecture-whatif-dark.png' })

  before = await count()
  await run('Revoked mid-run', 'STOPPED CLEANLY')
  expect(await count()).toBe(before + 2)

  // Back to the data flow: the walkthrough resumes.
  await verdict.getByRole('button', { name: 'back to data flow' }).click()
  await expect(verdict).toHaveCount(0)
  await path.getByRole('tab', { name: 'Data flow' }).click()
  await expect(path.locator('.arch__step.is-active')).toBeVisible()
  expect(errors).toEqual([])
})
