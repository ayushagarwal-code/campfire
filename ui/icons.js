// Interface pictograms share a 24-unit stroke grid. Pixel icons mark collectible and file types.
const strokes = {
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0zM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  moon:'M20.9 13.6A9 9 0 0 1 10.4 3.1a9 9 0 1 0 10.5 10.5z',
  monitor:'M3 4h18v13H3zM8 21h8m-4-4v4',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18',
  arrow:'M4 12h16m-6-6 6 6-6 6',
  external:'M14 4h6v6m-1-5-9 9M10 5H5v14h14v-5',
  tray:'M12 3v11m-4-4 4 4 4-4M4 13v6h16v-6',
  heart:'M12 21 3.5 12.5a5.5 5.5 0 0 1 7.8-7.8l.7.7.7-.7a5.5 5.5 0 0 1 7.8 7.8Z',
  cup:'M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v1a5 5 0 0 0 5 5m9-6h4v1a5 5 0 0 1-5 5m-4 3v6m-5 1h10',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
  first: 'M5 4h14M12 20V8m-6 6 6-6 6 6',
  tune: 'M3 6h3m6 0h9M3 18h9m6 0h3M6 6a3 3 0 1 0 6 0 3 3 0 0 0-6 0m6 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  chevron: 'M5 9l7 7 7-7',
  queue: 'M4 6h15M4 12h10M4 18h6M19 12v7m-3-3 3 3 3-3',
  connections: 'M4 17v3m5-8v8m6-13v13m5-18v18',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  folder: 'M3 18V6a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v1H7.5a2 2 0 0 0-2 1.5L3 18a2 2 0 0 0 2 2h13a2 2 0 0 0 2-1.5l2-6A2 2 0 0 0 20 10',
  small: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M9 20H5a2 2 0 0 1-2-2V6M12 13h9v7h-9z',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M4 4l6 6m10 10-6-6',
  setting: 'M9 4.6 10 2h4l1 2.6 2 .95 2.7-.4 2 3.55-1.8 2.2v2.2l1.8 2.2-2 3.55-2.7-.4-2 .95L14 22h-4l-1-2.6-2-.95-2.7.4-2-3.55L4 13.1v-2.2L2.3 8.7l2-3.55 2.7.4z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  quiet: 'M3 9h4l5-4v14l-5-4H3zM17 10l5 5m0-5-5 5',
  loud: 'M2 9h4l5-4v14l-5-4H2zM15 9a4.5 4.5 0 0 1 0 6M18 6a8.5 8.5 0 0 1 0 12',
  check: 'M5 12l5 5L20 7',
  minus: 'M5 12h14',
  maximize: 'M5 5h14v14H5z',
  restore: 'M5 9h10v10H5zM9 8V5h10v10h-3',
  erase: 'M4 6h16M9 6V3h6v3m-9 0 1 14h10l1-14m-8 4v6m4-6v6',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  link:'M10 13a4.5 4.5 0 0 0 6.4.1l3-3a4.5 4.5 0 1 0-6.5-6.3L11 5.7m3 5.3a4.5 4.5 0 0 0-6.4-.1l-3 3a4.5 4.5 0 1 0 6.5 6.3l1.9-1.9',
  retry:'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  down:'M12 4v15m-6-6 6 6 6-6'
}
const filled = {
  pause:'M6 5q0-1 1-1h2.5q1 0 1 1v14q0 1-1 1H7q-1 0-1-1zm8 0q0-1 1-1h2.5q1 0 1 1v14q0 1-1 1H15q-1 0-1-1z',
  play:'M6 5q0-2 2-1l12 7q1.5 1 0 2L8 20q-2 1-2-1z'
}
export const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" class="icon" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.95" ' +
  (filled[name] ? 'fill="currentColor"' : 'stroke="currentColor" fill="none"') + '><path d="' + (filled[name] || strokes[name]) + '"/></svg>'

export const mallow = `<svg viewBox="0 0 26 26" class="mallow" aria-hidden="true" shape-rendering="crispEdges">
  <path fill="#5b2a28" d="M20 2h3v2h-1v2h-2v2h-2v4h-2v3h-2v2h-2v1h-2v2H8v2H6v2H3v-3h2v-2h2v-2h2v-2H6v-2H4V9h2V6h2V4h3V2h6v1h2z"/>
  <path fill="#f9a14f" d="M20 3h2v1h-2v2h-2v2h-2V6h2V5h2zM5 21h2v-2h2v-2h2v-2h2v2h-2v2H9v2H7v2H4v-1h1z"/>
  <path fill="#dc8a50" d="M5 9h2V7h2V5h2V3h6v1h2v2h2v2h1v4h-2v2h-2v2h-2v2h-5v-1H9v-1H7v-2H5z"/>
  <path fill="#ffdfaa" d="M5 9h2V7h2V5h2V3h6v1h2v2h2v5h-2v2h-2v2h-2v1h-4v-1H9v-1H7v-2H5z"/>
  <path fill="#fff9e3" d="M6 9h1V7h2V5h2V3h6v1h2v2h1v1h-4V6h-3V5h-2v2h2v1h2v1h1v2h-2v2h-2v2h-2v-2H8v-2H6z"/>
</svg>`

const types = {
  zip: [['zip','gz','7z','tar','rar','dmg','xz','bz2'], '#ffca70','#d98638','#ffedaf', '<path fill="#864728" d="M8 2h2v2H8zm2 2h2v2h-2zM8 6h2v2H8zm2 2h2v2h-2zM8 10h2v2H8zm2 2h2v2h-2zM8 14h4v1h1v4H7v-4h1z"/><path fill="#fff2ad" d="M9 16h2v2H9z"/>'],
  audio: [['mp3','flac','m4a','aac','ogg','opus','wav'], '#ceabff','#8e61ce','#ead5ff','<path fill="#553277" d="M9 10h3V9h4v8h-1v1h-3v-3h2v-4h-1v1h-2v6h-1v1H7v-3h2z"/>'],
  image: [['png','jpg','jpeg','webp','tif','bmp','svg','gif','avif'], '#8bdcca','#439c96','#bbffdd','<path fill="#286071" d="M5 17h1v-2h1v-2h1v-2h2v2h1v2h2v-1h2v2h1v1h1v2H5z"/><path fill="#fff5a4" d="M13 9h3v3h-3z"/>'],
  video: [['mp4','mkv','avi','mov','webm'], '#ffa09f','#d3657e','#ffd1c9','<path fill="#873055" d="M8 10h2v1h2v1h2v1h2v2h-2v1h-2v1h-2v1H8z"/>'],
  doc: [[], '#96caff','#588cc6','#d6edff','<path fill="#324878" d="M6 10h10v2H6zm0 4h10v1H6zm0 3h6v1H6z"/>']
}
export function fileArt(filename) {
  const ext = filename.toLowerCase().split('.').pop()
  const [,color,shade,light,mark] = Object.values(types).find(t => t[0].includes(ext)) || types.doc
  return `<svg class="fileArt" viewBox="0 0 22 24" shape-rendering="crispEdges" aria-hidden="true">
  <path fill="#100e1c" d="M2 1h12v1h2v2h2v2h2v1h1v15h-2v1H2v-1H1V2h1z"/>
  <path fill="${shade}" d="M3 2h10v1h2v2h2v2h2v1h1v13h-1v1H3v-1H2V3h1z"/>
  <path fill="${color}" d="M3 2h10v6h5v12H3z"/>
  <path fill="${light}" d="M3 2h10v1H4v17H3zm11 1h1v2h2v2h1v1h-4z"/>
  ${mark}</svg>`
}
