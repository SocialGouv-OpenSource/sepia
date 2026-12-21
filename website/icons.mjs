const icons = {
  message: '<path d="M7 3h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H9l-6 4V7a4 4 0 0 1 4-4Z"/><path d="M8 9h8m-8 4h5"/>',
  terminal: '<rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="m6.5 9 3 3-3 3m6 0h4"/>',
  pages: '<rect x="7" y="3" width="13" height="15" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10M10 8h7m-7 4h5"/>',
  bulb: '<path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9H9Zm0 3h6m-4 2h2m-3-13 2 2 2-2m-2 2v5"/>',
  caution: '<path d="M10 4 2 18q-1 2 2 2h16q3 0 2-2L14 4q-2-3-4 0Zm2 5v4m0 3v.1"/>',
  split: '<path d="m7 8-4 4 4 4m10-8 4 4-4 4M12 3v18"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  link: '<path d="m9 15 6-6m-2.5 8.5-2 2a4.25 4.25 0 0 1-6-6l3.25-3.25a4.25 4.25 0 0 1 4.5-1m-.5 5.5a4.25 4.25 0 0 0 4.5-1l3.25-3.25a4.25 4.25 0 0 0-6-6l-2 2"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5M7.5 10.5h6m-3-3v6"/>',
  fit: '<path d="M9 4v5H4m11-5v5h5m-5 11v-5h5M9 20v-5H4"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  up: '<path d="M12 21V3m-7 7 7-7 7 7"/>',
  diagonal: '<path d="M5 19 19 5M6 5h13v13"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="m5 5 14 14m0-14L5 19"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.3" ry="9.5"/><path d="M3 12h18"/>',
  moon: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5M20 20l-1.5-1.5m0-13L20 4M4 20l1.5-1.5"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4q0-2-2-2H5Q3 2 3 4v9q0 2 2 2"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  screen: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M7 21h10"/>',
  book: '<path d="M2 4q6-2 10 1 4-3 10-1v16q-6-2-10 1-4-3-10-1zm10 1v16"/>',
  github: '<path stroke="none" fill="currentColor" d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.8-.25.8-.56v-2.16c-3.25.71-3.94-1.38-3.94-1.38-.53-1.35-1.29-1.7-1.29-1.7-1.06-.72.08-.71.08-.71 1.17.09 1.79 1.21 1.79 1.21 1.04 1.8 2.73 1.28 3.4.98.1-.76.4-1.28.74-1.57-2.59-.3-5.31-1.29-5.31-5.75 0-1.27.45-2.31 1.2-3.13-.12-.3-.52-1.48.12-3.09 0 0 .99-.32 3.2 1.19a11.1 11.1 0 0 1 5.85 0c2.22-1.51 3.2-1.19 3.2-1.19.64 1.61.24 2.79.12 3.09a4.5 4.5 0 0 1 1.21 3.13c0 4.47-2.73 5.45-5.33 5.74.42.37.8 1.08.8 2.18v3.16c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z"/>',
  // Echo the ink drop on the mascot’s laptop. The small cutout reveals the page behind it.
  ink: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M12 .5C10 5.2 3.4 10.1 3.4 15a8.6 8.6 0 1 0 17.2 0C20.6 10.1 14 5.2 12 .5ZM8.1 12.4c-2.7 3.1-1.1 7 2.5 7.7-1.6-2-2.5-4.1-2.5-7.7Z"/>'
}
export const icon = key => `<svg class="icon ${key}" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`

// Small spot illustrations for guides and examples.
const art = [
  '<path fill="currentColor" d="m9 20 23-10 23 10v27L32 58 9 47Z"/><path fill="white" d="m9 20 23-10 23 10-23 11Z"/><path d="M32 31v27M20 15l24 11v9l4-4 3 1v-9L28 12" fill="#222"/><path d="m16 35 4 5-4 2m7 1 4 2M8 9l4 4m3-10 2 5M3 16h4"/>',
  '<rect x="6" y="12" width="52" height="41" rx="6" fill="#242220"/><rect x="9" y="9" width="52" height="41" rx="6" fill="white"/><path fill="currentColor" d="M9 22h52v22q0 6-6 6H15q-6 0-6-6Z"/><path d="m20 30 6 6-6 6m12-1h9M16 16h1m5 0h1m5 0h1" stroke-width="3"/>',
  '<path d="M31 25v10m-15 9v-9h32v9"/><g fill="currentColor"><rect x="19" y="5" width="24" height="20" rx="9"/><rect x="3" y="40" width="24" height="19" rx="9"/><rect x="37" y="40" width="24" height="19" rx="9"/></g><path d="M27 13v4m8-4v4M12 47v4m7-4v4m26-4v4m7-4v4" stroke-width="3.5"/><path d="m50 17 6-2m-5-3 3-4M7 16h5m-2-8 4 4"/>',
  '<path fill="white" d="M25 42h14l4 12H21Z"/><rect x="4" y="8" width="56" height="38" rx="4" fill="currentColor"/><path fill="white" d="M4 38h56v4q0 4-4 4H8q-4 0-4-4Z"/><path d="M16 55h32M31 42h2M13 21l8-6m-7 12 13-10"/><path fill="#252220" d="m40 23 14 8-6 2 4 7-4 2-4-7-4 4Z"/>',
  '<rect x="6" y="10" width="52" height="44" rx="6" fill="white"/><path fill="currentColor" d="M6 22h52v26q0 6-6 6H12q-6 0-6-6Z"/><path d="M14 16h1m5 0h1m5 0h1M17 29v17M24 30h25M24 37h15m-15 7h8" stroke-width="3"/><path fill="#252220" d="M42 35l18 11-8 1 4 9-5 2-4-9-5 6Z"/>',
  '<rect x="14" y="12" width="44" height="31" rx="8" fill="#222"/><path fill="currentColor" d="M13 8h32q8 0 8 8v17q0 8-8 8H26L12 53V41q-7 0-7-8V16q0-8 8-8Z"/><path d="M15 20h27m-27 9h18M42 52l5 4m5-9 7 2" stroke-width="3"/>'
]
export const illustration = i => `<svg class="art a${i}" aria-hidden="true" width="60" height="60" viewBox="0 0 64 64" stroke="#23211f" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" fill="none">${art[i]}</svg>`
