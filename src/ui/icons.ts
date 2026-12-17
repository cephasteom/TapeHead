// Transport icons as inline SVG, drawn in the button's text colour. Shapes rather than characters,
// since fonts draw ⏮ ⏪ ⏩ inconsistently and some render them as emoji.
const PATHS = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z',
  rewind: 'M12 6v12L3 12zM21 6v12l-9-6z',
  'fast-forward': 'M3 6v12l9-6zM12 6v12l9-6z',
  'to-start': 'M5 5h3v14H5zM20 5v14L9 12z',
  save: 'M4 4h12.5L20 7.5V20H4zM7.5 5.5v4h7.5v-4zM12 12.5a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5z',
  sound: 'M5.3 9h4l5-4v14l-5-4h-4zM17.3 8.5a5 5 0 0 1 0 7l-1-1a3.6 3.6 0 0 0 0-5z',
  muted: 'M3 9h4l5-4v14l-5-4H3zM14.5 9.9l1.4-1.4 5.6 5.6-1.4 1.4zM20.1 8.5l1.4 1.4-5.6 5.6-1.4-1.4z',
} as const

export type IconName = keyof typeof PATHS

export function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATHS[name]}" /></svg>`
}

// Lights a fast forward or rewind button by how fast it winds its way: `level` 1 or 2, or 0 (or less) for off.
export function showWindButton(button: HTMLElement, level: number) {
  button.setAttribute('aria-pressed', String(level > 0))
  button.dataset.level = String(Math.max(0, level))
}

// Shows Play or Pause on a play button, with a label to match for screen readers and the tooltip.
export function showPlayIcon(button: HTMLElement, playing: boolean) {
  const label = playing ? 'Pause' : 'Play'
  button.innerHTML = icon(playing ? 'pause' : 'play')
  button.setAttribute('aria-label', label)
  button.dataset.tip = label
}

// Shows a mute button as pressed (speaker crossed out) or not, with a label to match.
export function showMuteButton(button: HTMLElement, muted: boolean) {
  button.innerHTML = icon(muted ? 'muted' : 'sound')
  button.setAttribute('aria-pressed', String(muted))
  button.dataset.tip = muted ? 'Unmute' : 'Mute'
}

const BAND_NAMES = { lo: 'lows', mid: 'mids', hi: 'highs' } as const

// Shows a band button as on (letting its band through) or off (cutting it); `where` ends the tooltip, as
// in ' on every reel'.
export function showBandButton(button: HTMLElement, band: keyof typeof BAND_NAMES, on: boolean, where = '') {
  button.setAttribute('aria-pressed', String(on))
  button.dataset.tip = `${on ? 'Cut' : 'Bring back'} the ${BAND_NAMES[band]}${where}`
}
