import { icon } from './icons.mjs'

export function appearance(t) {
  const title = t('Choisir le thème','Choose theme')
  const modes = [['light','sun',t('Clair','Light')],['dark','moon',t('Sombre','Dark')],['auto','screen',t('Automatique','Automatic')]]
  return `<details class="appearance">
        <summary class="theme" title="${title}" aria-label="${title}">${icon('sun')}${icon('moon')}${icon('screen')}</summary>
        <div role="group" aria-label="${title}">
          ${modes.map(([mode,glyph,label]) => `<button type="button" data-mode="${mode}">${icon(glyph)}${label}${icon('check')}</button>`).join('')}
        </div>
      </details>`
}

export function palette(t,pages) {
  const search = t('Rechercher','Search')
  const scopes = {all:t('Tout','All'),guides:pages.guides,examples:pages.examples,reference:pages.reference,commands:'Terminal'}
  return `<dialog class="search-dialog" aria-label="${search}">
    <div class="query">${icon('search')}<input type="search" role="combobox" aria-controls="results" aria-expanded="true" aria-autocomplete="list" autocomplete="off" placeholder="${t('Rechercher dans la documentation…','Search the documentation…')}" aria-label="${search}" autofocus>
    <button aria-label="${t('Fermer','Close')}" class="dismiss">${icon('close')}</button></div>
    <div class="scopes" role="group" aria-label="${t('Filtrer les résultats','Filter results')}">
      ${Object.entries(scopes).map(([key,title]) =>
        `<button data-scope="${key}" aria-pressed="${key==='all'}">${title}</button>`).join('')}
    </div>
    <div class="hits" role="listbox" id="results" aria-label="${t('Résultats','Results')}"></div>
    <div class="palette-help"><span><kbd>↑</kbd><kbd>↓</kbd> ${t('Parcourir','Navigate')}</span><span><kbd>↵</kbd> ${t('Ouvrir','Open')}</span><span><kbd>${t('Échap','Esc')}</kbd> ${t('Fermer','Close')}</span></div>
    <template class="empty-search"><div class="no-results"><img src="assets/sepia-empty.webp" alt=""><b>${t('Aucun résultat','No results')}</b><p>${t('Essaie un autre mot ou élargis la recherche.','Try another word or broaden your search.')}</p></div></template>
    ${['book','message','terminal','pages','arrow'].map(name=>`<template data-glyph="${name}">${icon(name)}</template>`).join('')}
  </dialog>`
}
