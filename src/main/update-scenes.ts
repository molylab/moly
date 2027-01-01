import { nextScene, withShown } from '../shared/scene-turns'
import { UPDATE_SCENES, type MolyCardState } from '../shared/update-scenes'
import type { StateStore } from './store'

interface UpdateScenesDeps {
  store: StateStore
  random: () => number
}

export class UpdateScenes {
  constructor(private readonly deps: UpdateScenesDeps) {}

  show(version: string): void {
    const { shown, current } = this.deps.store.get().updateScenes
    if (current?.version === version) return
    const scene = nextScene(UPDATE_SCENES, shown, this.deps.random())
    this.deps.store.update((state) => {
      state.updateScenes = {
        shown: withShown(UPDATE_SCENES, shown, scene),
        current: { version, scene, entrancesPlayed: [] }
      }
    })
  }

  entrancePlayed(version: string, played: MolyCardState): void {
    this.deps.store.update(({ updateScenes: { current } }) => {
      if (current?.version === version && !current.entrancesPlayed.includes(played))
        current.entrancesPlayed.push(played)
    })
  }

  close(): void {
    this.deps.store.update(({ updateScenes }) => {
      updateScenes.current = null
    })
  }
}
