const DOT_EM = 0.32
const CHARACTER_EM = 0.66

// The font size, max at most, at which a bold version or commit stays within the width.
export function fitText(text: string, width: number, max: number): number {
  const ems = [...text].reduce((sum, char) => sum + (char === '.' ? DOT_EM : CHARACTER_EM), 0)
  return Math.min(max, width / ems)
}
