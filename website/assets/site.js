'use strict'
const $ = selector => document.querySelector(selector)
const all = selector => Array.from(document.querySelectorAll(selector))
const root = document.documentElement
const fr = root.lang === 'fr'
const normalize = str => str.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[’']/g,' ')
const t = (a,b) => fr ? a : b
const toggle = $('.theme')
function setTheme(dark) {
  root.classList.toggle('dark',dark)
  toggle.setAttribute('aria-pressed',String(dark))
}
// The head has already restored the theme before loading the stylesheet.
toggle.setAttribute('aria-pressed',String(root.classList.contains('dark')))
window.addEventListener('pageshow', event => {
  if (!event.persisted) return
  try { setTheme(localStorage.getItem('sepia-docs-theme') === 'dark') } catch {}
})
toggle.onclick = () => {
  setTheme(!root.classList.contains('dark'))
  try { localStorage.setItem('sepia-docs-theme',root.classList.contains('dark') ? 'dark' : 'light') } catch {}
}

const burger = $('.hamburger')
const menu = $('#nav')
const lang = $('.lang')
const alternate = $('.alternate')
const other = alternate.getAttribute('href')
function closeMenus() {
  lang.open = false
  menu.classList.remove('open')
  burger.setAttribute('aria-expanded','false')
}
burger.onclick = () => {
  lang.open = false
  burger.setAttribute('aria-expanded',String(menu.classList.toggle('open')))
}
document.addEventListener('click', event => {
  if (!lang.contains(event.target) && !burger.contains(event.target)) closeMenus()
})
// A local hint only. Mobile and ambiguous agents always get a manual choice.
function systemHint() {
  const platform = navigator.userAgentData?.platform || navigator.platform
  const ua = navigator.userAgent
  if (navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|CrOS/i.test(ua) ||
      (/Mac/.test(platform) && navigator.maxTouchPoints > 1)) return null
  if (/^Linux/i.test(platform)) return 'Linux'
  if (/^Mac/i.test(platform)) return 'macOS'
  if (/^Win/i.test(platform)) return 'Windows'
  return null
}
const picker = $('.platform-picker')
const detected = systemHint()
const linuxX64 = detected === 'Linux' && !/arm|aarch/i.test(navigator.platform) &&
  /x86_64|amd64/i.test(navigator.platform + ' ' + navigator.userAgent)
const suggested = $('[data-suggest]')
const platforms = all('[data-platform]')
let choice = detected
function selectSystem(system) {
  choice = system
  for (const button of platforms) button.setAttribute('aria-pressed',String(button.dataset.platform === system))
  for (const pane of all('[data-system]')) pane.hidden = pane.dataset.system !== system
  $('.choose-os').hidden = Boolean(system)
  $('.architecture-note').hidden = detected !== 'Linux' || linuxX64
}
function modifiedClick(event) {
  return event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0
}
function openPicker(event) {
  if (modifiedClick(event)) return
  event.preventDefault()
  closeMenus()
  selectSystem(choice)
  picker.showModal()
  const active = platforms.find(b => b.dataset.platform === choice) || platforms[0]
  active.focus()
}
if (suggested) {
  const label = $('#os-status')
  if (linuxX64) {
    suggested.href = picker.querySelector('.package').href
    label.textContent = 'Linux · .deb · x86-64'
  } else {
    if (detected && detected !== 'Linux') {
      label.textContent = detected + t(' · indisponible', ' · not yet available')
      suggested.querySelector('span').textContent = t('Voir les versions', 'View releases')
    }
    suggested.dataset.picker = ''
  }
}
for (const link of all('[data-picker]')) {
  link.setAttribute('aria-haspopup','dialog')
  link.onclick = openPicker
}
for (const button of platforms) button.onclick = () => selectSystem(button.dataset.platform)
picker.onclick = event => {
  const bounds = picker.getBoundingClientRect()
  const outside = event.clientX < bounds.left || event.clientX > bounds.right ||
    event.clientY < bounds.top || event.clientY > bounds.bottom
  if (event.target.closest('.more') || (event.target === picker && outside)) picker.close()
}
window.addEventListener('pageshow', event => { if (event.persisted && picker.open) picker.close() })
const contents = $('.contents')
const media = matchMedia('(max-width:920px)')
if (contents) {
  const update = () => { contents.open = !media.matches }
  update()
  media.addEventListener('change',update)
  contents.addEventListener('click',event => {
    if (media.matches && event.target.closest('a')) contents.open = false
  })
  document.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || !media.matches || !contents.open || $('dialog[open]')) return
    contents.open = false
    contents.querySelector('summary').focus({preventScroll:true})
  })
}
const headings = all('[data-alt]')
let current
function trackHeading() {
  const active = headings.findLast(el => el.getBoundingClientRect().top <= 150)
  if (active === current) return
  current = active
  alternate.href = other + (active ? '#' + active.dataset.alt : '')
  if (!contents) return
  const item = active && (contents.querySelector(`[href="#${active.id}"]`) ||
    contents.querySelector(`[href="#${active.closest('section')?.querySelector('h2')?.id}"]`))
  const previous = contents.querySelector('.active')
  previous?.classList.remove('active')
  previous?.removeAttribute('aria-current')
  const here = $('.here')
  if (here) here.textContent = item?.dataset.short || item?.textContent.trim() || ''
  if (item) {
    item.classList.add('active')
    item.setAttribute('aria-current','location')
    const aside = $('aside')
    if (!media.matches && (item.offsetTop < aside.scrollTop || item.offsetTop + item.offsetHeight > aside.scrollTop + aside.clientHeight)) {
      aside.scrollTop = item.offsetTop - aside.clientHeight / 3
    }
  }
}
if (headings.length) {
  addEventListener('scroll',trackHeading,{passive:true})
  // Keep deep links aligned when the final font metrics reflow a long chapter.
  addEventListener('load',async () => {
    await document.fonts.ready
    if (location.hash) document.querySelector(':target')?.scrollIntoView()
    trackHeading()
  })
  trackHeading()
}

let timer
function notify(message) {
  const feedback = $('.feedback')
  feedback.textContent = message
  clearTimeout(timer)
  timer = setTimeout(() => { feedback.textContent = '' },2400)
}
for (const link of all('.permalink')) {
  link.title = t('Copier le lien','Copy link')
  link.setAttribute('aria-label',link.title + ' · ' + link.parentElement.textContent.trim())
  link.onclick = async event => {
    if (modifiedClick(event) || !navigator.clipboard) return
    event.preventDefault()
    try {
      const url = new URL(link.href)
      url.search = ''
      await navigator.clipboard.writeText(url.href)
      link.classList.add('copied')
      notify(t('Lien copié !','Link copied!'))
      setTimeout(() => link.classList.remove('copied'),1600)
    } catch {
      location.hash = link.hash
      notify(t('Le lien est dans la barre d’adresse.','The link is in the address bar.'))
    }
  }
}
for (const button of all('.copy-btn')) {
  button.onclick = async () => {
    const code = button.parentElement.querySelector('code')
    try {
      await navigator.clipboard.writeText(code.textContent.trimEnd())
      button.classList.add('copied')
      notify(t('Copié !','Copied!'))
      setTimeout(() => button.classList.remove('copied'),1600)
    } catch {
      const selection = getSelection()
      selection.selectAllChildren(code)
      notify(t('Texte sélectionné. Copie-le avec ton clavier.', 'Text selected. Copy it using your keyboard.'))
    }
  }
}
const filter = $('.filter input')
if (filter) {
  const commands = all('.command')
  filter.oninput = () => {
    for (const command of commands) command.hidden = !normalize(command.textContent).includes(normalize(filter.value.trim()))
    $('.empty').hidden = commands.some(el => !el.hidden)
  }
  addEventListener('hashchange', () => { filter.value = ''; filter.oninput(); document.querySelector('.command:target')?.scrollIntoView() })
}

const dialog = $('.query').closest('dialog')
const hits = $('.hits')
const query = $('.query input')
let index
let selected = 0
function element(tag,text) {
  const item = document.createElement(tag)
  item.textContent = text
  return item
}
function showResults() {
  if (!index) return
  const needle = normalize(query.value.trim())
  const words = needle.split(/\s+/)
  let found
  if (!needle) found = index.filter(row => row.group === 'Guides')
  else {
    found = index.filter(row => words.every(w => row.lookup.includes(w))).map(row => {
      const score = row.name === needle ? 0 : row.name.startsWith(needle) ? 1 :
        row.name.includes(needle) ? 2 : row.lookup.includes(needle) ? 3 : 4
      return { ...row, score }
    }).sort((a,b) => a.score-b.score)
  }
  hits.replaceChildren()
  for (const row of found.slice(0,30)) {
    const a = document.createElement('a')
    a.href = row.url
    a.append(element('small',row.group), element('strong',row.title))
    if (row.body) {
      const at = Math.max(0,normalize(row.body).indexOf(words[0])-48)
      a.append(element('span',(at ? '…' : '')+row.body.slice(at,at+145)+(at+145 < row.body.length?'…':'')))
    }
    a.onclick = () => dialog.close()
    hits.append(a)
  }
  if (!found.length) hits.append(element('p',t('Aucun résultat. Essaie un autre terme.','No results. Try another term.')))
  selected = 0
  hits.firstElementChild?.classList.add('selected')
  hits.scrollTop = 0
}
async function search() {
  closeMenus()
  if (!dialog.open) dialog.showModal()
  query.focus()
  query.select()
  if (!index) {
    hits.replaceChildren(element('p',t('Chargement…','Loading…')))
    try {
      const response = await fetch(`search.${root.lang}.json`)
      if (!response.ok) throw Error()
      const rows = await response.json()
      index = rows.map(([group,title,url,body]) => ({group,title,url,body,name:normalize(title),lookup:normalize(title+' '+body)}))
    } catch {
      hits.replaceChildren(element('p',t('Recherche indisponible. Ferme et réessaie.', 'Search unavailable. Close and try again.')))
      return
    }
  }
  showResults()
}
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('kbd').textContent = '⌘ K'
$('.finder').onclick = search
$('.dismiss').onclick = () => dialog.close()
dialog.onclick = event => { if (event.target === dialog) dialog.close() }
query.oninput = showResults
query.onkeydown = event => {
  const links = all('.hits a')
  if (!links.length) return
  if (event.key === 'Enter') return links[selected].click()
  if (!['ArrowDown','ArrowUp'].includes(event.key)) return
  event.preventDefault()
  links[selected].classList.remove('selected')
  selected = (selected + links.length + (event.key === 'ArrowUp' ? -1 : 1)) % links.length
  links[selected].classList.add('selected')
  links[selected].scrollIntoView({block:'nearest'})
}
addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMenus()
  if (picker.open || viewer?.open) return
  if ((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) ||
      (event.key === '/' && !event.target.matches('input,textarea'))) {
    event.preventDefault()
    search()
  }
})

const viewer = $('.viewer')
if (viewer?.showModal) {
  const frame = $('.viewer-frame')
  const zoom = $('[data-zoom]')
  const areas = all('[data-area]')
  // Centers of the three highlighted areas in the bilingual 1536 × 1050 screenshots.
  const centers = [[.1,.34],[.89,.25],[.49,.67]]
  function magnify(on, [x,y] = [.5,.5], area = null) {
    viewer.classList.toggle('magnified',on)
    zoom.setAttribute('aria-pressed',String(on))
    zoom.title = on ? t('Vue d’ensemble','Fit image') : t('Agrandir la capture','Expand the screenshot')
    for (const button of areas) button.setAttribute('aria-pressed',String(button === area))
    const left = frame.scrollWidth * x - frame.clientWidth / 2
    // Keep the start of the diff visible even on narrow screens.
    frame.scrollTo(area?.dataset.area === '2' ? Math.min(left,frame.scrollWidth * .225) : left,
      frame.scrollHeight * y - frame.clientHeight / 2)
  }
  for (const link of all('.shot, .tour figcaption a')) {
    link.setAttribute('aria-haspopup','dialog')
    link.onclick = event => {
      if (modifiedClick(event)) return
      event.preventDefault()
      closeMenus()
      link.focus({preventScroll:true})
      viewer.showModal()
      const area = $('.shot').dataset.focus
      if (areas[area]) magnify(true,centers[area],areas[area])
      else magnify(false)
    }
  }
  $('.viewer-close').onclick = () => viewer.close()
  viewer.onclick = event => { if (event.target === viewer) viewer.close() }
  zoom.onclick = () => magnify(!viewer.classList.contains('magnified'))
  for (const button of areas) {
    button.onclick = () => {
      if (button.getAttribute('aria-pressed') === 'true') magnify(false)
      else magnify(true,centers[button.dataset.area],button)
    }
  }
  // Touch uses native scrolling. Mouse users can drag without losing the point they zoomed to.
  let drag, moved
  frame.onpointerdown = event => {
    moved = false
    if (event.pointerType !== 'mouse' || event.button !== 0 || !viewer.classList.contains('magnified')) return
    drag = {x:event.clientX, y:event.clientY, left:frame.scrollLeft, top:frame.scrollTop}
    frame.setPointerCapture(event.pointerId)
  }
  frame.onpointermove = event => {
    if (!drag) return
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    if (Math.abs(dx) + Math.abs(dy) > 4) moved = true
    if (moved) frame.scrollTo(drag.left - dx, drag.top - dy)
  }
  frame.onlostpointercapture = () => { drag = null }
  frame.onclick = event => {
    if (moved) return
    const rect = frame.getBoundingClientRect()
    magnify(!viewer.classList.contains('magnified'),[(event.clientX - rect.left) / rect.width,(event.clientY - rect.top) / rect.height])
  }
  viewer.onkeydown = event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === '+' || event.key === '-') magnify(event.key === '+')
    if (event.target === frame && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      zoom.click()
    }
  }
  window.addEventListener('pageshow', event => { if (event.persisted && viewer.open) viewer.close() })
}

const stops = all('.stops button')
for (const stop of stops) {
  stop.onclick = () => {
    const shot = $('.shot')
    const selected = stop.getAttribute('aria-pressed') !== 'true'
    for (const button of stops) button.setAttribute('aria-pressed',String(selected && button === stop))
    if (selected) {
      shot.dataset.focus = stop.dataset.spot
      if (shot.getBoundingClientRect().top < 70) shot.scrollIntoView({block:'center'})
    } else delete shot.dataset.focus
  }
}
