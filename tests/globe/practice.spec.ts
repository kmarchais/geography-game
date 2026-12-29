import { test, expect, type Page } from '@playwright/test'

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } })
const game = {
  version: 1, title: 'Two capitals',
  stages: [{ region: 'europe', ids: ['FRA', 'DEU'], prompt: 'country', answer: 'capital', choices: 2, rounds: 1, points: 2, reviewMisses: false }],
}
async function open(page: Page) {
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 15000 })
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Game modes' }).click()
  await page.getByRole('button', { name: 'Create a game' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create a game' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('manual import, play, local replay and stop are independent of rankings', async ({page}) => {
  const calls: string[] = []
  page.on('request', request => {if (request.method() === 'POST') {calls.push(request.url())}})
  const dialog = await open(page)
  await dialog.getByText('Use ChatGPT manually').click()
  await dialog.getByLabel('Game JSON').fill('{}')
  await dialog.getByText('Import game').click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await dialog.getByLabel('Game JSON').fill(JSON.stringify(game))
  await dialog.getByText('Import game').click()
  await dialog.getByText('Play', {exact: true}).click()
  const country = await dialog.getByRole('heading').innerText()
  await dialog.getByText(country === 'France' ? 'Paris' : 'Berlin').click()
  await dialog.getByText('Next').click()
  await expect(dialog.getByText(/Score 2 \/ 2/)).toBeVisible()
  await open(page)
  await expect(dialog.getByText(game.title)).toBeVisible()
  await dialog.getByText('Play', {exact: true}).click()
  await page.keyboard.press('Escape')
  await dialog.getByText('Continue').click()
  await dialog.getByRole('button', {name:'Stop'}).click()
  await dialog.getByText('Stop', {exact:true}).click()
  await expect(dialog.getByText(game.title)).toBeVisible()
  expect(calls).toEqual([])
})

test('generate and edit within the allowance, then play a globe stage', async ({page}) => {
  let remaining = 2
  await page.route('**/auth/session*', route => route.fulfill({ json: { user: { id:'test', name:'Test' } } }))
  await page.route('**/practice', route => {
    const post = route.request().method() === 'POST'
    if (post) {
      const body = route.request().postDataJSON()
      if (remaining === 1) {expect(body.initial).toEqual(game)}
      remaining--
    }
    const result = remaining ? game : {...game, stages: [{...game.stages[0], answer: 'globe', choices: 0}]}
    return route.fulfill({json: { enabled: true, remaining, game: post ? result : undefined }})
  })
  const dialog = await open(page)
  for (const prompt of ['Capitals', 'Switch to globe']) {
    await dialog.locator('#ai-input').fill(prompt)
    await dialog.getByText('Generate with Atlas').click()
    await expect(dialog.locator('#ai-input')).toHaveValue('')
  }
  await expect(dialog.getByText('Generate with Atlas')).toBeDisabled()
  await dialog.getByText('Play', {exact:true}).click()
  await expect(dialog.getByRole('application')).toBeVisible()
  await dialog.getByText('Skip').click()
  await dialog.getByText('Next').click()
  await expect(dialog.getByText(/Score 0 \/ 2/)).toBeVisible()
})

test.describe('French local practice', () => {
  test.use({locale: 'fr-FR'})
  test('sample is playable without credits or an account', async ({page}) => {
    await page.goto('./')
    await expect(page.getByRole('button', {name:'Jouer', exact:true})).toBeEnabled({timeout:15000})
    await page.getByRole('button', {name:'Menu', exact:true}).click()
    await page.getByRole('menuitem', {name:'Modes de jeu'}).click()
    await page.getByRole('button', {name:'Créer un jeu'}).click()
    const dialog = page.getByRole('dialog', {name:'Créer un jeu'})
    await dialog.getByText('Essayer les capitales européennes').click()
    await dialog.getByRole('button', {name:'Jouer'}).click()
    await expect(dialog.locator('.answers button')).toHaveCount(4)
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await dialog.getByText('Passer').click()
    await expect(dialog.getByRole('status')).toContainText('Réponse')
  })
})

test('broken guest draft can be cleared and account drafts stay separate', async ({page}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) {
      localStorage.setItem('atlas-practice-v1', '{')
      sessionStorage.seeded = 'yes'
    }
  })
  const dialog = await open(page)
  await expect(dialog.getByRole('alert')).toContainText('unreadable')
  await dialog.getByText('Clear draft').click()
  expect(await page.evaluate(() => localStorage.getItem('atlas-practice-v1'))).toBeNull()
  await dialog.getByText('Try European capitals').click()
  await page.route('**/auth/session*', route => route.fulfill({ json: { user: { id:'another', name:'Another' } } }))
  await open(page)
  await expect(dialog.getByText('Clear draft')).toHaveCount(0)
})

test('temporary failures, design rejection and quota exhaustion have distinct messages', async ({page}) => {
  let code = 502
  await page.route('**/auth/session*', route => route.fulfill({ json: { user: { id:'test', name:'Test' } } }))
  await page.route('**/practice', route => route.fulfill({
    status: route.request().method() === 'GET' ? 200 : code,
    json: { enabled: true, remaining: 1 },
  }))
  const dialog = await open(page)
  await dialog.locator('#ai-input').fill('Capitals')
  for (const [status, message] of [[502,'refunded'],[504,'timed out'],[422,'fewer stages'],[429,'Daily limit']] as const) {
    code = status
    await dialog.getByText('Generate with Atlas').click()
    await expect(dialog.getByRole('alert')).toContainText(message)
  }
})
