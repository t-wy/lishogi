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

const bodyAttrs = ` class="wood coords-out" data-static="true"${
  isDev ? ' data-dev="true"' : ''
} data-asset-url="." data-asset-version="static" data-theme="wood" data-board-theme="wood" data-piece-set="ryoko_1kanji" data-chu-piece-set="ryoko_1kanji" data-kyo-piece-set="ryoko_1kanji" data-dobutsu-piece-set="dobutsu" data-sound-set="shogi" data-clock-sound-set="system" data-notation="0" data-color-name="0"`;

function stylesheet(href: string, id?: string): string {
  return `<link rel="stylesheet"${id ? ` id="${id}"` : ''} href="${escapeHtml(href)}">`;
}

function script(src: string, defer = true): string {
  return `<script${defer ? ' defer' : ''} src="${escapeHtml(src)}"></script>`;
}

const holodoriScript = `<script>if(new URLSearchParams(location.search).has('holodori')&&/(analysis|editor)\\/(dobutsu4x4|dobutsu)(\\/|$)/.test(location.pathname)){document.body.classList.add('holodori');document.body.dataset.dobutsuPieceSet='holodori';var s=document.getElementById('dobutsu-piece-sprite');if(s)s.href=${jsString(asset('piece-css/dobutsu/holodori.css'))};}</script>`;

// Embedded strings are written by document.write in the 404 fallback; escape
// closing script tags so the inline dispatcher is not terminated early.
function jsString(value: string): string {
  return JSON.stringify(value).replace(/<\//g, '<\\/');
}

const initScript =
  '<script>window.lishogi={ready:new Promise(r=>document.addEventListener("DOMContentLoaded",r)),modulesData:{}};</script>';

const analysisStyle = stylesheet(asset(`css/analyse.free.${cssExt}.css`));
const editorStyle = stylesheet(asset(`css/editor.${cssExt}.css`));
const preloadDobutsu = `<link rel="preload" href="${escapeHtml(
  asset('images/boards/dobutsu.png'),
)}" as="image">`;

const sharedStyles = () =>
  [
    stylesheet(asset(`css/common.variables.${cssExt}.css`)),
    stylesheet(asset(`css/misc.site.${cssExt}.css`)),
    stylesheet(asset('piece-css/standard/ryoko_1kanji.css'), 'piece-sprite'),
    stylesheet(asset('piece-css/chushogi/ryoko_1kanji.css'), 'chu-piece-sprite'),
    stylesheet(asset('piece-css/kyotoshogi/ryoko_1kanji.css'), 'kyo-piece-sprite'),
    stylesheet(asset('piece-css/dobutsu/dobutsu.css'), 'dobutsu-piece-sprite'),
  ].join('\n  ');

const vendorScripts = (defer = true) =>
  [
    script(asset('vendors/jquery/jquery.min.js'), defer),
    script(asset('vendors/howler/howler.core.min.js'), defer),
    script(asset('vendors/jquery-powertip/jquery.powertip.min.js'), defer),
    script(asset('i18n/core/en-GB.js'), defer),
    script(asset(`js/lishogi.site${jsSuffix}.js`), defer),
  ].join('\n  ');

const analysisModule = asset(`js/lishogi.analyse.static${jsSuffix}.js`);
const editorModule = asset(`js/lishogi.editor.static${jsSuffix}.js`);

function page(
  title: string,
  extraHead: string,
  body: string,
  vendor: string,
  moduleScript: string,
): string {
  return `<!doctype html>
<html lang="en"${pageStyle}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <base href="${escapeHtml(baseHref)}">
  <title>${escapeHtml(title)}</title>
  ${initScript}
  ${sharedStyles()}
  ${extraHead}
</head>
<body${bodyAttrs}>
  ${holodoriScript}
${body}
  ${vendor}
  ${moduleScript}
</body>
</html>
`;
}

function analysisBody(): string {
  const variantLinks = variants
    .map(v => `<a href="analysis/${v}"><span class="inner">${v}</span></a>`)
    .join('\n        ');

  return `  <div id="main-wrap">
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
  <a id="reconnecting" class="link text"></a>`;
}

function editorBody(): string {
  return `  <main id="editor-app">
    <div class="board-editor-wrap">
      <div class="board-editor main-v-standard">
        <div class="spare spare-top"></div>
        <div class="main-board v-standard"></div>
        <div class="spare spare-bottom"></div>
        <div class="actions"></div>
      </div>
      <div class="board-editor-interface">
        <div class="links"></div>
        <div class="underboard"></div>
      </div>
    </div>
  </main>`;
}

function analysisPage(): string {
  return page(
    'Analysis | lishogi',
    `${analysisStyle}\n  ${preloadDobutsu}`,
    analysisBody(),
    vendorScripts(),
    script(analysisModule),
  );
}

function editorPage(): string {
  return page(
    'Board editor | lishogi',
    `${editorStyle}\n  ${preloadDobutsu}`,
    editorBody(),
    vendorScripts(),
    script(editorModule),
  );
}

// GitHub Pages serves the catch-all document for deep links. Dispatch by path
// so analysis URLs keep the engine bootstrap and editor URLs do not load it.
function fallbackPage(): string {
  const kindScript = `<script>window.__lishogiStaticPage=/(^|\\/)editor(\\/|$)/.test(location.pathname)?'editor':'analysis';document.title=window.__lishogiStaticPage==='editor'?'Board editor | lishogi':'Analysis | lishogi';</script>`;
  const conditionalCss = `<script>document.write(window.__lishogiStaticPage==='editor'?${jsString(editorStyle)}:${jsString(analysisStyle)});</script>`;
  const conditionalBody = `<script>document.write(window.__lishogiStaticPage==='editor'?${jsString(editorBody())}:${jsString(analysisBody())});</script>`;
  const conditionalModule = `<script>document.write(window.__lishogiStaticPage==='editor'?${jsString(
    script(editorModule, false),
  )}:${jsString(script(analysisModule, false))});</script>`;

  return page(
    'lishogi',
    `${kindScript}\n  ${conditionalCss}\n  ${preloadDobutsu}`,
    conditionalBody,
    vendorScripts(false),
    conditionalModule,
  );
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
<body><a href="${escapeHtml(target)}">Analysis</a> · <a href="editor/">Board editor</a></body>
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

  await fs.mkdir(path.join(outDir, 'analysis'), { recursive: true });
  await fs.mkdir(path.join(outDir, 'editor'), { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outDir, 'analysis/index.html'), analysisPage()),
    fs.writeFile(path.join(outDir, 'editor/index.html'), editorPage()),
    fs.writeFile(path.join(outDir, '404.html'), fallbackPage()),
    fs.writeFile(path.join(outDir, 'index.html'), indexPage()),
    fs.writeFile(path.join(outDir, 'sw.js'), serviceWorker()),
  ]);

  console.log(`Wrote static analysis and editor site to ${outDir}`);
  console.log(`Base path: ${basePath || '/'}`);
}

await main();
