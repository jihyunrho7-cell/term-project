import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Board, DocumentFormat, DocumentRecord, Point, Stroke, Tool } from '../types';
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
import { pageAspect } from '../utils/paper';
import { openPdf, pdfErrorMessage, type PdfDocument } from '../utils/pdf';
import { saveBoard, saveDocument } from '../utils/storage';
import { NotePages, OfficeDocumentSurface, PdfDocumentPages, type InkPointer } from './DocumentPages';
import Icon from './Icon';
import ThumbnailSidebar, { defaultThumbAspect, Thumbnail } from './ThumbnailSidebar';

const COLORS = ['#111827', '#dc2626', '#2563eb', '#15803d', '#f59e0b', '#7c3aed'];
const HIGHLIGHT_COLORS = ['#facc15', '#4ade80', '#f472b6', '#38bdf8', '#fb923c'];
const MIN_WIDTH = 10;
const MAX_WIDTH = 120;
const SPEEDS = [0.5, 1, 2];
const PLAYBACK_SEGMENT_MS = 3000;
const AUTO_SAVE_MS = 5 * 60 * 1000; // 자동 저장 주기: 5분
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

type ToolKey = 'hand' | 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'ellipse';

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
};

type ActiveStroke = {
  stroke: Stroke;
  pageNumber: number;
  startedAt: number;
  shape: ShapeKind;
  origin: Point;
};

function messageFrom(error: unknown): string {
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

/** 레이어 한 장의 작은 미리보기: 그 3초 동안 쓴 획만 그려서 보여 준다. */
function LayerThumb({ strokes, aspect }: { strokes: Stroke[]; aspect: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = 120;
    canvas.height = Math.round(120 * aspect);
    redrawPage(canvas, strokes);
  }, [strokes, aspect]);
  return <canvas ref={ref} className="layer-thumb" style={{ aspectRatio: `1 / ${aspect}` }} aria-hidden="true" />;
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

export default function Editor({ board: initialBoard, document, onBack }: Props) {
  const format: DocumentFormat = document.format ?? documentFormat(document.name) ?? 'pdf';
  const [board, setBoard] = useState(initialBoard);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [pageCount, setPageCount] = useState(Math.max(1, document.pageCount));
  const [activePage, setActivePage] = useState(1);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(60);
  const penColorRef = useRef(COLORS[0]);
  const highlightColorRef = useRef(HIGHLIGHT_COLORS[0]);
  const [handMode, setHandMode] = useState(false);
  const [shape, setShape] = useState<ShapeKind>('free');
  const [zoom, setZoom] = useState(1);
  const [showSidebar, setShowSidebar] = useState(() => window.innerWidth > 900);
  const [showPlayback, setShowPlayback] = useState(() => window.innerWidth > 1100);
  const stageRef = useRef<HTMLDivElement>(null);
  const [selection, setSelectionState] = useState<Selection | null>(null);
  const selectionRef = useRef<Selection | null>(null);
  const selectDragRef = useRef<SelectDrag | null>(null);
  const handModeRef = useRef(false);
  handModeRef.current = handMode;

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
  const [layerView, setLayerView] = useState(false);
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
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * PAGE_UNITS),
      y: Math.round(((event.clientY - rect.top) / rect.height) * PAGE_UNITS),
      t: time,
      pressure: event.pointerType === 'mouse' ? 0.5 : Math.max(0.1, event.pressure),
    };
  }

  function handlePointerDown(canvas: HTMLCanvasElement, event: InkPointer, pageNumber: number) {
    if (event.pointerType === 'touch' || isPlaying) return;
    if (isPaused) {
      setIsPaused(false);
      playheadRef.current = 0;
      setProgress(0);
    }
    setHiddenLayers([]);
    setActivePage(pageNumber);
    canvas.setPointerCapture(event.pointerId);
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
    const now = performance.now();
    const previousActivity = lastActivityRef.current.get(pageNumber);
    const idleTime = previousActivity === undefined ? 0 : now - previousActivity;
    const startTime = pageDuration(pageStrokes);
    const paragraph = lastParagraph(pageStrokes) + (idleTime > PARAGRAPH_IDLE_MS ? 1 : 0);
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
    };
    setIsDrawing(true);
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
      const visual = stroke.width * unitX * (stroke.tool === 'highlighter' ? HIGHLIGHTER_SCALE : 0.5);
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
      redrawPage(canvas, [...pageStrokes, active.stroke]);
      return;
    }
    const point = toPoint(canvas, event, pageDuration(pageStrokes) + performance.now() - active.startedAt);
    const previous = active.stroke.points[active.stroke.points.length - 1];
    active.stroke.points.push(point);
    if (active.stroke.tool === 'highlighter') {
      redrawPage(canvas, [...pageStrokes, active.stroke]);
    } else {
      drawLiveSegment(canvas, active.stroke, previous, point);
    }
  }

  function handlePointerUp() {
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
    const nextStrokes = [...pageStrokes, active.stroke];
    lastActivityRef.current.set(active.pageNumber, performance.now());
    drawingRef.current = null;
    setIsDrawing(false);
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
  const displayBoard = useMemo(() => {
    if (hiddenLayers.length === 0) return board;
    return {
      ...board,
      pages: board.pages.map((page) =>
        page.pageNumber === activePage
          ? {
              ...page,
              strokes: page.strokes.filter(
                (stroke) => !hiddenLayers.includes(layerOf(stroke, Math.ceil(pageDuration(page.strokes) / PLAYBACK_SEGMENT_MS))),
              ),
            }
          : page,
      ),
    };
  }, [board, hiddenLayers, activePage]);
  const layerAspect = pageAspect(document.orientation ?? 'portrait');

  const activeTool: ToolKey = handMode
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
    if (key === 'hand') return;
    setSelection(null);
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
          const reach = 10 + (stroke.width * unitX * (stroke.tool === 'highlighter' ? HIGHLIGHTER_SCALE : 0.5)) / 2;
          if (distance <= reach && (!best || distance < best.distance)) best = { id: stroke.id, distance };
        }
        ids = best ? [best.id] : [];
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

  const shortcutsRef = useRef({ undo, redo, changeZoom, zoom, deleteSelection });
  shortcutsRef.current = { undo, redo, changeZoom, zoom, deleteSelection };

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
      if (event.key === 'z' || event.key === 'Z') {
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
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  // 태블릿: 필기 캔버스는 touch-action:none 이므로 손가락 한 개로 화면을 넘기는 동작을 직접 처리한다.
  // 펜이 화면에 닿아 있는 동안의 손바닥 터치는 무시한다(팜 리젝션).
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    let penDown = false;
    let touch: { id: number; x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      if (event.pointerType === 'pen') {
        penDown = true;
        touch = null;
        return;
      }
      if (event.pointerType === 'touch' && !penDown) {
        touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    };
    const move = (event: PointerEvent) => {
      if (!touch || event.pointerId !== touch.id || penDown) return;
      stage.scrollTop -= event.clientY - touch.y;
      stage.scrollLeft -= event.clientX - touch.x;
      touch = { id: touch.id, x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent) => {
      if (event.pointerType === 'pen') penDown = false;
      if (touch && event.pointerId === touch.id) touch = null;
    };
    stage.addEventListener('pointerdown', down, true);
    stage.addEventListener('pointermove', move, true);
    stage.addEventListener('pointerup', up, true);
    stage.addEventListener('pointercancel', up, true);
    return () => {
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
          <button className="gn-btn" onClick={toggleFullscreen} aria-label="전체 화면" title="전체 화면">
            <Icon name="fullscreen" />
          </button>
          <button
            className={`gn-btn${showPlayback ? ' on' : ''}`}
            onClick={() => setShowPlayback((value) => !value)}
            aria-pressed={showPlayback}
            aria-label="필기 과정 재생 패널"
            title="필기 과정 재생"
          >
            <Icon name="panel" />
          </button>
          <button className="gn-save" onClick={() => void save()} disabled={isSaving}>
            <Icon name="save" size={18} />
            {isSaving ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>

      <div className="gn-options" aria-label="펜 설정">
        <span className="toolbar-hint">
          {handMode
            ? '끌어서 선택 · 안쪽 끌면 이동 · 모서리로 크기 · Delete 삭제'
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
              width: Math.max(4, (width / 5) * (tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1)),
              height: Math.max(4, (width / 5) * (tool === 'highlighter' ? HIGHLIGHTER_SCALE : 1)),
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

      <div className="editor-body">
        {showSidebar && (
          <ThumbnailSidebar
            pdf={pdf}
            format={format}
            pageCount={pageCount}
            activePage={activePage}
            board={board}
            documentName={document.name}
            paper={document.paper}
            orientation={document.orientation}
            onSelect={goToPage}
          />
        )}

        <div
          className="document-reading-stage"
          hidden={layerView}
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

        {layerView && (
          <div className="layer-stack" aria-label="3초 단위 레이어 화면">
            {segmentCount === 0 && <p className="layer-empty">필기하면 3초마다 한 장씩 레이어 화면이 쌓여요.</p>}
            {Array.from({ length: segmentCount }, (_, index) => {
              const start = index * PLAYBACK_SEGMENT_MS;
              const end = Math.min(start + PLAYBACK_SEGMENT_MS, duration);
              const inGroup = strokes.filter((stroke) => layerOf(stroke, segmentCount) === index);
              if (inGroup.length === 0) return null;
              const name = board.groupNames?.[`${activePage}:${index}`] ?? autoGroupName(inGroup);
              return (
                <section key={start} className="layer-frame">
                  <header>
                    <span className="lf-no">{index + 1}</span>
                    <div>
                      <strong>레이어 {index + 1}</strong>
                      <small>
                        {formatTime(start)} – {formatTime(Math.ceil(end / 1000) * 1000)} · {name} · 획 {inGroup.length}
                      </small>
                    </div>
                    <button className="lf-btn" onClick={() => renameGroup(index, name)} title="이름 바꾸기" aria-label={`레이어 ${index + 1} 이름 바꾸기`}>
                      <Icon name="pen" size={15} />
                    </button>
                    <button
                      className="lf-btn play"
                      onClick={() => {
                        setLayerView(false);
                        playGroup(index);
                      }}
                      title="이 레이어만 재생"
                      aria-label={`레이어 ${index + 1}만 재생`}
                    >
                      <Icon name="play" size={15} />
                    </button>
                  </header>
                  <div className="lf-page">
                    <Thumbnail
                      pdf={pdf}
                      aspect={defaultThumbAspect(format, document.orientation)}
                      pageNumber={activePage}
                      strokes={inGroup}
                      paper={format === 'note' ? document.paper : undefined}
                      usePaper={format === 'note'}
                      width={460}
                    />
                  </div>
                </section>
              );
            })}
          </div>
        )}
        {showPlayback && (
          <aside className="playback-panel" aria-label="필기 과정 재생">
            <h3>필기 과정</h3>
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
            <button className="layer-view-btn" onClick={() => setLayerView((value) => !value)} aria-pressed={layerView}>
              {layerView ? '← 문서 화면으로 돌아가기' : '레이어 화면으로 보기'}
            </button>
            <p className="timeline-label">레이어 (3초마다 한 장)</p>
            <ol className="timeline-groups layers" aria-label="3초 단위 레이어">
              {Array.from({ length: segmentCount }, (_, i) => segmentCount - 1 - i).map((index) => {
                const start = index * PLAYBACK_SEGMENT_MS;
                const end = Math.min(start + PLAYBACK_SEGMENT_MS, duration);
                const currentSegment = Math.min(
                  segmentCount - 1,
                  Math.floor(playbackHead / PLAYBACK_SEGMENT_MS),
                );
                const inGroup = strokes.filter((stroke) => layerOf(stroke, segmentCount) === index);
                const customName = board.groupNames?.[`${activePage}:${index}`];
                const name = customName ?? autoGroupName(inGroup);
                const hidden = hiddenLayers.includes(index);
                const disabled = duration === 0 || isDrawing;
                return (
                  <li
                    key={start}
                    className={`timeline-group layer${index === currentSegment ? ' current' : ''}${hidden ? ' hidden-layer' : ''}`}
                  >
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
                      aria-label={`레이어 ${index + 1} ${name}, ${formatPreciseTime(start)}부터 ${formatPreciseTime(end)}까지, 획 ${inGroup.length}개`}
                      aria-current={index === currentSegment ? 'time' : undefined}
                    >
                      <LayerThumb strokes={inGroup} aspect={layerAspect} />
                      <span className="tg-text">
                        <b>레이어 {index + 1}</b>
                        <small>
                          {name} · {formatTime(start)}–{formatTime(Math.ceil(end / 1000) * 1000)} · 획 {inGroup.length}
                        </small>
                      </span>
                    </button>
                    <button
                      className="tg-icon"
                      onClick={() => renameGroup(index, name)}
                      disabled={disabled}
                      aria-label={`레이어 ${index + 1} 이름 바꾸기`}
                      title="이름 바꾸기"
                    >
                      <Icon name="pen" size={14} />
                    </button>
                    <button
                      className="tg-icon play"
                      onClick={() => playGroup(index)}
                      disabled={disabled}
                      aria-label={`레이어 ${index + 1}만 재생`}
                      title="이 레이어만 재생"
                    >
                      <Icon name="play" size={14} />
                    </button>
                  </li>
                );
              })}
              {segmentCount === 0 && <li className="muted">필기하면 3초마다 레이어가 한 장씩 쌓여요.</li>}
            </ol>            <label className="playback-progress">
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

