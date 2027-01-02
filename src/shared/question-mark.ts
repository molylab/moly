// Latin, full-width and Arabic. No `g` flag: `test` on a global expression keeps state.
export const QUESTION_MARK = /[?？؟]/u

export function endsWithQuestionMark(text: string): boolean {
  return QUESTION_MARK.test(text.slice(-1))
}
