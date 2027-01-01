import type { AgentKind } from '../../../../shared/types'
import { agentName } from '../../format'
import { AgentLogo } from '../AgentLogo'

export function ReplyName({ agent }: { agent: AgentKind }): React.JSX.Element {
  return (
    <div className="who -mb-1">
      <AgentLogo agent={agent} title={null} decorative />
      <b>{agentName(agent)}</b>
    </div>
  )
}
