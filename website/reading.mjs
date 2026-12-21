import { icon } from './icons.mjs'

// Match keyboard chords only in prose, leaving links, attributes and code samples intact.
const chord = /\b(?:(?:Ctrl|Alt|Maj|Shift|Cmd)\+)+(?:virgule|comma|Enter|Entrée|Tab|F\d+|[A-Z]|[↑↓←→,])(?![\p{L}\d])/gu
function keys(text) {
  return text.replace(chord, combo => `<span class="keys">${combo.split('+').map(key => `<kbd>${key}</kbd>`).join('+')}</span>`)
}
export function shortcuts(html) {
  return html.replace(/<pre\b[\s\S]*?<\/pre>|<a\b[^>]*>[\s\S]*?<\/a>|<code\b[^>]*>[\s\S]*?<\/code>|<[^>]*>|[^<]+/g, part => {
    if (!part.startsWith('<')) return keys(part)
    if (part.startsWith('<code>')) {
      const text = part.slice(6,-7)
      if (text.match(chord)?.[0] === text) return keys(text)
    }
    return part
  }).replace(/<td>(Échap|Escape|Esc|F2|Tab|Enter|Entrée|↑ ↓ Début Fin|↑ ↓ Home End)<\/td>/g,
    (_,value) => `<td>${value.split(' ').map(key => `<kbd>${key}</kbd>`).join(' ')}</td>`)
}

export function callout(t,kind,html) {
  const [glyph,label] = {
    example:['terminal',t('Exemple','Example')],
    warning:['caution',t('Attention','Caution')],
    tip:['bulb',t('Astuce','Tip')]
  }[kind]
  return `<div class="note ${kind}" role="note"><div class="note-label">${icon(glyph)}${label}</div>${html}</div>`
}

export function neighbors(t,guides,index) {
  function card(row,back) {
    if (!row) return ''
    return `<a class="guided-link ${back?'back':'next'}" href="#${row.id}"><span>${back?t('Précédent','Previous'):t('Suivant','Next')} ${icon('arrow')}</span><b>${row.title}</b></a>`
  }
  return `<nav class="neighbors" aria-label="${t('Parcourir les guides','Browse guides')}">${card(guides[index-1],true)}${card(guides[index+1],false)}</nav>`
}
