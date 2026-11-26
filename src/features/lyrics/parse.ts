export interface LyricLine {
  time: number
  text: string
}
export function parseLrc(text: string): LyricLine[] {
  const offset = Number(text.match(/\[offset:([+-]?\d+)\]/i)?.[1] ?? 0) / 1000
  const lines: LyricLine[] = []
  for (const row of text.split(/\r?\n/)) {
    const content = row.replace(/\[[^\]]*\]/g, '').trim()
    for (const tag of row.matchAll(/\[(\d+):(\d{2})(?:\.(\d{1,3}))?\]/g)) {
      if (Number(tag[2]) >= 60) continue
      lines.push({
        time: Math.max(
          0,
          Number(tag[1]) * 60 + Number(tag[2]) + Number(`0.${tag[3] ?? 0}`) + offset,
        ),
        text: content,
      })
    }
  }
  return lines.sort((a, b) => a.time - b.time)
}
export function lyricAt(lines: LyricLine[], seconds: number): number {
  let lo = 0,
    hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid].time <= seconds) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
