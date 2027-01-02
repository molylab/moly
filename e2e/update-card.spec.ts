import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Locator } from '@playwright/test'
import { defaultState } from '../src/main/store'
import { t } from '../src/renderer/src/strings/t'
import { UPDATE_SCENES, type UpdateScene } from '../src/shared/update-scenes'
import { askQuestion, expectClearAtWidths, THERE_AND_BACK } from './card-fixture'
import { openFixture, sendEvent, sides } from './frontend-fixture'

// Every other scene of the round was shown, so this one is next.
async function seedUpdateScene(dir: string, scene: UpdateScene): Promise<void> {
  const state = defaultState()
  state.settings.language = 'en'
  state.updateScenes.shown = UPDATE_SCENES.filter((other) => other !== scene)
  await mkdir(join(dir, 'user-data'), { recursive: true })
  await writeFile(join(dir, 'user-data', 'state.json'), JSON.stringify(state))
}

// The highest point of the art at rest. The layers' svg boxes are larger than what they draw.
const artTop = (card: Locator): Promise<number> =>
  card
    .locator('.update-behind, .update-over')
    .locator('path, circle, text')
    .evaluateAll((shapes) =>
      Math.min(
        ...shapes
          .filter((shape) => shape.checkVisibility({ opacityProperty: true }))
          .map((shape) => shape.getBoundingClientRect().top)
      )
    )

const resize = (app: ElectronApplication, width: number, height: number): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setSize(width, height),
    [width, height]
  )

const offerUpdate = (app: ElectronApplication): Promise<void> =>
  sendEvent(app, {
    type: 'update-ready',
    update: { shortCommit: 'bbbbbbb', tasks: 3, failure: null }
  })

const offerAgentUpdates = (app: ElectronApplication): Promise<void> => {
  const found = { ...defaultState().cliUpdates.claude, installed: '1.0.0', latest: '1.0.1' }
  return sendEvent(app, {
    type: 'cli-updates',
    status: { updates: { claude: found, codex: found }, running: [], updating: [] }
  })
}

for (const scene of UPDATE_SCENES)
  test(`the ${scene} scene stays whole in the smallest window, and every button in reach`, async () => {
    const fixture = await openFixture((dir) => seedUpdateScene(dir, scene))
    const { app, page } = fixture.launched
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await resize(app, 960, 600)
      await offerUpdate(app)
      const card = page.getByRole('region', { name: t('updateCard.title'), exact: true })
      await expect(card).toHaveClass(new RegExp(`update-${scene} is-ready`))
      await offerAgentUpdates(app)
      await expect(card.getByRole('listitem')).toHaveCount(3)
      await expect
        .poll(async () => (await sides(card)).top)
        .toBeGreaterThanOrEqual((await sides(page.locator('.title-bar'))).bottom)
      expect(await artTop(card)).toBeGreaterThanOrEqual((await sides(card)).top)
      const later = card.getByRole('button', { name: t('updateCard.later') })
      await card.getByRole('button', { name: t('updateCard.restart') }).click({ trial: true })
      await later.first().click({ trial: true })
      await later.last().scrollIntoViewIfNeeded()
      await expect(later.last()).toBeInViewport({ ratio: 1 })
      expect((await sides(card)).bottom).toBeLessThanOrEqual(
        (await sides(page.locator('.composer'))).top
      )
    } finally {
      await fixture.close()
    }
  })

test('the art gives way to the text and buttons beside a question in the smallest window', async () => {
  const fixture = await openFixture((dir) => seedUpdateScene(dir, 'bath'))
  const { app, page } = fixture.launched
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await resize(app, 960, 600)
    await offerUpdate(app)
    await offerAgentUpdates(app)
    const card = page.getByRole('region', { name: t('updateCard.title'), exact: true })
    const art = card.locator('.update-over')
    await expect(card.getByRole('listitem')).toHaveCount(3)
    await expect(art).toBeVisible()

    await page.evaluate((id) => void window.moly.sendPrompt(id, 'QUESTION'), fixture.sessionId)
    const answer = page.getByRole('button', { name: /Yes, file it/ })
    await expect(answer).toBeVisible()
    await expect
      .poll(() => card.getByRole('list').evaluate((rows) => rows.clientHeight))
      .toBeGreaterThanOrEqual(134)
    await expect(art).toBeHidden()
    await expect(card.locator('.update-title').first()).toBeInViewport({ ratio: 1 })
    for (const button of await card.getByRole('button').all()) {
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport({ ratio: 1 })
    }

    await answer.click()
    await expect(art).toBeVisible()
  } finally {
    await fixture.close()
  }
})

test('the update card takes the corner when it fits and leaves the chat free', async () => {
  const fixture = await openFixture((dir) => seedUpdateScene(dir, 'lift'))
  const { app, page } = fixture.launched
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await resize(app, 960, 800)
    await offerUpdate(app)
    const card = page.getByRole('region', { name: t('updateCard.title'), exact: true })
    await expect(card.getByRole('button', { name: t('updateCard.restart') })).toBeVisible()
    const preview = page.getByRole('region', { name: t('preview.title'), exact: true })
    await expect
      .poll(async () => (await sides(card)).right <= (await sides(preview)).left)
      .toBe(true)
    const composer = await sides(page.locator('.composer'))
    expect((await sides(card)).bottom).toBeLessThanOrEqual(composer.top)

    // The narrowest chat a wider window leaves beside the preview still holds the whole card.
    await resize(app, 1080, 800)
    await expect
      .poll(async () => (await sides(card)).left - (await sides(page.locator('.chat-foot'))).left)
      .toBeGreaterThanOrEqual(0)

    await preview.getByRole('button', { name: t('preview.close'), exact: true }).click()
    await expect(preview).toHaveCount(0)
    const alone = await sides(card)
    expect(alone.right).toBeGreaterThan(composer.right)
    expect(alone.bottom).toBeLessThanOrEqual((await sides(page.locator('.composer'))).top)

    await expectClearAtWidths(page, card, THERE_AND_BACK, 1800)

    await page.evaluate((id) => window.moly.navigatePreview(id, 'about:blank'), fixture.sessionId)
    await expect(preview).toBeVisible()
    await expectClearAtWidths(page, card)
  } finally {
    await fixture.close()
  }
})

test('the entrance waits behind a question and is saved once it was seen', async () => {
  const fixture = await openFixture((dir) => seedUpdateScene(dir, 'parcel'))
  const { app, page } = fixture.launched
  const played = (): Promise<string[] | undefined> =>
    page.evaluate(async () => (await window.moly.getState()).updateScenes.current?.entrancesPlayed)
  try {
    const question = await askQuestion(page, fixture.sessionId)
    await offerUpdate(app)
    const card = page.locator('.update-parcel')
    await expect(card).toBeHidden()
    await expect(card).toHaveCount(1)
    const states = await card.evaluate((element) => [
      ...new Set(element.getAnimations({ subtree: true }).map(({ playState }) => playState))
    ])
    expect(states).toEqual(['paused'])
    expect(await played()).toEqual([])
    await question.getByRole('button', { name: t('permission.allow') }).click()
    await expect(card).toBeVisible()
    await expect.poll(played).toEqual(['ready'])
  } finally {
    await fixture.close()
  }
})
