import { existsSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { marked, Renderer } from 'marked'

const root = resolve(import.meta.dirname, '..')
const github = 'https://github.com/SocialGouv-OpenSource/sepia/blob/main/'
const languages = { 'GUIDE.md': 'reference.html', 'GUIDE.fr.md': 'reference.fr.html' }

function link(href) {
  if (href.startsWith('https://') || href.startsWith('#')) return href
  const [file, fragment = ''] = href.split(/(?=#)/)
  if (Object.hasOwn(languages, file)) return languages[file] + fragment
  const path = resolve(root, file)
  if (!path.startsWith(root + sep) || !existsSync(path)) throw Error('Invalid guide link: ' + href)
  return github + path.slice(root.length + 1) + fragment
}

export function guide(file) {
  const tokens = marked.lexer(readFileSync(resolve(root, file), 'utf8'))
  const ids = new Set()
  const sections = []
  for (const token of tokens) {
    if (token.type === 'heading') {
      const title = token.text.replaceAll('`', '')
      // Keep Unicode letters, remove punctuation, preserve consecutive spaces as hyphens.
      const base = title.toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replaceAll(' ', '-')
      let id = base
      for (let n = 1; ids.has(id); n++) id = base + '-' + n
      ids.add(id)
      token.id = id
      if (token.depth <= 2) sections.push({ id, title, tokens: [], children: [] })
      else if (token.depth === 3) sections.at(-1).children.push({ id, title })
    }
    if (!sections.length) throw Error(file + ' must start with a heading')
    sections.at(-1).tokens.push(token)
  }

  const renderer = new Renderer()
  renderer.heading = function ({ depth, tokens, id }) {
    return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`
  }
  // Guide examples contain literal <directory> and similar placeholders.
  renderer.html = ({ text }) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  renderer.link = function (token) {
    // URLs embedded in sample messages are literal text, including adjacent quotes.
    if (token.raw === token.href) return this.parser.parseInline(token.tokens)
    return Renderer.prototype.link.call(this, { ...token, href: link(token.href) })
  }
  return sections.map(({ id, title, tokens, children }) => ({
    id, title, html: marked.parser(tokens, { renderer }), children
  }))
}
