import { calendarDate } from '../../format'
import { t } from '../../strings/t'
import { DARK, MolyArt, MolyFeet, MolyHeadCover, Nose } from '../moly/MolyArt'
import type { SceneProps } from './scenes'

const CRUMBS = [
  'M1 3L10 1L14 8L8 14L2 11Z',
  'M2 1L13 4L11 13L4 11Z',
  'M1 5L8 1L14 6L10 14Z',
  'M2 2L12 3L9 12Z'
]

export function PaperMoly({ mood }: SceneProps): React.JSX.Element {
  return (
    <>
      <div className="paper-feet">
        <MolyFeet />
      </div>
      <div className="paper-head">
        <MolyArt mood={mood} />
      </div>
    </>
  )
}

export function PaperMasthead({ item }: SceneProps): React.JSX.Element {
  return (
    <div className="paper-masthead">
      <span>{item.version}</span>
      <b>{t('app.name')}</b>
      <span>{calendarDate(new Date())}</span>
    </div>
  )
}

export function PaperFront({ item, mood }: SceneProps): React.JSX.Element {
  return (
    <>
      <div className="paper-head">
        <MolyHeadCover mood={mood}>
          <Bite />
        </MolyHeadCover>
      </div>
      {item.state === 'updating' && (
        <div className="paper-wind">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {item.state === 'failed' && (
        <div className="paper-crumbs">
          {CRUMBS.map((shape) => (
            <svg key={shape} viewBox="0 0 15 15">
              <path d={shape} />
            </svg>
          ))}
        </div>
      )}
    </>
  )
}

// The paper folds up into her mouth, and her muzzle closes over the fold.
function Bite(): React.JSX.Element {
  return (
    <>
      <path className="paper-tuck" d="M38 81C46 77 50 72 53 66.5H75C78 72 82 77 90 81Z" />
      <path
        className="paper-fold"
        d="M39.5 77.5C46 76 50 72 53 66.5M75 66.5C78 72 82 76 88.5 77.5"
        strokeWidth="0.8"
      />
      <path className="paper-fold" d="M57 71L52 78M64 71V79M71 71L76 78" strokeWidth="1.4" />
      <path d="M50.5 61C50 70 60 72.5 64 66.5C68 72.5 78 70 77.5 61Z" fill="#fff" />
      <path
        d="M50.5 62C50 70.5 60 72.5 64 66.5C68 72.5 78 70.5 77.5 62"
        fill="none"
        stroke={DARK}
        strokeWidth="2.6"
      />
      <Nose />
    </>
  )
}
