import { t } from '../../strings/t'
import { DecisionDialog } from './DecisionDialog'
import { SkillFileDiffs } from './SkillFileDiffs'
import type { Placement } from './use-placement'

export function PlacementDecision({
  placement: { busy, decision, error, save, setDecision, replaceDecision }
}: {
  placement: Placement
}): React.JSX.Element | null {
  if (!decision) return null
  const { name, files = [], removeOnly = false, scope, state, target } = decision
  const foreign = state === 'foreign'
  const vendor = t(`vendor.${target.vendor}`)
  return (
    <DecisionDialog
      title={t(foreign ? 'skills.foreignTitle' : 'skills.editedTitle', { name, scope, vendor })}
      body={
        !foreign && removeOnly ? (
          <>
            {t('skills.orphanEditedBody')}
            <span className="num">{t('skills.trashFolder')}</span>
            {t('skills.orphanEditedBodyEnd')}
          </>
        ) : (
          t(foreign ? 'skills.foreignBody' : 'skills.editedBody')
        )
      }
      keepLabel={t(foreign ? 'skills.cancel' : 'skills.keepEdit')}
      error={error}
      busy={busy}
      onKeep={() => setDecision(null)}
      actions={
        <>
          {!foreign && !removeOnly && (
            <button
              type="button"
              className="btn btn-lg"
              disabled={busy}
              onClick={() => void save()}
            >
              {t('skills.saveLibrary')}
            </button>
          )}
          <button
            type="button"
            className="btn btn-lg btn-primary"
            disabled={busy}
            onClick={() => void replaceDecision()}
          >
            {t(removeOnly ? 'skills.moveToTrash' : 'skills.replace')}
          </button>
        </>
      }
    >
      {!foreign && !removeOnly && (
        <SkillFileDiffs files={files} heading={t('skills.diffHeading', { scope })} />
      )}
    </DecisionDialog>
  )
}
