import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error — plain ESM, shared with scripts/writing-sync.mjs
import { render } from './scripts/writing-render.mjs';

/** One English biography, read out of src/bios.ts as it is written there. */
function englishBiography(len: '50' | '150' | '300'): string {
  const src = readFileSync('src/bios.ts', 'utf8');
  const en = src.slice(src.indexOf('  en: {'), src.indexOf('  es: {'));
  // Either quote style, so reformatting bios.ts does not break the build
  const match = new RegExp(`'${len}':\\s*\\n?\\s*(['"])(.*?)\\1,\\n`, 's').exec(en);
  if (!match) throw new Error(`bios.ts: could not read the English ${len} word biography`);

  return match[2]
    .replace(/\\n/g, '\n')
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"');
}

/**
 * Two things on the page are the English biography: the structured data's
 * description, which is the 150, and the panel the language and length
 * buttons start on, which is the 50.
 *
 * Both used to be copies pasted in by hand, and the JSON-LD one drifted the
 * first time the biography changed — the page said she produces and the
 * structured data still did not. They are filled from src/bios.ts at build
 * time instead, so neither can disagree with the biography it quotes, and a
 * build fails loudly if one cannot be found rather than shipping an empty
 * description or an empty panel.
 *
 * The panel is what a visitor with no JavaScript reads, and the only bio a
 * crawler that runs none will ever see, so it has to be in the document.
 */
function biographies(): Plugin {
  const DESCRIPTION = '__BIO_EN_150__';
  const PANEL = '__BIO_EN_50__';

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return {
    name: 'gumgo-biographies',
    transformIndexHtml(html) {
      if (html.includes(DESCRIPTION)) {
        const text = englishBiography('150').replace(/\s+/g, ' ').trim();
        // It lands inside a JSON string, so it is escaped as one
        html = html.replace(DESCRIPTION, JSON.stringify(text).slice(1, -1));
      }

      if (html.includes(PANEL)) {
        // .bio is white-space: pre-line, so real newlines are paragraph breaks
        html = html.replace(PANEL, escapeHtml(englishBiography('50')));
      }

      return html;
    },
  };
}

/**
 * The three most recent pieces she has written at local body.
 *
 * The build does not go to local body. It reads src/writing.json, which is
 * committed, and that file is refreshed once an hour by .github/workflows/
 * writing.yml running `npm run writing:sync`. One scheduled job is the only
 * thing on this project that ever asks local body for anything, so the rate
 * is a schedule rather than a consequence of how often someone pushes — and
 * a build is hermetic: it cannot be slowed, changed or broken by another
 * site being slow, down or rebuilt.
 *
 * It is not fetched in the visitor's browser either: that would need another
 * origin in the CSP's connect-src, would wait on that origin before showing
 * anything, and would show a crawler that runs no JavaScript nothing at all.
 *
 * A missing or unreadable snapshot fails the build by name rather than
 * shipping a section with a heading and nothing under it.
 */
function writing(): Plugin {
  const TOKEN = '<!--__WRITING__-->';

  return {
    name: 'gumgo-writing',

    transformIndexHtml(html) {
      if (!html.includes(TOKEN)) return html;

      let data;
      try {
        data = JSON.parse(readFileSync('src/writing.json', 'utf8'));
      } catch (error) {
        throw new Error(`src/writing.json could not be read — run npm run writing:sync (${String(error)})`);
      }

      return html.replace(TOKEN, render(data));
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [biographies(), writing()],
  build: {
    // index.html emits no <link rel="modulepreload">, so Vite's polyfill for it
    // was shipping a MutationObserver that watched for tags that never appear.
    modulePreload: { polyfill: false },
    // One entry, no dynamic imports — a manifest and sourcemaps would only add
    // files nobody fetches.
    target: 'es2022',
  },
});
