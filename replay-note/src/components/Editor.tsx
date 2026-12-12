import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, DocumentFormat, DocumentRecord, Point, Stroke, Tool } from '../types';
import {
  drawLiveSegment,
  PAGE_UNITS,
  pageDuration,
  PARAGRAPH_IDLE_MS,
  redrawPage,
  shapePoints,
  type ShapeKind,
} from '../utils/drawing';
import { documentFormat } from '../utils/document';
import { openPdf, pdfErrorMessage, type PdfDocument } from '../utils/pdf';
import { saveBoard, saveDocument } from '../utils/storage';
import { OfficeDocumentSurface, PdfDocumentPages, type InkPointer } from './DocumentPages';
import Icon from './Icon';
import ThumbnailSidebar from './ThumbnailSidebar';

const COLORS = ['#111827', '#dc2626', '#2563eb', '#15803d', '#f59e0b', '#7c3aed'];
const MIN_WIDTH = 10;
const MAX_WIDTH = 120;
const SPEEDS = [0.5, 1, 2];
const PLAYBACK_SEGMENT_MS = 3000;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

type ToolKey = 'hand' | 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'ellipse';

function clampZoom(value: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 100) / 100;
}

function findScrollable(start: HTMLElement, limit: HTMLElement): HTMLElement {
  let node: HTMLElement | null = start;
  while (node && node !== limit.parentElement) {
    const overflow = getComputedStyle(node);
    const canScroll =
      (node.scrollHeight > node.clientHeight + 1 && /(auto|scroll)/.test(overflow.overflowY)) ||
      (node.scrollWidth > node.clientWidth + 1 && /(auto|scroll)/.test(overflow.overflowX));
    if (canScroll) return node;
    node = node.parentElement;
  }
  return limit;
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
  const [width, setWidth] = useState(42);
  const [handMode, setHandMode] = useState(false);
  const [shape, setShape] = useState<ShapeKind>('free');
  const [zoom, setZoom] = useState(1);
  const [showSidebar, setShowSidebar] = useState(() => window.innerWidth > 900);
  const [showPlayback, setShowPlayback] = useState(() => window.innerWidth > 1100);
  const stageRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ x: number; y: number; target: HTMLElement } | null>(null);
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
  const playheadRef = useRef(0);
  const speedRef = useRef(speed);
  const boardRef = useRef(board);
  const historyPageRef = useRef(activePage);
  const lastActivityRef = useRef(new Map<number, number>());
  const persistedPageCountRef = useRef(document.pageCount);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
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
      const head = Math.min(playheadRef.current, duration);
      if (time - lastUpdate > 80 || head >= duration) {
        setProgress(duration > 0 ? head / duration : 1);
        lastUpdate = time;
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
    if (event.pointerType === 'touch' || isPlaying || handMode) return;
    if (isPaused) {
      setIsPaused(false);
      playheadRef.current = 0;
      setProgress(0);
    }
    setActivePage(pageNumber);
    canvas.setPointerCapture(event.pointerId);
    const pageStrokes = boardRef.current.pages.find((page) => page.pageNumber === pageNumber)?.strokes ?? [];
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
    drawLiveSegment(canvas, stroke, point, point);
  }

  function handlePointerMove(canvas: HTMLCanvasElement, event: InkPointer) {
    const active = drawingRef.current;
    if (!active) return;
    if (active.shape !== 'free') {
      const end = toPoint(canvas, event, active.origin.t);
      active.stroke.points = shapePoints(active.shape, active.origin, end, active.origin.t);
      const pageStrokes = boardRef.current.pages.find((page) => page.pageNumber === active.pageNumber)?.strokes ?? [];
      redrawPage(canvas, [...pageStrokes, active.stroke]);
      return;
    }
    const point = toPoint(canvas, event, pageDuration(
      boardRef.current.pages.find((page) => page.pageNumber === active.pageNumber)?.strokes ?? [],
    ) + performance.now() - active.startedAt);
    const previous = active.stroke.points[active.stroke.points.length - 1];
    active.stroke.points.push(point);
    drawLiveSegment(canvas, active.stroke, previous, point);
  }

  function handlePointerUp() {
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

  async function save() {
    const title = board.title.trim();
    if (!title) {
      setError('판 이름을 입력하세요.');
      return;
    }
    const now = new Date().toISOString();
    const next = { ...board, title, updatedAt: now, savedAt: now };
    setIsSaving(true);
    try {
      await queueSave(next);
      setBoard(next);
      setHasUnsavedChanges(false);
      setNotice('이 판을 저장했습니다. 임시본도 자동으로 보관됩니다.');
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
    if (!isPaused) playheadRef.current = 0;
    setProgress(duration > 0 ? playheadRef.current / duration : 0);
    setIsPaused(false);
    setIsPlaying(true);
  }

  function stopPlayback() {
    setIsPlaying(false);
    setIsPaused(false);
    playheadRef.current = 0;
    setProgress(0);
  }

  function seek(value: number) {
    const next = Math.max(0, Math.min(1, value)) * duration;
    playheadRef.current = next;
    setProgress(duration > 0 ? next / duration : 0);
    setIsPlaying(false);
    setIsPaused(true);
  }

  const paragraphCount = strokes.length === 0 ? 0 : lastParagraph(strokes) + 1;
  const segmentCount = Math.ceil(duration / PLAYBACK_SEGMENT_MS);
  const onDrawStart = useCallback(handlePointerDown, [color, handMode, isPaused, isPlaying, shape, tool, width]);
  const onDrawMove = useCallback(handlePointerMove, []);
  const onDrawEnd = useCallback(handlePointerUp, []);
  const onPdfRenderError = useCallback((reason: unknown) => {
    setDocumentError(pdfErrorMessage(reason) ?? messageFrom(reason));
  }, []);
  const onOfficeError = useCallback((reason: unknown) => {
    setDocumentError(messageFrom(reason));
  }, []);
  const isAnimating = isPlaying || isPaused;

  const activeTool: ToolKey = handMode
    ? 'hand'
    : tool === 'eraser'
      ? 'eraser'
      : shape !== 'free'
        ? shape
        : tool;

  function chooseTool(key: ToolKey) {
    setHandMode(key === 'hand');
    if (key === 'hand') return;
    if (key === 'pen' || key === 'highlighter' || key === 'eraser') {
      setTool(key);
      setShape('free');
      return;
    }
    if (tool === 'eraser') setTool('pen');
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

  function startPan(event: React.PointerEvent<HTMLDivElement>) {
    if (!handMode || event.pointerType === 'touch') return;
    const stage = stageRef.current;
    if (!stage) return;
    const target = findScrollable(event.target as HTMLElement, stage);
    panRef.current = { x: event.clientX, y: event.clientY, target };
    stage.setPointerCapture(event.pointerId);
  }

  function movePan(event: React.PointerEvent<HTMLDivElement>) {
    const pan = panRef.current;
    if (!pan) return;
    pan.target.scrollLeft -= event.clientX - pan.x;
    pan.target.scrollTop -= event.clientY - pan.y;
    pan.x = event.clientX;
    pan.y = event.clientY;
  }

  function endPan() {
    panRef.current = null;
  }

  const shortcutsRef = useRef({ undo, redo, changeZoom, zoom });
  shortcutsRef.current = { undo, redo, changeZoom, zoom };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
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

  const toolButtons: { key: ToolKey; label: string }[] = [
    { key: 'hand', label: '이동 (손)' },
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
          {toolButtons.map((item) => (
            <button
              key={item.key}
              className={`gn-btn${activeTool === item.key ? ' on' : ''}`}
              onClick={() => chooseTool(item.key)}
              aria-pressed={activeTool === item.key}
              aria-label={item.label}
              title={item.label}
            >
              <Icon name={item.key as 'hand' | 'pen' | 'highlighter' | 'eraser'} />
            </button>
          ))}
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
        <div className="tool-group color-picker" aria-label="색상">
          {COLORS.map((item) => (
            <button
              key={item}
              className={`color-swatch${color === item ? ' selected' : ''}`}
              style={{ backgroundColor: item }}
              onClick={() => {
                setColor(item);
                setHandMode(false);
                if (tool === 'eraser') setTool('pen');
              }}
              aria-label={`색상 ${item}`}
              aria-pressed={color === item}
            />
          ))}
          <label className="color-custom" title="직접 고르기">
            <span className="visually-hidden">색상 직접 고르기</span>
            <input
              type="color"
              value={color}
              onChange={(event) => {
                setColor(event.target.value);
                setHandMode(false);
                if (tool === 'eraser') setTool('pen');
              }}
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
              width: Math.max(4, width / 5),
              height: Math.max(4, width / 5),
              background: tool === 'eraser' ? '#cbd5e1' : color,
              opacity: tool === 'highlighter' ? 0.4 : 1,
            }}
            aria-hidden="true"
          />
        </label>
        <span className="toolbar-hint">
          {handMode ? '이동 모드: 끌어서 화면을 옮겨요' : '펜·마우스로 필기 · 손가락으로 문서 이동 · Ctrl+휠로 확대'}
        </span>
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
            onSelect={goToPage}
          />
        )}

        <div
          className="document-reading-stage"
          ref={stageRef}
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
        >
          {format === 'pdf' ? (
            pdf ? (
              <PdfDocumentPages
                document={pdf}
                pageCount={pageCount}
                board={board}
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
              board={board}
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
            <p className="timeline-label">3초 단위로 이동</p>
            <div className="timeline-segments" aria-label="3초 단위 재생 위치">
              {Array.from({ length: segmentCount }, (_, index) => {
                const start = index * PLAYBACK_SEGMENT_MS;
                const end = Math.min(start + PLAYBACK_SEGMENT_MS, duration);
                const currentSegment = Math.min(
                  segmentCount - 1,
                  Math.floor(playbackHead / PLAYBACK_SEGMENT_MS),
                );
                return (
                  <button
                    key={start}
                    className={`timeline-segment${index < currentSegment ? ' completed' : ''}${index === currentSegment ? ' current' : ''}`}
                    onClick={() => seek(start / duration)}
                    disabled={duration === 0 || isDrawing}
                    aria-label={`${formatPreciseTime(start)}부터 ${formatPreciseTime(end)}까지`}
                    aria-current={index === currentSegment ? 'time' : undefined}
                    title={`${formatPreciseTime(start)} – ${formatPreciseTime(end)}`}
                  >
                    {formatTime(start)}
                  </button>
                );
              })}
              {segmentCount === 0 && <span className="muted">필기하면 타임라인이 생겨요.</span>}
            </div>
            <label className="playback-progress">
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
