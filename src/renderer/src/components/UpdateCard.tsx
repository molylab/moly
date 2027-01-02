import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppState } from '../../../shared/types'
import { countChanges, mainChanges, type ChangelogEntry } from '../changelog'
import { useAbout, useReleaseUpdate } from '../hooks'
import { pauseOffscreen } from '../offscreen-motion'
import { openSettings, run, useMoly } from '../store'
import { plural, t, type StringKey } from '../strings/t'
import {
  UPDATE_GLYPH,
  updateItems,
  type AgentItem,
  type MolyItem,
  type MolyUpdate,
  type UpdateAction,
  type UpdateItem
} from '../update-card-view'
import { AgentLogo } from './AgentLogo'
import { StatusGlyph } from './StatusGlyph'
import { leave } from './update/effects'
import type { MolyButton } from './update/scenes'
import { UpdateStage } from './update/UpdateStage'
import { WhatsNewDialog } from './WhatsNewDialog'

const LABEL: Record<UpdateAction['kind'], StringKey> = {
  update: 'updateCard.update',
  retry: 'updateCard.tryAgain',
  later: 'updateCard.later',
  check: 'updateCard.check',
  'see-failed': 'updateCard.checkFailed',
  restart: 'updateCard.restart',
  'retry-moly': 'updateCard.tryAgain',
  'later-moly': 'updateCard.later'
}

async function perform(action: UpdateAction): Promise<unknown> {
  switch (action.kind) {
    case 'update':
    case 'retry':
      return window.moly.updateCli(action.agent)
    case 'later':
      return window.moly.postponeCliUpdate(action.agent)
    case 'check':
      return window.moly.runSelfCheck()
    case 'see-failed':
      return openSettings('about', null, null, 'self-check')
    case 'restart':
      return window.moly.softRestart()
    case 'retry-moly':
      return window.moly.retryMolyUpdate()
    case 'later-moly':
      return window.moly.postponeMolyUpdate(action.offer)
  }
}

// An event that lands before the first read is newer, so the read never replaces it.
function useMolyUpdate(): MolyUpdate {
  const release = useReleaseUpdate()
  const [known, setKnown] = useState<Partial<Omit<MolyUpdate, 'release'>>>({})
  useEffect(() => {
    const off = window.moly.onEvent((event) => {
      if (event.type === 'restart-state')
        setKnown((known) => ({ ...known, restarting: event.running }))
      if (event.type === 'installed-build')
        setKnown((known) => ({ ...known, installed: event.version }))
      if (event.type === 'update-ready') setKnown((known) => ({ ...known, ready: event.update }))
    })
    run(
      window.moly
        .installedVersion()
        .then((installed) => setKnown((known) => ({ installed, ...known })))
    )
    run(window.moly.readyUpdate().then((ready) => setKnown((known) => ({ ready, ...known }))))
    return off
  }, [])
  return { ready: null, installed: null, restarting: null, ...known, release }
}

function UpdateBody({
  item,
  onAction = perform,
  onHover,
  children
}: {
  item: UpdateItem
  onAction?: (action: UpdateAction) => Promise<unknown>
  onHover?: (button: MolyButton | null) => void
  children?: ReactNode
}): React.JSX.Element {
  const sign = item.id === 'moly' && UPDATE_GLYPH[item.state]
  return (
    <>
      <div role="status" className="[overflow-wrap:anywhere]">
        <p className="update-title text-[15px] leading-[21px] font-semibold">
          {sign && (
            <span className="update-sign" aria-hidden="true">
              <StatusGlyph state={sign} />
            </span>
          )}
          {item.title}
        </p>
        {item.line && <p className="mt-[3px] text-[13px] leading-[19px] text-fg-2">{item.line}</p>}
      </div>
      {item.state === 'updating' && (
        <div ref={pauseOffscreen} className="update-progress" aria-hidden="true" />
      )}
      {children}
      <div className="mt-3.5 flex flex-wrap gap-2 empty:hidden">
        {item.actions.map((action) => (
          <ActionButton
            key={action.kind}
            action={action}
            onClick={() => run(onAction(action))}
            onHover={onHover}
          />
        ))}
      </div>
    </>
  )
}

function ActionButton({
  action,
  onClick,
  onHover
}: {
  action: UpdateAction
  onClick: () => void
  onHover?: (button: MolyButton | null) => void
}): React.JSX.Element {
  const later = action.kind === 'later' || action.kind === 'later-moly'
  const enter = (): void => onHover?.(later ? 'later' : 'go')
  const exit = (): void => onHover?.(null)
  // A button that goes away under the pointer sends no event.
  useEffect(() => () => onHover?.(null), [onHover])
  return (
    <button
      type="button"
      className={later ? 'btn' : 'btn btn-primary'}
      onClick={onClick}
      onPointerEnter={enter}
      onPointerLeave={exit}
      onFocus={({ currentTarget }) => {
        if (currentTarget.matches(':focus-visible')) enter()
      }}
      onBlur={exit}
    >
      {t(LABEL[action.kind])}
    </button>
  )
}

function MainChanges({ news }: { news: ChangelogEntry[] }): React.JSX.Element {
  return (
    <>
      <h2 className="update-news-title mt-3 text-[13px] leading-[19px] font-semibold">
        {t('updateCard.whatsNew')}
      </h2>
      <ul
        lang="en"
        className="update-news mt-0.5 grid list-disc gap-[3px] pl-3.5 text-[13px] leading-[19px] [overflow-wrap:anywhere] text-fg-2 marker:text-muted"
      >
        {mainChanges(news).map((text, index) => (
          <li key={index}>{text}</li>
        ))}
      </ul>
    </>
  )
}

function MolyRow({
  item,
  alone,
  onHover,
  onLeave,
  onShowChanges
}: {
  item: MolyItem
  // Beside agent rows only the link shows, so the card stays short.
  alone: boolean
  onHover: (button: MolyButton | null) => void
  onLeave: (answer: () => Promise<unknown>) => Promise<unknown>
  onShowChanges: () => void
}): React.JSX.Element {
  const changes = countChanges(item.news)
  return (
    <div className="update-moly">
      {item.state === 'installed' && (
        <button
          type="button"
          className="icon-btn update-close"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={() => run(onLeave(() => window.moly.closeMolyUpdatedCard()))}
        >
          <X />
        </button>
      )}
      <div className="p-4">
        <UpdateBody
          item={item}
          onHover={onHover}
          onAction={(action) =>
            action.kind === 'later-moly' ? onLeave(() => perform(action)) : perform(action)
          }
        >
          {changes > 0 && (
            <>
              {alone && <MainChanges news={item.news} />}
              <button
                type="button"
                className="mt-1.5 text-[13px] leading-[19px] font-medium text-accent-ink underline underline-offset-[3px] hover:decoration-2"
                onClick={onShowChanges}
              >
                {plural('updateCard.allChanges', changes)}
              </button>
            </>
          )}
        </UpdateBody>
      </div>
    </div>
  )
}

function AgentRow({ item }: { item: AgentItem }): React.JSX.Element {
  const { closed } = item
  const glyph = UPDATE_GLYPH[item.state]
  return (
    <div className="flex gap-3.5 p-4">
      <span className="update-mark" aria-hidden="true">
        <AgentLogo agent={item.id} title={null} decorative />
        {glyph && (
          <span className="update-badge">
            <StatusGlyph state={glyph} />
          </span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <UpdateBody item={item} />
      </div>
      {closed && (
        <button
          type="button"
          className="icon-btn sm"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={() => run(window.moly.updateSettings({ cliNoticeClosed: closed }))}
        >
          <X />
        </button>
      )}
    </div>
  )
}

export function UpdateCard({ state }: { state: AppState }): React.JSX.Element {
  const status = useMoly((store) => store.cliUpdateStatus)
  const check = useMoly((store) => store.cliCheck)
  const moly = useMolyUpdate()
  const about = useAbout()
  // Kept as it was opened, so a check that changes the card leaves the window being read alone.
  const [reading, setReading] = useState<MolyItem | null>(null)
  const items = updateItems({
    status,
    check,
    noticeClosed: state.settings.cliNoticeClosed,
    moly,
    molyLater: state.molyUpdateLater,
    ranRelease: state.ranRelease,
    about
  })
  const card = useRef<HTMLElement>(null)
  const [hovered, setHovered] = useState<MolyButton | null>(null)
  const molyItem = items.find((item) => item.id === 'moly') ?? null
  const alone = items.length === 1
  const leaveMoly = (answer: () => Promise<unknown>): Promise<unknown> =>
    card.current ? leave(card.current, alone, answer) : answer()
  const molyVersion = molyItem?.version
  useEffect(() => {
    if (molyVersion !== undefined) run(window.moly.showUpdateScene(molyVersion))
  }, [molyVersion])
  const restartable = molyItem?.state === 'ready' && molyVersion === reading?.version
  return (
    <>
      {items.length > 0 && (
        <UpdateStage
          card={card}
          item={molyItem}
          current={state.updateScenes.current}
          hovered={hovered}
        >
          {items.map((item) => (
            <li key={item.id} className="border-t border-line first:border-t-0">
              {item.id === 'moly' ? (
                <MolyRow
                  item={item}
                  alone={alone}
                  onHover={setHovered}
                  onLeave={leaveMoly}
                  onShowChanges={() => setReading(item)}
                />
              ) : (
                <AgentRow item={item} />
              )}
            </li>
          ))}
        </UpdateStage>
      )}
      {reading && (
        <WhatsNewDialog
          version={reading.version}
          entries={reading.news}
          onRestart={
            restartable
              ? () => {
                  setReading(null)
                  run(perform({ kind: 'restart' }))
                }
              : null
          }
          onClose={() => setReading(null)}
        />
      )}
    </>
  )
}
