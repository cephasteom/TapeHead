export interface Note {
  // Seconds from the start of the file, with tempo changes applied.
  start: number
  duration: number
  pitch: number
  // 0..1
  velocity: number
}

export interface ControlChange {
  // Seconds from the start of the file.
  time: number
  value: number
}

export interface MidiSong {
  // Sorted by start.
  notes: Note[]
  // Controller number (64 is the sustain pedal) -> its changes, sorted by time. All channels are
  // merged, since the output goes to a single channel.
  controllers: Map<number, ControlChange[]>
  duration: number
}

interface Tempo {
  tick: number
  microsPerQuarter: number
}

interface TickControl {
  tick: number
  controller: number
  value: number
}

interface TickNote {
  start: number
  end: number
  pitch: number
  velocity: number
}

const PERCUSSION_CHANNEL = 9
// Controllers from here up are channel mode messages (all notes off and so on), not performance data.
const FIRST_MODE_CONTROLLER = 120

// Parses a Standard MIDI File into notes in seconds. Percussion is skipped, since it has no pitch.
export function parseMidi(buffer: ArrayBuffer): MidiSong {
  const view = new DataView(buffer)
  const text = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4))
  if (buffer.byteLength < 14 || text(0) !== 'MThd') throw new Error('Not a MIDI file')
  const trackCount = view.getUint16(10)
  const division = view.getUint16(12)
  if (division & 0x8000) throw new Error('SMPTE time division is not supported')

  const tempos: Tempo[] = [{ tick: 0, microsPerQuarter: 500000 }]
  const tickNotes: TickNote[] = []
  const tickControls: TickControl[] = []
  let pos = 8 + view.getUint32(4)

  for (let t = 0; t < trackCount && pos + 8 <= buffer.byteLength; t++) {
    const length = view.getUint32(pos + 4)
    const end = Math.min(pos + 8 + length, buffer.byteLength)
    if (text(pos) === 'MTrk') readTrack(pos + 8, end)
    pos = pos + 8 + length
  }

  function readTrack(start: number, end: number) {
    let p = start
    let tick = 0
    let status = 0
    // Notes currently sounding, keyed by channel and pitch.
    const open = new Map<number, TickNote[]>()
    const varLength = () => {
      let value = 0
      while (p < end) {
        const byte = view.getUint8(p++)
        value = (value << 7) | (byte & 0x7f)
        if (!(byte & 0x80)) break
      }
      return value
    }
    const close = (key: number, at: number) => {
      const note = open.get(key)?.shift()
      if (note) {
        note.end = at
        tickNotes.push(note)
      }
    }

    while (p < end) {
      tick += varLength()
      let first = view.getUint8(p)
      if (first & 0x80) {
        status = first
        p++
        first = view.getUint8(p)
      }
      if (status === 0xff) {
        const type = first
        p++
        const size = varLength()
        if (type === 0x51 && size === 3) {
          tempos.push({
            tick,
            microsPerQuarter:
              (view.getUint8(p) << 16) | (view.getUint8(p + 1) << 8) | view.getUint8(p + 2),
          })
        }
        p += size
      } else if (status === 0xf0 || status === 0xf7) {
        p += varLength()
      } else {
        const kind = status & 0xf0
        const channel = status & 0x0f
        const dataBytes = kind === 0xc0 || kind === 0xd0 ? 1 : 2
        const pitch = view.getUint8(p)
        const velocity = dataBytes === 2 ? view.getUint8(p + 1) : 0
        p += dataBytes
        if (channel === PERCUSSION_CHANNEL) continue
        const key = (channel << 8) | pitch
        if (kind === 0x90 && velocity > 0) {
          const list = open.get(key) ?? []
          list.push({ start: tick, end: tick, pitch, velocity: velocity / 127 })
          open.set(key, list)
        } else if (kind === 0x80 || kind === 0x90) {
          close(key, tick)
        } else if (kind === 0xb0 && pitch < FIRST_MODE_CONTROLLER) {
          tickControls.push({ tick, controller: pitch, value: velocity })
        }
      }
    }
    // Notes left hanging end with the track.
    for (const key of open.keys()) while (open.get(key)!.length) close(key, tick)
  }

  // Tempo changes become a tick -> seconds table with one segment per tempo.
  tempos.sort((a, b) => a.tick - b.tick)
  const segments = tempos.map((tempo, i) => {
    let seconds = 0
    for (let j = 1; j <= i; j++) {
      seconds += ((tempos[j].tick - tempos[j - 1].tick) * tempos[j - 1].microsPerQuarter) / division / 1e6
    }
    return { ...tempo, seconds }
  })
  const toSeconds = (tick: number) => {
    let segment = segments[0]
    for (const candidate of segments) if (candidate.tick <= tick) segment = candidate
    return segment.seconds + ((tick - segment.tick) * segment.microsPerQuarter) / division / 1e6
  }

  const notes = tickNotes
    .map((n) => {
      const start = toSeconds(n.start)
      return { start, duration: toSeconds(n.end) - start, pitch: n.pitch, velocity: n.velocity }
    })
    .sort((a, b) => a.start - b.start)
  tickControls.sort((a, b) => a.tick - b.tick)
  const controllers = new Map<number, ControlChange[]>()
  for (const change of tickControls) {
    const list = controllers.get(change.controller) ?? []
    list.push({ time: toSeconds(change.tick), value: change.value })
    controllers.set(change.controller, list)
  }
  const duration = notes.reduce((max, n) => Math.max(max, n.start + n.duration), 0)
  return { notes, controllers, duration }
}
