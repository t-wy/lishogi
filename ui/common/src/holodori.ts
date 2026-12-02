import type { State } from 'shogiground/state';
import type { DOMRectMap } from 'shogiground/types';

interface BoardGeometry {
  center: { x: number; y: number };
  scale: number;
  bounds: DOMRect;
}

let wrap: HTMLElement | undefined;
let boardElement: HTMLElement | undefined;
let activeState: State | undefined;
let center = { x: 0, y: 0 };
let scale = 1;
let unrotatedBounds = new DOMRect(0, 0, 0, 0);
let installed = false;
let observer: ResizeObserver | undefined;
const patchedStates = new WeakSet<State>();

export function isHolodoriVariant(variant: VariantKey): boolean {
  return variant === 'dobutsu' || variant === 'dobutsu4x4';
}

export function withHolodori(url: string, enabled: boolean): string {
  if (!enabled) return url;
  const hashAt = url.indexOf('#');
  const base = hashAt < 0 ? url : url.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  return `${base}${base.includes('?') ? '&' : '?'}holodori${hash}`;
}

function defineCoord(obj: object, key: string, value: number): void {
  try {
    Object.defineProperty(obj, key, { value, configurable: true, enumerable: true });
  } catch {
    // Touch objects are not writable in every browser; clientX/Y is enough.
  }
}

// The board wrap is rotated clockwise. Turn a viewport coordinate back through
// that rotation before Shogiground does its axis-aligned hit test. The scale
// keeps the rotated board inside its original slot.
function rotateEvent(e: Event): void {
  if (!wrap) return;
  // While a drag/draw gesture is active its document-level handlers must keep
  // receiving rotated coordinates even after the cursor leaves the board;
  // otherwise the dragged piece ghost jumps away from the cursor.
  const gestureActive = !!activeState?.draggable.current || !!activeState?.drawable.current;
  if (!gestureActive && !wrap.contains(e.target as Node)) return;

  const mouse = e as MouseEvent;
  if (typeof mouse.clientX === 'number' && typeof mouse.clientY === 'number') {
    const origX = mouse.clientX;
    const origY = mouse.clientY;
    const x = (origY - center.y) / scale;
    const y = -(origX - center.x) / scale;
    defineCoord(mouse, 'clientX', center.x + x);
    defineCoord(mouse, 'clientY', center.y + y);
    if (typeof mouse.pageX === 'number' && typeof mouse.pageY === 'number') {
      defineCoord(mouse, 'pageX', mouse.pageX + center.x + x - origX);
      defineCoord(mouse, 'pageY', mouse.pageY + center.y + y - origY);
    }
  }

  const touchEvent = e as TouchEvent;
  for (const list of [touchEvent.touches, touchEvent.targetTouches, touchEvent.changedTouches]) {
    if (!list) continue;
    for (const touch of Array.from(list)) {
      const origX = touch.clientX;
      const origY = touch.clientY;
      const x = (origY - center.y) / scale;
      const y = -(origX - center.x) / scale;
      defineCoord(touch, 'clientX', center.x + x);
      defineCoord(touch, 'clientY', center.y + y);
      if (typeof touch.pageX === 'number' && typeof touch.pageY === 'number') {
        defineCoord(touch, 'pageX', touch.pageX + center.x + x - origX);
        defineCoord(touch, 'pageY', touch.pageY + center.y + y - origY);
      }
    }
  }
}

// Turn a hand piece rect from the rotated viewport back into the unrotated
// board coordinate space used by Shogiground for hit testing and shape drawing.
function unrotateRect(rect: DOMRect): DOMRect {
  const dx = rect.left + rect.width / 2 - center.x;
  const dy = rect.top + rect.height / 2 - center.y;
  const x = center.x + dy / scale;
  const y = center.y - dx / scale;
  return new DOMRect(
    x - rect.height / (2 * scale),
    y - rect.width / (2 * scale),
    rect.height / scale,
    rect.width / scale,
  );
}

function unrotateRectMap<K extends string>(source: DOMRectMap<K>): DOMRectMap<K> {
  const result = new Map<K, DOMRect>();
  for (const [key, rect] of source) result.set(key, unrotateRect(rect));
  return result;
}

// The wrap's natural aspect ratio is measured once; the rotation and the
// viewport-cap logic never alter it, and re-measuring resets the slot sizing.
const naturalRatios = new WeakMap<HTMLElement, number>();
const lastSlotWidths = new WeakMap<HTMLElement, number>();

// Board cells are 11:12 (width:height). The slot's own padding-bottom encodes
// that for the layout it was authored in, which differs between the narrow
// (rows) and wide (columns) styles; deriving the wrap height from the board
// itself keeps the rotated board square-celled in every layout.
function boardDimensions(boardEl: HTMLElement): { files: number; ranks: number } | undefined {
  let files = 0;
  const ranks = new Set<string>();
  for (const square of Array.from(boardEl.querySelectorAll('sg-squares sq'))) {
    const key = (square as HTMLElement & { sgKey?: string }).sgKey;
    if (!key) continue;
    const file = Number.parseInt(key, 10);
    if (!Number.isNaN(file)) files = Math.max(files, file);
    if (key.length > 1) ranks.add(key[key.length - 1]);
  }
  return files && ranks.size ? { files, ranks: ranks.size } : undefined;
}

function unrotatedWrapRatio(
  slotEl: HTMLElement,
  wrapEl: HTMLElement,
  boardEl: HTMLElement,
): number | undefined {
  // Restore the slot's natural sizing so the wrap gets its authored width
  // (100%) instead of our previous override.
  slotEl.style.removeProperty('height');
  slotEl.style.removeProperty('padding-bottom');
  const wrapWidth = wrapEl.getBoundingClientRect().width;
  const boardRect = boardEl.getBoundingClientRect();
  const dimensions = boardDimensions(boardEl);
  if (!wrapWidth || !boardRect.width || !dimensions) return;

  const boardHeight = boardRect.width * (dimensions.ranks / dimensions.files) * (12 / 11);
  const wrapStyle = getComputedStyle(wrapEl);
  const padding =
    Number.parseFloat(wrapStyle.paddingTop) + Number.parseFloat(wrapStyle.paddingBottom);
  return (boardHeight + (Number.isNaN(padding) ? 0 : padding)) / wrapWidth;
}

function measureGeometry(wrapEl: HTMLElement, boardEl: HTMLElement): BoardGeometry | undefined {
  const paintedWrap = wrapEl.getBoundingClientRect();
  const paintedBoard = boardEl.getBoundingClientRect();
  if (!paintedWrap.width || !paintedWrap.height || !paintedBoard.width || !paintedBoard.height)
    return;
  const wrapCenter = {
    x: paintedWrap.left + paintedWrap.width / 2,
    y: paintedWrap.top + paintedWrap.height / 2,
  };
  const boardCenter = {
    x: paintedBoard.left + paintedBoard.width / 2,
    y: paintedBoard.top + paintedBoard.height / 2,
  };
  // rotate(90deg) at scale 1: bbox width == unrotated height, height == unrotated width.
  const unrotatedBoardWidth = paintedBoard.height;
  const unrotatedBoardHeight = paintedBoard.width;
  return {
    center: wrapCenter,
    scale: 1,
    bounds: new DOMRect(
      boardCenter.x - unrotatedBoardWidth / 2,
      boardCenter.y - unrotatedBoardHeight / 2,
      unrotatedBoardWidth,
      unrotatedBoardHeight,
    ),
  };
}

// The interactive board rotates together with its captured hand pieces. That
// keeps Shogiground's hand-to-board arrows aligned with the displayed pieces.
function rotateInteractiveWrap(
  wrapEl: HTMLElement,
  boardEl: HTMLElement,
): BoardGeometry | undefined {
  wrapEl.style.removeProperty('transform');
  wrapEl.style.removeProperty('width');
  wrapEl.style.removeProperty('height');
  wrapEl.style.removeProperty('left');
  wrapEl.style.removeProperty('top');
  wrapEl.style.removeProperty('right');
  wrapEl.style.removeProperty('bottom');
  wrapEl.style.removeProperty('margin');
  wrapEl.style.removeProperty('margin-left');
  wrapEl.style.removeProperty('margin-top');

  const slotEl = wrapEl.parentElement;
  if (!slotEl) return;
  const slotWidth = slotEl.getBoundingClientRect().width;
  if (naturalRatios.has(wrapEl) && lastSlotWidths.get(wrapEl) !== slotWidth) {
    naturalRatios.delete(wrapEl);
  }
  let ratio = naturalRatios.get(wrapEl);
  if (ratio === undefined) {
    ratio = unrotatedWrapRatio(slotEl, wrapEl, boardEl);
    if (ratio === undefined) return;
    naturalRatios.set(wrapEl, ratio);
  }

  const slot = slotEl.getBoundingClientRect();
  const boardRect = boardEl.getBoundingClientRect();
  if (!slot.width || !slot.height || !boardRect.width || !boardRect.height) return;
  lastSlotWidths.set(wrapEl, slot.width);

  // The unrotated wrap width becomes the visible height after rotation, so cap
  // it by the viewport while still allowing the hand rows to grow the slot.
  const slotW = slot.width;
  // `slot` is viewport-relative; only the part still on screen limits us.
  const visibleTop = Math.max(slot.top, 0);
  const maxH = window.innerHeight - visibleTop - 8;
  const w = Math.max(0, Math.min(slotW, maxH));
  const h = w * ratio;
  // Rotated bbox height is w; reserve that height so wide windows don't inflate
  // the dobutsu slot's padding-bottom-based height.
  slotEl.style.paddingBottom = '0';
  slotEl.style.height = `${w}px`;
  wrapEl.style.position = 'absolute';
  wrapEl.style.left = `${(slotW - w) / 2}px`;
  wrapEl.style.top = `${(w - h) / 2}px`;
  wrapEl.style.width = `${w}px`;
  wrapEl.style.height = `${h}px`;
  wrapEl.style.transformOrigin = 'center';
  wrapEl.style.transform = 'rotate(90deg)';

  return measureGeometry(wrapEl, boardEl);
}

// Applies the visual rotation only for view-only boards such as engine PV
// previews, which have no pointer hit testing to shim.
function rotateBoardElement(el: HTMLElement): BoardGeometry | undefined {
  el.style.removeProperty('position');
  el.style.removeProperty('left');
  el.style.removeProperty('top');
  el.style.removeProperty('width');
  el.style.removeProperty('height');
  el.style.removeProperty('transform');

  const rect = el.getBoundingClientRect();
  const parent = el.offsetParent as HTMLElement | null;
  const parentRect = parent?.getBoundingClientRect();
  if (!rect.width || !rect.height || !parentRect) return;

  const layoutCenter = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
  const boardScale = Math.min(rect.width / rect.height, rect.height / rect.width);

  el.style.position = 'absolute';
  el.style.left = `${layoutCenter.x - parentRect.left}px`;
  el.style.top = `${layoutCenter.y - parentRect.top}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
  el.style.transformOrigin = 'center';
  el.style.transform = `translate(-50%, -50%) rotate(90deg) scale(${boardScale})`;

  // translate(-50%, -50%) is applied in the element's own coordinate system,
  // so the painted center is not at left/top. Move it back to the original
  // slot center before deriving the inverse-rotation bounds.
  let painted = el.getBoundingClientRect();
  let paintedCenter = { x: painted.left + painted.width / 2, y: painted.top + painted.height / 2 };
  const dx = layoutCenter.x - paintedCenter.x;
  const dy = layoutCenter.y - paintedCenter.y;
  el.style.left = `${Number.parseFloat(el.style.left) + dx}px`;
  el.style.top = `${Number.parseFloat(el.style.top) + dy}px`;

  painted = el.getBoundingClientRect();
  paintedCenter = { x: painted.left + painted.width / 2, y: painted.top + painted.height / 2 };
  return {
    center: paintedCenter,
    scale: boardScale,
    bounds: new DOMRect(
      paintedCenter.x - rect.width / 2,
      paintedCenter.y - rect.height / 2,
      rect.width,
      rect.height,
    ),
  };
}

function refreshInteractiveBoard(): void {
  if (!wrap || !boardElement) return;
  const geometry = rotateInteractiveWrap(wrap, boardElement);
  if (!geometry) return;
  center = geometry.center;
  scale = geometry.scale;
  unrotatedBounds = geometry.bounds;
}

// Scrolling only moves the cached viewport coordinates; re-measuring the
// geometry here would reset the slot sizing on every scroll event.
function updateInteractiveGeometry(): void {
  if (!wrap || !boardElement) return;
  const geometry = measureGeometry(wrap, boardElement);
  if (!geometry) return;
  center = geometry.center;
  scale = geometry.scale;
  unrotatedBounds = geometry.bounds;
}

// Shogiground reads hand positions from getBoundingClientRect(). Once the wrap
// is rotated those positions must be mapped back before they are compared with
// the shimmed pointer coordinates.
function patchHandBounds(state: State): void {
  if (patchedStates.has(state)) return;
  patchedStates.add(state);

  const pieceBounds = state.dom.bounds.hands.pieceBounds;
  const wrappedPieceBounds = () => unrotateRectMap(pieceBounds());
  wrappedPieceBounds.clear = () => pieceBounds.clear();
  state.dom.bounds.hands.pieceBounds = wrappedPieceBounds;

  const handBounds = state.dom.bounds.hands.bounds;
  const wrappedHandBounds = () => unrotateRectMap(handBounds());
  wrappedHandBounds.clear = () => handBounds.clear();
  state.dom.bounds.hands.bounds = wrappedHandBounds;
}

function install(): void {
  if (installed) return;
  installed = true;

  for (const type of [
    'mousedown',
    'mousemove',
    'mouseup',
    'click',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
  ]) {
    document.addEventListener(type, rotateEvent, true);
  }
  window.addEventListener('resize', () => refreshInteractiveBoard());
  // Dragging toward the underboard can scroll the page. The cached center and
  // bounds are viewport coordinates, so they must follow the scroll or the
  // dragged ghost lags behind the cursor by the scroll distance.
  window.addEventListener('scroll', () => updateInteractiveGeometry(), true);
}

export function setupHolodoriBoard(state: State, enabled: boolean): void {
  if (!enabled) return;
  const wrapEl = state.dom.wrapElements.board;
  const boardEl = state.dom.elements.board?.board;
  if (!wrapEl || !boardEl) return;
  activeState = state;
  wrap = wrapEl;
  boardElement = boardEl;
  naturalRatios.delete(wrapEl);
  refreshInteractiveBoard();
  state.dom.bounds.board.bounds = Object.assign(() => unrotatedBounds, { clear: () => {} });
  patchHandBounds(state);
  install();
  // The first insertion can happen before the surrounding grid has settled.
  requestAnimationFrame(() => {
    if (wrap === wrapEl && boardElement === boardEl) refreshInteractiveBoard();
  });
  observer?.disconnect();
  observer = new ResizeObserver(() => {
    if (wrap === wrapEl && boardElement === boardEl) refreshInteractiveBoard();
  });
  observer.observe(wrapEl.parentElement ?? wrapEl);
}

// View-only boards have no pointer hit testing to shim, so they only need the
// visual rotation. Returns a cleanup function for the VNode destroy hook.
export function rotateHolodoriPreviewBoard(el: HTMLElement): () => void {
  const frame = requestAnimationFrame(() => rotateBoardElement(el));
  const previewObserver = new ResizeObserver(() => rotateBoardElement(el));
  previewObserver.observe(el.parentElement ?? el);
  return () => {
    cancelAnimationFrame(frame);
    previewObserver.disconnect();
  };
}
