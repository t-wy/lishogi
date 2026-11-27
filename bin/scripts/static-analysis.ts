import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '../..');
const publicDir = path.join(rootDir, 'public');
const outDir = process.env.OUT_DIR
  ? path.resolve(process.env.OUT_DIR)
  : path.join(rootDir, 'static-site');
const basePath = normalizeBase(process.env.BASE_PATH ?? '');

const variants = [
  'standard',
  'minishogi',
  'chushogi',
  'annanshogi',
  'kyotoshogi',
  'checkshogi',
  'dobutsu',
  'dobutsu4x4',
];

function normalizeBase(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return !trimmed || trimmed === '/' ? '' : trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

const baseHref = `${basePath || ''}/`;
// The Scala layout supplies this from ctx.zoom (default 90). Without it the
// uniboard sizing variables become invalid and the board uses a much narrower layout.
const pageStyle = ' style="--zoom:90"';
const asset = (file: string) => `assets/_static/${file}`;
const cssExt = (await exists(path.join(publicDir, 'css/misc.site.min.css'))) ? 'min' : 'dev';
const jsSuffix = (await exists(path.join(publicDir, 'js/lishogi.site.min.js'))) ? '.min' : '';
const isDev = jsSuffix === '';

function stylesheet(href: string, id?: string): string {
  return `<link rel="stylesheet"${id ? ` id="${id}"` : ''} href="${escapeHtml(href)}">`;
}

function script(src: string): string {
  return `<script defer src="${escapeHtml(src)}"></script>`;
}

function analysisPage(): string {
  const variantLinks = variants
    .map(v => `<a href="analysis/${v}"><span class="inner">${v}</span></a>`)
    .join('\n        ');

  return `<!doctype html>
<html lang="en"${pageStyle}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <base href="${escapeHtml(baseHref)}">
  <title>Analysis | lishogi</title>
  <script>window.lishogi={ready:new Promise(r=>document.addEventListener("DOMContentLoaded",r)),modulesData:{}};</script>
  ${stylesheet(asset(`css/common.variables.${cssExt}.css`))}
  ${stylesheet(asset(`css/misc.site.${cssExt}.css`))}
  ${stylesheet(asset('piece-css/standard/ryoko_1kanji.css'), 'piece-sprite')}
  ${stylesheet(asset('piece-css/chushogi/ryoko_1kanji.css'), 'chu-piece-sprite')}
  ${stylesheet(asset('piece-css/kyotoshogi/ryoko_1kanji.css'), 'kyo-piece-sprite')}
  ${stylesheet(asset('piece-css/dobutsu/dobutsu.css'), 'dobutsu-piece-sprite')}
  ${stylesheet(asset(`css/analyse.free.${cssExt}.css`))}
  <link rel="preload" href="${escapeHtml(asset('images/boards/dobutsu4x4.svg'))}" as="image">
</head>
<body class="wood coords-in" data-static="true"${
    isDev ? ' data-dev="true"' : ''
  } data-asset-url="." data-asset-version="static" data-theme="wood" data-board-theme="wood" data-piece-set="ryoko_1kanji" data-chu-piece-set="ryoko_1kanji" data-kyo-piece-set="ryoko_1kanji" data-dobutsu-piece-set="dobutsu" data-sound-set="shogi" data-clock-sound-set="system" data-notation="0" data-color-name="0">
  <div id="main-wrap">
    <main class="analyse">
      <aside class="analyse__side">
        <div class="mselect">
          <input type="checkbox" id="mselect-analyse-variant" class="mselect__toggle fullscreen-toggle">
          <label for="mselect-analyse-variant" class="mselect__label"><span class="text"><span class="inner">Variants</span></span></label>
          <label for="mselect-analyse-variant" class="fullscreen-mask"></label>
          <nav class="mselect__list">
        ${variantLinks}
          </nav>
        </div>
      </aside>
      <div class="analyse__board"></div>
      <div class="analyse__tools"></div>
      <div class="analyse__controls"></div>
    </main>
  </div>
  <a id="reconnecting" class="link text"></a>
  ${script(asset('vendors/jquery/jquery.min.js'))}
  ${script(asset('vendors/howler/howler.core.min.js'))}
  ${script(asset('vendors/jquery-powertip/jquery.powertip.min.js'))}
  ${script(asset('i18n/core/en-GB.js'))}
  ${script(asset(`js/lishogi.site${jsSuffix}.js`))}
  ${script(asset(`js/lishogi.analyse.static${jsSuffix}.js`))}
</body>
</html>
`;
}

function indexPage(): string {
  const target = 'analysis/';
  return `<!doctype html>
<html lang="en"${pageStyle}>
<head>
  <meta charset="utf-8">
  <base href="${escapeHtml(baseHref)}">
  <meta http-equiv="refresh" content="0; url=${escapeHtml(target)}">
  <title>Analysis | lishogi</title>
  <script>location.replace(${JSON.stringify(target)})</script>
</head>
<body><a href="${escapeHtml(target)}">Go to analysis</a></body>
</html>
`;
}

function serviceWorker(): string {
  return `const isolationHeaders = [
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Embedder-Policy', 'require-corp'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', event => {
  if (event.data === 'claim') event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).then(response => {
      if (!response || response.type === 'opaque') return response;
      const headers = new Headers(response.headers);
      for (const [name, value] of isolationHeaders) headers.set(name, value);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }),
  );
});
`;
}

async function main(): Promise<void> {
  if (!(await exists(path.join(publicDir, 'js/lishogi.site.js')))) {
    throw new Error('UI assets are missing. Run `pnpm ui:build` first.');
  }

  await fs.rm(outDir, { recursive: true, force: true });
  const assetsDir = path.join(outDir, 'assets/_static');
  await fs.mkdir(path.dirname(assetsDir), { recursive: true });
  await fs.cp(publicDir, assetsDir, { recursive: true });
  await fs.writeFile(path.join(outDir, '.nojekyll'), '');

  const analysis = analysisPage();
  await fs.mkdir(path.join(outDir, 'analysis'), { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outDir, 'analysis/index.html'), analysis),
    fs.writeFile(path.join(outDir, '404.html'), analysis),
    fs.writeFile(path.join(outDir, 'index.html'), indexPage()),
    fs.writeFile(path.join(outDir, 'sw.js'), serviceWorker()),
  ]);

  console.log(`Wrote static analysis site to ${outDir}`);
  console.log(`Base path: ${basePath || '/'}`);
}

await main();
