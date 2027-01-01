export const STAR_SCENES = ['medal', 'catch', 'sky', 'peek', 'fall', 'corner'] as const
export type StarScene = (typeof STAR_SCENES)[number]
