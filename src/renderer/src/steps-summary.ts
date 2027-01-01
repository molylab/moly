import type { StepsArgs, ToolStep } from './chat-thread'
import { durationLabel } from './format'
import { plural, t } from './strings/t'

type Steps = StepsArgs['steps']

export const isTool = (step: Steps[number]): step is ToolStep => 'title' in step

export const shownSteps = (steps: Steps): Steps =>
  steps.filter((step) => isTool(step) || step.text.trim())

export function stepCount(steps: Steps): string | undefined {
  const count = steps.filter(isTool).length
  return count > 0 ? plural('chat.steps', count) : undefined
}

export function stepsSummary(steps: Steps): string {
  const count = stepCount(steps)
  if (!count) return t('chat.thinking')
  const tools = steps.filter(isTool)
  if (tools.some((step) => !step.completedAt)) return count
  const start = Date.parse(tools[0]?.startedAt ?? '')
  const end = Date.parse(tools.at(-1)?.completedAt ?? '')
  const seconds = Math.max(0, (end - start) / 1000)
  if (!Number.isFinite(seconds) || seconds < 1) return count
  return t('chat.stepsSummary', { steps: count, duration: durationLabel(seconds) })
}
