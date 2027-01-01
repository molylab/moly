import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

interface StepFolds {
  // The steps the live line shows, so the message leaves their folds out.
  liveIds: ReadonlySet<string>
  opened: ReadonlySet<string>
  setOpened: (ids: readonly string[], open: boolean) => void
}

export const StepFoldsContext = createContext<StepFolds>({
  liveIds: new Set(),
  opened: new Set(),
  setOpened: () => undefined
})

// Kept above both the live line and the messages, so an opened list survives the move from one to
// the other.
export function useStepFolds(live: readonly { id: string }[] = []): StepFolds {
  const [opened, setIds] = useState<ReadonlySet<string>>(() => new Set())
  const setOpened = useCallback((ids: readonly string[], open: boolean) => {
    setIds((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (open) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }, [])
  // Compared by value: the steps are a new array on every chunk of a streaming reply.
  const liveKey = JSON.stringify(live.map(({ id }) => id))
  return useMemo(
    () => ({ liveIds: new Set<string>(JSON.parse(liveKey)), opened, setOpened }),
    [liveKey, opened, setOpened]
  )
}

// A fold is open when any of its ids is, and steps that join an open fold are marked open too:
// it stays open when its first step fails and leaves for a row of its own.
export function useFoldOpen(ids: readonly string[]): [boolean, (open: boolean) => void] {
  const { opened, setOpened } = useContext(StepFoldsContext)
  const open = ids.some((id) => opened.has(id))
  const joined = open && ids.some((id) => !opened.has(id))
  useEffect(() => {
    if (joined) setOpened(ids, true)
  }, [joined, ids, setOpened])
  return [open, (next) => setOpened(ids, next)]
}
