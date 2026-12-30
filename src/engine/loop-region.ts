// A loop on a playhead: marked by its start and then its end, wherever the playhead is at each. Once the
// playhead has been inside it, the loop holds it there, wrapping round in either direction. A playhead
// that has never been inside (after a seek, say) is left to move freely until it enters.
// Positions can be in any unit (spool travel, seconds of MIDI). The audio worklet keeps its own copy of
// this logic, as it runs on the audio thread.
export interface LoopRegion {
  // The loop's span, once both ends are marked.
  get(): { start: number; end: number } | undefined
  // Whether a start is marked and the end not yet.
  isMarking(): boolean
  // Drops any loop and marks a new loop's start.
  markStart(position: number): void
  // Marks the end of the loop being marked, if any, and engages it. Says whether a loop is now set: a loop
  // shorter than `minLength` (or of no length) is dropped.
  markEnd(position: number): boolean
  clear(): void
  // Sets the loop to `region` and engages it, dropping any loop or start already marked.
  set(region: { start: number; end: number }): void
  // Lets the playhead move freely until it next enters the loop.
  disengage(): void
  // Call as the playhead reaches `position`: true when it has left the loop and must wrap back in. A
  // position inside the loop engages it.
  isOutside(position: number): boolean
  // Where `position` lands once wrapped into the loop.
  wrap(position: number): number
}

export function createLoopRegion(minLength = 0): LoopRegion {
  let markedStart: number | undefined
  let region: { start: number; end: number } | undefined
  let engaged = false

  return {
    get: () => region,
    isMarking: () => markedStart !== undefined,
    markStart(position) {
      region = undefined
      markedStart = position
    },
    markEnd(position) {
      if (markedStart === undefined) return false
      const start = Math.min(markedStart, position)
      const end = Math.max(markedStart, position)
      markedStart = undefined
      if (end - start <= 0 || end - start < minLength) return false
      region = { start, end }
      engaged = true
      return true
    },
    clear() {
      markedStart = undefined
      region = undefined
      engaged = false
    },
    set(value) {
      markedStart = undefined
      region = { ...value }
      engaged = true
    },
    disengage() {
      engaged = false
    },
    isOutside(position) {
      if (!region) return false
      const inside = position >= region.start && position < region.end
      if (inside) engaged = true
      return engaged && !inside
    },
    wrap(position) {
      if (!region) return position
      const span = region.end - region.start
      return region.start + ((((position - region.start) % span) + span) % span)
    },
  }
}
