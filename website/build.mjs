import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { icon, illustration } from './icons.mjs'
import { guide } from './reference.mjs'
import { commands } from './commands.mjs'

const source = import.meta.dirname
const output = resolve(source, '../.scratch/pages/sepia')
const save = (file, data) => writeFileSync(resolve(output, file), data)
const read = file => JSON.parse(readFileSync(resolve(source, file)))
const { version, homepage } = read('../package.json')
const github = 'https://github.com/SocialGouv-OpenSource/sepia'
const fonts = ['bricolage-grotesque', 'dm-sans', 'ibm-plex-mono']
const assets = ['interface-fr.webp', 'interface-en.webp', 'logo.svg', 'sepia.webp', 'style.css', 'site.js',
  ...fonts.flatMap(name => [name + '.woff2', name + '-LICENSE.txt'])]
mkdirSync(resolve(output, 'assets'), {recursive: true})
for (const asset of assets) copyFileSync(resolve(source, 'assets', asset), resolve(output, 'assets', asset))
save('.nojekyll', '')
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const textOf = html => html.replace(/<[^>]*>/g, ' ').replaceAll('&#39;', "'").replaceAll('&amp;', '&')
  .replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replace(/\s+/g,' ').trim()
const path = (page, lang) => page === 'home' ? (lang === 'fr' ? 'index.html' : 'en.html') : page + (lang === 'fr' ? '.fr.html' : '.html')
const reference = {fr: guide('GUIDE.fr.md'), en: guide('GUIDE.md')}
const quick = read('quickstart.json')

for (const lang of ['fr','en']) {
  const fr = lang === 'fr'
  const other = fr ? 'en' : 'fr'
  const t = (a,b) => fr ? a : b
  const href = page => path(page, lang)
  const pages = {home: t('Accueil', 'Home'), guides:'Guides', commands:t('Commandes','Commands'), reference:t('Référence','Reference')}
  const guides = quick[lang]
  const sections = reference[lang]
  const tagline = t('Sepia réunit tes agents de code dans une interface graphique open source. Change de modèle, suis leurs tâches et relis les modifications proposées avant de les accepter.',
                    'Sepia brings your coding agents together in an open-source app. Switch models, track parallel tasks and review proposed edits before approving them.')
  const brand = `<a class="brand" href="${href('home')}"><img src="assets/logo.svg" alt="" width="43" height="42">sepia</a>`
  const titles = t(['Dans le navigateur','Sur le bureau','Sous-agents','Installation avec pi'],['Web interface','Desktop app','Subagents','Install with pi'])
  const subtitles = t(['Essaie Sepia et personnalise ta fenêtre.', 'Compile l’application native pour Linux.', 'Lance deux recherches en parallèle avec Ultracode.', 'Configure pi et ses extensions avec Devbox.'],
    ['Try Sepia and customize your workspace.', 'Build the native Linux application.', 'Run two parallel searches with Ultracode.', 'Configure pi and its extensions with Devbox.'])
  const art = [4,3,2,0,1]
  const search = t('Rechercher','Search')
  const entries = []
  const copy = `<button type="button" class="copy-btn" aria-label="${t('Copier','Copy')}" title="${t('Copier','Copy')}">${icon('copy')}${icon('check')}</button>`
  const code = str => `<pre><code>${escape(str)}</code>${copy}</pre>`
  const cta = (url, label) => `<a class="btn primary" href="${url}">${label}${icon('arrow')}</a>`
  function page(key, content) {
    const title = key === 'home' ? 'Sepia — Documentation' : pages[key] + ' · Sepia'
    const nav = Object.entries(pages).map(([k, label]) => `<a href="${href(k)}"${key===k?' aria-current="page"':''}>${label}</a>`).join('')
    const change = t('English','Français')
    const skip = t('Aller au contenu','Skip to content')
    const toggle = t('Changer de thème','Toggle theme')
    const url = homepage + (href(key) === 'index.html' ? '' : href(key))
    save(href(key), `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${tagline}">
  <link rel="canonical" href="${url}">
  <link rel="alternate" hreflang="${other}" href="${homepage}${path(key, other)}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${tagline}">
  <meta property="og:image" content="${homepage}assets/sepia.webp">
  <meta property="og:url" content="${url}">
  <link rel="icon" href="assets/logo.svg">
  <link rel="preload" href="assets/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="assets/dm-sans.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="assets/ibm-plex-mono.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="assets/style.css">
  <script defer src="assets/site.js"></script>
</head>
<body id="top" data-page="${key}">
  <a class="skip" href="#main">${skip}</a>
  <header><div class="wrap bar">
    ${brand}<nav id="nav" aria-label="Menu">${nav}</nav>
    <div class="tools">
      <button class="finder" aria-label="${search}" aria-keyshortcuts="Control+k Meta+k">${icon('search')}<span>${search}</span><kbd>Ctrl K</kbd></button>
      <details class="lang"><summary>${icon('globe')}${lang.toUpperCase()}${icon('down')}</summary>
        <a class="alternate" hreflang="${other}" lang="${other}" href="${path(key,other)}">${change}</a>
      </details>
      <button class="theme" title="${toggle}" aria-label="${toggle}">${icon('moon')}${icon('sun')}</button>
      <a class="repo" href="${github}" aria-label="GitHub">${icon('github')}</a>
      <button class="hamburger" aria-label="Menu" aria-expanded="false" aria-controls="nav">${icon('menu')}${icon('close')}</button>
    </div>
  </div></header>
  <main class="wrap" id="main">${content}</main>
  <footer><div class="wrap">${brand}<span>v${version} · <a href="${github}/blob/main/LICENSE">MIT</a></span><a href="${github}">GitHub ${icon('diagonal')}</a>
  <a href="#top" class="up">${t('Haut de page','Back to top')} ${icon('up')}</a></div></footer>
  <dialog aria-label="${search}"><div class="query">${icon('search')}<input type="search" autocomplete="off" placeholder="${t('Rechercher dans la documentation…','Search the documentation…')}" aria-label="${search}" autofocus>
    <button aria-label="${t('Fermer','Close')}" class="dismiss">${icon('close')}</button></div><div class="hits"></div>
  </dialog>
  <div role="status" class="feedback"></div>
</body></html>`)
  }

  const cards = guides.slice(0,4).map(({id}, i) => `<a class="card" href="${href('guides')}#${id}">
    <div>${illustration(art[i])}${icon('diagonal')}</div>
    <h3>${titles[i]}</h3><p>${subtitles[i]}</p></a>`).join('')
  page('home', `<section class="hero">
    <div class="pitch">
      <div class="eyebrow"><span class="dot"></span>Documentation <span class="version">v${version}</span></div>
      <h1>${t('Une fenêtre.', 'One window.')}<br>${t('Toute une ', 'A whole ')}<em>${t('équipe.', 'team.')}<svg aria-hidden="true" viewBox="0 0 250 15" preserveAspectRatio="none"><path d="M3 11Q100 -5 241 6Q255 9 241 11Q138 6 6 15Q-2 15 3 11Z"/></svg></em></h1>
      <p>${tagline}</p>
      <div class="actions">${cta(href('guides')+'#browser',t('Premiers pas','Get started'))}
        <a class="btn secondary" href="#interface">${icon('screen')} ${t('Voir l’interface', 'See the app')}</a>
      </div>
    </div>
    <div class="mascot"><img src="assets/sepia.webp" width="1536" height="1024" alt="${t('Une seiche au sourire en coin, casque ambré et café à la main.', 'A sly cuttlefish in amber headphones with coffee and a laptop.')}" fetchpriority="high"></div>
  </section>
  <section class="showcase" id="interface">
    <div class="section-title"><h2>${icon('spark')}${t('Sepia en action','Sepia in action')}</h2>
      <a href="${href('guides')}#desktop">${t('Application de bureau','Desktop app')} ${icon('arrow')}</a>
    </div>
    <div class="tour">
      <figure>
        <a class="shot" href="assets/interface-${lang}.webp" aria-label="${t('Agrandir la capture','Expand the screenshot')}">
          <img width="1536" height="1050" src="assets/interface-${lang}.webp" alt="${t('Sepia affiche les projets à gauche, une modification CSS à approuver au centre et deux agents dans l’Atelier à droite.','Sepia shows projects on the left, a CSS change awaiting approval in the middle and two agents in the Workshop on the right.')}">
        </a>
        <figcaption>${t('Session de démonstration','Demo session')} · <a href="assets/interface-${lang}.webp">${t('Agrandir','Full size')} ${icon('diagonal')}</a></figcaption>
      </figure>
      <div class="stops">
        ${[
          [t('Retrouve tes projets','Pick up any project'),t('Passe d’un dossier à l’autre. La liste « À traiter » réunit les sessions qui attendent ta réponse.', 'Switch between folders. The To handle list shows which sessions need your attention.')],
          [t('Suis tes agents','Follow your agents'),t('Dans l’Atelier, un agent vérifie le contraste pendant qu’un autre examine la version mobile.', 'In the Workshop, one agent checks contrast while another reviews the mobile layout.')],
          [t('Décide des changements','Review the changes'),t('Relis les lignes de CSS proposées. Autorise la modification une fois ou explique pourquoi tu la refuses.', 'Inspect the proposed CSS. Approve the edit once or explain why you want to decline it.')]
        ].map(([title,info],i)=>`<button type="button" aria-pressed="false" data-spot="${i}"><span class="number">${i+1}</span><span><b>${title}</b>${info}</span></button>`).join('')}
      </div>
    </div>
  </section>
  <section class="starts">
    <div class="section-title"><h2>${icon('spark')}${t('Guides pratiques','Hands-on guides')}</h2><a href="${href('guides')}">${t('Tous les guides','All guides')} ${icon('arrow')}</a></div>
    <div class="cards">${cards}</div>
  </section>
  <section class="shortcuts">
    <h2>${t('À toi de jouer.', 'Your turn.')}</h2>
    <p>${t('Dans une session pi, répartis une question entre plusieurs agents.', 'In a pi session, split a question between agents.')}</p>
    ${code(t('/explore Comment les tests de ce projet sont-ils organisés ?', '/explore How are the tests in this project organized?'))}
    <a class="more" href="${href('commands')}">${t('Voir les commandes','Browse commands')} ${icon('arrow')}</a>
  </section>`)
  function reader(toc, body, title) {
    return `<div class="reader"><aside><details class="contents" open>
      <summary>${title} ${icon('down')}</summary><nav aria-label="${title}">${toc}</nav>
    </details></aside><article>${body}</article></div>`
  }
  const quickToc = guides.map(({title,id},i) => `<a href="#${id}"><small>0${i+1}</small> ${title}</a>`).join('')
  const quickBody = guides.map(({title, id, intro, steps, note},i) => {
    const link = href('guides')+'#'+id
    entries.push([pages.guides,title,link,intro])
    return `<section>
      <h2 id="${id}" data-alt="${id}">${illustration(art[i])}${title}</h2><p class="lead">${intro}</p>
      ${steps.map(({title:step,text,code:str},j) => {
        const anchor = id+'-'+(j+1)
        entries.push([title,step,href('guides')+'#'+anchor, text+' '+(str??'')])
        const introText = escape(text).replace('Devbox', '<a href="https://www.jetify.com/devbox">Devbox</a>')
        return `<h3 id="${anchor}" data-alt="${anchor}"><span class="number">${j+1}</span> ${step}</h3>
          <p>${introText}</p>${str?code(str):''}`
      }).join('')}
      <p class="note">${icon('spark')}<span>${escape(note)}</span></p>
      <a class="more" href="${href('reference')}#${sections[[18,19,12,1,8][i]].id}">${t('Dans la référence', 'In the reference')} ${icon('arrow')}</a>
    </section>`
  }).join('')
  page('guides',reader(quickToc,`<h1>${t('Guides pratiques','Hands-on guides')}</h1>${quickBody}`,pages.guides))

  const toc = sections.map(({title, id, children},i) =>
    `<a href="#${id}">${i ? escape(title) : 'Introduction'}</a>${children.map(child => `<a class="sub" href="#${child.id}">${escape(child.title)}</a>`).join('')}`
  ).join('')
  const body = sections.map(({title, html, id, children}, i) => {
    const into = reference[other][i]
    const link = href('reference')+'#'
    entries.push([pages.reference,title,link+id,''])
    let group = title
    let number = 0
    // Index paragraphs separately so a match deep in a long chapter can be opened directly.
    html = html.replace(/<h([123]) id="([^"]+)">([\s\S]*?)<\/h\1>|<(p|li|tr)>([\s\S]*?)<\/\4>/g,
      (all,depth,anchor,heading,tag,content) => {
        if (depth) {
          let alt = into.id
          if (depth === '3') {
            group = textOf(heading)
            alt = into.children[children.findIndex(item => item.id === anchor)]?.id ?? alt
            entries.push([title,group,link+anchor,''])
          }
          return all.replace(' id=',` data-alt="${alt}" id=`)
        }
        const text = textOf(content)
        if (text.length < 10) return all
        const part = `s${i}-p${++number}`
        entries.push([pages.reference,group,link+part,text])
        return all.replace(`<${tag}>`, `<${tag} id="${part}">`)
      })
    return `<section>${html.replaceAll('</pre>',copy+'</pre>').replaceAll('<table>','<div class="table" tabindex="0"><table>').replaceAll('</table>','</table></div>')}</section>`
  }).join('')
  page('reference', reader(toc,body,t('Sommaire','Contents')))

  const examples = commands.map(([command,section,frText,enText], i) => {
    const info = t(frText,enText)
    entries.push([pages.commands,command,href('commands')+'#cmd-'+i,info])
    return `<section class="command" id="cmd-${i}" data-alt="cmd-${i}">${code(command)}
      <div><p>${info}</p><a href="${href('reference')}#${sections[section].id}">${sections[section].title} ${icon('arrow')}</a></div></section>`
  }).join('')
  page('commands', `<div class="commands"><h1>${pages.commands}</h1>
    <p class="lead">${t('À saisir dans une session pi ouverte depuis le dépôt.','Type these commands in a pi session started from the checkout.')}</p>
    <label class="filter">${icon('search')}<input type="search" aria-label="${search}" placeholder="${t('Filtrer les commandes…','Filter commands…')}"></label>
    ${examples}<p class="empty" hidden>${t('Aucune commande trouvée.','No commands found.')}</p></div>`)
  save(`search.${lang}.json`,JSON.stringify(entries))
}
