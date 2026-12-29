import { test, expect, type Page } from '@playwright/test'
import { CITIES, answerCity } from '../../src/globe/cities'

// Headless hosts may not have a usable graphics session. Render the real globe
// through Chromium's software WebGL implementation instead of a machine driver.
test.use({launchOptions: {args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']}})

const earth = (page: Page) => page.getByRole('application')
async function selectCities(page: Page) {
  await page.goto('./')
  await expect(page.getByRole('button', {name: 'Play', exact: true})).toBeEnabled({timeout: 15000})
  await page.getByRole('button', {name: 'Menu', exact: true}).click()
  await page.getByRole('menuitem', {name: 'Game modes'}).click()
  await page.getByRole('button', {name: 'World · 40 cities', exact: true}).click()
  await expect(page.getByRole('button', {name: 'Play', exact: true})).toBeEnabled({timeout: 15000})
}

test('city pins score real coordinates and a complete 40-city run persists separately', async ({page}) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await selectCities(page)
  const response = page.waitForResponse(r => r.url().includes('/runs?rules=5&mode=cities') && r.request().method() === 'POST')
  await page.getByRole('button', {name: 'Play', exact: true}).click()
  const run = await (await response).json()
  const target = CITIES.find(c => c.id === run.deck[0])!
  await expect(page.locator('#city-target')).toHaveText(target.name)
  await expect(page.getByRole('button', {name: 'Confirm pin'})).toBeDisabled()
  await earth(page).press('Enter')
  await expect(page.getByRole('button', {name: 'Confirm pin'})).toBeEnabled()
  const submitted = page.waitForRequest(r => /\/runs\/[^/]+\/answers$/.test(new URL(r.url()).pathname))
  await page.getByRole('button', {name: 'Confirm pin'}).click()
  const body = (await submitted).postDataJSON()
  const expected = answerCity(target, body.guess)
  await expect(page.getByTestId('city-distance')).toContainText(Math.round(expected.distanceKm!).toLocaleString('en'))
  await expect(page.locator('.city-card')).toContainText(`${expected.points.toLocaleString('en')} / 5,000 points`)
  await page.screenshot({path: `.local/cities-${test.info().project.name}-reveal.png`})
  await page.getByRole('button', {name: 'Next city'}).click()
  for (let i = 1; i < 40; i++) {
    await expect(page.getByTestId('city-progress')).toHaveText(`${i + 1} / 40`)
    await page.getByRole('button', {name: 'Skip', exact: true}).click()
    await page.getByRole('button', {name: i === 39 ? 'See results' : 'Next city', exact: true}).click()
  }
  await expect(page.locator('#city-result')).toHaveText('Score')
  await expect(page.locator('.city-result-points')).toHaveText(`${expected.points.toLocaleString('en')} / 200,000`)
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('atlas-cities-v5') || '[]'))
  expect(local.at(-1)).toMatchObject({score: expected.points, total: 40})
  await page.getByLabel('Name', {exact: true}).fill('Cities browser')
  await page.getByRole('button', {name: 'Save', exact: true}).click()
  await expect(page.getByRole('button', {name: 'Play', exact: true})).toBeVisible()
  await page.getByRole('button', {name: 'Menu', exact: true}).click()
  await page.getByRole('menuitem', {name: 'Scores', exact: true}).click()
  await expect(page.getByRole('dialog', {name: 'Scores', exact: true})).toContainText('Cities browser')
  expect(errors).toEqual([])
})

test('city explore, touch pins, stop confirmation and switching back preserve country mode', async ({page}) => {
  await selectCities(page)
  await page.getByRole('button', {name: 'Explore', exact: true}).click()
  await page.getByLabel('Included cities').selectOption('city-40')
  await expect(page.locator('.city-card')).toContainText('8,909,104 inhabitants')
  await page.getByRole('button', {name: 'Back to start'}).click()
  await page.getByRole('button', {name: 'Play', exact: true}).click()
  await expect(page.getByTestId('city-progress')).toHaveText('1 / 40')
  const box = (await earth(page).boundingBox())!
  if (test.info().project.use.hasTouch) {await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)}
  else {await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)}
  await expect(page.getByRole('button', {name: 'Confirm pin'})).toBeEnabled()
  await page.getByRole('button', {name: 'Stop run', exact: true}).click()
  await page.getByRole('button', {name: 'Continue', exact: true}).click()
  await expect(page.getByTestId('city-progress')).toHaveText('1 / 40')
  await page.getByRole('button', {name: 'Stop run', exact: true}).click()
  await page.getByRole('dialog').getByRole('button', {name: 'Stop run', exact: true}).click()
  expect(await page.evaluate(() => localStorage.getItem('atlas-cities-v5'))).toBeNull()
  await page.getByRole('button', {name: 'World · 40 cities', exact: true}).click()
  await page.getByRole('button', {name: 'World · 195 countries', exact: true}).click()
  await page.getByRole('button', {name: 'Play', exact: true}).click()
  await expect(page.getByTestId('progress')).toHaveText('1 / 195')
})

test('city mode starts without the ranking service and accepts an ocean pin', async ({page}) => {
  await page.route('**/atlas-api/runs?rules=5&mode=cities', route => route.abort())
  await selectCities(page)
  await page.getByRole('button', {name: 'Play', exact: true}).click()
  await expect(page.getByText('Playing locally. This run cannot enter the shared ranking.')).toBeVisible()
  // Rotate from the starting view to the South Atlantic, away from land.
  await earth(page).press('ArrowLeft')
  for (let i = 0; i < 10; i++) {await earth(page).press('ArrowDown')}
  await earth(page).press('Enter')
  await expect(page.getByRole('button', {name: 'Confirm pin'})).toBeEnabled()
  await page.getByRole('button', {name: 'Confirm pin'}).click()
  await expect(page.getByTestId('city-distance')).toContainText('km away')
})

test('city duration excludes touch recognition and answer review', async ({page}) => {
  test.skip(!test.info().project.use.hasTouch, 'Touch recognition applies to touch devices')
  await page.clock.install()
  const times: number[] = []
  let deck: string[] = [], score = 0
  await page.route('**/atlas-api/runs/*/answers', route => {
    const data = route.request().postDataJSON(), city = CITIES.find(c => c.id === deck[data.index])!
    const answer = answerCity(city, data.guess)
    times.push(data.elapsedMs); score += answer.points
    return route.fulfill({json: {score, complete: false, total: 40, answer}})
  })
  await selectCities(page)
  const response = page.waitForResponse(r => r.url().includes('/runs?rules=5&mode=cities') && r.request().method() === 'POST')
  await page.getByRole('button', {name: 'Play', exact: true}).click()
  deck = (await (await response).json()).deck
  await expect(page.locator('#city-target')).toBeVisible()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50))
  for (let i = 0; i < 2; i++) {
    await page.clock.runFor(1000)
    const box = (await earth(page).boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await page.clock.runFor(300)
    await page.getByRole('button', {name: 'Confirm pin'}).click()
    await expect.poll(() => times.length).toBe(i + 1)
    await page.clock.runFor(5000)
    await page.getByRole('button', {name: 'Next city'}).click()
  }
  expect(times[1]! - times[0]!).toBe(1000)
})

test.describe('French city mode', () => {
  test.use({locale: 'fr-FR'})
  test('translates the mode, pins, city names and population explanation', async ({page}) => {
    await page.goto('./')
    await expect(page.getByRole('button', {name: 'Jouer', exact: true})).toBeEnabled({timeout: 15000})
    await page.getByRole('button', {name: 'Menu', exact: true}).click()
    await page.getByRole('menuitem', {name: 'Modes de jeu'}).click()
    await page.getByRole('button', {name: 'Monde · 40 villes', exact: true}).click()
    await page.getByRole('button', {name: 'Explorer', exact: true}).click()
    await page.getByLabel('Villes incluses').selectOption('city-33')
    await expect(page.getByLabel('Villes incluses')).toContainText('Londres')
    await page.getByRole('button', {name: 'Retour au départ'}).click()
    await page.getByRole('button', {name: 'Jouer', exact: true}).click()
    await expect(page.locator('#city-target')).toBeVisible()
    await earth(page).press('Enter')
    await expect(page.getByRole('button', {name: 'Confirmer le repère'})).toBeEnabled()
    await page.getByRole('button', {name: 'Confirmer le repère'}).click()
    await expect(page.getByRole('button', {name: 'Ville suivante'})).toBeVisible()
    await page.screenshot({path: `.local/cities-${test.info().project.name}-fr.png`})
  })
})
