// A scene joins this list only once the card can draw it.
export const UPDATE_SCENES = ['parcel', 'paper', 'rocket', 'level', 'bath', 'lift'] as const
export type UpdateScene = (typeof UPDATE_SCENES)[number]

export const MOLY_CARD_STATES = ['ready', 'updating', 'installed', 'failed'] as const
export type MolyCardState = (typeof MOLY_CARD_STATES)[number]
