import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Board, DocumentFormat, DocumentRecord, Orientation, PaperKind, Point, Stroke, Tool } from '../types';
import {
  type Bounds,
  constrainShape,
  mapStroke,
  strokeBounds,
  drawLiveSegment,
  HIGHLIGHTER_SCALE,
  PAGE_UNITS,
  pageDuration,
  PARAGRAPH_IDLE_MS,
  redrawPage,
  shapePoints,
  type ShapeKind,
} from '../utils/drawing';
import { documentFormat } from '../utils/document';
import { openPdf, pdfErrorMessage, type PdfDocument } from '../utils/pdf';
import { loadBoards, saveBoard, saveDocument } from '../utils/storage';
import PrintSheet from './PrintSheet';
import GuideDialog, { GUIDE_KEY } from './GuideDialog';
import { NotePages, OfficeDocumentSurface, PdfDocumentPages, type InkPointer } from './DocumentPages';
import Icon from './Icon';
import ThumbnailSidebar, { defaultThumbAspect, Thumbnail } from './ThumbnailSidebar';

const COLORS = ['#111827', '#dc2626', '#2563eb', '#15803d', '#f59e0b', '#7c3aed'];
const HIGHLIGHT_COLORS = ['#facc15', '#4ade80', '#f472b6', '#38bdf8', '#fb923c'];
const MIN_WIDTH = 6;
const MAX_WIDTH = 200;
const SPEEDS = [0.5, 1, 2];
const PLAYBACK_SEGMENT_MS = 3000;
/** 획 사이에 쉰 시간을 기록에 반영하는 상한(레이어가 실제 필기 시간대로 나뉘게). */
const MAX_PAUSE_MS = 2500;
const AUTO_SAVE_MS = 5 * 60 * 1000; // 자동 저장 주기: 5분
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

type ToolKey = 'hand' | 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'laser';

function clampZoom(value: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 100) / 100;
}

type Selection = { pageNumber: number; ids: string[] };

type SelectDrag = {
  mode: 'marquee' | 'move' | 'resize';
  pageNumber: number;
  canvas: HTMLCanvasElement;
  startX: number;
  startY: number;
  original: Stroke[];
  ids: Set<string>;
  bounds: Bounds | null;
  handle: number;
  marquee: HTMLElement | null;
  current: Stroke[];
  moved: boolean;
  lastX: number;
  lastY: number;
};

const HANDLE_RADIUS_PX = 14;
const MIN_DRAG_PX = 4;

function percent(units: number): string {
  return `${(Math.min(PAGE_UNITS, Math.max(0, units)) / PAGE_UNITS) * 100}%`;
}

/** 선택한 획 주위에 점선 상자와 모서리 손잡이를 그린다(쪽 요소 안에 얹는 DOM이라 확대·축소에도 위치가 맞는다). */
function placeSelectionOverlay(page: HTMLElement, bounds: Bounds) {
  let overlay = page.querySelector<HTMLElement>(':scope > .sel-overlay');
  if (!overlay) {
    overlay = page.ownerDocument.createElement('div');
    overlay.className = 'sel-overlay';
    for (let index = 0; index < 4; index += 1) {
      const handle = page.ownerDocument.createElement('span');
      handle.className = `sel-handle h${index}`;
      overlay.append(handle);
    }
    page.append(overlay);
  }
  overlay.style.left = percent(bounds.minX);
  overlay.style.top = percent(bounds.minY);
  overlay.style.width = `${((Math.min(PAGE_UNITS, bounds.maxX) - Math.max(0, bounds.minX)) / PAGE_UNITS) * 100}%`;
  overlay.style.height = `${((Math.min(PAGE_UNITS, bounds.maxY) - Math.max(0, bounds.minY)) / PAGE_UNITS) * 100}%`;
}

function distanceToStroke(stroke: Stroke, px: number, py: number, unitX: number, unitY: number): number {
  const pts = stroke.points;
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < pts.length; index += 1) {
    const ax = pts[index].x * unitX;
    const ay = pts[index].y * unitY;
    const bx = index + 1 < pts.length ? pts[index + 1].x * unitX : ax;
    const by = index + 1 < pts.length ? pts[index + 1].y * unitY : ay;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
    best = Math.min(best, Math.hypot(px - (ax + dx * ratio), py - (ay + dy * ratio)));
  }
  return best;
}

type Props = {
  board: Board;
  document: DocumentRecord;
  onBack: () => void;
  /** 이 쪽에 필기해도 되는지(요금제 한도) 확인한다. */
  onClaimPage?: (pageKey: string) => boolean;
};

type ActiveStroke = {
  stroke: Stroke;
  pageNumber: number;
  startedAt: number;
  shape: ShapeKind;
  origin: Point;
  /** 재생 중에 쓰는 획: 재생 위치(baseT)부터 시간이 흐르며 기록되고, 쓰는 동안 바로 문서에 반영된다. */
  live?: boolean;
  baseT?: number;
  speed?: number;
  lastPush?: number;
};

function messageFrom(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return '저장 공간이 부족해 저장하지 못했어요. 필요 없는 문서·판을 삭제한 뒤 다시 저장해 주세요. 지금까지의 필기는 화면에 그대로 남아 있어요.';
  }
  return error instanceof Error ? error.message : '작업을 완료하지 못했습니다.';
}

function lastParagraph(strokes: Stroke[]): number {
  return strokes.reduce((value, stroke) => Math.max(value, stroke.paragraph), 0);
}

const COLOR_NAMES: Record<string, string> = {
  '#111827': '검은',
  '#dc2626': '빨간',
  '#2563eb': '파란',
  '#15803d': '초록',
  '#f59e0b': '주황',
  '#7c3aed': '보라',
  '#facc15': '노란',
  '#4ade80': '연두',
  '#f472b6': '분홍',
  '#38bdf8': '하늘색',
  '#fb923c': '주황',
};

/** 3초 구간에 들어 있는 획을 보고 "빨간 펜", "노란 형광펜" 같은 이름을 자동으로 붙인다. */
function autoGroupName(groupStrokes: Stroke[]): string {
  if (groupStrokes.length === 0) return '이어 쓰는 중';
  const tally = new Map<string, number>();
  for (const stroke of groupStrokes) {
    const key = `${stroke.tool}|${stroke.tool === 'eraser' ? '' : stroke.color}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]);
  const names = ranked.map(([key]) => {
    const [tool, color] = key.split('|');
    if (tool === 'eraser') return '지우기';
    const tint = COLOR_NAMES[color] ?? '';
    return `${tint ? `${tint} ` : ''}${tool === 'highlighter' ? '형광펜' : '펜'}`;
  });
  const unique = [...new Set(names)];
  return unique.length === 1 ? unique[0] : `${unique[0]} 외 ${unique.length - 1}`;
}

function layerOf(stroke: Stroke, layerCount: number): number {
  const index = Math.floor((stroke.points[0]?.t ?? 0) / PLAYBACK_SEGMENT_MS);
  return Math.max(0, Math.min(layerCount - 1, index));
}

const DEFAULT_GROUP_ID = 'g1';
const DEFAULT_GROUPS = [{ id: DEFAULT_GROUP_ID, name: '레이어 그룹 1' }];

type LayerInfo = { index: number; strokes: Stroke[]; view: Stroke[]; rank: number; groupId: string };

/** 획 중 [start, end) 시간 구간에 쓰인 부분만 잘라 낸다(이어 그리기 위해 직전 점 하나를 포함). */
function sliceStroke(stroke: Stroke, start: number, end: number): Stroke | null {
  const pts = stroke.points;
  if (pts.length === 0 || pts[0].t >= end || pts[pts.length - 1].t < start) return null;
  const from = pts.findIndex((point) => point.t >= start);
  const kept = pts.filter((point) => point.t >= start && point.t < end);
  if (from > 0 && kept.length > 0) kept.unshift(pts[from - 1]);
  return kept.length > 0 ? { ...stroke, points: kept } : null;
}

/** 쪽의 획을 3초 구간(레이어)별로 묶고, 쌓는 순서(rank)와 소속 그룹을 계산한다. 비어 있는 구간은 만들지 않는다. */
function buildLayers(pageStrokes: Stroke[], layerCount: number, groups: { id: string }[]): LayerInfo[] {
  const buckets = new Map<number, Stroke[]>();
  for (const stroke of pageStrokes) {
    const index = layerOf(stroke, layerCount);
    const list = buckets.get(index);
    if (list) list.push(stroke);
    else buckets.set(index, [stroke]);
  }
  for (let index = 0; index < layerCount; index += 1) if (!buckets.has(index)) buckets.set(index, []);
  return [...buckets.entries()]
    .map(([index, list]) => {
      const view = pageStrokes
        .map((stroke) => sliceStroke(stroke, index * PLAYBACK_SEGMENT_MS, (index + 1) * PLAYBACK_SEGMENT_MS))
        .filter((stroke): stroke is Stroke => stroke !== null);
      const ranked = list.find((stroke) => stroke.layerRank !== undefined);
      const grouped = list.find((stroke) => stroke.groupId && groups.some((group) => group.id === stroke.groupId));
      return {
        index,
        strokes: list,
        view,
        rank: ranked?.layerRank ?? 1000 + index,
        groupId: grouped?.groupId ?? DEFAULT_GROUP_ID,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.index - b.index);
}

/** 레이어 한 장의 창: 그 3초 동안 쓴 획과 문서 배경을, 쓴 부분만 오려서 보여 준다. */
const LayerWindow = memo(LayerWindowView, (a, b) => a.pdf === b.pdf && a.format === b.format && a.paper === b.paper && a.orientation === b.orientation && a.pageNumber === b.pageNumber && a.slideDocId === b.slideDocId && strokeSignature(a.strokes) === strokeSignature(b.strokes));

/** 레이어 창을 다시 그릴지 판단하는 가벼운 지문(획이 바뀌지 않았으면 같은 값). */
function strokeSignature(list: Stroke[]): string {
  let out = '';
  for (const stroke of list) {
    const first = stroke.points[0];
    const last = stroke.points[stroke.points.length - 1];
    out += `${stroke.id}:${stroke.color}:${stroke.width}:${stroke.points.length}:${first?.x},${first?.y},${last?.x},${last?.y},${last?.t};`;
  }
  return out;
}

function LayerWindowView({
  strokes,
  pdf,
  format,
  paper,
  orientation,
  pageNumber,
  slideDocId,
}: {
  slideDocId?: string;
  strokes: Stroke[];
  pdf: PdfDocument | null;
  format: DocumentFormat;
  paper?: PaperKind;
  orientation?: Orientation;
  pageNumber: number;
}) {
  const pageRatio = defaultThumbAspect(format, orientation);
  const written = strokeBounds(strokes);
  const frac = written ? Math.min(1, Math.max(0.45, (written.maxY - written.minY) / PAGE_UNITS + 0.15)) : 1;
  const top = written ? Math.min(1 - frac, Math.max(0, written.minY / PAGE_UNITS - 0.05)) : 0;
  return (
    <div className="lf-page">
      <div className="lf-crop" style={{ aspectRatio: `1 / ${pageRatio * frac}` }}>
        <div className="lf-inner" style={{ top: `${-(top / frac) * 100}%` }}>
          <Thumbnail
            pdf={pdf}
            slideDocId={slideDocId}
            aspect={pageRatio}
            pageNumber={pageNumber}
            strokes={strokes}
            paper={format === 'note' ? paper : undefined}
            usePaper={format === 'note'}
            width={220}
            density={1.3}
          />
        </div>
      </div>
    </div>
  );
}

/** 한 포인터 이벤트에 묶여 온 중간 위치들. 지원하지 않는 브라우저는 이벤트 하나만 돌려준다. */
/** 포인터 캡처는 이미 끝난 포인터에서는 예외를 던진다. 던져도 필기가 중단되면 안 된다. */
function capturePointer(canvas: HTMLCanvasElement, pointerId: number) {
  try {
    canvas.setPointerCapture(pointerId);
  } catch {
    /* 캡처 실패해도 계속 필기 */
  }
}

function coalescedOf(event: InkPointer): InkPointer[] {
  const list = (event as unknown as PointerEvent).getCoalescedEvents?.();
  return list && list.length > 0 ? list : [event];
}

function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function formatPreciseTime(milliseconds: number): string {
  const tenths = Math.round(Math.max(0, milliseconds) / 100);
  const fraction = tenths % 10;
  return `${formatTime(Math.floor(tenths / 10) * 1000)}${fraction ? `.${fraction}` : ''}`;
}

export default function Editor({ board: initialBoard, document, onBack, onClaimPage }: Props) {
  const claimRef = useRef(onClaimPage);
  claimRef.current = onClaimPage;
  const format: DocumentFormat = document.format ?? documentFormat(document.name) ?? 'pdf';
  const [board, setBoard] = useState(initialBoard);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [pageCount, setPageCount] = useState(Math.max(1, document.pageCount));
  const [activePage, setActivePage] = useState(1);
  const activePageRef = useRef(1);
  activePageRef.current = activePage;
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(36);
  // 쪽 폭 1단위가 화면에서 몇 px인지(굵기 미리보기를 실제 선 굵기와 같게 그리기 위함)
  const [unitPx, setUnitPx] = useState(0.1);
  const penColorRef = useRef(COLORS[0]);
  const highlightColorRef = useRef(HIGHLIGHT_COLORS[0]);
  const [handMode, setHandMode] = useState(false);
  const [shape, setShape] = useState<ShapeKind>('free');
  const [zoom, setZoom] = useState(1);
  const [showSidebar, setShowSidebar] = useState(() => window.innerWidth > 900);
  const [showPlayback, setShowPlayback] = useState(() => window.innerWidth > 700);
  const stageRef = useRef<HTMLDivElement>(null);
  const [selection, setSelectionState] = useState<Selection | null>(null);
  const selectionRef = useRef<Selection | null>(null);
  const selectDragRef = useRef<SelectDrag | null>(null);
  const handModeRef = useRef(false);
  handModeRef.current = handMode;
  const [printOpen, setPrintOpen] = useState(false);
  // 지금 필기 중인 포인터. 손바닥 등 다른 포인터의 이동·뗌이 획을 망가뜨리지 않게 거른다.
  const activePointerRef = useRef<number | null>(null);
  const rectCacheRef = useRef<{ canvas: HTMLCanvasElement; rect: DOMRect } | null>(null);
  const [guideOpen, setGuideOpen] = useState(() => {
    try {
      return !localStorage.getItem(GUIDE_KEY);
    } catch {
      return false;
    }
  });
  const [otherBoards, setOtherBoards] = useState<Board[]>([]);
  // 펜이 없는 기기(폰 등)에서는 손가락으로 필기할 수 있어야 한다.
  const [fingerDraw, setFingerDraw] = useState(
    () => window.innerWidth < 700 && window.matchMedia('(pointer: coarse)').matches,
  );
  const fingerRef = useRef(fingerDraw);
  fingerRef.current = fingerDraw;
  const lastCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cancelStrokeRef = useRef<() => void>(() => undefined);
  const [laser, setLaser] = useState(false);
  const laserRef = useRef(false);
  laserRef.current = laser;
  const laserDownRef = useRef<{ dot: HTMLElement; x: number; y: number } | null>(null);

  function setSelection(next: Selection | null) {
    selectionRef.current = next;
    setSelectionState(next);
  }
  const [undoStack, setUndoStack] = useState<Stroke[][]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[][]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(
    initialBoard.updatedAt !== initialBoard.createdAt &&
      (initialBoard.savedAt === null || initialBoard.updatedAt !== initialBoard.savedAt),
  );
  const [speed, setSpeed] = useState(1);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [documentError, setDocumentError] = useState('');
  const [showRecoveryBanner, setShowRecoveryBanner] = useState(
    initialBoard.savedAt === null
      ? initialBoard.updatedAt !== initialBoard.createdAt
      : initialBoard.updatedAt !== initialBoard.savedAt,
  );

  const drawingRef = useRef<ActiveStroke | null>(null);
  const objectEraseRef = useRef<{ pageNumber: number; original: Stroke[]; remaining: Stroke[] } | null>(null);
  const eraserWrapRef = useRef<HTMLSpanElement>(null);
  const [eraserMode, setEraserMode] = useState<'pixel' | 'stroke'>('pixel');
  const [eraserMenu, setEraserMenu] = useState(false);
  const playheadRef = useRef(0);
  const speedRef = useRef(speed);
  const boardRef = useRef(board);
  const historyPageRef = useRef(activePage);
  const lastActivityRef = useRef(new Map<number, number>());
  const persistedPageCountRef = useRef(document.pageCount);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const playEndRef = useRef<number | null>(null);
  const [hiddenLayers, setHiddenLayers] = useState<number[]>([]);
  const [hiddenGroups, setHiddenGroups] = useState<string[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  speedRef.current = speed;
  boardRef.current = board;

  const currentPage = board.pages.find((page) => page.pageNumber === activePage);
  const strokes = currentPage?.strokes ?? [];
  const duration = pageDuration(strokes);
  const recoveryNeeded = showRecoveryBanner;
  const playbackHead = progress * duration;

  const queueSave = useCallback((value: Board) => {
    const operation = writeQueueRef.current.then(() => saveBoard(value));
    writeQueueRef.current = operation.catch((reason: unknown) => {
      setError(messageFrom(reason));
    });
    return operation;
  }, []);

  useEffect(() => {
    let active = true;
    let loaded: PdfDocument | null = null;
    setPdf(null);
    if (format !== 'pdf') return undefined;
    void openPdf(document.file)
      .then((result) => {
        if (!active) {
          void result.destroy();
          return;
        }
        loaded = result;
        setPdf(result);
        setPageCount(result.numPages);
        setDocumentError('');
      })
      .catch((reason: unknown) => setDocumentError(pdfErrorMessage(reason) ?? messageFrom(reason)));
    return () => {
      active = false;
      if (loaded) void loaded.destroy();
    };
  }, [document, format]);

  useEffect(() => {
    if (recoveryNeeded) setNotice('저장 전 임시본을 복구했습니다. 계속 작업하거나 저장을 눌러 확정하세요.');
  }, [recoveryNeeded]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void queueSave(board).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [board, queueSave]);

  // 5분마다 저장 버튼을 누르지 않아도 자동 저장한다 (그리는 중이면 건너뛰고 다음 주기에 저장).
  const autoSaveRef = useRef<() => void>(() => undefined);
  autoSaveRef.current = () => {
    if (!hasUnsavedChanges || isSaving || drawingRef.current || objectEraseRef.current) return;
    void save(true);
  };
  useEffect(() => {
    const interval = window.setInterval(() => autoSaveRef.current(), AUTO_SAVE_MS);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const measure = () => {
      const canvas = stage.querySelector('.ink-canvas, .note-page') as HTMLElement | null;
      if (canvas && canvas.clientWidth > 0) setUnitPx(canvas.clientWidth / PAGE_UNITS);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    const timer = window.setInterval(measure, 1500);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [zoom, pageCount]);

  // 편집 중에는 페이지 전체의 글자·이미지 선택과 길게 누르기 메뉴를 막는다(태블릿 펜 필기용).
  useEffect(() => {
    window.document.body.classList.add('in-editor');
    return () => window.document.body.classList.remove('in-editor');
  }, []);

  // 저장하지 않고 탭을 닫거나 새로고침하려 하면 브라우저가 한 번 더 물어본다.
  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);

  // 같은 문서의 다른 판 목록(기록 가져오기용)
  useEffect(() => {
    if (!showPlayback) return;
    let cancelled = false;
    void loadBoards(document.id)
      .then((list) => {
        if (!cancelled) setOtherBoards(list.filter((item) => item.id !== board.id));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [showPlayback, document.id, board.id]);

  useEffect(() => {
    if (!isDrawing) return;
    const interval = window.setInterval(() => {
      const active = drawingRef.current;
      const current = boardRef.current;
      if (!active) return;
      const snapshot: Board = {
        ...current,
        updatedAt: new Date().toISOString(),
        pages: current.pages.map((page) =>
          page.pageNumber === active.pageNumber
            ? {
                ...page,
                strokes: [
                  ...page.strokes.filter((stroke) => stroke.id !== active.stroke.id),
                  { ...active.stroke, points: [...active.stroke.points] },
                ],
              }
            : page,
        ),
      };
      void queueSave(snapshot).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isDrawing, queueSave]);

  useEffect(() => {
    historyPageRef.current = activePage;
    setHiddenLayers([]);
    setUndoStack([]);
    setRedoStack([]);
    playheadRef.current = 0;
    setProgress(0);
    setIsPlaying(false);
    setIsPaused(false);
  }, [activePage, board.id]);

  useEffect(() => {
    if (!isPlaying || duration <= 0) return;
    let frame = 0;
    let lastFrame: number | null = null;
    let lastUpdate = 0;
    const animate = (time: number) => {
      if (lastFrame !== null) playheadRef.current += (time - lastFrame) * speedRef.current;
      lastFrame = time;
      const limit = Math.min(playEndRef.current ?? duration, duration);
      const head = Math.min(playheadRef.current, limit);
      if (time - lastUpdate > 80 || head >= limit) {
        setProgress(duration > 0 ? head / duration : 1);
        lastUpdate = time;
      }
      if (head >= limit && playEndRef.current !== null && limit < duration) {
        playheadRef.current = limit;
        playEndRef.current = null;
        setIsPlaying(false);
        setIsPaused(true);
        return;
      }
      if (head >= duration) {
        playheadRef.current = duration;
        setProgress(1);
        setIsPlaying(false);
        setIsPaused(false);
        return;
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [duration, isPlaying]);

  const handlePageCount = useCallback((count: number) => {
    if (!Number.isInteger(count) || count < 1) return;
    setPageCount((previous) => Math.max(previous, count));
    setBoard((previous) => {
      if (previous.pages.length >= count) return previous;
      return {
        ...previous,
        pages: [
          ...previous.pages,
          ...Array.from({ length: count - previous.pages.length }, (_, index) => ({
            pageNumber: previous.pages.length + index + 1,
            strokes: [],
          })),
        ],
      };
    });
    if (count > persistedPageCountRef.current) {
      persistedPageCountRef.current = count;
      void saveDocument({ ...document, format, pageCount: count }).catch((reason: unknown) => {
        setError(messageFrom(reason));
      });
    }
  }, [document, format]);

  const handleActivePage = useCallback((pageNumber: number) => {
    if (Number.isInteger(pageNumber) && pageNumber > 0) {
      setActivePage((current) => (current === pageNumber ? current : pageNumber));
    }
  }, []);

  function updateStrokes(pageNumber: number, nextStrokes: Stroke[]) {
    const now = new Date().toISOString();
    setBoard((previous) => ({
      ...previous,
      updatedAt: now,
      pages: previous.pages.some((page) => page.pageNumber === pageNumber)
        ? previous.pages.map((page) =>
            page.pageNumber === pageNumber ? { ...page, strokes: nextStrokes } : page,
          )
        : [
            ...previous.pages,
            ...Array.from({ length: pageNumber - previous.pages.length - 1 }, (_, index) => ({
              pageNumber: previous.pages.length + index + 1,
              strokes: [],
            })),
            { pageNumber, strokes: nextStrokes },
          ],
    }));
    setHasUnsavedChanges(true);
    setError('');
  }

  function toPoint(canvas: HTMLCanvasElement, event: InkPointer, time: number): Point {
    // 획을 쓰는 동안 캔버스 위치는 그대로이므로, 점마다 getBoundingClientRect(강제 레이아웃)를 부르지 않고 한 번 잰 값을 쓴다.
    const cached = rectCacheRef.current;
    const rect = cached && cached.canvas === canvas ? cached.rect : canvas.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * PAGE_UNITS),
      y: Math.round(((event.clientY - rect.top) / rect.height) * PAGE_UNITS),
      t: time,
      pressure: event.pointerType === 'mouse' || event.pointerType === 'touch' ? 0.5 : Math.max(0.1, event.pressure),
    };
  }

  /** 레이저 포인터: 저장·녹화되지 않는 일시적인 빨간 점과 사라지는 꼬리. */
  function placeLaser(canvas: HTMLCanvasElement, event: InkPointer, first: boolean) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const left = `${(x / rect.width) * 100}%`;
    const top = `${(y / rect.height) * 100}%`;
    const page = pageOf(canvas);
    if (first) {
      const dot = page.ownerDocument.createElement('div');
      dot.className = 'laser-dot';
      page.append(dot);
      laserDownRef.current = { dot, x, y };
    }
    const current = laserDownRef.current;
    if (!current) return;
    current.dot.style.left = left;
    current.dot.style.top = top;
    // 이전 위치에서 지금 위치까지 이어지는 선분을 만들어 끊김 없는 꼬리를 만든다.
    const length = Math.hypot(x - current.x, y - current.y);
    if (length > 0.5) {
      const seg = page.ownerDocument.createElement('div');
      seg.className = 'laser-trail';
      seg.style.left = `${current.x}px`;
      seg.style.top = `${current.y}px`;
      seg.style.width = `${length}px`;
      seg.style.transform = `rotate(${Math.atan2(y - current.y, x - current.x)}rad)`;
      seg.addEventListener('animationend', () => seg.remove());
      page.append(seg);
      current.x = x;
      current.y = y;
    }
  }

  function endLaser() {
    laserDownRef.current?.dot.remove();
    laserDownRef.current = null;
  }

  function handlePointerDown(canvas: HTMLCanvasElement, event: InkPointer, pageNumber: number) {
    if (laserRef.current) {
      capturePointer(canvas, event.pointerId);
      placeLaser(canvas, event, true);
      return;
    }
    if (event.pointerType === 'touch' && !fingerRef.current) return;
    // 이전 획의 pointerup이 유실됐다면(손바닥 등) 새 획을 시작하기 전에 그 획을 먼저 확정한다.
    if (drawingRef.current || objectEraseRef.current || selectDragRef.current) handlePointerUp();
    activePointerRef.current = event.pointerId;
    rectCacheRef.current = { canvas, rect: canvas.getBoundingClientRect() };
    lastCanvasRef.current = canvas;
    if (isPlaying) {
      // 재생 중에도 재생을 멈추지 않고 그 위에 바로 필기할 수 있다(재생 위치부터 기록된다).
      if (handModeRef.current) return;
    } else if (isPaused) {
      setIsPaused(false);
      playheadRef.current = 0;
      setProgress(0);
    }
    setHiddenLayers((previous) => (previous.length ? [] : previous));
    setHiddenGroups((previous) => (previous.length ? [] : previous));
    setActivePage(pageNumber);
    capturePointer(canvas, event.pointerId);
    const pageStrokes = boardRef.current.pages.find((page) => page.pageNumber === pageNumber)?.strokes ?? [];
    if (handMode) {
      startSelect(canvas, event, pageNumber, pageStrokes);
      return;
    }
    if (tool === 'eraser' && eraserMode === 'stroke') {
      objectEraseRef.current = { pageNumber, original: pageStrokes, remaining: pageStrokes };
      setIsDrawing(true);
      eraseObjectsAt(canvas, event);
      return;
    }
    if (tool !== 'eraser' && claimRef.current && !claimRef.current(`${boardRef.current.id}:${pageNumber}`)) {
      try { canvas.releasePointerCapture(event.pointerId); } catch { /* 이미 해제됨 */ }
      return;
    }
    const now = performance.now();
    const previousActivity = lastActivityRef.current.get(pageNumber);
    const idleTime = previousActivity === undefined ? 0 : now - previousActivity;
    const live = isPlaying;
    const startTime = live ? Math.round(playheadRef.current) : pageDuration(pageStrokes) + (pageStrokes.length > 0 ? Math.min(Math.round(idleTime), MAX_PAUSE_MS) : 0);
    const paragraph = lastParagraph(pageStrokes) + (idleTime > PARAGRAPH_IDLE_MS && !live ? 1 : 0);
    const point = toPoint(canvas, event, startTime);
    const stroke: Stroke = {
      id: crypto.randomUUID(),
      tool,
      color,
      width,
      paragraph,
      points: [point],
    };
    drawingRef.current = {
      stroke,
      pageNumber,
      startedAt: now,
      shape: tool === 'eraser' ? 'free' : shape,
      origin: point,
      live,
      baseT: startTime,
      speed: speedRef.current,
      lastPush: now,
    };
    setIsDrawing(true);
    if (live) {
      pushHistory(pageNumber, pageStrokes);
      updateStrokes(pageNumber, [...pageStrokes, stroke]);
      return;
    }
    if (stroke.tool === 'highlighter') {
      redrawPage(canvas, [...pageStrokes, stroke]);
    } else {
      drawLiveSegment(canvas, stroke, point, point);
    }
  }

  /** 대상 지우개: 포인터가 닿은 획을 통째로 지운다. 손을 뗄 때 한 번에 확정하고 실행 취소로 되돌릴 수 있다. */
  function eraseObjectsAt(canvas: HTMLCanvasElement, event: InkPointer) {
    const session = objectEraseRef.current;
    if (!session) return;
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const unitX = rect.width / PAGE_UNITS;
    const unitY = rect.height / PAGE_UNITS;
    const remaining = session.remaining.filter((stroke) => {
      if (stroke.tool === 'eraser') return true;
      const visual = stroke.width * unitX * (stroke.tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1);
      const reach = 8 + Math.max(1, visual / 2);
      const pts = stroke.points;
      for (let index = 0; index < pts.length; index += 1) {
        const ax = pts[index].x * unitX;
        const ay = pts[index].y * unitY;
        const bx = index + 1 < pts.length ? pts[index + 1].x * unitX : ax;
        const by = index + 1 < pts.length ? pts[index + 1].y * unitY : ay;
        const dx = bx - ax;
        const dy = by - ay;
        const lengthSquared = dx * dx + dy * dy;
        const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
        if (Math.hypot(px - (ax + dx * ratio), py - (ay + dy * ratio)) <= reach) return false;
      }
      return true;
    });
    if (remaining.length !== session.remaining.length) {
      session.remaining = remaining;
      redrawPage(canvas, remaining);
    }
  }

  function handlePointerMove(canvas: HTMLCanvasElement, event: InkPointer) {
    if (activePointerRef.current !== null && event.pointerId !== activePointerRef.current) return;
    if (laserRef.current) {
      if (laserDownRef.current) for (const part of coalescedOf(event)) placeLaser(canvas, part, false);
      return;
    }
    if (selectDragRef.current) {
      moveSelect(canvas, event);
      return;
    }
    if (handModeRef.current) {
      updateSelectCursor(canvas, event);
      return;
    }
    if (canvas.style.cursor) canvas.style.cursor = '';
    if (objectEraseRef.current) {
      eraseObjectsAt(canvas, event);
      return;
    }
    const active = drawingRef.current;
    if (!active) return;
    const pageStrokes = boardRef.current.pages.find((page) => page.pageNumber === active.pageNumber)?.strokes ?? [];
    if (active.shape !== 'free') {
      let end: { x: number; y: number } = toPoint(canvas, event, active.origin.t);
      if (event.shiftKey) {
        const rect = canvas.getBoundingClientRect();
        end = constrainShape(active.shape, active.origin, end, rect.height / rect.width);
      }
      active.stroke.points = shapePoints(active.shape, active.origin, end, active.origin.t);
      if (active.live) pushLive(active, pageStrokes);
      else redrawPage(canvas, [...pageStrokes, active.stroke]);
      return;
    }
    // 펜·터치는 한 번의 이벤트에 묶여 오는 중간 점들(coalesced)까지 모두 써서 선이 끊기지 않게 한다.
    const nowMs = performance.now();
    for (const part of coalescedOf(event)) {
      const elapsed = nowMs + ((part as PointerEvent).timeStamp - (event as PointerEvent).timeStamp || 0) - active.startedAt;
      const point = toPoint(
        canvas,
        part,
        (active.baseT ?? 0) + elapsed * (active.live ? (active.speed ?? 1) : 1),
      );
      const previous = active.stroke.points[active.stroke.points.length - 1];
      if (previous && previous.x === point.x && previous.y === point.y) continue;
      active.stroke.points.push(point);
      if (!active.live && active.stroke.tool !== 'highlighter') drawLiveSegment(canvas, active.stroke, previous, point);
    }
    if (active.live) pushLive(active, pageStrokes);
    else if (active.stroke.tool === 'highlighter') redrawPage(canvas, [...pageStrokes, active.stroke]);
  }

  /** 재생 중에 쓰는 획을 문서에 바로 반영한다(너무 자주 갱신하지 않도록 조절). */
  function pushLive(active: ActiveStroke, pageStrokes: Stroke[]) {
    const now = performance.now();
    if (now - (active.lastPush ?? 0) < 30) return;
    active.lastPush = now;
    updateStrokes(active.pageNumber, [...pageStrokes.filter((item) => item.id !== active.stroke.id), { ...active.stroke, points: [...active.stroke.points] }]);
  }

  /** 두 번째 손가락이 닿으면 진행 중인 획·지우기를 없던 일로 하고 화면을 다시 그린다. */
  function cancelStroke() {
    const canvas = lastCanvasRef.current;
    const active = drawingRef.current;
    const erase = objectEraseRef.current;
    if (!active && !erase) return;
    const pageNumber = (active ?? erase)!.pageNumber;
    drawingRef.current = null;
    objectEraseRef.current = null;
    setIsDrawing(false);
    if (canvas) redrawPage(canvas, boardRef.current.pages.find((page) => page.pageNumber === pageNumber)?.strokes ?? []);
  }
  cancelStrokeRef.current = cancelStroke;

  function handlePointerUp(event?: InkPointer) {
    if (event && activePointerRef.current !== null && event.pointerId !== activePointerRef.current) return;
    activePointerRef.current = null;
    rectCacheRef.current = null;
    if (laserDownRef.current) {
      endLaser();
      return;
    }
    if (selectDragRef.current) {
      endSelect();
      return;
    }
    const erase = objectEraseRef.current;
    if (erase) {
      objectEraseRef.current = null;
      setIsDrawing(false);
      if (erase.remaining.length !== erase.original.length) {
        if (historyPageRef.current !== erase.pageNumber) {
          historyPageRef.current = erase.pageNumber;
          setUndoStack([erase.original]);
        } else {
          setUndoStack((history) => [...history, erase.original]);
        }
        setRedoStack([]);
        updateStrokes(erase.pageNumber, erase.remaining);
      }
      return;
    }
    const active = drawingRef.current;
    if (!active) return;
    const pageStrokes = boardRef.current.pages.find((page) => page.pageNumber === active.pageNumber)?.strokes ?? [];
    const nextStrokes = [...pageStrokes.filter((item) => item.id !== active.stroke.id), active.stroke];
    lastActivityRef.current.set(active.pageNumber, performance.now());
    drawingRef.current = null;
    setIsDrawing(false);
    if (active.live) {
      updateStrokes(active.pageNumber, nextStrokes);
      return;
    }
    if (historyPageRef.current !== active.pageNumber) {
      historyPageRef.current = active.pageNumber;
      setUndoStack([pageStrokes]);
      setRedoStack([]);
    } else {
      setUndoStack((history) => [...history, pageStrokes]);
      setRedoStack([]);
    }
    updateStrokes(active.pageNumber, nextStrokes);
  }

  function undo() {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((history) => [...history, strokes]);
    setUndoStack((history) => history.slice(0, -1));
    updateStrokes(activePage, previous);
  }

  function redo() {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((history) => [...history, strokes]);
    setRedoStack((history) => history.slice(0, -1));
    updateStrokes(activePage, next);
  }

  async function save(auto = false) {
    const source = boardRef.current;
    const title = source.title.trim();
    if (!title) {
      if (!auto) setError('판 이름을 입력하세요.');
      return;
    }
    const now = new Date().toISOString();
    const next = { ...source, title, updatedAt: now, savedAt: now };
    setIsSaving(true);
    try {
      await queueSave(next);
      setBoard(next);
      setHasUnsavedChanges(false);
      setNotice(auto ? '자동 저장했어요.' : '이 판을 저장했습니다. 임시본도 자동으로 보관됩니다.');
      setShowRecoveryBanner(false);
      setError('');
    } catch (reason) {
      setError(messageFrom(reason));
    } finally {
      setIsSaving(false);
    }
  }

  function back() {
    if (hasUnsavedChanges && !window.confirm('저장 전 변경 사항이 임시본으로 보관되어 있습니다. 보관함으로 돌아갈까요?')) {
      return;
    }
    onBack();
  }

  function startPlayback() {
    if (!strokes.length) return;
    playEndRef.current = null;
    if (!isPaused) playheadRef.current = 0;
    setProgress(duration > 0 ? playheadRef.current / duration : 0);
    setIsPaused(false);
    setIsPlaying(true);
  }

  function stopPlayback() {
    playEndRef.current = null;
    setIsPlaying(false);
    setIsPaused(false);
    playheadRef.current = 0;
    setProgress(0);
  }

  function playGroup(index: number) {
    const start = index * PLAYBACK_SEGMENT_MS;
    playEndRef.current = Math.min(start + PLAYBACK_SEGMENT_MS, duration);
    playheadRef.current = start;
    setProgress(duration > 0 ? start / duration : 0);
    setIsPaused(false);
    setIsPlaying(true);
  }

  /** 같은 문서의 다른 판에서 현재 쪽의 필기 기록을 가져와 이 쪽 기록 뒤에 이어 붙인다(실행 취소 가능). */
  function importOtherBoard(boardId: string) {
    const source = otherBoards.find((item) => item.id === boardId);
    if (!source) return;
    const incoming = source.pages.find((page) => page.pageNumber === activePage)?.strokes ?? [];
    if (incoming.length === 0) {
      setNotice(`"${source.title}"의 ${activePage}쪽에는 가져올 필기가 없어요.`);
      return;
    }
    const original = pageStrokesOf(activePage);
    const offset = original.length > 0 ? pageDuration(original) + 500 : 0;
    const base = incoming[0].points[0]?.t ?? 0;
    const groupMap = new Map<string, string>();
    const added = incoming.map((stroke) => {
      let objectGroup = stroke.objectGroup;
      if (objectGroup) {
        if (!groupMap.has(objectGroup)) groupMap.set(objectGroup, crypto.randomUUID());
        objectGroup = groupMap.get(objectGroup);
      }
      return {
        ...stroke,
        id: crypto.randomUUID(),
        objectGroup,
        layerRank: undefined,
        groupId: undefined,
        points: stroke.points.map((point) => ({ ...point, t: point.t - base + offset })),
      };
    });
    pushHistory(activePage, original);
    updateStrokes(activePage, [...original, ...added]);
    setNotice(`"${source.title}"의 ${activePage}쪽 필기 ${added.length}획을 가져왔어요. 재생하면 이어서 보여 줘요.`);
  }

  function renameGroup(index: number, current: string) {
    const name = window.prompt('이 3초 구간의 이름을 입력하세요. (비우면 자동 이름으로 돌아가요)', current);
    if (name === null) return;
    const key = `${activePage}:${index}`;
    setBoard((previous) => {
      const names = { ...(previous.groupNames ?? {}) };
      if (name.trim()) names[key] = name.trim();
      else delete names[key];
      return { ...previous, groupNames: names, updatedAt: new Date().toISOString() };
    });
    setHasUnsavedChanges(true);
  }

  /** 레이어 작업은 모두 획을 바꾸는 방식이라 위쪽/패널의 실행 취소·다시 실행으로 되돌릴 수 있다. */
  function editLayers(change: (all: LayerInfo[], pageStrokes: Stroke[]) => Stroke[]) {
    const original = pageStrokesOf(activePage);
    const count = Math.ceil(pageDuration(original) / PLAYBACK_SEGMENT_MS);
    const next = change(buildLayers(original, count, layerGroups), original);
    pushHistory(activePage, original);
    updateStrokes(activePage, next);
    setSelection(null);
  }

  function moveLayerOrder(index: number, direction: 'up' | 'down') {
    editLayers((all, pageStrokes) => {
      const target = all.find((layer) => layer.index === index);
      if (!target) return pageStrokes;
      const peers = all.filter((layer) => layer.groupId === target.groupId);
      const position = peers.findIndex((layer) => layer.index === index);
      const other = peers[position + (direction === 'up' ? -1 : 1)];
      if (!other) return pageStrokes;
      const order = all.map((layer) => layer.index);
      const a = order.indexOf(target.index);
      const b = order.indexOf(other.index);
      [order[a], order[b]] = [order[b], order[a]];
      const rankOf = new Map(order.map((layerIndex, rank) => [layerIndex, rank]));
      const count = Math.ceil(pageDuration(pageStrokes) / PLAYBACK_SEGMENT_MS);
      return pageStrokes.map((stroke) => ({ ...stroke, layerRank: rankOf.get(layerOf(stroke, count)) }));
    });
  }

  function deleteLayer(index: number) {
    editLayers((_all, pageStrokes) => {
      const count = Math.ceil(pageDuration(pageStrokes) / PLAYBACK_SEGMENT_MS);
      return pageStrokes.filter((stroke) => layerOf(stroke, count) !== index);
    });
    setHiddenLayers((previous) => previous.filter((item) => item !== index));
    setNotice(`레이어 ${index + 1}을 삭제했어요. 실행 취소로 되돌릴 수 있어요.`);
  }

  function moveLayerToGroup(index: number, groupId: string) {
    editLayers((_all, pageStrokes) => {
      const count = Math.ceil(pageDuration(pageStrokes) / PLAYBACK_SEGMENT_MS);
      return pageStrokes.map((stroke) => (layerOf(stroke, count) === index ? { ...stroke, groupId } : stroke));
    });
  }

  function addLayerGroup() {
    setBoard((previous) => {
      const groups = previous.layerGroups ?? DEFAULT_GROUPS;
      const group = { id: crypto.randomUUID(), name: `레이어 그룹 ${groups.length + 1}` };
      return { ...previous, layerGroups: [...groups, group], updatedAt: new Date().toISOString() };
    });
    setHasUnsavedChanges(true);
  }

  function renameLayerGroup(id: string, current: string) {
    const name = window.prompt('레이어 그룹 이름을 입력하세요.', current)?.trim();
    if (!name) return;
    setBoard((previous) => ({
      ...previous,
      layerGroups: (previous.layerGroups ?? DEFAULT_GROUPS).map((group) => (group.id === id ? { ...group, name } : group)),
      updatedAt: new Date().toISOString(),
    }));
    setHasUnsavedChanges(true);
  }

  function removeLayerGroup(id: string) {
    if (id === DEFAULT_GROUP_ID) return;
    if (!window.confirm('이 레이어 그룹을 삭제할까요? 안에 있던 레이어는 "레이어 그룹 1"로 옮겨져요.')) return;
    setBoard((previous) => ({
      ...previous,
      layerGroups: (previous.layerGroups ?? DEFAULT_GROUPS).filter((group) => group.id !== id),
      pages: previous.pages.map((page) => ({
        ...page,
        strokes: page.strokes.map((stroke) => (stroke.groupId === id ? { ...stroke, groupId: undefined } : stroke)),
      })),
      updatedAt: new Date().toISOString(),
    }));
    setHasUnsavedChanges(true);
  }

  function seek(value: number) {
    playEndRef.current = null;
    const next = Math.max(0, Math.min(1, value)) * duration;
    playheadRef.current = next;
    setProgress(duration > 0 ? next / duration : 0);
    setIsPlaying(false);
    setIsPaused(true);
  }

  const paragraphCount = strokes.length === 0 ? 0 : lastParagraph(strokes) + 1;
  const segmentCount = Math.ceil(duration / PLAYBACK_SEGMENT_MS);
  const onDrawStart = useCallback(handlePointerDown, [color, eraserMode, handMode, isPaused, isPlaying, shape, tool, width]);
  const onDrawMove = useCallback(handlePointerMove, []);
  const onDrawEnd = useCallback(handlePointerUp, []);
  const onPdfRenderError = useCallback((reason: unknown) => {
    setDocumentError(pdfErrorMessage(reason) ?? messageFrom(reason));
  }, []);
  const onOfficeError = useCallback((reason: unknown) => {
    setDocumentError(messageFrom(reason));
  }, []);
  const isAnimating = isPlaying || isPaused;
  const layerGroups = board.layerGroups ?? DEFAULT_GROUPS;
  const displayBoard = useMemo(() => {
    const page = board.pages.find((item) => item.pageNumber === activePage);
    if (!page) return board;
    const hasRank = page.strokes.some((stroke) => stroke.layerRank !== undefined);
    if (!hasRank && hiddenLayers.length === 0 && hiddenGroups.length === 0) return board;
    const count = Math.ceil(pageDuration(page.strokes) / PLAYBACK_SEGMENT_MS);
    const info = new Map(buildLayers(page.strokes, count, board.layerGroups ?? DEFAULT_GROUPS).map((layer) => [layer.index, layer]));
    const visible = page.strokes.filter((stroke) => {
      const layer = info.get(layerOf(stroke, count));
      return !layer || (!hiddenLayers.includes(layer.index) && !hiddenGroups.includes(layer.groupId));
    });
    const ordered = hasRank
      ? [...visible].sort((a, b) => (info.get(layerOf(a, count))?.rank ?? 0) - (info.get(layerOf(b, count))?.rank ?? 0))
      : visible;
    return { ...board, pages: board.pages.map((item) => (item.pageNumber === activePage ? { ...item, strokes: ordered } : item)) };
  }, [board, hiddenLayers, hiddenGroups, activePage]);
  const layerList = useMemo(() => buildLayers(strokes, segmentCount, layerGroups), [strokes, segmentCount, layerGroups]);

  const activeTool: ToolKey = laser
    ? 'laser'
    : handMode
    ? 'hand'
    : tool === 'eraser'
      ? 'eraser'
      : shape !== 'free'
        ? shape
        : tool;

  function switchTool(next: Tool) {
    if (next === tool) return;
    if (tool === 'highlighter') highlightColorRef.current = color;
    else if (tool === 'pen') penColorRef.current = color;
    setTool(next);
    if (next === 'highlighter') setColor(highlightColorRef.current);
    else if (next === 'pen' || tool === 'highlighter') setColor(penColorRef.current);
  }

  function pickColor(next: string) {
    setColor(next);
    setHandMode(false);
    setLaser(false);
    if (tool === 'eraser') {
      penColorRef.current = next;
      setTool('pen');
    } else if (tool === 'highlighter') {
      highlightColorRef.current = next;
    } else {
      penColorRef.current = next;
    }
  }

  function chooseTool(key: ToolKey) {
    setHandMode(key === 'hand');
    setLaser(key === 'laser');
    if (key === 'hand') return;
    setSelection(null);
    if (key === 'laser') return;
    if (key === 'pen' || key === 'highlighter' || key === 'eraser') {
      switchTool(key);
      setShape('free');
      return;
    }
    if (tool === 'eraser') switchTool('pen');
    setShape(key);
  }

  function changeZoom(next: number) {
    setZoom(clampZoom(next));
  }

  function goToPage(requested: number) {
    const target = Math.min(pageCount, Math.max(1, Math.round(requested) || 1));
    setActivePage(target);
    const element = stageRef.current?.querySelector<HTMLElement>(
      `[data-page-number="${target}"], [data-tnote-page-number="${target}"]`,
    );
    element?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function toggleFullscreen() {
    if (window.document.fullscreenElement) {
      void window.document.exitFullscreen();
    } else {
      void window.document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }

  function pushHistory(pageNumber: number, original: Stroke[]) {
    if (historyPageRef.current !== pageNumber) {
      historyPageRef.current = pageNumber;
      setUndoStack([original]);
    } else {
      setUndoStack((history) => [...history, original]);
    }
    setRedoStack([]);
  }

  function pageStrokesOf(pageNumber: number): Stroke[] {
    return boardRef.current.pages.find((page) => page.pageNumber === pageNumber)?.strokes ?? [];
  }

  /** 선택(손) 도구: 빈 곳을 끌면 점선 사각형으로 선택, 선택된 상자 안을 끌면 이동, 모서리를 끌면 크기 조절. */
  function startSelect(canvas: HTMLCanvasElement, event: InkPointer, pageNumber: number, pageStrokes: Stroke[]) {
    const rect = canvas.getBoundingClientRect();
    const unitX = rect.width / PAGE_UNITS;
    const unitY = rect.height / PAGE_UNITS;
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const current = selectionRef.current;
    const base: SelectDrag = {
      mode: 'marquee',
      pageNumber,
      canvas,
      startX: event.clientX,
      startY: event.clientY,
      original: pageStrokes,
      ids: new Set(),
      bounds: null,
      handle: -1,
      marquee: null,
      current: pageStrokes,
      moved: false,
      lastX: event.clientX,
      lastY: event.clientY,
    };

    if (current && current.pageNumber === pageNumber) {
      const ids = new Set(current.ids);
      const bounds = strokeBounds(pageStrokes.filter((stroke) => ids.has(stroke.id)));
      if (bounds) {
        const corners = [
          [bounds.minX, bounds.minY],
          [bounds.maxX, bounds.minY],
          [bounds.maxX, bounds.maxY],
          [bounds.minX, bounds.maxY],
        ];
        const handle = corners.findIndex(
          ([x, y]) => Math.hypot(x * unitX - px, y * unitY - py) <= HANDLE_RADIUS_PX,
        );
        const inside =
          px >= bounds.minX * unitX && px <= bounds.maxX * unitX && py >= bounds.minY * unitY && py <= bounds.maxY * unitY;
        if (handle >= 0 || inside) {
          selectDragRef.current = { ...base, mode: handle >= 0 ? 'resize' : 'move', ids, bounds, handle };
          return;
        }
      }
    }

    setSelection(null);
    const marquee = pageOf(canvas).ownerDocument.createElement('div');
    marquee.className = 'sel-marquee';
    pageOf(canvas).append(marquee);
    selectDragRef.current = { ...base, marquee };
  }

  function pageOf(canvas: HTMLCanvasElement): HTMLElement {
    return canvas.parentElement ?? canvas;
  }

  function moveSelect(canvas: HTMLCanvasElement, event: InkPointer) {
    const drag = selectDragRef.current;
    if (!drag) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    const rect = canvas.getBoundingClientRect();
    const dxPx = event.clientX - drag.startX;
    const dyPx = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dxPx, dyPx) < MIN_DRAG_PX) return;
    drag.moved = true;

    if (drag.mode === 'marquee' && drag.marquee) {
      const x1 = Math.min(drag.startX, event.clientX) - rect.left;
      const y1 = Math.min(drag.startY, event.clientY) - rect.top;
      const x2 = Math.max(drag.startX, event.clientX) - rect.left;
      const y2 = Math.max(drag.startY, event.clientY) - rect.top;
      drag.marquee.style.left = `${(x1 / rect.width) * 100}%`;
      drag.marquee.style.top = `${(y1 / rect.height) * 100}%`;
      drag.marquee.style.width = `${((x2 - x1) / rect.width) * 100}%`;
      drag.marquee.style.height = `${((y2 - y1) / rect.height) * 100}%`;
      return;
    }
    const bounds = drag.bounds;
    if (!bounds) return;

    if (drag.mode === 'move') {
      const dx = Math.min(PAGE_UNITS - bounds.maxX, Math.max(-bounds.minX, (dxPx / rect.width) * PAGE_UNITS));
      const dy = Math.min(PAGE_UNITS - bounds.maxY, Math.max(-bounds.minY, (dyPx / rect.height) * PAGE_UNITS));
      drag.current = drag.original.map((stroke) =>
        drag.ids.has(stroke.id) ? mapStroke(stroke, (point) => ({ x: point.x + dx, y: point.y + dy })) : stroke,
      );
      redrawPage(canvas, drag.current);
      placeSelectionOverlay(pageOf(canvas), {
        minX: bounds.minX + dx,
        minY: bounds.minY + dy,
        maxX: bounds.maxX + dx,
        maxY: bounds.maxY + dy,
      });
      return;
    }

    // 크기 조절: 잡은 모서리의 반대쪽 모서리를 고정한다. 기본은 비율 유지, Shift를 누르면 가로·세로를 따로.
    const corners = [
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.maxY },
    ];
    const grabbed = corners[drag.handle];
    const anchor = corners[(drag.handle + 2) % 4];
    const pointerX = ((event.clientX - rect.left) / rect.width) * PAGE_UNITS;
    const pointerY = ((event.clientY - rect.top) / rect.height) * PAGE_UNITS;
    let scaleX = (pointerX - anchor.x) / (grabbed.x - anchor.x);
    let scaleY = (pointerY - anchor.y) / (grabbed.y - anchor.y);
    scaleX = Math.max(0.1, scaleX);
    scaleY = Math.max(0.1, scaleY);
    if (!event.shiftKey) {
      const uniform = Math.max(scaleX, scaleY);
      scaleX = uniform;
      scaleY = uniform;
    }
    drag.current = drag.original.map((stroke) =>
      drag.ids.has(stroke.id)
        ? mapStroke(
            stroke,
            (point) => ({ x: anchor.x + (point.x - anchor.x) * scaleX, y: anchor.y + (point.y - anchor.y) * scaleY }),
            (scaleX + scaleY) / 2,
          )
        : stroke,
    );
    redrawPage(canvas, drag.current);
    const next = strokeBounds(drag.current.filter((stroke) => drag.ids.has(stroke.id)));
    if (next) placeSelectionOverlay(pageOf(canvas), next);
  }

  function endSelect() {
    const drag = selectDragRef.current;
    if (!drag) return;
    selectDragRef.current = null;
    drag.marquee?.remove();
    const canvas = drag.canvas;

    if (drag.mode === 'marquee') {
      const rect = canvas.getBoundingClientRect();
      const unitX = rect.width / PAGE_UNITS;
      const unitY = rect.height / PAGE_UNITS;
      const candidates = drag.original.filter((stroke) => stroke.tool !== 'eraser');
      let ids: string[];
      if (drag.moved) {
        const left = Math.min(drag.startX, drag.lastX) - rect.left;
        const right = Math.max(drag.startX, drag.lastX) - rect.left;
        const top = Math.min(drag.startY, drag.lastY) - rect.top;
        const bottom = Math.max(drag.startY, drag.lastY) - rect.top;
        ids = candidates
          .filter((stroke) =>
            stroke.points.some((point) => {
              const x = point.x * unitX;
              const y = point.y * unitY;
              return x >= left && x <= right && y >= top && y <= bottom;
            }),
          )
          .map((stroke) => stroke.id);
      } else {
        const px = drag.startX - rect.left;
        const py = drag.startY - rect.top;
        let best: { id: string; distance: number } | null = null;
        for (const stroke of candidates) {
          const distance = distanceToStroke(stroke, px, py, unitX, unitY);
          const reach = 10 + (stroke.width * unitX * (stroke.tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1)) / 2;
          if (distance <= reach && (!best || distance < best.distance)) best = { id: stroke.id, distance };
        }
        ids = best ? [best.id] : [];
      }
      // 그룹에 속한 획을 하나라도 고르면 같은 그룹 전체가 선택된다.
      const groups = new Set(
        candidates.filter((stroke) => ids.includes(stroke.id) && stroke.objectGroup).map((stroke) => stroke.objectGroup),
      );
      if (groups.size > 0) {
        ids = candidates.filter((stroke) => ids.includes(stroke.id) || (stroke.objectGroup && groups.has(stroke.objectGroup))).map((stroke) => stroke.id);
      }
      setSelection(ids.length > 0 ? { pageNumber: drag.pageNumber, ids } : null);
      return;
    }

    if (drag.moved) {
      pushHistory(drag.pageNumber, drag.original);
      updateStrokes(drag.pageNumber, drag.current);
    }
  }

  function deleteSelection() {
    const current = selectionRef.current;
    if (!current) return;
    const original = pageStrokesOf(current.pageNumber);
    pushHistory(current.pageNumber, original);
    updateStrokes(current.pageNumber, original.filter((stroke) => !current.ids.includes(stroke.id)));
    setSelection(null);
  }

  /** 선택한 획 두 개 이상을 하나의 그룹으로 묶는다(실행 취소 가능). */
  function groupSelection() {
    const current = selectionRef.current;
    if (!current || current.ids.length < 2) return;
    const original = pageStrokesOf(current.pageNumber);
    const groupId = crypto.randomUUID();
    pushHistory(current.pageNumber, original);
    updateStrokes(
      current.pageNumber,
      original.map((stroke) => (current.ids.includes(stroke.id) ? { ...stroke, objectGroup: groupId } : stroke)),
    );
  }

  function ungroupSelection() {
    const current = selectionRef.current;
    if (!current) return;
    const original = pageStrokesOf(current.pageNumber);
    const selected = original.filter((stroke) => current.ids.includes(stroke.id) && stroke.objectGroup);
    if (selected.length === 0) return;
    const groups = new Set(selected.map((stroke) => stroke.objectGroup));
    pushHistory(current.pageNumber, original);
    updateStrokes(
      current.pageNumber,
      original.map((stroke) => {
        if (!stroke.objectGroup || !groups.has(stroke.objectGroup)) return stroke;
        const { objectGroup: _removed, ...rest } = stroke;
        void _removed;
        return rest;
      }),
    );
  }

  /** 선택 도구일 때 마우스가 닿은 위치에 맞춰 커서 모양을 바꾼다. */
  function updateSelectCursor(canvas: HTMLCanvasElement, event: InkPointer) {
    const current = selectionRef.current;
    let cursor = 'default';
    if (current) {
      const ids = new Set(current.ids);
      const bounds = strokeBounds(pageStrokesOf(current.pageNumber).filter((stroke) => ids.has(stroke.id)));
      if (bounds) {
        const rect = canvas.getBoundingClientRect();
        const unitX = rect.width / PAGE_UNITS;
        const unitY = rect.height / PAGE_UNITS;
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        const corners = [
          [bounds.minX, bounds.minY],
          [bounds.maxX, bounds.minY],
          [bounds.maxX, bounds.maxY],
          [bounds.minX, bounds.maxY],
        ];
        const handle = corners.findIndex(([x, y]) => Math.hypot(x * unitX - px, y * unitY - py) <= HANDLE_RADIUS_PX);
        if (handle >= 0) cursor = handle % 2 === 0 ? 'nwse-resize' : 'nesw-resize';
        else if (px >= bounds.minX * unitX && px <= bounds.maxX * unitX && py >= bounds.minY * unitY && py <= bounds.maxY * unitY) {
          cursor = 'move';
        }
      }
    }
    canvas.style.cursor = cursor;
  }

  useEffect(() => {
    if (!eraserMenu) return undefined;
    const close = (event: MouseEvent) => {
      if (!eraserWrapRef.current?.contains(event.target as Node)) setEraserMenu(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setEraserMenu(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onEscape);
    };
  }, [eraserMenu]);

  const shortcutsRef = useRef({ undo, redo, changeZoom, zoom, deleteSelection, groupSelection, ungroupSelection });
  shortcutsRef.current = { undo, redo, changeZoom, zoom, deleteSelection, groupSelection, ungroupSelection };

  // 선택한 획을 감싸는 점선 상자(손잡이 포함)를 그린다. 선택이 바뀌거나 필기 내용이 바뀌면 다시 그린다.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.querySelectorAll('.sel-overlay').forEach((element) => element.remove());
    if (!selection || !handMode) return;
    const pageElement = stage.querySelector<HTMLElement>(
      `[data-page-number="${selection.pageNumber}"], [data-tnote-page-number="${selection.pageNumber}"]`,
    );
    const ids = new Set(selection.ids);
    const bounds = strokeBounds(
      (board.pages.find((item) => item.pageNumber === selection.pageNumber)?.strokes ?? []).filter((stroke) =>
        ids.has(stroke.id),
      ),
    );
    if (pageElement && bounds) placeSelectionOverlay(pageElement, bounds);
  }, [board, handMode, selection, zoom, pageCount]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target as HTMLElement | null;
      const inField = Boolean(typing && (typing.tagName === 'INPUT' || typing.tagName === 'TEXTAREA'));
      if (!inField && selectionRef.current) {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          shortcutsRef.current.deleteSelection();
          return;
        }
        if (event.key === 'Escape') {
          setSelection(null);
          return;
        }
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const { undo: doUndo, redo: doRedo, changeZoom: setZ, zoom: z } = shortcutsRef.current;
      if (event.key === 'g' || event.key === 'G') {
        event.preventDefault();
        if (event.shiftKey) shortcutsRef.current.ungroupSelection();
        else shortcutsRef.current.groupSelection();
      } else if (event.key === 'z' || event.key === 'Z') {
        event.preventDefault();
        if (event.shiftKey) doRedo();
        else doUndo();
      } else if (event.key === 'y' || event.key === 'Y') {
        event.preventDefault();
        doRedo();
      } else if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        setZ(z + ZOOM_STEP);
      } else if (event.key === '-') {
        event.preventDefault();
        setZ(z - ZOOM_STEP);
      } else if (event.key === '0') {
        event.preventDefault();
        setZ(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { changeZoom: setZ, zoom: z } = shortcutsRef.current;
      setZ(z * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    };
    // 태블릿(특히 아이패드)에서 펜을 길게 대거나 끌 때 문서가 이미지처럼 선택되거나 메뉴가 뜨는 것을 막는다.
    const block = (event: Event) => event.preventDefault();
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('selectstart', block);
    stage.addEventListener('contextmenu', block);
    stage.addEventListener('dragstart', block);
    return () => {
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('selectstart', block);
      stage.removeEventListener('contextmenu', block);
      stage.removeEventListener('dragstart', block);
    };
  }, []);

  // 태블릿: 필기 캔버스는 touch-action:none 이므로 손가락 한 개로 화면을 넘기는 동작을 직접 처리한다.
  // 펜이 화면에 닿아 있는 동안의 손바닥 터치는 무시한다(팜 리젝션).
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    let penDown = false;
    let touch: { id: number; x: number; y: number } | null = null;
    // 손가락 필기 모드: 한 손가락은 필기, 두 손가락은 화면 이동(진행 중인 획은 취소)
    const fingers = new Map<number, { x: number; y: number }>();
    const down = (event: PointerEvent) => {
      if (event.pointerType === 'pen') {
        penDown = true;
        touch = null;
        if (fingerRef.current) setFingerDraw(false); // 펜이 있는 기기는 손바닥 오인식을 막기 위해 자동으로 끈다
        return;
      }
      if (event.pointerType === 'touch' && fingerRef.current) {
        if (penDown) {
          event.stopPropagation();
          return;
        }
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.size >= 2) {
          cancelStrokeRef.current();
          event.stopPropagation();
        }
        return;
      }
      if (event.pointerType === 'touch' && !penDown) {
        touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    };
    const move = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (fingerRef.current && finger) {
        const before = { ...finger };
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.size >= 2) {
          stage.scrollTop -= (event.clientY - before.y) / 2;
          stage.scrollLeft -= (event.clientX - before.x) / 2;
          event.stopPropagation();
        }
        return;
      }
      if (!touch || event.pointerId !== touch.id || penDown) return;
      stage.scrollTop -= event.clientY - touch.y;
      stage.scrollLeft -= event.clientX - touch.x;
      touch = { id: touch.id, x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent) => {
      if (event.pointerType === 'pen') penDown = false;
      if (touch && event.pointerId === touch.id) touch = null;
      fingers.delete(event.pointerId);
    };
    // 진단 모드(?debug=1): 펜 이벤트가 몇 개 들어오고 얼마나 늦게 처리되는지 화면에 보여 준다.
    let removeDebug = () => undefined;
    if (window.location.search.includes('debug')) {
      const box = window.document.createElement('pre');
      box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:5000;margin:0;padding:8px 10px;background:rgba(0,0,0,.8);color:#7CFC00;font:12px/1.4 monospace;border-radius:8px;pointer-events:none;white-space:pre';
      window.document.body.append(box);
      const stat = { down: 0, up: 0, cancel: 0, move: 0, lagMax: 0, lagLast: 0, types: new Set<string>(), strokes: 0 };
      const show = () => {
        box.textContent = `down ${stat.down} up ${stat.up} cancel ${stat.cancel} move ${stat.move}\nlag 마지막 ${Math.round(stat.lagLast)}ms 최대 ${Math.round(stat.lagMax)}ms\n종류 ${[...stat.types].join(',')}\n저장된 획(이 쪽) ${stat.strokes}`;
      };
      const tap = (name: 'down' | 'up' | 'cancel' | 'move') => (event: PointerEvent) => {
        stat[name] += 1;
        stat.types.add(event.pointerType);
        stat.lagLast = performance.now() - event.timeStamp;
        if (name !== 'move') stat.lagMax = Math.max(stat.lagMax, stat.lagLast);
        stat.strokes = boardRef.current.pages.find((page) => page.pageNumber === activePageRef.current)?.strokes.length ?? 0;
        show();
      };
      const handlers: [string, (event: PointerEvent) => void][] = [
        ['pointerdown', tap('down')],
        ['pointerup', tap('up')],
        ['pointercancel', tap('cancel')],
        ['pointermove', tap('move')],
      ];
      for (const [type, handler] of handlers) stage.addEventListener(type, handler as EventListener, true);
      show();
      removeDebug = () => {
        for (const [type, handler] of handlers) stage.removeEventListener(type, handler as EventListener, true);
        box.remove();
      };
    }
    stage.addEventListener('pointerdown', down, true);
    stage.addEventListener('pointermove', move, true);
    stage.addEventListener('pointerup', up, true);
    stage.addEventListener('pointercancel', up, true);
    return () => {
      removeDebug();
      stage.removeEventListener('pointerdown', down, true);
      stage.removeEventListener('pointermove', move, true);
      stage.removeEventListener('pointerup', up, true);
      stage.removeEventListener('pointercancel', up, true);
    };
  }, []);

  const toolButtons: { key: ToolKey; label: string }[] = [
    { key: 'hand', label: '선택·이동 (손)' },
    { key: 'pen', label: '펜' },
    { key: 'highlighter', label: '형광펜' },
    { key: 'eraser', label: '지우개' },
  ];
  const shapeButtons: { key: ToolKey; label: string }[] = [
    { key: 'line', label: '직선' },
    { key: 'rect', label: '사각형' },
    { key: 'ellipse', label: '원' },
  ];

  return (
    <section className={`editor${handMode ? ' mode-hand' : ''}`}>
      <div className="gn-bar" role="toolbar" aria-label="편집 도구">
        <div className="gn-group">
          <button className="gn-btn" onClick={back} aria-label="보관함으로 돌아가기" title="보관함">
            <Icon name="home" />
          </button>
          <button
            className={`gn-btn${showSidebar ? ' on' : ''}`}
            onClick={() => setShowSidebar((value) => !value)}
            aria-pressed={showSidebar}
            aria-label="페이지 미리보기"
            title="페이지 미리보기"
          >
            <Icon name="sidebar" />
          </button>
          <input
            className="gn-title"
            value={board.title}
            onChange={(event) => {
              const now = new Date().toISOString();
              setBoard((previous) => ({ ...previous, title: event.target.value, updatedAt: now }));
              setHasUnsavedChanges(true);
            }}
            aria-label="판 이름"
            placeholder="판 이름"
            title={document.name}
          />
          <button
            className={`gn-btn${showPlayback ? ' on' : ''}`}
            onClick={() => setShowPlayback((value) => !value)}
            aria-pressed={showPlayback}
            aria-label="필기 과정 재생 패널"
            title="필기 과정 재생"
          >
            <Icon name="panel" />
          </button>
        </div>

        <div className="gn-group gn-tools">
          {toolButtons.map((item) =>
            item.key === 'eraser' ? (
              <span className="gn-pop-wrap" key="eraser" ref={eraserWrapRef}>
                <button
                  className={`gn-btn${activeTool === 'eraser' ? ' on' : ''}`}
                  onClick={() => {
                    if (activeTool === 'eraser') {
                      setEraserMenu((value) => !value);
                    } else {
                      chooseTool('eraser');
                      setEraserMenu(true);
                    }
                  }}
                  aria-pressed={activeTool === 'eraser'}
                  aria-haspopup="menu"
                  aria-expanded={eraserMenu}
                  aria-label="지우개"
                  title={eraserMode === 'pixel' ? '지우개 (픽셀)' : '지우개 (대상)'}
                >
                  <Icon name={eraserMode === 'pixel' ? 'eraser' : 'eraser-stroke'} />
                </button>
                {eraserMenu && (
                  <div className="gn-pop" role="menu" aria-label="지우개 종류">
                    <button
                      role="menuitemradio"
                      aria-checked={eraserMode === 'pixel'}
                      className={eraserMode === 'pixel' ? 'on' : ''}
                      onClick={() => {
                        setEraserMode('pixel');
                        setEraserMenu(false);
                      }}
                    >
                      <Icon name="eraser" size={20} />
                      <span>
                        <strong>픽셀 지우개</strong>
                        <small>닿은 부분만 지워요</small>
                      </span>
                      {eraserMode === 'pixel' && <Icon name="check" size={18} />}
                    </button>
                    <button
                      role="menuitemradio"
                      aria-checked={eraserMode === 'stroke'}
                      className={eraserMode === 'stroke' ? 'on' : ''}
                      onClick={() => {
                        setEraserMode('stroke');
                        setEraserMenu(false);
                      }}
                    >
                      <Icon name="eraser-stroke" size={20} />
                      <span>
                        <strong>대상 지우개</strong>
                        <small>닿은 획을 통째로 지워요</small>
                      </span>
                      {eraserMode === 'stroke' && <Icon name="check" size={18} />}
                    </button>
                  </div>
                )}
              </span>
            ) : (
              <button
                key={item.key}
                className={`gn-btn${activeTool === item.key ? ' on' : ''}`}
                onClick={() => {
                  setEraserMenu(false);
                  chooseTool(item.key);
                }}
                aria-pressed={activeTool === item.key}
                aria-label={item.label}
                title={item.label}
              >
                <Icon name={item.key === 'hand' ? 'select' : (item.key as 'pen' | 'highlighter')} />
              </button>
            ),
          )}
          <span className="gn-sep" />
          {shapeButtons.map((item) => (
            <button
              key={item.key}
              className={`gn-btn${activeTool === item.key ? ' on' : ''}`}
              onClick={() => chooseTool(item.key)}
              aria-pressed={activeTool === item.key}
              aria-label={item.label}
              title={item.label}
            >
              <Icon name={item.key as 'line' | 'rect' | 'ellipse'} />
            </button>
          ))}
          <span className="gn-sep" />
          <button
            className={`gn-btn${activeTool === 'laser' ? ' on' : ''}`}
            onClick={() => chooseTool('laser')}
            aria-pressed={activeTool === 'laser'}
            aria-label="레이저 포인터"
            title="레이저 포인터"
          >
            <Icon name="laser" />
          </button>
          <span className="gn-sep" />
          <button className="gn-btn" onClick={undo} disabled={undoStack.length === 0 || isDrawing} aria-label="실행 취소" title="실행 취소 (Ctrl+Z)">
            <Icon name="undo" />
          </button>
          <button className="gn-btn" onClick={redo} disabled={redoStack.length === 0 || isDrawing} aria-label="다시 실행" title="다시 실행 (Ctrl+Y)">
            <Icon name="redo" />
          </button>
        </div>

        <div className="gn-group gn-right">
          <button className="gn-btn" onClick={() => changeZoom(zoom - ZOOM_STEP)} disabled={zoom <= MIN_ZOOM} aria-label="축소" title="축소 (Ctrl+-)">
            <Icon name="zoom-out" />
          </button>
          <button className="gn-zoom" onClick={() => changeZoom(1)} aria-label="배율 100%로 되돌리기" title="클릭하면 100%">
            {Math.round(zoom * 100)}%
          </button>
          <button className="gn-btn" onClick={() => changeZoom(zoom + ZOOM_STEP)} disabled={zoom >= MAX_ZOOM} aria-label="확대" title="확대 (Ctrl++)">
            <Icon name="zoom-in" />
          </button>
          <span className="gn-sep" />
          <button className="gn-btn" onClick={() => goToPage(activePage - 1)} disabled={activePage <= 1} aria-label="이전 쪽" title="이전 쪽">
            <Icon name="prev" />
          </button>
          <label className="gn-page">
            <span className="visually-hidden">쪽 번호</span>
            <input
              key={activePage}
              defaultValue={activePage}
              inputMode="numeric"
              aria-label="쪽 번호"
              onKeyDown={(event) => {
                if (event.key === 'Enter') goToPage(Number(event.currentTarget.value));
              }}
              onBlur={(event) => {
                event.currentTarget.value = String(activePage);
              }}
            />
            <span>/ {pageCount}</span>
          </label>
          <button className="gn-btn" onClick={() => goToPage(activePage + 1)} disabled={activePage >= pageCount} aria-label="다음 쪽" title="다음 쪽">
            <Icon name="next" />
          </button>
          {format === 'note' && (
            <button
              className="gn-btn"
              onClick={() => {
                handlePageCount(pageCount + 1);
                window.setTimeout(() => goToPage(pageCount + 1), 80);
              }}
              aria-label="쪽 추가"
              title="쪽 추가"
            >
              <Icon name="plus" />
            </button>
          )}
          <span className="gn-sep" />
          <button
            className={`gn-btn${fingerDraw ? ' on' : ''}`}
            onClick={() => setFingerDraw((value) => !value)}
            aria-pressed={fingerDraw}
            aria-label="손가락 필기"
            title={fingerDraw ? '손가락 필기 켜짐 (두 손가락으로 화면 이동)' : '손가락 필기 꺼짐 (한 손가락으로 화면 이동)'}
          >
            <Icon name="touch" />
          </button>
          <button className="gn-btn" onClick={() => setGuideOpen(true)} aria-label="사용 가이드" title="사용 가이드">
            <b aria-hidden="true">?</b>
          </button>
          <button className="gn-btn" onClick={() => setPrintOpen(true)} aria-label="PDF로 내보내기" title="필기 입힌 PDF로 내보내기">
            <Icon name="export" />
          </button>
          <button className="gn-btn" onClick={toggleFullscreen} aria-label="전체 화면" title="전체 화면">
            <Icon name="fullscreen" />
          </button>
          <button className="gn-save" onClick={() => void save()} disabled={isSaving}>
            <Icon name="save" size={18} />
            {isSaving ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>

      <div className="gn-options" aria-label="펜 설정">
        {handMode && selection && (
          <span className="group-actions">
            <button
              className="group-btn"
              onClick={groupSelection}
              disabled={selection.ids.length < 2}
              aria-label="선택한 획 그룹으로 묶기"
              title="그룹 (Ctrl+G)"
            >
              그룹
            </button>
            <button
              className="group-btn"
              onClick={ungroupSelection}
              disabled={!pageStrokesOf(selection.pageNumber).some((stroke) => selection.ids.includes(stroke.id) && stroke.objectGroup)}
              aria-label="그룹 해제"
              title="그룹 해제 (Ctrl+Shift+G)"
            >
              그룹 해제
            </button>
          </span>
        )}
        <span className="toolbar-hint" hidden={handMode && Boolean(selection)}>
          {laser
            ? '레이저 포인터: 누른 채 움직이면 붉은 점이 따라와요 (저장되지 않아요)'
            : handMode
            ? '끌어서 선택 · 안쪽 끌면 이동 · 모서리로 크기 · Ctrl+G 그룹 · Delete 삭제'
            : tool === 'eraser'
              ? eraserMode === 'pixel'
                ? '픽셀 지우개: 닿은 부분만 지워요'
                : '대상 지우개: 닿은 획을 통째로 지워요'
              : '펜·마우스로 필기 · 손가락으로 문서 이동 · Ctrl+휠로 확대'}
        </span>
        <div className="gn-options-center">
        <div className="tool-group color-picker" aria-label="색상">
          {(tool === 'highlighter' ? HIGHLIGHT_COLORS : COLORS).map((item) => (
            <button
              key={item}
              className={`color-swatch${color === item ? ' selected' : ''}`}
              style={{ backgroundColor: item }}
              onClick={() => pickColor(item)}
              aria-label={`색상 ${item}`}
              aria-pressed={color === item}
            />
          ))}
          <label className="color-custom" title="직접 고르기">
            <span className="visually-hidden">색상 직접 고르기</span>
            <input
              type="color"
              value={color}
              onChange={(event) => pickColor(event.target.value)}
            />
          </label>
        </div>
        <span className="toolbar-divider" />
        <label className="width-control">
          <span>굵기</span>
          <input
            type="range"
            min={MIN_WIDTH}
            max={MAX_WIDTH}
            step={2}
            value={width}
            onChange={(event) => setWidth(Number(event.target.value))}
            aria-label="선 굵기"
          />
          <span
            className="width-preview"
            style={{
              width: Math.max(2, width * unitPx * (tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1)),
              height: Math.max(2, width * unitPx * (tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1)),
              background: tool === 'eraser' ? '#cbd5e1' : color,
              opacity: tool === 'highlighter' ? 0.4 : 1,
            }}
            aria-hidden="true"
          />
        </label>
        </div>
        <span className="page-summary">
          {paragraphCount}개 단락 · {strokes.length}개 획
        </span>
      </div>

      {recoveryNeeded && <p className="recovery-banner" role="status">{notice}</p>}
      {notice && !recoveryNeeded && <p className="msg gn-msg" role="status">{notice}</p>}
      {error && <p className="msg error gn-msg" role="alert">{error}</p>}
      {documentError && <p className="msg error gn-msg" role="alert">문서를 표시하지 못했습니다: {documentError}</p>}

      {guideOpen && <GuideDialog onClose={() => setGuideOpen(false)} />}
      {printOpen && (
        <PrintSheet
          pdf={pdf}
          format={format}
          pageCount={pageCount}
          board={board}
          documentName={document.name}
          paper={document.paper}
          orientation={document.orientation}
          onClose={() => setPrintOpen(false)}
        />
      )}

      <div className="editor-body">
        {showSidebar && (
          <ThumbnailSidebar
            pdf={pdf}
            format={format}
            pageCount={pageCount}
            activePage={activePage}
            board={board}
            documentName={document.name}
            documentId={document.id}
            paper={document.paper}
            orientation={document.orientation}
            onSelect={goToPage}
          />
        )}

        <div
          className="document-reading-stage"
          ref={stageRef}
        >
          {format === 'note' ? (
            <NotePages
              pageCount={pageCount}
              board={displayBoard}
              activePage={activePage}
              playhead={playbackHead}
              isAnimating={isAnimating}
              tool={tool}
              zoom={zoom}
              paper={document.paper}
              orientation={document.orientation}
              onActivePage={handleActivePage}
              onDrawStart={onDrawStart}
              onDrawMove={onDrawMove}
              onDrawEnd={onDrawEnd}
            />
          ) : format === 'pdf' ? (
            pdf ? (
              <PdfDocumentPages
                document={pdf}
                pageCount={pageCount}
                board={displayBoard}
                activePage={activePage}
                playhead={playbackHead}
                isAnimating={isAnimating}
                tool={tool}
                zoom={zoom}
                onActivePage={handleActivePage}
                onRenderError={onPdfRenderError}
                onDrawStart={onDrawStart}
                onDrawMove={onDrawMove}
                onDrawEnd={onDrawEnd}
              />
            ) : documentError ? (
              <p className="empty" role="status">PDF를 표시하지 못했습니다.</p>
            ) : (
              <p className="empty" role="status">PDF를 여는 중…</p>
            )
          ) : (
            <OfficeDocumentSurface
              documentId={document.id}
              file={document.file}
              filename={document.name}
              format={format}
              board={displayBoard}
              activePage={activePage}
              playhead={playbackHead}
              isAnimating={isAnimating}
              tool={tool}
              zoom={zoom}
              onPageCount={handlePageCount}
              onActivePage={handleActivePage}
              onError={onOfficeError}
              onDrawStart={onDrawStart}
              onDrawMove={onDrawMove}
              onDrawEnd={onDrawEnd}
            />
          )}
        </div>

        {showPlayback && (
          <aside className="playback-panel" aria-label="필기 과정 재생">
            <h3>필기 과정</h3>
            <small className="app-version" title="배포 버전">{__APP_VERSION__}</small>
            <p className="muted">{activePage}쪽 · {formatTime(duration)}</p>
            <div className="playback-buttons">
              {isPlaying ? (
                <button onClick={() => { setIsPlaying(false); setIsPaused(true); }}>일시정지</button>
              ) : (
                <button className="primary" onClick={startPlayback} disabled={strokes.length === 0}>
                  {isPaused ? '이어 재생' : '▶ 재생'}
                </button>
              )}
              <button onClick={stopPlayback} disabled={!isPlaying && !isPaused}>처음으로</button>
            </div>
            <div className="playback-speeds" aria-label="재생 속도">
              {SPEEDS.map((value) => (
                <button
                  key={value}
                  className={speed === value ? 'active' : ''}
                  onClick={() => setSpeed(value)}
                  aria-pressed={speed === value}
                >
                  {value}x
                </button>
              ))}
            </div>
            {otherBoards.length > 0 && (
              <select
                className="import-board"
                aria-label="다른 판 기록 가져오기"
                value=""
                onChange={(event) => {
                  if (event.target.value) importOtherBoard(event.target.value);
                }}
              >
                <option value="">다른 판 기록 가져오기…</option>
                {otherBoards.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            )}
            <div className="layer-tools">
              <p className="timeline-label">레이어 (3초마다 한 장 · 아래가 앞)</p>
              <span className="lt-btns">
                <button onClick={undo} disabled={undoStack.length === 0 || isDrawing} aria-label="레이어 실행 취소" title="실행 취소 (Ctrl+Z)">
                  <Icon name="undo" size={16} />
                </button>
                <button onClick={redo} disabled={redoStack.length === 0 || isDrawing} aria-label="레이어 다시 실행" title="다시 실행 (Ctrl+Y)">
                  <Icon name="redo" size={16} />
                </button>
              </span>
            </div>
            <div className="layer-groups">
              {segmentCount === 0 && <p className="muted">필기하면 3초마다 레이어가 한 장씩 쌓여요.</p>}
              {segmentCount > 0 &&
                layerGroups.map((group) => {
                  const groupLayers = layerList.filter((layer) => layer.groupId === group.id);
                  const groupHidden = hiddenGroups.includes(group.id);
                  const collapsed = collapsedGroups.includes(group.id);
                  return (
                    <section key={group.id} className={`lgroup${groupHidden ? ' hidden-group' : ''}`}>
                      <header>
                        <button
                          className="lg-fold"
                          onClick={() =>
                            setCollapsedGroups((previous) =>
                              previous.includes(group.id) ? previous.filter((item) => item !== group.id) : [...previous, group.id],
                            )
                          }
                          aria-expanded={!collapsed}
                          aria-label={`${group.name} ${collapsed ? '펼치기' : '접기'}`}
                        >
                          {collapsed ? '▸' : '▾'}
                        </button>
                        <button
                          className="tg-icon eye"
                          onClick={() =>
                            setHiddenGroups((previous) =>
                              previous.includes(group.id) ? previous.filter((item) => item !== group.id) : [...previous, group.id],
                            )
                          }
                          disabled={isDrawing}
                          aria-pressed={!groupHidden}
                          aria-label={`${group.name} ${groupHidden ? '보이기' : '숨기기'}`}
                          title={groupHidden ? '그룹 전체 보이기' : '그룹 전체 숨기기'}
                        >
                          {groupHidden ? '◌' : '◉'}
                        </button>
                        <strong title={group.name}>{group.name}</strong>
                        <small>{groupLayers.length}</small>
                        <button className="tg-icon" onClick={() => renameLayerGroup(group.id, group.name)} aria-label={`${group.name} 이름 바꾸기`} title="그룹 이름 바꾸기">
                          <Icon name="pen" size={13} />
                        </button>
                        {group.id !== DEFAULT_GROUP_ID && (
                          <button className="tg-icon" onClick={() => removeLayerGroup(group.id)} aria-label={`${group.name} 삭제`} title="그룹 삭제">
                            <Icon name="trash" size={13} />
                          </button>
                        )}
                      </header>
                      {!collapsed && (
                        <ol className="timeline-groups layers" aria-label={`${group.name}의 레이어`}>
                          {groupLayers.length === 0 && <li className="muted lg-empty">비어 있어요. 레이어의 "그룹" 선택으로 옮길 수 있어요.</li>}
                          {groupLayers.map((layer, position) => {
                            const index = layer.index;
                            const start = index * PLAYBACK_SEGMENT_MS;
                            const end = Math.min(start + PLAYBACK_SEGMENT_MS, duration);
                            const currentSegment = Math.min(segmentCount - 1, Math.floor(playbackHead / PLAYBACK_SEGMENT_MS));
                            const customName = board.groupNames?.[`${activePage}:${index}`];
                            const name = customName ?? autoGroupName(layer.view);
                            const hidden = hiddenLayers.includes(index);
                            const disabled = duration === 0 || isDrawing;
                            return (
                              <li
                                key={start}
                                className={`timeline-group layer${index === currentSegment ? ' current' : ''}${hidden || groupHidden ? ' hidden-layer' : ''}`}
                              >
                                <div className="layer-row">
                                  <button
                                    className="tg-icon eye"
                                    onClick={() =>
                                      setHiddenLayers((previous) =>
                                        previous.includes(index) ? previous.filter((item) => item !== index) : [...previous, index],
                                      )
                                    }
                                    disabled={isDrawing}
                                    aria-pressed={!hidden}
                                    aria-label={`레이어 ${index + 1} ${hidden ? '보이기' : '숨기기'}`}
                                    title={hidden ? '보이기' : '숨기기'}
                                  >
                                    {hidden ? '◌' : '◉'}
                                  </button>
                                  <button
                                    className="tg-main"
                                    onClick={() => seek(start / duration)}
                                    disabled={disabled}
                                    aria-label={`레이어 ${index + 1} ${name}, ${formatPreciseTime(start)}부터 ${formatPreciseTime(end)}까지, 획 ${layer.view.length}개`}
                                    aria-current={index === currentSegment ? 'time' : undefined}
                                  >
                                    <span className="tg-text">
                                      <b>레이어 {index + 1}</b>
                                      <small>
                                        {name} · {formatTime(start)}–{formatTime(Math.ceil(end / 1000) * 1000)} · 획 {layer.view.length}
                                      </small>
                                    </span>
                                    <LayerWindow
                                      strokes={layer.view}
                                      pdf={pdf}
                                      format={format}
                                      paper={document.paper}
                                      orientation={document.orientation}
                                      pageNumber={activePage}
                                      slideDocId={format === 'pptx' ? document.id : undefined}
                                    />
                                  </button>
                                </div>
                                <div className="layer-actions">
                                  <button
                                    className="tg-icon"
                                    onClick={() => moveLayerOrder(index, 'up')}
                                    disabled={disabled || position === 0}
                                    aria-label={`레이어 ${index + 1} 위로`}
                                    title="목록에서 위로 (뒤쪽으로)"
                                  >
                                    ▲
                                  </button>
                                  <button
                                    className="tg-icon"
                                    onClick={() => moveLayerOrder(index, 'down')}
                                    disabled={disabled || position === groupLayers.length - 1}
                                    aria-label={`레이어 ${index + 1} 아래로`}
                                    title="목록에서 아래로 (앞쪽으로)"
                                  >
                                    ▼
                                  </button>
                                  {layerGroups.length > 1 && (
                                    <select
                                      className="lg-select"
                                      value={layer.groupId}
                                      onChange={(event) => moveLayerToGroup(index, event.target.value)}
                                      disabled={disabled}
                                      aria-label={`레이어 ${index + 1} 그룹 이동`}
                                      title="그룹 이동"
                                    >
                                      {layerGroups.map((item) => (
                                        <option key={item.id} value={item.id}>
                                          {item.name}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  <span className="lg-spacer" />
                                  <button className="tg-icon" onClick={() => renameGroup(index, name)} disabled={disabled} aria-label={`레이어 ${index + 1} 이름 바꾸기`} title="이름 바꾸기">
                                    <Icon name="pen" size={14} />
                                  </button>
                                  <button className="tg-icon play" onClick={() => playGroup(index)} disabled={disabled} aria-label={`레이어 ${index + 1}만 재생`} title="이 레이어만 재생">
                                    <Icon name="play" size={14} />
                                  </button>
                                  <button className="tg-icon danger" onClick={() => deleteLayer(index)} disabled={disabled} aria-label={`레이어 ${index + 1} 삭제`} title="레이어 삭제">
                                    <Icon name="trash" size={14} />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </section>
                  );
                })}
              <button className="lg-add" onClick={addLayerGroup}>
                + 레이어 그룹 추가
              </button>
            </div>            <label className="playback-progress">
              <span className="visually-hidden">재생 위치 이동</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.001}
                value={progress}
                onChange={(event) => seek(Number(event.target.value))}
                disabled={strokes.length === 0 || isDrawing}
              />
            </label>
            <span className="playback-time">{formatTime(playbackHead)} / {formatTime(duration)}</span>
          </aside>
        )}
      </div>
    </section>
  );
}

