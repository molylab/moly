import type { ComponentType } from 'react'
import type { MolyCardState, UpdateScene } from '../../../../shared/update-scenes'
import type { MolyItem } from '../../update-card-view'
import type { Mood } from '../moly/MolyArt'
import { BathScene, BathTiles } from './BathScene'
import { LevelScene, LevelTurf } from './LevelScene'
import { LiftCabin, LiftDial } from './LiftScene'
import { PaperFront, PaperMasthead, PaperMoly } from './PaperScene'
import { ParcelScene } from './ParcelScene'
import { RocketCrew, RocketSky } from './RocketScene'

export interface SceneProps {
  item: MolyItem
  mood: Mood
}

// The two buttons of Moly's row she reacts to: the one that goes on with the update, and Later.
export type MolyButton = 'go' | 'later'

// The same in every scene; only how she takes the update itself is the scene's own.
const MOODS: Record<Exclude<MolyCardState, 'updating'>, Mood> = {
  ready: 'calm',
  installed: 'joy',
  failed: 'worried'
}

interface SceneArt {
  updating: Mood
  hover: Record<MolyButton, Mood>
  // Under the card, seen only where it stands out of it.
  Behind?: ComponentType<SceneProps>
  // Inside the card, above its text.
  Strip?: ComponentType<SceneProps>
  // Over the card and outside it, counted from the card's top left corner.
  Over: ComponentType<SceneProps>
}

export const SCENES: Record<UpdateScene, SceneArt> = {
  parcel: {
    updating: 'surprised',
    hover: { go: 'hopeful', later: 'sad' },
    Over: ParcelScene
  },
  paper: {
    updating: 'hopeful',
    hover: { go: 'hopeful', later: 'sad' },
    Behind: PaperMoly,
    Strip: PaperMasthead,
    Over: PaperFront
  },
  rocket: {
    updating: 'hopeful',
    hover: { go: 'hopeful', later: 'sad' },
    Strip: RocketSky,
    Over: RocketCrew
  },
  level: {
    updating: 'hopeful',
    hover: { go: 'hopeful', later: 'sad' },
    Strip: LevelTurf,
    Over: LevelScene
  },
  bath: {
    updating: 'asleep',
    hover: { go: 'joy', later: 'surprised' },
    Strip: BathTiles,
    Over: BathScene
  },
  lift: {
    updating: 'calm',
    hover: { go: 'hopeful', later: 'surprised' },
    Strip: LiftCabin,
    Over: LiftDial
  }
}

export function moodOf(scene: SceneArt, state: MolyCardState, hovered: MolyButton | null): Mood {
  if (hovered) return scene.hover[hovered]
  return state === 'updating' ? scene.updating : MOODS[state]
}
