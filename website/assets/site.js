'use strict'
const $ = selector => document.querySelector(selector)
const all = selector => Array.from(document.querySelectorAll(selector))
const root = document.documentElement
const fr = root.lang === 'fr'
const normalize = str => str.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[’']/g,' ')
const t = (a,b) => fr ? a : b
const appearance = $('.appearance')
const systemScheme = matchMedia('(prefers-color-scheme: dark)')
function applyTheme(preference) {
  const mode = ['light','dark'].includes(preference) ? preference : 'auto'
  root.dataset.modeChoice = mode
  root.classList.toggle('dark',mode === 'dark' || (mode === 'auto' && systemScheme.matches))
  for (const option of all('[data-mode]')) option.setAttribute('aria-pressed',String(option.dataset.mode === mode))
}
applyTheme(root.dataset.modeChoice)
systemScheme.addEventListener('change',() => applyTheme(root.dataset.modeChoice))
window.addEventListener('storage',event => {
  if (event.key === 'sepia-docs-theme') applyTheme(event.newValue)
})
window.addEventListener('pageshow', event => {
  if (!event.persisted) return
  try { applyTheme(localStorage.getItem('sepia-docs-theme')) } catch {}
})
for (const option of all('[data-mode]')) {
  option.onclick = () => {
    applyTheme(option.dataset.mode)
    try { localStorage.setItem('sepia-docs-theme',option.dataset.mode) } catch {}
    appearance.open = false
    $('.theme').focus({preventScroll:true})
  }
}

const burger = $('.hamburger')
const menu = $('#nav')
const lang = $('.lang')
const alternate = $('.alternate')
const other = alternate.getAttribute('href')
function closeMenus() {
  if (appearance) appearance.open = false
  lang.open = false
  menu.classList.remove('open')
  burger.setAttribute('aria-expanded','false')
}
burger.onclick = () => {
  if (appearance) appearance.open = false
  lang.open = false
  burger.setAttribute('aria-expanded',String(menu.classList.toggle('open')))
}
document.addEventListener('click', event => {
  if (appearance?.contains(event.target)) {
    lang.open = false
    menu.classList.remove('open')
    burger.setAttribute('aria-expanded','false')
    return
  }
  if (appearance) appearance.open = false
  if (!lang.contains(event.target) && !burger.contains(event.target)) closeMenus()
})
const progress = $('.reading-progress')
if (progress) {
  function updateProgress() {
    const length = root.scrollHeight - root.clientHeight
    progress.style.transform = `scaleX(${length > 0 ? Math.max(0,Math.min(1,scrollY / length)) : 0})`
  }
  addEventListener('scroll',updateProgress,{passive:true})
  addEventListener('resize',updateProgress)
  new ResizeObserver(updateProgress).observe(document.body)
  updateProgress()
}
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
    if (event.key !== 'Escape' || !media.matches || !contents.open || $('dialog[open], .appearance[open], .lang[open], #nav.open')) return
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
let scope = 'all'
for (const tab of all('[data-scope]')) {
  tab.onclick = () => {
    scope = tab.dataset.scope
    for (const button of all('[data-scope]')) button.setAttribute('aria-pressed',String(tab === button))
    showResults()
    query.focus()
  }
}
let index
let selected = 0
function element(tag,text) {
  const item = document.createElement(tag)
  item.textContent = text
  return item
}
function glyph(name) {
  return $(`[data-glyph="${name}"]`).content.cloneNode(true)
}
function matchText(tag,text,needle) {
  const node = document.createElement(tag)
  const at = needle ? normalize(text).indexOf(needle) : -1
  if (at < 0) node.textContent = text
  else node.append(text.slice(0,at),element('mark',text.slice(at,at+needle.length)),text.slice(at+needle.length))
  return node
}
function selectResult(position) {
  const links = all('.hits a')
  selected = position
  for (const [i,link] of links.entries()) {
    link.classList.toggle('selected',i === position)
    link.setAttribute('aria-selected',String(i === position))
  }
  if (links[position]) query.setAttribute('aria-activedescendant',links[position].id)
  else query.removeAttribute('aria-activedescendant')
}
function showResults() {
  if (!index) return
  const needle = normalize(query.value.trim())
  const words = needle.split(/\s+/)
  const rows = scope === 'all' ? index : index.filter(row => row.scope === scope)
  let found
  if (!needle) found = rows.filter(row => row.section)
  else {
    found = rows.filter(row => words.every(w => row.lookup.includes(w)) &&
      (!row.excerpt || words.some(w => row.excerpt.includes(w)))).map(row => {
      const score = row.name === needle ? 0 : row.name.startsWith(needle) ? 1 :
        row.name.includes(needle) ? 2 : row.lookup.includes(needle) ? 3 : 4
      return { ...row, score:score + (row.excerpt ? 4 : 0) }
    }).sort((a,b) => a.score-b.score)
  }
  hits.replaceChildren()
  for (const [i,row] of found.slice(0,30).entries()) {
    const a = document.createElement('a')
    a.href = row.url
    a.id = 'hit-' + i
    a.setAttribute('role','option')
    a.tabIndex = -1
    const text = document.createElement('div')
    text.append(element('small',row.group),matchText('strong',row.title,words[0]))
    if (row.body && needle) {
      const at = Math.max(0,normalize(row.body).indexOf(words[0])-48)
      text.append(matchText('span',(at ? '…' : '')+row.body.slice(at,at+120)+(at+120 < row.body.length?'…':''),words[0]))
    }
    a.append(glyph({guides:'book',examples:'message',commands:'terminal',reference:'pages'}[row.scope]),text,glyph('arrow'))
    a.onpointermove = event => { if (event.pointerType === 'mouse' && selected !== i) selectResult(i) }
    a.onclick = () => dialog.close()
    hits.append(a)
  }
  if (!found.length) hits.append($('.empty-search').content.cloneNode(true))
  selectResult(0)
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
      index = rows.map(([group,title,url,body]) => {
        const scope = url.split('.')[0]
        const section = scope === 'commands' || scope === 'examples' || (scope === 'guides' ? !/-\d+$/.test(url) : !body)
        const excerpt = scope === 'reference' && body ? normalize(body) : ''
        return {group,title,url,body,scope,section,excerpt,name:normalize(title),lookup:normalize(title+' '+body)}
      })
    } catch {
      hits.replaceChildren(element('p',t('Recherche indisponible. Ferme et réessaie.', 'Search unavailable. Close and try again.')))
      return
    }
  }
  showResults()
}
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('.finder kbd').textContent = '⌘'
$('.finder').onclick = search
$('.dismiss').onclick = () => dialog.close()
dialog.onclick = event => { if (event.target === dialog) dialog.close() }
query.oninput = showResults
query.onkeydown = event => {
  const links = all('.hits a')
  if (!links.length || event.isComposing) return
  if (event.key === 'Enter') return links[selected].click()
  if (!['ArrowDown','ArrowUp'].includes(event.key)) return
  event.preventDefault()
  selectResult((selected + links.length + (event.key === 'ArrowUp' ? -1 : 1)) % links.length)
  links[selected].scrollIntoView({block:'nearest'})
}
addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (appearance?.open) $('.theme').focus()
    closeMenus()
  }
  if ($('dialog[open]:not(.search-dialog)')) return
  if ((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) ||
      (event.key === '/' && !event.target.matches('input,textarea'))) {
    event.preventDefault()
    search()
  }
})

const detail = $('.detail')
if (detail) {
  for (const button of all('.view-detail')) {
    button.onclick = () => {
      const enlarged = button.querySelector('img').cloneNode()
      enlarged.loading = 'eager'
      detail.querySelector('img')?.remove()
      detail.append(enlarged)
      detail.showModal()
      detail.scrollTo(0,0)
    }
  }
  detail.onclick = event => { if (event.target === detail) detail.close() }
}
const viewer = $('.viewer')
if (viewer?.showModal) {
  const frame = $('.viewer-frame')
  const zoom = $('[data-zoom]')
  const areas = all('[data-area]')
  // Projects, Workshop, approval and conversation tabs in the 1536 × 1050 screenshots.
  const centers = [[.1,.34],[.89,.25],[.49,.67],[.36,.022]]
  function magnify(on, [x,y] = [.5,.5], area = null) {
    viewer.classList.toggle('magnified',on)
    zoom.setAttribute('aria-pressed',String(on))
    zoom.title = on ? t('Vue d’ensemble','Fit image') : t('Agrandir la capture','Expand the screenshot')
    for (const button of areas) button.setAttribute('aria-pressed',String(button === area))
    const left = frame.scrollWidth * x - frame.clientWidth / 2
    // Keep the first linked tab and the start of the diff in view on narrow screens.
    const edge = area?.dataset.area === '3' ? .195 : area?.dataset.area === '2' ? .225 : 1
    frame.scrollTo(Math.min(left,frame.scrollWidth * edge),frame.scrollHeight * y - frame.clientHeight / 2)
  }
  for (const link of all('.shot, .tour figcaption a, [data-view]')) {
    link.setAttribute('aria-haspopup','dialog')
    link.onclick = event => {
      if (modifiedClick(event)) return
      event.preventDefault()
      closeMenus()
      link.focus({preventScroll:true})
      viewer.showModal()
      const area = link.dataset.view ?? $('.shot')?.dataset.focus
      const selected = areas.find(button => button.dataset.area === area)
      if (selected) magnify(true,centers[area],selected)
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
