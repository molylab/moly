import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StateStore } from '../../src/main/store'
import { UpdateScenes } from '../../src/main/update-scenes'
import { UPDATE_SCENES, type UpdateScene } from '../../src/shared/update-scenes'

vi.mock('electron', () => ({ app: { getPath: () => '/app/data' } }))

let dir: string
let store: StateStore

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'update-scenes-'))
  store = new StateStore(join(dir, 'state.json'))
})

afterEach(async () => {
  await store.flush()
  rmSync(dir, { recursive: true, force: true })
})

function scenes(random = 0): UpdateScenes {
  return new UpdateScenes({ store, random: () => random })
}

function sceneOf(version: string, random = 0): UpdateScene | undefined {
  scenes(random).show(version)
  return store.get().updateScenes.current?.scene
}

it('gives each new version the next scene, showing all of them before any repeats', () => {
  const order = UPDATE_SCENES.map((_, index) => sceneOf(`1.0.${index}`))
  expect([...order].sort()).toEqual([...UPDATE_SCENES].sort())
  expect(sceneOf('2.0.0')).not.toBe(order.at(-1))
})

it('keeps the scene and the played entrances of a version through a restart', async () => {
  const scene = sceneOf('1.0.0', 0.99)
  scenes().entrancePlayed('1.0.0', 'ready')
  scenes().entrancePlayed('1.0.0', 'ready')
  scenes().entrancePlayed('0.9.0', 'failed')
  await store.flush()

  store = new StateStore(join(dir, 'state.json'))
  expect(sceneOf('1.0.0')).toBe(scene)
  expect(store.get().updateScenes.current).toEqual({
    version: '1.0.0',
    scene,
    entrancesPlayed: ['ready']
  })
})

it('takes the next turn for a version whose card was closed', () => {
  const scene = sceneOf('1.0.0')
  scenes().close()
  expect(store.get().updateScenes.current).toBeNull()
  expect(sceneOf('1.0.0')).not.toBe(scene)
})
