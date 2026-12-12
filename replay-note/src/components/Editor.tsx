import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, DocumentFormat, DocumentRecord, Point, Stroke, Tool } from '../types';
import { drawLiveSegment, PAGE_UNITS, pageDuration, PARAGRAPH_IDLE_MS } from '../utils/drawing';
import { documentFormat, documentFormatLabel } from '../utils/document';
import { openPdf, pdfErrorMessage, type PdfDocument } from '../utils/pdf';
import { saveBoard, saveDocument } from '../utils/storage';
import { OfficeDocumentSurface, PdfDocumentPages, type InkPointer } from './DocumentPages';

const COLORS = ['#172554', '#dc2626', '#2563eb', '#15803d', '#f59e0b'];
const WIDTHS = [
  { label: '얇게', value: 24 },
  { label: '보통', value: 42 },
  { label: '굵게', value: 68 },
];
const SPEEDS = [0.5, 1, 2];
const TOOLS: { value: Tool; label: string }[] = [
  { value: 'pen', label: '펜' },
  { value: 'highlighter', label: '형광펜' },
  { value: 'eraser', label: '지우개' },
];
const PLAYBACK_SEGMENT_MS = 3000;

type Props = {
  board: Board;
  document: DocumentRecord;
  onBack: () => void;
};

type ActiveStroke = {
  stroke: Stroke;
  pageNumber: number;
  startedAt: number;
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
  const [width, setWidth] = useState(WIDTHS[1].value);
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
    if (event.pointerType === 'touch' || isPlaying) return;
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
    drawingRef.current = { stroke, pageNumber, startedAt: now };
    setIsDrawing(true);
    drawLiveSegment(canvas, stroke, point, point);
  }

  function handlePointerMove(canvas: HTMLCanvasElement, event: InkPointer) {
    const active = drawingRef.current;
    if (!active) return;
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
  const onDrawStart = useCallback(handlePointerDown, [color, isPaused, isPlaying, tool, width]);
  const onDrawMove = useCallback(handlePointerMove, []);
  const onDrawEnd = useCallback(handlePointerUp, []);
  const onPdfRenderError = useCallback((reason: unknown) => {
    setDocumentError(pdfErrorMessage(reason) ?? messageFrom(reason));
  }, []);
  const onOfficeError = useCallback((reason: unknown) => {
    setDocumentError(messageFrom(reason));
  }, []);
  const isAnimating = isPlaying || isPaused;

  return (
    <section className="editor">
      <div className="editor-topbar">
        <button onClick={back}>← 보관함</button>
        <div className="editor-document">
          <strong title={document.name}>{document.name}</strong>
          <span>{documentFormatLabel(format)} · 원본 문서는 이 기기에 그대로 보관됩니다</span>
        </div>
        <div className="row">
          <input
            className="title-input"
            value={board.title}
            onChange={(event) => {
              const now = new Date().toISOString();
              setBoard((previous) => ({ ...previous, title: event.target.value, updatedAt: now }));
              setHasUnsavedChanges(true);
            }}
            aria-label="판 이름"
            placeholder="판 이름"
          />
          <button className="primary" onClick={() => void save()} disabled={isSaving}>
            {isSaving ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>

      {recoveryNeeded && <p className="recovery-banner" role="status">{notice}</p>}
      {notice && !recoveryNeeded && <p className="msg" role="status">{notice}</p>}
      {error && <p className="msg error" role="alert">{error}</p>}
      {documentError && <p className="msg error" role="alert">문서를 표시하지 못했습니다: {documentError}</p>}

      <div className="editor-toolbar" role="toolbar" aria-label="필기 도구">
        <div className="tool-group">
          {TOOLS.map((item) => (
            <button
              key={item.value}
              className={tool === item.value ? 'active' : ''}
              onClick={() => setTool(item.value)}
              aria-pressed={tool === item.value}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="toolbar-divider" />
        <div className="tool-group color-picker" aria-label="펜 색상">
          {COLORS.map((item) => (
            <button
              key={item}
              className={`color-swatch${color === item ? ' selected' : ''}`}
              style={{ backgroundColor: item }}
              onClick={() => {
                setColor(item);
                setTool('pen');
              }}
              aria-label={`색상 ${item}`}
              aria-pressed={color === item}
            />
          ))}
        </div>
        <span className="toolbar-divider" />
        <div className="tool-group">
          {WIDTHS.map((item) => (
            <button
              key={item.value}
              className={width === item.value ? 'active' : ''}
              onClick={() => setWidth(item.value)}
              aria-pressed={width === item.value}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="toolbar-divider" />
        <div className="tool-group">
          <button onClick={undo} disabled={undoStack.length === 0 || isDrawing}>실행 취소</button>
          <button onClick={redo} disabled={redoStack.length === 0 || isDrawing}>다시 실행</button>
        </div>
        <span className="toolbar-hint">펜·마우스로 필기 · 손가락으로 문서 이동</span>
      </div>

      <div className="editor-layout">
        <div className="editor-document-column">
          <div className="document-reading-stage">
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
                onPageCount={handlePageCount}
                onActivePage={handleActivePage}
                onError={onOfficeError}
                onDrawStart={onDrawStart}
                onDrawMove={onDrawMove}
                onDrawEnd={onDrawEnd}
              />
            )}
          </div>
          <div className="page-summary">
            {activePage} / {pageCount}쪽 · {paragraphCount}개 단락 · {strokes.length}개 획
          </div>
        </div>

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
      </div>
    </section>
  );
}
