import { test, expect } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })
test('installs Atlas offline without deleting another deployment cache', async ({ page, context, baseURL }) => {
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
  await page.evaluate(async () => {
    const cache = await caches.open('orbit-/geography-game/another-preview/-sentinel')
    await cache.put(new URL('/scope-sentinel', location.origin), new Response('preserve'))
  })
  const scope = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))}
    return registration.scope
  })
  expect(scope).toBe(new URL('./', baseURL).href)
  expect(await page.evaluate(() => caches.has('orbit-/geography-game/another-preview/-sentinel'))).toBe(true)
  const name = await page.evaluate(async () => (await fetch(document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href)).json().then(m => m.short_name))
  expect(name).toBe('Atlas')
  // A stale installed shell must not keep serving an older interface online.
  await page.evaluate(async scope => {
    const key = (await caches.keys()).find(key => key.startsWith(`orbit-${new URL(scope).pathname}-`) && !key.includes('sentinel'))!
    const cache = await caches.open(key), original = await cache.match(scope)
    await cache.put(`${scope}original-for-test`, original!)
    await cache.put(scope, new Response('<h1>Old Orbit interface</h1>', { headers: { 'content-type': 'text/html' } }))
  }, scope)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await page.evaluate(async scope => {
    const key = (await caches.keys()).find(key => key.startsWith(`orbit-${new URL(scope).pathname}-`) && !key.includes('sentinel'))!
    const cache = await caches.open(key), original = await cache.match(`${scope}original-for-test`)
    await cache.put(scope, original!); await cache.delete(`${scope}original-for-test`)
  }, scope)
  await context.setOffline(true)
  await page.goto(`${scope}?source=installed`)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByText('Offline · unranked run')).toBeVisible()
  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(page.getByTestId('progress')).toHaveText('2 / 195')
  await page.goto(new URL('classic', scope).href)
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(page).toHaveURL(scope)
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Game modes' }).click()
  await page.getByRole('button', { name: 'Create a game' }).click()
  const creator = page.getByRole('dialog', { name: 'Create a game' })
  await creator.getByText('Try European capitals').click()
  await creator.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(creator.locator('.answers button')).toHaveCount(4)
})
