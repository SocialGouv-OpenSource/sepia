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
try { setTheme(localStorage.getItem('sepia-docs-theme') === 'dark') } catch {}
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
const contents = $('.contents')
const media = matchMedia('(max-width:920px)')
if (contents) {
  const update = () => { contents.open = !media.matches }
  update()
  media.addEventListener('change',update)
  contents.addEventListener('click',event => {
    if (media.matches && event.target.closest('a')) contents.open = false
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
  contents.querySelector('.active')?.classList.remove('active')
  if (item) {
    item.classList.add('active')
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
for (const button of all('.copy-btn')) {
  button.onclick = async () => {
    const code = button.parentElement.querySelector('code')
    const feedback = $('.feedback')
    try {
      await navigator.clipboard.writeText(code.textContent.trimEnd())
      button.classList.add('copied')
      feedback.textContent = t('Copié !','Copied!')
      setTimeout(() => button.classList.remove('copied'),1600)
    } catch {
      const selection = getSelection()
      selection.selectAllChildren(code)
      feedback.textContent = t('Texte sélectionné. Copie-le avec ton clavier.', 'Text selected. Copy it using your keyboard.')
    }
    clearTimeout(timer)
    timer = setTimeout(() => { feedback.textContent = '' },2400)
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

const dialog = $('dialog')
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
  if ((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) ||
      (event.key === '/' && !event.target.matches('input,textarea'))) {
    event.preventDefault()
    search()
  }
})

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
