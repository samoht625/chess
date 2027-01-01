import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Turns the website's page into the app's page: the iOS entry, a fixed scale and no web metadata. */
export function appPage(html: string) {
  const entry = '<script type="module" src="/src/main.tsx"></script>';
  if (!html.includes(entry)) throw new Error('entry script not found in index.html');
  return html
    .replace(/[ \t]*<(?:meta name="(?:description|apple-mobile)|link )[^>]*>\n?/g, '')
    .replace(/[ \t]*<script id="site-pages">[\s\S]*?<\/script>\n?/, '')
    .replace(/<title>.*<\/title>/, '<title>Tiny Chess</title>')
    .replace('<html lang="en">', '<html lang="en" data-native="ios">')
    .replace('initial-scale=1,', 'initial-scale=1, maximum-scale=1, user-scalable=no,')
    .replace(entry, '<script type="module" src="/src/ios/main.tsx"></script>');
}

const ENGINE = 'public/assets/engine';

const LICENCES: [string, string][] = [
  ['Tiny Chess\nIncludes Stockfish.js by Nathan Rugg and Chess.com, based on Stockfish by T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other contributors.', 'LICENSE'],
  ['chess.js', 'node_modules/chess.js/LICENSE'],
  ['React', 'node_modules/react/LICENSE'],
  ['Geist font', 'node_modules/@fontsource-variable/geist/LICENSE'],
];

const app: Plugin = {
  name: 'tinychess-app',
  transformIndexHtml: { order: 'pre', handler: appPage },
  generateBundle() {
    for (const file of readdirSync(ENGINE)) {
      this.emitFile({ type: 'asset', fileName: `assets/engine/${file}`, source: readFileSync(`${ENGINE}/${file}`) });
    }
    const source = LICENCES.map(([name, file]) => `${name}\n${'='.repeat(40)}\n\n${readFileSync(file, 'utf8').trim()}`).join('\n\n\n');
    this.emitFile({ type: 'asset', fileName: 'licenses/licenses.txt', source: `${source}\n` });
  },
};

export default defineConfig({
  plugins: [app, react()],
  // The shell serves the bundle from the root of its own scheme, so absolute paths work as on the web.
  base: '/',
  publicDir: false,
  build: { outDir: 'ios/Game', emptyOutDir: true, target: 'safari18' },
});
