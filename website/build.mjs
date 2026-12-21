import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { icon, illustration } from './icons.mjs'
import { guide } from './reference.mjs'
import { commands, appPath } from './commands.mjs'
import { highlightCode } from './highlight.mjs'
import { studio, studioImages } from './studio.mjs'
import { palette, appearance } from './tools.mjs'
import { shortcuts, callout, neighbors } from './reading.mjs'

const source = import.meta.dirname
const output = resolve(source, '../.scratch/pages/sepia')
const save = (file, data) => writeFileSync(resolve(output, file), data)
const read = file => JSON.parse(readFileSync(resolve(source, file)))
const { version, homepage } = read('../package.json')
const github = 'https://github.com/SocialGouv-OpenSource/sepia'
const preview = 'v0.1.0-preview.1'
const deb = 'sepia-code_0.1.0-5_amd64.deb'
const linuxPackage = `${github}/releases/download/${preview}/${deb}`
const fonts = ['bricolage-grotesque', 'dm-sans', 'ibm-plex-mono']
const sessionImages = ['tabs','tabs-bar','links-choose','links-confirm','links-reply','links-active']
const assets = ['interface-fr.webp', 'interface-en.webp', 'logo.svg', 'sepia.webp', 'style.css', 'site.js',
  'providers-fr.webp', 'providers-en.webp', 'draft-fr.webp', 'draft-en.webp',
  ...sessionImages.flatMap(name => [name + '-fr.webp', name + '-en.webp']),
  'highlight.css', 'paper.svg', 'studio.css', 'studio.js', ...studioImages,
  'sepia-night.webp', 'sepia-reading.webp', 'sepia-empty.webp', 'sepia-sleep.webp',
  ...fonts.flatMap(name => [name + '.woff2', name + '-LICENSE.txt'])]
mkdirSync(resolve(output, 'assets'), {recursive: true})
for (const asset of assets) copyFileSync(resolve(source, 'assets', asset), resolve(output, 'assets', asset))
save('.nojekyll', '')
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const textOf = html => html.replace(/<[^>]*>/g, ' ').replaceAll('&#39;', "'").replaceAll('&amp;', '&')
  .replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replace(/\s+/g,' ').trim()
const path = (page, lang) => page === 'home' ? (lang === 'fr' ? 'index.html' : 'en.html') : page + (lang === 'fr' ? '.fr.html' : '.html')
const reference = {fr: guide('GUIDE.fr.md'), en: guide('GUIDE.md')}
if (reference.fr.length !== reference.en.length) throw Error('The two guides must have matching chapters')
const quick = read('quickstart.json')
const recipes = read('examples.json')
for (const items of [quick, recipes]) {
  const keys = rows => rows.flatMap(({ id, steps = [] }) =>
    [id, ...steps.map((s, i) => s.anchor || id + '-' + (i + 1))])
  if (keys(items.fr).join() !== keys(items.en).join()) throw Error('Mismatched guide or example anchors')
}
const prose = s => escape(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')

for (const lang of ['fr','en']) {
  const fr = lang === 'fr'
  const other = fr ? 'en' : 'fr'
  const t = (a,b) => fr ? a : b
  const href = page => path(page, lang)
  const pages = {home: t('Accueil', 'Home'), guides:'Guides', examples:t('Exemples','Examples'), reference:t('Référence','Reference'), commands:t('Commandes','Commands')}
  const guides = quick[lang]
  const sections = reference[lang]
  const sessionsChapter = 'conversation-tabs-and-linked-sessions'
  const sessions = chapter(sessionsChapter)
  const sessionsIndex = sections.indexOf(sessions)
  const development = `<p class="development">${t(
    'Aperçu de la version en développement. Les onglets et la messagerie entre sessions ne sont pas inclus dans le .deb ' + preview + '.',
    'Development preview. Tabs and messages between sessions are not included in the ' + preview + ' .deb.'
  )}</p>`
  // Both guides keep the same chapter order. Resolve links by English heading ID
  // so adding a translated chapter never shifts the targets of existing links.
  function chapter(id) {
    const index = reference.en.findIndex(section => section.id === id)
    if (index < 0) throw Error('Missing reference chapter: ' + id)
    return sections[index]
  }
  const tagline = t('Sepia est un harness open source bâti sur pi. Choisis tes modèles et lance tes agents en parallèle. Tu peux même leur demander de redessiner ton interface.',
                    'Sepia is an open-source agent harness built on pi. Pick your models, run agents in parallel and even ask them to redesign your workspace.')
  const brand = `<a class="brand" href="${href('home')}"><img src="assets/logo.svg" alt="" width="43" height="42">sepia</a>`
  const topics = {
    desktop: { art:3, section:'the-desktop-application', title:t('Application de bureau','Desktop app'),
      info:t('Installe Sepia et visite la Galerie sans compte.', 'Install Sepia and explore the Gallery without an account.') },
    models: { art:4, section:'providers-and-imports-in-settings', title:t('Modèles','Models') },
    first: { art:5, section:'the-web-interface-first-version', title:t('Premier message','First message'),
      info:t('Transforme trois lignes de notes en invitation.', 'Turn three lines of notes into an invitation.') },
    tabs: { art:3, section:sessionsChapter, title:t('Onglets','Tabs') },
    linked: { art:2, section:sessionsChapter, title:t('Sessions liées','Linked sessions'),
      info:t('Un agent rédige, l’autre relit. Fais-les dialoguer.', 'One agent writes, another reviews. Let them talk.') },
    projects: { art:0, section:'the-web-interface-first-version', title:t('Projets','Projects') },
    team: { art:2, section:'subagents', title:t('Atelier','Workshop') },
    review: { art:5, section:'permission-modes', title:t('Modifications','Changes') },
    memory: { art:0, section:'session-memory', title:t('Mémoire','Memory') },
    studio: { art:4, section:'compose-the-interface-with-ai', title:'Studio',
      info:t('Demande un compteur de temps de parole sur mesure.', 'Ask for a custom speaking timer in your draft.') },
    browser: { art:4, section:'the-web-interface-first-version', title:t('Navigateur','Browser') },
    build: { art:0, section:'the-standalone-binary', title:t('Compilation','Build') },
    install: { art:0, section:'getting-started', title:'Devbox' },
    session: { art:1, section:'permission-modes', title:'Terminal' },
    ultracode: { art:2, section:'ultracode', title:'Ultracode' }
  }

  const search = t('Rechercher','Search')
  const action = t('Sepia en action','Sepia in action')
  const expand = t('Agrandir la capture','Expand the screenshot')
  const screenshot = `<img width="1536" height="1050" draggable="false" src="assets/interface-${lang}.webp" alt="${t('Trois onglets ouverts dans Sepia, dont deux liés par ↔. Les projets sont à gauche, une modification CSS à approuver au centre et deux agents dans l’Atelier à droite.','Three open tabs in Sepia, two linked with ↔. Projects are on the left, a CSS change awaits approval in the middle and two agents are in the Workshop on the right.')}">`
  const tour = [
    [3,t('Onglets','Tabs'),t('Passe d’un fil à l’autre','Switch conversations'),t('Chaque onglet garde son brouillon. Le signe ↔ indique les agents qui peuvent s’écrire.', 'Each tab keeps its draft. The ↔ symbol marks agents that can message each other.')],
    [0,t('Projets','Projects'),t('Retrouve tes projets','Pick up any project'),t('La liste « À traiter » réunit les sessions qui attendent ta réponse.', 'The To handle list shows which sessions need your attention.')],
    [1,t('Atelier','Workshop'),t('Suis tes agents','Follow your agents'),t('Dans l’Atelier, un agent vérifie le contraste et l’autre la version mobile.', 'In the Workshop, one agent checks contrast while another reviews the mobile layout.')],
    [2,t('Modifications','Changes'),t('Décide des changements','Review the changes'),t('Relis les lignes de CSS. Autorise la modification ou explique ton refus.', 'Inspect the proposed CSS. Approve the edit or explain why you chose to decline it.')]
  ]
  const detail = `<dialog class="detail" aria-label="${expand}"><form method="dialog"><button aria-label="${t('Fermer','Close')}">${icon('close')}</button></form></dialog>`
  const viewer = `<dialog class="viewer" aria-labelledby="viewer-title">
    <div class="viewer-bar">
      <h2 id="viewer-title">${icon('ink')}${action}</h2>
      <div class="viewer-areas" role="group" aria-label="${t('Agrandir une zone', 'Zoom to an area')}">
        ${tour.map(([area,name],i) =>
          `<button type="button" data-area="${area}"><span>${i+1}</span>${name}</button>`).join('')}
      </div>
      <button type="button" data-zoom aria-pressed="false" aria-label="Zoom" title="${expand}">${icon('zoom')}${icon('fit')}</button>
      <button type="button" class="viewer-close" aria-label="${t('Fermer','Close')}" title="${t('Fermer','Close')}" autofocus>${icon('close')}</button>
    </div>
    <div class="viewer-frame" tabindex="0" role="group" aria-label="${t('Capture de l’application','Application screenshot')}">${screenshot}</div>
  </dialog>`
  const entries = []
  const copy = `<button type="button" class="copy-btn" aria-label="${t('Copier','Copy')}" title="${t('Copier','Copy')}">${icon('copy')}${icon('check')}</button>`
  const code = str => `<pre><code>${escape(str)}</code>${copy}</pre>`
  const download = t('Télécharger Sepia','Download Sepia')
  const platforms = ['Linux','macOS','Windows']
  const install = href('guides')+'#desktop'
  const packageLink = `<a class="btn primary package" href="${linuxPackage}">${icon('download')} ${t('Télécharger le .deb','Download .deb')}</a>`
  const platformPicker = `<dialog class="platform-picker" aria-labelledby="download-title">
    <div class="picker-head"><h2 id="download-title">${download}</h2>
      <form method="dialog"><button aria-label="${t('Fermer','Close')}">${icon('close')}</button></form></div>
    <div class="platforms" role="group" aria-label="${t('Système d’exploitation','Operating system')}">
      ${platforms.map(name => `<button type="button" data-platform="${name}" aria-pressed="false">${name}</button>`).join('')}
    </div>
    <div class="platform-info" aria-live="polite">
      <p class="choose-os">${t('Choisis le système de ton ordinateur.', 'Choose your computer’s operating system.')}</p>
      <div data-system="Linux" hidden>
        <h3>Debian / Ubuntu · x86-64</h3>
        <p>${t('Préversion','Preview')} ${preview} · <a href="${github}/releases/tag/${preview}">${t('Notes de version','Release notes')}</a></p>
        <p class="architecture-note" hidden>${t('Ce paquet est réservé aux processeurs x86-64.', 'This package is only for x86-64 processors.')}</p>
        ${packageLink}
        <a class="more" href="${install}">${t('Guide d’installation','Installation guide')} ${icon('arrow')}</a>
      </div>
      ${platforms.slice(1).map(os => `<div data-system="${os}" hidden>
        <h3>${t('Sepia pour ','Sepia for ')}${os}</h3>
        <p>${t('L’application pour '+os+' n’est pas encore disponible.','The '+os+' app is not available yet.')}</p>
        <a class="more" href="${github}/releases">${t('Voir les versions publiées','View releases')} ${icon('diagonal')}</a>
      </div>`).join('')}
    </div>
  </dialog>`
  function page(key, content) {
    const title = key === 'home' ? 'Sepia — Documentation' : pages[key] + ' · Sepia'
    const nav = ['home','guides','examples','reference'].map(k => `<a href="${href(k)}"${key===k?' aria-current="page"':''}>${pages[k]}</a>`).join('')
    const change = t('English','Français')
    const skip = t('Aller au contenu','Skip to content')
    const url = homepage + (href(key) === 'index.html' ? '' : href(key))
    save(href(key), highlightCode(`<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <script>
    let preference
    try { preference = localStorage.getItem('sepia-docs-theme') } catch {}
    const mode = ['light','dark'].includes(preference) ? preference : 'auto'
    document.documentElement.dataset.modeChoice = mode
    if (mode === 'dark' || (mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark')
    }
  </script>
  <style>
    :root {color-scheme:light;--bg:#fbf6e4;background-color:var(--bg)}
    :root.dark {color-scheme:dark;--bg:#1c1a15}
  </style>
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
  <link rel="stylesheet" href="assets/highlight.css">${key === 'home' ? '\n  <link rel="stylesheet" href="assets/studio.css">' : ''}
  <script defer src="assets/site.js"></script>${key === 'home' ? '\n  <script defer src="assets/studio.js"></script>' : ''}
</head>
<body id="top" data-page="${key}">
  <a class="skip" href="#main">${skip}</a>
  <header><div class="wrap bar">
    ${brand}<nav id="nav" aria-label="Menu">${nav}</nav>
    <div class="tools">
      <button class="finder" aria-label="${search}" aria-keyshortcuts="Control+k Meta+k">${icon('search')}<span>${search}</span><span class="keys"><kbd>Ctrl</kbd><kbd>K</kbd></span></button>
      <details class="lang"><summary>${icon('globe')}${lang.toUpperCase()}${icon('down')}</summary>
        <a class="alternate" hreflang="${other}" lang="${other}" href="${path(key,other)}">${change}</a>
      </details>
      ${appearance(t)}
      <a class="repo" href="${github}" aria-label="GitHub">${icon('github')}</a>
      <a class="get-app" data-picker href="${install}" aria-label="${download}">${icon('download')}<span>${t('Télécharger','Download')}</span></a>
      <button class="hamburger" aria-label="Menu" aria-expanded="false" aria-controls="nav">${icon('menu')}${icon('close')}</button>
    </div>
  </div>${key !== 'home' ? '<div class="reading-progress" aria-hidden="true"></div>' : ''}</header>
  <main class="wrap" id="main">${content}</main>
  <footer><div class="wrap">${brand}<span>v${version} · <a href="${github}/blob/main/LICENSE">MIT</a></span><a href="${github}">GitHub ${icon('diagonal')}</a>
  <img class="sleepy" loading="lazy" src="assets/sepia-sleep.webp" alt="">
  <a href="#top" class="up">${t('Haut de page','Back to top')} ${icon('up')}</a></div></footer>
  ${palette(t,pages)}
  ${platformPicker}${key === 'home' || key === 'guides' ? '\n  ' + viewer + detail : ''}
  <div role="status" class="feedback"></div>
</body></html>`))
  }

  const cards = guides.filter(({id}) => topics[id].info).map(({id}) => `<a class="card" href="${href('guides')}#${id}">
    <div>${illustration(topics[id].art)}${icon('diagonal')}</div>
    <h3>${topics[id].title}</h3><p>${topics[id].info}</p></a>`).join('')
  page('home', `<section class="hero">
    <div class="pitch">
      <div class="eyebrow"><span class="dot"></span>Documentation <span class="version">v${version}</span></div>
      <h1>${t('Prêt à l’emploi.', 'Ready to go.')}<br>${t('100 % ', '100% ')}<em>hackable.<svg aria-hidden="true" viewBox="0 0 250 15" preserveAspectRatio="none"><path d="M3 11Q100 -5 241 6Q255 9 241 11Q138 6 6 15Q-2 15 3 11Z"/></svg></em></h1>
      <p>${tagline.replace(t('redessiner ton interface','redesign your workspace'),`<a class="studio-link" href="#studio">$&</a>`)}</p>
      <div class="actions"><a class="btn primary" data-suggest aria-describedby="os-status" href="${install}">${icon('download')} <span>${download}</span></a>
        <a class="btn secondary" href="#interface">${icon('screen')} ${t('Voir l’interface', 'See the app')}</a>
      </div>
      <div class="os-choice"><span id="os-status"></span><a data-picker href="${install}">${t('Choisir mon système','Choose platform')} ${icon('down')}</a></div>
    </div>
    <div class="mascot">
      <img class="day" src="assets/sepia.webp" width="1536" height="1024" alt="${t('Une seiche au sourire en coin, casque ambré et café à la main.', 'A sly cuttlefish in amber headphones with coffee and a laptop.')}" fetchpriority="high">
      <img class="night" src="assets/sepia-night.webp" width="1536" height="1024" alt="${t('La seiche éclairée par son écran sous un croissant de lune.', 'The cuttlefish lit by the laptop under a crescent moon.')}">
    </div>
  </section>
  <section class="showcase" id="interface">
    <div class="section-title"><h2>${icon('ink')}${action}</h2>
      <a href="${href('guides')}#desktop">${t('Application de bureau','Desktop app')} ${icon('arrow')}</a>
    </div>
    <div class="tour">
      <figure>
        <a class="shot" href="assets/interface-${lang}.webp" aria-label="${expand}">
          ${screenshot}
          <span class="shot-expand">${icon('expand')}</span>
        </a>
        <figcaption>${t('Session de démonstration','Demo session')} · <a href="assets/interface-${lang}.webp">${t('Agrandir','Enlarge')} ${icon('expand')}</a></figcaption>
      </figure>
      <div class="stops">
        ${tour.map(([area,,title,info],i)=>`<button type="button" aria-pressed="false" data-spot="${area}"><span class="number">${i+1}</span><span><b>${title}</b>${info}</span></button>`).join('')}
      </div>
    </div>
    ${development}
  </section>
  <section class="exchange" id="sessions">
    <div class="section-title"><h2>${icon('ink')}${t('L’un rédige. L’autre relit.', 'One writes. One reviews.')}</h2>
      ${more(href('guides')+'#tabs',t('Ouvrir deux onglets','Open two tabs'))}
    </div>
    <div class="exchange-grid">
      <div>
        <p>${t('Une invitation à préparer ? Ouvre un onglet par agent. Dans <strong>Session → Sessions liées</strong>, vérifie les modèles et les dossiers, puis autorise les échanges.', 'Writing an invitation? Open a tab for each agent. In <strong>Session → Linked sessions</strong>, check both models and folders, then allow two-way messages.')}</p>
        <div class="sample-exchange" role="group" aria-label="${t('Exemple d’échange','Example exchange')}">
          <p><b>${t('Invitation → Relecture','Invitation → Review')}</b>${t('Atelier de dessin jeudi à 14 h. Lina apporte le matériel. Qui vient ?', 'Drawing workshop on Thursday at 2 pm. Lina will bring supplies. Who’s in?')}</p>
          <p><b>${t('Relecture → Invitation','Review → Invitation')}</b>${t('Où se retrouve-t-on ? Si la salle reste à confirmer, précise comment tu préviendras les inscrits.', 'Where do we meet? If the room is still undecided, say how you’ll let people know.')}</p>
        </div>
        ${more(href('guides')+'#linked',t('Faire dialoguer mes agents','Let my agents talk'))}
      </div>
      ${stepMedia({image:'links-confirm'})}
    </div>
  </section>
  ${studio(lang,href('guides')+'#studio')}
  <section class="starts">
    <div class="section-title"><h2>${icon('ink')}${t('Guides pratiques','Hands-on guides')}</h2><a href="${href('guides')}">${t('Tous les guides','All guides')} ${icon('arrow')}</a></div>
    <div class="cards">${cards}</div>
  </section>
  <section class="shortcuts">
    <svg class="flight" viewBox="0 0 280 185" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 155c67 37 129-64 70-61-53 4 0 109 111-24" stroke-dasharray="6 10"/>
      <path d="m144 52 118-38-48 103-24-36-25 16 6-29z" fill="var(--soft)"/>
      <path d="m171 68 91-54-80 60-17 23m17-23 8 7M223 31l-62 19"/>
      <path d="m75 34 3 12 13 3-13 3-3 12-4-12-11-3 11-3zm153 105 3 9 10 2-10 3-3 10-3-10-10-3 10-2z" fill="var(--amber)" stroke="none"/>
    </svg>
    <h2>${t('À toi de jouer.', 'Your turn.')}</h2>
    <p>${t('Ouvre une nouvelle session dans Sepia, choisis « Sans dossier » et colle ce message.', 'Open a new session in Sepia, choose “No folder” and paste this message.')}</p>
    ${draft(guides.find(g => g.id === 'first').steps.find(s => s.prompt).prompt)}
    <a class="more" href="${href('guides')}#first">${t('Peaufiner mon invitation','Refine my invitation')} ${icon('arrow')}</a>
  </section>`)
  function reader(toc, body, title) {
    return `<div class="reader"><aside><details class="contents" open>
      <summary>${title}<span class="here"></span>${icon('down')}</summary><nav aria-label="${title}">${toc}</nav>
    </details></aside><article>${shortcuts(body)}</article></div>`
  }
  const permalink = id => `<a class="permalink" href="#${id}" aria-label="${t('Lien vers cette section','Link to this section')}">${icon('link')}${icon('check')}</a>`
  function draft(text,label=t('Message à copier','Message to copy')) {
    return `<div class="message-sample"><div>${icon('message')}${label}</div><code>${escape(text)}</code>${copy}</div>`
  }
  function more(url, title) {
    return `<a class="more" href="${url}">${escape(title)} ${icon('arrow')}</a>`
  }
  function stepMedia({area,image,link}) {
    if (image) {
      const asset = image === 'profiles' ? 'providers' : image
      const [width,height,alt] = {
        profiles: [968,t(694,654),t('L’onglet Profils et le bouton Ajouter un fournisseur dans les réglages.','The Profiles tab and Add a provider button in Settings.')],
        draft: [1000,t(440,386),t('Le choix du dossier et le bouton Envoyer au-dessus de Profil et Modèle.','The folder picker and Send button above Profile and Model.')],
        tabs: [1216,90,t('Les onglets Invitation et Relecture, avant toute liaison.', 'The Invitation and Review tabs before linking.')],
        'tabs-bar': [1216,194,t('Le signe ↔ sur chaque onglet indique que les deux agents peuvent s’écrire.', 'The ↔ on both tabs shows that the agents can exchange messages.')],
        'links-choose': [1176,434,t('Dans Sessions liées, la ligne Lier à indique l’adresse, le nom et le modèle du destinataire.', 'In Linked sessions, Link with shows the recipient’s address, name and model.')],
        'links-confirm': [1176,518,t('Sepia te demande de confirmer les deux sessions avant d’autoriser les échanges.', 'Sepia asks you to confirm both sessions before enabling messages.')],
        'links-reply': [1176,526,t('Dans Invitation, le message de l’agent session-2 et la proposition du rédacteur.', 'In Invitation, a message from agent session-2 and the writer’s suggestion.')],
        'links-active': [1176,518,t('Après un aller-retour, il reste 10 messages à partager entre les deux agents.', 'After one message each way, the agents have 10 messages left to share.')]
      }[image]
      return `<figure class="walkthrough">
        <button type="button" class="view-detail" aria-label="${expand}" aria-haspopup="dialog">
          <img loading="lazy" src="assets/${asset}-${lang}.webp" width="${width}" height="${height}" alt="${alt}">${sessionImages.includes(image) ? '' : `<span>${icon('expand')}</span>`}
        </button>
        <figcaption>${sessionImages.includes(image) ? icon('expand') : ''}${alt}</figcaption>
      </figure>`
    }
    if (area != null) {
      const name = t(['Repérer les sessions','Voir les agents dans l’Atelier','Voir une demande d’autorisation','Repérer la barre d’onglets'],['Locate the sessions','See agents in the Workshop','See an approval request','Find the tab bar'])[area]
      return `<a class="peek" data-view="${area}" href="assets/interface-${lang}.webp">${icon('expand')}${name}</a>`
    }
    if (link === 'examples') return more(href('examples'),t('Essayer d’autres exemples','Try other examples'))
    if (link === 'compare') return more(href('home')+'#studio',t('Comparer les quatre dispositions','Compare all four layouts'))
    return ''
  }
  const commandLink = more(href('commands'), t('Commandes du terminal','Terminal commands'))
  const groupLabel = text => `<span class="toc-group">${text}</span>`
  const quickToc = guides.map(({title,id,technical},i) => {
    const group = !i ? groupLabel(t('Dans l’application','In the app')) : technical && !guides[i-1].technical ? groupLabel(t('Depuis les sources','From source')) : ''
    return `${group}<a href="#${id}" data-short="${topics[id].title}"><small>${String(i+1).padStart(2,'0')}</small> ${title}</a>`
  }).join('') + commandLink
  const quickBody = guides.map(({title, id, intro, steps, note, warning, technical},index) => {
    const link = href('guides')+'#'+id
    entries.push([pages.guides,title,link,intro])
    const group = technical && !guides[index-1].technical ? `<div class="technical-start">${t('Depuis les sources et le terminal','From source and the terminal')} ${commandLink}</div>` : ''
    return `${group}<section${technical?' class="technical"':''}>
      <h2 id="${id}" data-alt="${id}">${illustration(topics[id].art)}${title}${permalink(id)}</h2><p class="lead">${escape(intro)}</p>
${topics[id].section === sessionsChapter ? development : ''}
${id === 'tabs' ? more('#first',t('Préparer l’invitation','Draft the invitation')) : ''}
${id === 'linked' ? more('#tabs',t('Préparer les deux onglets','Set up both tabs')) : ''}
${id === 'desktop' ? `      <div class="package-actions">${packageLink}<a data-picker href="${install}">${t('Autres systèmes','Other platforms')} ${icon('down')}</a></div>` : ''}
      ${steps.map((s,j) => {
        const anchor = s.anchor || id+'-'+(j+1)
        const text = prose(s.text).replace('Devbox', '<a href="https://www.jetify.com/devbox">Devbox</a>')
        entries.push([title,s.title,href('guides')+'#'+anchor, textOf(text)+' '+(s.prompt ?? s.code ?? '')])
        const para = `<p>${text}</p>`
        return `<h3 id="${anchor}" data-alt="${anchor}"><span class="number">${j+1}</span> ${escape(s.title)}${permalink(anchor)}</h3>
          ${s.warning ? callout(t,'warning',para) : para}${stepMedia(s)}${s.prompt ? draft(s.prompt) : s.code ? code(s.code) : ''}`
      }).join('')}
      ${callout(t,warning?'warning':'tip',`<p>${prose(note)}</p>`)}
${id === 'linked' ? more(href('examples')+'#exchange',t('Vérifier une traduction à deux','Cross-check a translation')) : ''}
      ${more(href('reference')+'#'+chapter(topics[id].section).id, t('Dans la référence', 'In the reference'))}
      ${neighbors(t,guides,index)}
    </section>`
  }).join('')
  page('guides',reader(quickToc,`<div class="guide-head"><h1>${t('Guides pratiques','Hands-on guides')}</h1><img class="reader-mascot" src="assets/sepia-reading.webp" width="384" height="256" alt=""></div>${quickBody}`,pages.guides))

  const examplesToc = recipes[lang].map(({id,title}) => `<a href="#${id}">${escape(title)}</a>`).join('')
  const examplesBody = recipes[lang].map(({id,title,intro,prompt,result,followup,guide},i) => {
    const target = guides.find(g => g.id === guide)
    const pair = guide === 'linked'
    entries.push([pages.examples,title,href('examples')+'#'+id,[textOf(prose(intro)),prompt,textOf(prose(result)),followup].join(' ')])
    return `<section>
      <h2 id="${id}" data-alt="${id}">${illustration(topics[guide].art)}${escape(title)}${permalink(id)}</h2>
${pair ? development : ''}
      <p>${prose(intro)}</p>${draft(prompt,pair ? t('Dans le deuxième onglet','In the second tab') : undefined)}
      <h3 id="${id}-check" data-alt="${id}-check">${pair ? t('Lier les deux sessions','Link the two sessions') : t('À vérifier','What to check')}${permalink(id+'-check')}</h3>
      <p>${prose(result)}</p>${draft(followup,pair ? t('Dans l’onglet Traduction','In the Translation tab') : t('Pour aller plus loin','Follow-up message'))}
      ${more(href('guides')+'#'+guide,target.title)}
      ${neighbors(t,recipes[lang],i)}
    </section>`
  }).join('')
  page('examples',reader(examplesToc,`<h1>${t('À essayer dans Sepia','Try it in Sepia')}</h1>
    <p class="lead">${t('Choisis un exemple, copie le message dans une session et vérifie le résultat avant de poursuivre.','Pick an example, paste the message into a session and check the result before following up.')}</p>
    ${more(href('guides')+'#models',t('Connecter un modèle','Connect a model'))}${examplesBody}`,pages.examples))


  // Keep the source index for translated links and published paragraph anchors.
  const app = ['providers-and-imports-in-settings',sessionsChapter,'profiles-and-the-action-classifier',
    'compose-the-interface-with-ai','agent-settings','session-memory',
    'the-desktop-application','the-web-interface-first-version'].map(chapter)
  const ordered = [...app,...sections.filter(s => !app.includes(s))]
  const toc = groupLabel(t('Dans l’application','In the app')) + ordered.map(({title, id, children}) =>
    (id === sections[0].id ? groupLabel(t('Pi et le terminal','Pi and the terminal')) + commandLink : '') +
    `<a href="#${id}">${id === sections[0].id ? 'Introduction' : escape(title)}</a>${children.map(child => `<a class="sub" href="#${child.id}">${escape(child.title)}</a>`).join('')}`
  ).join('')
  const intro = `<h1>${pages.reference}</h1>
    <p class="lead">${t('Pour connecter ton modèle, ouvre la roue dentée, puis <strong>Profils → Fournisseurs et modèles</strong>. Pour personnaliser ta fenêtre, choisis <strong>Composer l’interface</strong> en bas à gauche.','To connect a model, open the gear menu, then <strong>Profiles → Providers & models</strong>. Select <strong>Compose the interface</strong> at the bottom left to customize your workspace.')}</p>
    ${more(href('guides')+'#first', t('Envoyer mon premier message','Send my first message'))}`
  const body = ordered.map(section => {
    let {title, html, id, children} = section
    const i = sections.indexOf(section)
    const into = reference[other][i]
    // The inserted chapter gets its own namespace. Preserve existing search and deep links.
    const key = section === sessions ? 'sessions' : 's' + (i > sessionsIndex ? i - 1 : i)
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
          if (depth === '1') return `<h2 data-alt="${alt}" id="${anchor}">${t('Pi et le terminal','Pi and the terminal')}${permalink(anchor)}</h2>`
          const label = section === sessions && depth === '2' ? development : ''
          return `<h${depth} data-alt="${alt}" id="${anchor}">${heading}${permalink(anchor)}</h${depth}>${label}`
        }
        const text = textOf(content)
        if (text.length < 10) return all
        const part = `${key}-p${++number}`
        entries.push([pages.reference,group,link+part,text])
        const linked = all.replace(`<${tag}>`, `<${tag} id="${part}">`)
        if (tag === 'p' && (text.includes('Mets les sessions à droite') || text.includes('Move sessions to the right'))) {
          return callout(t,'example',linked)
        }
        return linked
      })
    return `<section>${html.replaceAll('</pre>',copy+'</pre>').replaceAll('<table>','<div class="table" tabindex="0"><table>').replaceAll('</table>','</table></div>')}</section>`
  }).join('')
  page('reference', reader(toc,intro+body,t('Sommaire','Contents')))

  const commandRows = commands.map(([command,section,frText,enText], i) => {
    const info = t(frText,enText)
    const gui = appPath(command,t)
    const target = chapter(section)
    entries.push([pages.commands,command,href('commands')+'#cmd-'+i,info])
    return `<section class="command" id="cmd-${i}" data-alt="cmd-${i}">${code(command)}
      <div><p>${info}</p>${gui ? `<p class="app-path">${icon('screen')}${escape(gui)}</p>` : ''}<a href="${href('reference')}#${target.id}">${target.title} ${icon('arrow')}</a></div></section>`
  }).join('')
  page('commands', `<div class="commands"><h1>${pages.commands}</h1>
    <p class="lead">${t('Ces commandes s’utilisent dans le terminal de pi. Dans l’application, les réglages et l’Atelier donnent accès aux actions courantes.','These commands run in the pi terminal. In the app, Settings and the Workshop cover everyday tasks.')}</p>
    <a class="more" href="${href('guides')}#models">${t('Utiliser l’application','Use the desktop app')} ${icon('arrow')}</a>
    <label class="filter">${icon('search')}<input type="search" aria-label="${search}" placeholder="${t('Filtrer les commandes…','Filter commands…')}"></label>
    ${commandRows}<p class="empty" hidden>${t('Aucune commande trouvée.','No commands found.')}</p></div>`)
  save(`search.${lang}.json`,JSON.stringify(entries))
}
