import { isRecord } from '../../../shared/record'
import { isAllowedPreviewUrl } from '../urls'
import { tEnglish } from '../../../renderer/src/strings/t'
import { type CdpScope, tabTargetId } from './target-shim'

export type PolicyDecision =
  | { kind: 'forward' }
  | { kind: 'shim'; scope: 'browser' | 'tab' }
  | { kind: 'answer'; result: Record<string, unknown> }
  | { kind: 'refuse'; message: string }

export const CDP_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  Accessibility: ['getFullAXTree'],
  Audits: ['enable'],
  Autofill: ['enable', 'setAddresses'],
  CSS: ['enable'],
  DOM: ['describeNode', 'resolveNode', 'enable'],
  Debugger: [
    'enable',
    'setAsyncCallStackDepth',
    'setBlackboxExecutionContexts',
    'setBlackboxPatterns',
    'setPauseOnExceptions',
    'setSkipAllPauses'
  ],
  Emulation: ['setFocusEmulationEnabled'],
  Input: ['dispatchKeyEvent', 'dispatchMouseEvent', 'insertText'],
  Log: ['enable', 'startViolationsReport'],
  Network: ['enable', 'setAttachDebugStack'],
  Page: [
    'addScriptToEvaluateOnNewDocument',
    'captureScreenshot',
    'createIsolatedWorld',
    'enable',
    'getFrameTree',
    'navigate',
    'setLifecycleEventsEnabled',
    'getResourceTree'
  ],
  Performance: ['enable'],
  Profiler: ['enable'],
  Runtime: [
    'addBinding',
    'callFunctionOn',
    'enable',
    'evaluate',
    'releaseObject',
    'runIfWaitingForDebugger',
    'getIsolateId'
  ],
  Storage: ['getStorageKey'],
  WebMCP: ['enable']
}
const allowedMethods = new Set(
  Object.entries(CDP_ALLOWLIST).flatMap(([domain, methods]) =>
    methods.map((method) => `${domain}.${method}`)
  )
)
const browserShim = new Set([
  'Target.getBrowserContexts',
  'Target.setDiscoverTargets',
  'Target.setAutoAttach',
  'Target.getTargets',
  'Target.getTargetInfo',
  'Target.attachToTarget',
  'Target.detachFromTarget'
])

// Editing keys an agent may hold with Ctrl or Cmd: A, Y, Z and the ones that move or delete.
const chordKeys = new Set([8, 13, 35, 36, 37, 38, 39, 40, 46, 65, 89, 90])

// Shift, Ctrl, Alt and the two Cmd or Windows keys.
const modifierKeys = new Set([16, 17, 18, 91, 92])

// Keys that paste or copy would let a page read or replace the user's clipboard.
function reachesClipboard(p: Record<string, unknown>): boolean {
  if (Array.isArray(p.commands) ? p.commands.length > 0 : p.commands !== undefined) return true
  const names = [p.key, p.code]
  if (names.some((name) => name === 'Paste' || name === 'Copy' || name === 'Cut')) return true
  // On macOS a native key code makes the event run Moly's own menu shortcuts.
  if (p.nativeVirtualKeyCode !== undefined) return true
  const codes = [p.windowsVirtualKeyCode].filter((code) => code)
  // Chromium reads modifiers folded into a larger key code: 65536 + 45 is Shift+Insert.
  if (codes.some((code) => !(Number(code) > 0 && Number(code) <= 255))) return true
  if (names.includes('Insert') || codes.includes(45)) return true
  const shift = typeof p.modifiers === 'number' && (p.modifiers & 8) !== 0
  // Shift+Delete cuts on Windows and Linux.
  if (shift && (names.includes('Delete') || codes.includes(46))) return true
  const chord = typeof p.modifiers === 'number' && (p.modifiers & 6) !== 0
  const modifierKey = codes.every((code) => modifierKeys.has(code as number))
  return chord && !modifierKey && !codes.every((code) => chordKeys.has(code as number))
}

export function decideCommand(
  method: string,
  params: unknown,
  ctx: {
    scope: CdpScope | null
    targetId: string
    browserContextId: string | undefined
    chromeVersion: string
  }
): PolicyDecision {
  const refuse = (message: string): PolicyDecision => ({ kind: 'refuse', message })
  const p = isRecord(params) ? params : {}
  if (ctx.scope === null) return refuse(tEnglish('preview.cdp.unknownSession'))
  if (p.browserContextId !== undefined && p.browserContextId !== ctx.browserContextId)
    return refuse(tEnglish('preview.cdp.unknownContext'))
  if (
    p.targetId !== undefined &&
    p.targetId !== ctx.targetId &&
    !(ctx.scope === 'browser' && p.targetId === tabTargetId(ctx.targetId))
  )
    return refuse(tEnglish('preview.cdp.onlyPreview'))
  if (ctx.scope === 'browser') {
    if (method === 'Browser.getVersion')
      return {
        kind: 'answer',
        result: {
          protocolVersion: '1.3',
          product: `Chrome/${ctx.chromeVersion}`,
          revision: '',
          userAgent: '',
          jsVersion: ''
        }
      }
    if (method === 'Target.activateTarget') return { kind: 'answer', result: {} }
    if (browserShim.has(method)) return { kind: 'shim', scope: 'browser' }
    if (method === 'Target.createTarget') return refuse(tEnglish('preview.cdp.createTarget'))
    if (method === 'Target.closeTarget') return refuse(tEnglish('preview.cdp.closeTarget'))
    if (
      [
        'Target.createBrowserContext',
        'Target.disposeBrowserContext',
        'Target.attachToBrowserTarget'
      ].includes(method)
    )
      return refuse(tEnglish('preview.cdp.oneContext'))
  } else if (ctx.scope === 'tab') {
    if (method === 'Target.setAutoAttach' || method === 'Runtime.runIfWaitingForDebugger')
      return { kind: 'shim', scope: 'tab' }
  } else {
    // Forwarded, it moves keyboard focus from the app UI into the preview.
    if (method === 'Page.bringToFront') return { kind: 'answer', result: {} }
    // Only auto-attach passes: other Target methods from a page session reach the app window.
    if (method === 'Target.setAutoAttach') return { kind: 'forward' }
    if (method === 'Page.navigate' && (typeof p.url !== 'string' || !isAllowedPreviewUrl(p.url)))
      return refuse(tEnglish('preview.cdp.navigationDenied', { url: String(p.url) }))
    if (method === 'Input.dispatchKeyEvent' && reachesClipboard(p))
      return refuse(tEnglish('preview.cdp.unavailable', { method }))
    if (allowedMethods.has(method)) return { kind: 'forward' }
  }
  return refuse(tEnglish('preview.cdp.unavailable', { method }))
}
