// Tokens are slices of the already escaped HTML. Never decode or rebuild their text.
const paint = (kind, token) => '<span class="hl-' + kind + '">' + token + '</span>'

function commandLine(line, shell) {
  const slash = /^\s*\/[a-z][\w:-]*(?=\s|$)/.test(line)
  // Untagged examples also include natural-language prompts in both languages.
  if (!shell && !slash && !/^\s*(?:cd|devbox|git|node|npm|pi|sepia-desktop|sudo|task)(?=\s|$)/.test(line)) return line

  let executable = true
  return line.replace(/#.*|(?:\w+=)?&quot;.*?&quot;|&#39;.*?&#39;|\S+/g, word => {
    if (word.startsWith('#')) return paint('comment', word)
    if (word === '&amp;&amp;' || word === '|') {
      executable = true
      return paint('keyword', word)
    }
    const pair = /^([\w-]+)=(.+)$/.exec(word)
    if (pair) return paint('key', pair[1]) + '=' + paint('value', pair[2])
    if (executable) {
      executable = word === 'sudo'
      return paint('keyword', word)
    }
    if (/^--?[\w-]*$/.test(word)) return paint('key', word)
    if (/^(?:&quot;|&#39;|\d)/.test(word) || word.includes('/')) return paint('value', word)
    if (slash && /^(?:add|budget|list|rules|status|stop)$/.test(word)) return paint('key', word)
    return word
  })
}

function script(code) {
  // Marked emits quoted strings as &quot;...&quot; in JavaScript and JSON.
  const token = /&quot;.*?&quot;|&(?:#\d+|#x[\da-fA-F]+|\w+);|\b(?:const|let|if|else|return|true|false|null|\d+)\b|\b\w+(?=\s*[:(])/g
  return code.replace(token, (word, offset) => {
    if (word.startsWith('&') && !word.startsWith('&quot;')) return word
    if (/^\s*:/.test(code.slice(offset + word.length))) return paint('key', word)
    return paint(/^(?:&quot;|\d|true|false|null)/.test(word) ? 'value' : 'keyword', word)
  })
}

export function highlightCode(html) {
  // Only process plain text in block code. This also skips links and already highlighted blocks.
  return html.replace(/(<pre\b[^>]*>\s*<code\b[^>]*>)([^<]+)(?=<\/code>)/g, (block, start, code) => {
    const lang = /\blanguage-([\w-]+)/.exec(start)?.[1]
    if (lang === 'js' || lang === 'json') return start + script(code)
    if (lang === 'markdown') return start + code.replace(/^---$|^[\w-]+(?=:)/gm, word => paint('key', word))
    if (lang && lang !== 'bash' && lang !== 'sh') return block
    return start + code.replace(/[^\r\n]+/g, line => commandLine(line, lang))
  })
}
