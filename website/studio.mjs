import { icon } from './icons.mjs'

const presets = {
  project: [['Suivi de projet','Project tracking'],['Suis les tâches et le contexte dans un tableau de bord.','Track tasks and context in a dashboard.']],
  writing: [['Rédaction','Writing'],['Garde ton objectif de mots et tes notes à portée de main.','Keep your notes and word count goal close at hand.']],
  reading: [['Lecture','Reading'],['Replie les panneaux pour donner plus de place au texte.','Collapse both sidebars and give the text more room.']],
  speech: [['Prise de parole','Public speaking'],['Répète ton intervention en suivant le temps de parole.','Rehearse your talk and keep an eye on speaking time.']]
}
const file = (id,lang,dark) => `studio-${id}${dark ? '' : '-light'}-${lang}.webp`
export const studioImages = ['default',...Object.keys(presets)].flatMap(id =>
  ['fr','en'].flatMap(lang => [file(id,lang,false),file(id,lang,true)]))

export function studio(lang,link) {
  const t = (fr,en) => lang === 'fr' ? fr : en
  function picture(id,alt) {
    return `<img loading="lazy" draggable="false" width="1536" height="1050" src="assets/${file(id,lang,false)}" data-light="assets/${file(id,lang,false)}" data-night="assets/${file(id,lang,true)}" alt="${alt}">`
  }
  const presetsUI = Object.entries(presets).map(([id,[label,description]]) =>
    `<button type="button" class="preset" data-preset="${id}" aria-pressed="${id==='project'}">
        ${picture(id,'')}<span><b>${t(...label)}</b><span>${t(...description)}</span></span>
      </button>`).join('')
  const original = t('Interface d’origine','Original layout')
  const label = t('Comparer les deux interfaces','Compare both layouts')
  const selected = t(...presets.project[0])
  return `<section class="studio" id="studio" aria-labelledby="studio-title">
    <div class="section-title"><h2 id="studio-title">${icon('spark')}${t('Le Studio, à ta façon','Your Studio, your way')}</h2>
      <a href="${link}">${t('Composer mon interface','Design my workspace')} ${icon('arrow')}</a>
    </div>
    <p class="studio-lead">${t('Même session, quatre dispositions. Choisis une vue et fais glisser le curseur pour voir ce qui change.','One session, four layouts. Choose a view and drag the slider to see what changes.')}</p>
    <div class="studio-tour">
      <div class="compare-slot">
        <div class="compare-wrap">
          <div class="compare" style="--split:38%">
            <div class="compare-scroll">
              <div class="before">${picture('default',original)}</div>
              <div class="after">${picture('project',selected)}</div>
            </div>
            <div class="handle" aria-hidden="true">${icon('split')}</div>
            <input class="divider" type="range" min="0" max="100" value="38" aria-label="${label}">
          </div>
          <div class="compare-info">
            <span class="before-label">${t('Avant','Before')}</span>
            <span class="after-label" aria-live="polite">${t('Après','After')} · <b>${selected}</b></span>
            <button type="button" class="compare-open" aria-haspopup="dialog">${icon('expand')}${t('Agrandir','Enlarge')}</button>
          </div>
        </div>
      </div>
      <div class="presets" role="group" aria-label="${t('Galerie du Studio','Studio gallery')}">${presetsUI}</div>
    </div>
    <p class="studio-how">${icon('bulb')}<span>${t('Dans Sepia, ouvre <b>Composer l’interface → Galerie</b> pour essayer ces dispositions ou décris celle que tu imagines à ton agent.','In Sepia, open <b>Compose the interface → Gallery</b> to try these layouts or describe your own to an agent.')}</span></p>
    <dialog class="studio-modal" aria-label="${label}"><div class="studio-bar"><b>${label}</b>
      <button type="button" class="studio-zoom" aria-pressed="false" aria-label="Zoom" title="Zoom">${icon('zoom')}${icon('fit')}</button>
      <form method="dialog"><button type="submit" aria-label="${t('Fermer','Close')}">${icon('close')}</button></form>
    </div></dialog>
  </section>`
}
