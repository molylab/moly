import type { SkillFileEdit } from '../../../../shared/types'
import { t } from '../../strings/t'
import { lines } from './line-diff'

export function SkillFileDiffs({
  files,
  heading
}: {
  files: SkillFileEdit[]
  heading: string
}): React.JSX.Element {
  return (
    <div className="skill-diffs">
      <div className="skill-diff-heading">{heading}</div>
      {files.map((file) => (
        <section className="skill-diff" key={file.path} aria-label={file.path}>
          <h3>{file.path}</h3>
          <pre className="diff-lines">
            {file.beforeMode !== file.afterMode && (
              <div className={file.afterMode ? 'added' : 'removed'}>
                {t(file.afterMode ? 'skills.diffMadeExecutable' : 'skills.diffNotExecutable')}
              </div>
            )}
            {lines(file).map((line, index) => (
              <div key={index} className={line.kind}>
                {line.text}
              </div>
            ))}
          </pre>
        </section>
      ))}
    </div>
  )
}
