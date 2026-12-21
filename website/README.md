# Sepia documentation

[Français](https://socialgouv-opensource.github.io/sepia/) · [English](https://socialgouv-opensource.github.io/sepia/en.html)

The site is static. The main branch contains the source. GitHub Pages serves the root of the separate `gh-pages` branch. Changes to `main` alone leave the published site unchanged.

## Desktop downloads

The header opens the platform picker on every page. The home page links directly to the Linux package when the browser reports Linux x86-64. Mobile visitors and ambiguous platforms can select a target manually. The browser does the detection locally.

Publish and verify each release asset before enabling its link. The preview tag and package filename are in [build.mjs](build.mjs). Update [the desktop guide](quickstart.json) and the [main README](../README.md) with the same version. The macOS and Windows panels currently link to the release list. When installers are available, keep the platform and architecture choices available even when a browser supplies a hint.

The page head restores the theme and paints the document background before any external asset loads. Keep that initialization synchronous. The browser checks exercise the platform picker and reload the pages with the deferred script withheld.

## Screenshots and navigation

The home page screenshot and its caption open a native dialog. Both links point to the original WebP when JavaScript is unavailable. The app screenshots share a 1536 × 1050 layout. If that layout changes, update the highlighted regions in [style.css](assets/style.css) and the corresponding zoom centers in [site.js](assets/site.js). Test all four areas in each language. The tour starts at the conversation tabs, followed by projects, the Workshop and the proposed change.

Use fictional sessions for all captures. For the main image, link Dark theme with Keyboard navigation and keep Quick search independent. For the detailed walkthrough, start Invitation and Review, capture the tabs before linking, then open **Session → Linked sessions**. Capture the recipient list, the consent prompt, the linked tabs, a received message and the remaining allowance. Switch the app language for the French set. Use the same WebP dimensions in the markup and verify the images in the zoom dialog.

The development preview notice applies to both the tabs and message walkthroughs. Update it along with the main README once a published desktop package includes both features.

Guide and reference headings include links to individual sections. Keep their IDs stable when editing titles so that shared links keep working.

The [Studio comparison](studio.mjs) shows the default desktop layout alongside four gallery presets. Capture the same fictional session at 1536 × 1050 for every preset, language and theme. Keep the window size and scroll position fixed so the slider lines up. The dark images use `studio-{preset}-{lang}.webp` and the light ones use `studio-{preset}-light-{lang}.webp`. Verify all four presets with the slider, zoom and keyboard in both themes.

The [search palette and theme selector](tools.mjs) use local assets. The automatic setting follows the system, including changes while the page is open. [Reading helpers](reading.mjs) render callouts, keyboard shortcuts and links between guides. [Syntax highlighting](highlight.mjs) runs on the rendered HTML so that copying a snippet still gives the original text.

## Edit

- Edit [GUIDE.fr.md](../GUIDE.fr.md) and [GUIDE.md](../GUIDE.md) together. The reference renderer uses the order of the chapters to link translations.
- Edit [quickstart.json](quickstart.json) for the walkthroughs. Keep the desktop app first, followed by workflows you can complete in the GUI. Set `technical` on the source and terminal guides. Use `**label**` for visible controls, `prompt` for a copyable message and `code` for shell commands. Preserve old steps with an explicit `anchor` if you move them.
- [examples.json](examples.json) pairs each request with a way to check the answer, a follow-up message and a related guide. Keep the same IDs in both languages. The [terminal commands](commands.mjs) remain available from the technical guides, the reference and the search palette.
- The reference displays GUI chapters first. Translated IDs follow the source order. The inserted sessions chapter uses its own paragraph IDs to preserve links to older chapters. The walkthroughs in [build.mjs](build.mjs) and the commands link to chapters by their English heading IDs.
- [build.mjs](build.mjs) renders both languages and builds the local search indexes. [assets/](assets/) contains the fonts, illustrations, stylesheet and browser code.

## Preview

Run these commands from the repository root in Devbox. Skip the first one if you have already run `task setup`.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node website/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory .scratch/pages
```

Open [the local site](http://127.0.0.1:8000/sepia/). With the server running, use a second terminal to check the pages, navigation targets and assets at three viewport widths. The check uses Playwright with a local Chromium or Google Chrome. Set `CHROME_BIN` to select an executable.

```sh
node website/check.cjs http://127.0.0.1:8000/sepia/
```

## Publish an update

Use a fresh clone of the deployment branch for each publication. Review the generated files, including the text in both search indexes. Remove obsolete files from the deployment clone if you renamed an asset or page.

```sh
destination=$(mktemp -d)
git clone --branch gh-pages --single-branch https://github.com/SocialGouv-OpenSource/sepia.git "$destination"
cp -R .scratch/pages/sepia/. "$destination/"
git -C "$destination" add --all
git -C "$destination" diff --cached --stat
```

After reviewing the staged changes, commit and push in that same shell.

```sh
git -C "$destination" commit -m "Update Sepia documentation"
git -C "$destination" push origin gh-pages
```

Check the [Pages deployment](https://github.com/SocialGouv-OpenSource/sepia/deployments) and both published home pages. The empty `.nojekyll` file keeps the generated HTML intact.

## Assets

The Latin subsets of Bricolage Grotesque, DM Sans and IBM Plex Mono were packaged by Fontsource. Their SIL Open Font Licenses are bundled alongside the font files. The [mascot](assets/sepia.webp) and its night, reading, empty search and sleeping variants were created for Sepia with the built-in OpenAI image generator. The logo, ink drawings and paper texture use SVG.
