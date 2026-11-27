import { initialSfen, makeSfen, parseSfen } from 'shogiops/sfen';
import { parseUsi } from 'shogiops/util';
import type { AnalyseData, AnalyseOpts } from './interfaces';

type Rules = Parameters<typeof initialSfen>[0];

const variants = [
  'standard',
  'minishogi',
  'chushogi',
  'annanshogi',
  'kyotoshogi',
  'checkshogi',
  'dobutsu',
  'dobutsu4x4',
] as const satisfies readonly Rules[];

const variantNames: Record<string, string> = {
  standard: 'Standard',
  minishogi: 'Minishogi',
  chushogi: 'Chūshogi',
  annanshogi: 'Annanshogi',
  kyotoshogi: 'Kyotoshogi',
  checkshogi: 'Check shogi',
  dobutsu: 'Dōbutsu shogi',
  dobutsu4x4: 'Dōbutsu shogi 4×4',
};

function isVariantKey(value: string | undefined): value is Rules {
  return !!value && (variants as readonly string[]).includes(value);
}

function decodePosition(value: string): string {
  try {
    return decodeURIComponent(value).replace(/_/g, ' ').trim();
  } catch {
    return value.replace(/_/g, ' ').trim();
  }
}

function colorFromSfen(sfen: string): Color {
  return sfen.split(' ')[1] === 'w' ? 'gote' : 'sente';
}

function oppositeColor(color: Color): Color {
  return color === 'sente' ? 'gote' : 'sente';
}

function colorFromParam(value: string | null): Color | undefined {
  if (value === 'sente' || value === 'b') return 'sente';
  if (value === 'gote' || value === 'w') return 'gote';
  return undefined;
}

function nodeId(ply: number): string {
  return Math.min(ply, 1295).toString(36).padStart(2, '0').slice(-2);
}

function player(color: Color) {
  return {
    id: '',
    name: '?',
    color,
    onGame: true,
    gone: false,
    version: 0,
  };
}

function urlParts(): string[] {
  const marker = '/analysis';
  const index = location.pathname.indexOf(marker);
  if (index < 0) return [];
  return location.pathname
    .slice(index + marker.length)
    .split('/')
    .filter(Boolean);
}

export function makeStaticUrlsRelative(): void {
  const xhr = window.lishogi.xhr;
  const original = xhr.urlWithParams;
  xhr.urlWithParams = (base, params) => {
    const url = original(base, params);
    return url.startsWith('/') ? `.${url}` : url;
  };
}

export function buildStaticOpts(): AnalyseOpts {
  const params = new URLSearchParams(location.search);
  const parts = urlParts();
  const variantKey: Rules = isVariantKey(parts[0]) ? parts[0] : 'standard';
  const pathSfen = parts.length > 1 ? decodePosition(parts.slice(1).join('/')) : '';
  const querySfen = params.get('sfen');
  const defaultSfen = initialSfen(variantKey);
  let startSfen = pathSfen || (querySfen ? decodePosition(querySfen) : '') || defaultSfen;

  let parsed = parseSfen(variantKey, startSfen, false);
  if (parsed.isErr) {
    startSfen = defaultSfen;
    parsed = parseSfen(variantKey, startSfen, false);
  }
  if (parsed.isErr) throw parsed.error;

  let position = parsed.unwrap();
  const treeParts: Tree.Node[] = [
    { id: '', ply: 0, sfen: startSfen, children: [], check: position.isCheck() },
  ];

  const usis = (params.get('moves') || '').split('_').filter(Boolean).slice(0, 300);

  for (const usi of usis) {
    const move = parseUsi(usi);
    if (!move || !position.isLegal(move)) break;
    position = position.play(move);
    treeParts.push({
      id: nodeId(treeParts.length),
      ply: treeParts.length,
      usi,
      sfen: makeSfen(position),
      children: [],
      check: position.isCheck(),
    });
  }

  const finalSfen = makeSfen(position);
  const plies = treeParts.length - 1;
  const orientation = colorFromParam(params.get('color')) ?? colorFromSfen(startSfen);

  const data = {
    game: {
      id: 'synthetic',
      status: { id: 10, name: 'created' },
      player: colorFromSfen(finalSfen),
      plies,
      startedAtStep: 1,
      startedAtPly: 1,
      source: 'api',
      variant: { key: variantKey, name: variantNames[variantKey] ?? variantKey },
      initialSfen: startSfen,
      sfen: finalSfen,
      perf: variantKey,
    },
    player: player(orientation),
    opponent: player(oppositeColor(orientation)),
    orientation,
    takebackable: false,
    moretimeable: false,
    userAnalysis: true,
    treeParts,
    evalPut: false,
    path: plies,
    pref: {
      animationDuration: 150,
      coords: 1,
      moveEvent: 2,
      resizeHandle: 1,
      highlightLastDests: true,
      highlightCheck: true,
      squareOverlay: true,
      destination: true,
      dropDestination: true,
    },
  } as unknown as AnalyseData;

  return {
    mode: 'analyse',
    data,
    embed: false,
    static: true,
    userId: null,
    socketVersion: 0,
    socketSend: () => {},
    chat: undefined,
  } as AnalyseOpts;
}
