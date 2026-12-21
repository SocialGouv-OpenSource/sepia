'use strict';
// From the Sepia checkout: node website/check.cjs http://127.0.0.1:8000/sepia/
const { existsSync } = require('node:fs');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd()] }));
const pages = ['index.html', 'en.html', 'guides.fr.html', 'guides.html', 'commands.fr.html', 'commands.html', 'reference.fr.html', 'reference.html'];
const widths = [375, 768, 1440];
const errors = new Set();
const resources = new Map();

async function checkViewer(tab, fail) {
  const viewer = tab.locator('dialog.viewer[open]');
  const search = tab.locator('dialog.search-dialog[open]');
  const zoom = viewer.locator('button[data-zoom]');
  const image = img => img.evaluate(({ src, alt }) => ({ src, alt }));
  const shot = await image(tab.locator('.shot img'));
  if (!shot.alt.trim() || !new URL(shot.src).pathname.endsWith('.webp')) {
    fail('missing screenshot description or WebP source');
  }
  for (const selector of ['.shot', 'figcaption a']) {
    const link = tab.locator(selector);
    if (!await link.evaluate((a, src) => a.matches('a[href]') && a.href === src, shot.src)) {
      fail(selector + ' must link directly to the screenshot');
      continue;
    }
    await link.click();
    if (!await viewer.isVisible()) return fail(selector + ' did not open the viewer');
    const enlarged = await image(viewer.locator('img'));
    if (enlarged.src !== shot.src || enlarged.alt !== shot.alt) fail(selector + ' changed the image or alt text');
    if (await zoom.getAttribute('aria-pressed') !== 'false') fail('viewer did not open at fit size');
    for (const expected of ['true', 'false']) {
      await zoom.click();
      if (await zoom.getAttribute('aria-pressed') !== expected) fail('zoom did not switch to ' + expected);
    }
    await tab.keyboard.press('/');
    if (await search.count() || !await viewer.isVisible()) return fail('search shortcut interrupted the viewer');
    if (selector === '.shot') await tab.keyboard.press('Escape');
    else await viewer.locator('.viewer-close').click();
    await viewer.waitFor({ state: 'detached' });
    if (!await link.evaluate(a => document.activeElement === a)) fail('viewer did not restore focus to ' + selector);
  }
  await tab.locator('[data-spot="0"]').click();
  await tab.locator('.shot').click();
  if (!await viewer.isVisible()) return fail('highlighted screenshot did not open');
  if (await viewer.locator('[data-area="0"]').getAttribute('aria-pressed') !== 'true') fail('lost the highlighted area');
  await viewer.locator('[data-area="1"]').click();
  const frame = viewer.locator('.viewer-frame');
  if (!await frame.evaluate(el => el.scrollLeft > 0)) fail('workshop zoom did not pan');
  await tab.mouse.click(1, 1);
  await viewer.waitFor({ state: 'detached' });
  // Confirm the shortcut still works once the viewer is closed.
  await tab.keyboard.press('/');
  if (!await search.isVisible()) return fail('search shortcut unavailable after closing the viewer');
  await search.locator('.hits a').first().waitFor();
  await tab.keyboard.press('Escape');
  await search.waitFor({ state: 'detached' });
}

async function checkReading(tab, fail) {
  const link = tab.locator('article h3[id] .permalink').first();
  const target = await link.evaluate(a => a.parentElement.id);
  await tab.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copiedUrl = text; } } });
  });
  await link.click();
  const url = new URL(tab.url());
  url.hash = target;
  if (await tab.evaluate(() => window.copiedUrl) !== url.href) fail('incorrect section link');
  await tab.goto(url.href);
  await tab.waitForFunction(() => document.querySelector('.contents [aria-current="location"]'));
  if (!await link.evaluate(a => a.parentElement.getBoundingClientRect().top >= document.querySelector('aside').getBoundingClientRect().bottom - 1)) {
    fail('mobile table of contents covers the heading');
  }
  await tab.locator('.contents summary').click();
  await tab.keyboard.press('Escape');
  if (!await tab.locator('.contents summary').evaluate(e => !e.parentElement.open && document.activeElement === e)) {
    fail('mobile table of contents did not dismiss and restore focus');
  }
}

async function check(base) {
  function local(url) {
    return url.origin === base.origin && !url.username && !url.password &&
      url.pathname.startsWith(base.pathname);
  }
  function pageKey(url) {
    return url.pathname === base.pathname ? 'index.html' : url.pathname.slice(base.pathname.length);
  }
  function resourceName(url) {
    if (!local(url)) return '[outside site]';
    const name = pageKey(url);
    return /^[a-z0-9._/-]{1,120}$/i.test(name) ? name : '[local file]';
  }
  const options = { headless: true, args: ['--disable-background-networking'] };
  if (process.env.CHROME_BIN) options.executablePath = process.env.CHROME_BIN;
  else if (!existsSync(chromium.executablePath()) && existsSync('/usr/bin/google-chrome')) {
    options.executablePath = '/usr/bin/google-chrome';
  }
  const browser = await chromium.launch(options);
  let linkCount = 0;
  try {
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: width < 500 ? 812 : 960 },
        serviceWorkers: 'block', reducedMotion: 'reduce'
      });
      const ids = new Map(), links = [];
      let source = 'site/' + width;
      const fail = message => errors.add(source + ': ' + message);
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (local(url) || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        fail('blocked out-of-site ' + route.request().resourceType());
        return route.abort();
      });
      if (context.routeWebSocket) await context.routeWebSocket('**/*', socket => {
        fail('blocked WebSocket');
        return socket.close();
      });
      context.on('requestfailed', req => {
        const url = new URL(req.url());
        if (local(url)) fail('request failed for ' + resourceName(url));
      });
      context.on('response', res => {
        const url = new URL(res.url());
        if (res.status() >= 400) fail('HTTP ' + res.status() + ' for ' + resourceName(url));
        if (res.status() >= 300 && res.status() < 400 && res.status() !== 304) {
          const location = res.headers().location;
          if (location && !local(new URL(location, url))) fail('out-of-site redirect');
        }
      });
      const tab = await context.newPage();
      tab.setDefaultTimeout(15000);
      tab.on('pageerror', () => fail('uncaught JavaScript exception'));
      for (const file of pages) {
        source = file + '/' + width;
        const before = errors.size;
        try {
          const res = await tab.goto(new URL(file, base).href, { waitUntil: 'load' });
          if (!res?.ok() || !local(new URL(tab.url()))) {
            fail('navigation failed');
            continue;
          }
          const report = await tab.evaluate(async () => {
            const issues = [], assets = [];
            if (document.body.dataset.page === 'guides') {
              const first = document.querySelector('article h2');
              if (first?.id !== 'desktop' || document.querySelector('.contents nav a')?.hash !== '#desktop') {
                issues.push('desktop setup is not the first guide');
              }
            }
            if (document.body.dataset.page === 'home' && document.querySelector('.card')?.hash !== '#desktop') {
              issues.push('desktop setup is not the first guide card');
            }
            const imgs = [...document.images];
            await Promise.all(imgs.map(async img => {
              img.loading = 'eager';
              try { await img.decode(); } catch { issues.push('image decode failed'); }
              if (!img.naturalWidth) issues.push('image has no intrinsic width');
            }));
            await Promise.all([...document.fonts].map(async font => {
              try { await font.load(); } catch { issues.push('font load failed'); }
            }));
            await document.fonts.ready;
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const collect = (selector, attribute) => {
              for (const element of document.querySelectorAll(selector)) {
                const value = element.getAttribute(attribute);
                if (value && !value.startsWith('#')) assets.push(new URL(value, document.baseURI).href);
              }
            };
            collect('script[src],img[src]', 'src');
            collect('link[rel~="icon"],link[rel="stylesheet"],link[rel="preload"],link[rel="modulepreload"],link[rel="apple-touch-icon"],image[href],use[href]', 'href');
            for (const element of document.querySelectorAll('link[rel=stylesheet]')) {
              if (!element.sheet && !element.disabled) issues.push('stylesheet unavailable');
            }
            function readRules(rules, parent) {
              for (const rule of rules) {
                if (rule.cssRules) readRules(rule.cssRules, parent);
                for (const match of (rule.style?.cssText || '').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
                  const value = match[1].trim();
                  if (value && !value.startsWith('#')) assets.push(new URL(value, parent).href);
                }
              }
            }
            for (const sheet of document.styleSheets) {
              try { readRules(sheet.cssRules, sheet.href || document.baseURI); }
              catch { issues.push('stylesheet rules unreadable'); }
            }
            const anchors = [...document.querySelectorAll('[id]')].map(e => e.id).filter(Boolean);
            if (new Set(anchors).size !== anchors.length) issues.push('duplicate id');
            for (const e of document.querySelectorAll('a[name]')) anchors.push(e.name);
            const hrefs = [...document.querySelectorAll('a[href],area[href]')].map(e => {
              try { return new URL(e.getAttribute('href'), document.baseURI).href; }
              catch { issues.push('malformed hyperlink'); return ''; }
            }).filter(Boolean);
            const viewport = document.documentElement.clientWidth;
            const extent = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
            if (extent > viewport + 1) issues.push('horizontal overflow ' + extent + 'px vs ' + viewport + 'px');
            if (!document.body.innerText.trim()) issues.push('empty document');
            return { anchors, hrefs, assets: [...new Set(assets)], issues, viewport, extent };
          });
          for (const issue of report.issues) fail(issue);
          ids.set(file, new Set(report.anchors));
          for (const href of report.hrefs) {
            const url = new URL(href);
            if (url.protocol === 'javascript:') fail('javascript: hyperlink');
            if (url.origin !== base.origin) continue;
            if (!local(url)) { fail('link outside base path'); continue; }
            links.push({ source, url });
          }
          for (const href of report.assets) {
            const url = new URL(href);
            if (['data:', 'blob:'].includes(url.protocol)) continue;
            if (!local(url)) { fail('non-local asset'); continue; }
            url.hash = '';
            resources.set(url.href, source);
          }
          if (file === 'index.html' || file === 'en.html') {
            await checkViewer(tab, fail).catch(() => fail('screenshot viewer interaction failed'));
          }
          if (width === 375 && /^(guides|reference)/.test(file)) {
            await checkReading(tab, fail).catch(() => fail('mobile section navigation failed'));
          }
          console.log((errors.size === before ? 'OK' : 'FAIL') + ' ' + source +
            ' width=' + report.extent + ' ids=' + report.anchors.length + ' links=' + report.hrefs.length);
        } catch { fail('navigation or DOM check failed'); }
      }
      for (const item of links) {
        source = item.source;
        const url = item.url;
        const target = pageKey(url);
        linkCount++;
        if (ids.has(target)) {
          if (!url.hash || url.hash === '#top') continue;
          try {
            const fragment = decodeURIComponent(url.hash.slice(1));
            if (!ids.get(target).has(fragment)) {
              const name = /^[\p{L}\p{M}\p{N}_.-]{1,120}$/u.test(fragment) ? '#' + fragment : '[fragment]';
              fail('missing anchor ' + target + name);
            }
          } catch { fail('invalid anchor encoding'); }
        } else {
          url.hash = '';
          resources.set(url.href, source);
        }
      }
      // Reproduce slow navigation. The persisted theme must work even before the
      // deferred script has arrived, including after switching languages.
      if (width === 768) {
        source = 'platform picker';
        for (const [platform, expected] of [['MacIntel','macOS'],['Win32','Windows'],['Linux x86_64','Linux'],['iPhone','']]) {
          const sample = await context.newPage();
          sample.setDefaultTimeout(5000);
          await sample.addInitScript(id => {
            Object.defineProperty(navigator, 'platform', { value: id });
            Object.defineProperty(navigator, 'userAgentData', { value: undefined });
          }, platform);
          await sample.goto(new URL('index.html', base).href);
          const direct = (await sample.locator('[data-suggest]').getAttribute('href')).endsWith('.deb');
          if (direct !== (expected === 'Linux')) fail('wrong download for ' + platform);
          await sample.locator('.get-app').click();
          const activeSystem = () => sample.evaluate(() =>
            document.querySelector('[data-platform][aria-pressed=true]')?.dataset.platform || '');
          if (await activeSystem() !== expected) fail('detection failed for ' + platform);
          for (const os of ['Windows','macOS','Linux']) {
            await sample.locator('[data-platform="' + os + '"]').click();
            if (await activeSystem() !== os || (await sample.locator('dialog .package').isVisible()) !== (os === 'Linux')) {
              fail('manual selection failed for ' + os);
            }
          }
          await sample.close();
        }
        source = 'initial theme';
        await tab.goto(new URL('index.html', base).href);
        await tab.locator('.theme').click();
        await tab.route('**/assets/site.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
        for (const file of pages) {
          await tab.goto(new URL(file, base).href);
          const dark = await tab.evaluate(() => {
            const root = getComputedStyle(document.documentElement);
            return root.colorScheme === 'dark' && root.backgroundColor === 'rgb(28, 26, 21)' &&
              getComputedStyle(document.body).backgroundColor === root.backgroundColor;
          });
          if (!dark) fail('light flash before site.js on ' + file);
        }
        await tab.evaluate(() => localStorage.setItem('sepia-docs-theme', 'light'));
        await tab.goto(new URL('index.html', base).href);
        if (await tab.evaluate(() => getComputedStyle(document.documentElement).colorScheme !== 'light')) {
          fail('explicit light theme lost');
        }
      }
      await context.close();
    }
    // Probe local files, including styles and images not used at the tested breakpoints.
    const probes = await browser.newContext({ serviceWorkers: 'block' });
    for (const [href, source] of resources) {
      const url = new URL(href);
      try {
        const res = await probes.request.get(href, { maxRedirects: 0, timeout: 10000 });
        const type = res.headers()['content-type'] || '';
        if (!res.ok() || (/text\/html/i.test(type) && /\.(css|m?js|woff2?|otf|ttf|svg|png|jpe?g|webp|avif|ico)$/i.test(url.pathname))) {
          errors.add(source + ': missing or invalid file ' + resourceName(url) + ' HTTP ' + res.status());
        }
        await res.dispose();
      } catch { errors.add(source + ': file probe failed for ' + resourceName(url)); }
    }
    await probes.close();
  } finally { await browser.close(); }
  for (const error of errors) console.error('FAIL ' + error);
  console.log(pages.length * widths.length + ' page checks, ' + linkCount + ' internal links, ' +
    resources.size + ' local files, ' + errors.size + ' errors');
  if (errors.size) process.exitCode = 1;
}

let base;
try { base = new URL(process.argv[2]); } catch {}
if (!base || !['http:', 'https:'].includes(base.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password ||
    !base.pathname.endsWith('/') || base.search || base.hash) {
  console.error('Usage: node website/check.cjs http://127.0.0.1:8000/sepia/');
  process.exitCode = 2;
} else {
  check(base).catch(() => {
    console.error('Browser check aborted. Check the local server and Chromium installation (CHROME_BIN).');
    process.exitCode = 2;
  });
}
