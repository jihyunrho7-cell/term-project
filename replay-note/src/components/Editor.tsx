import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Board, DocumentRecord, Point, Stroke, Tool } from '../types';
import { drawLiveSegment, PAGE_UNITS, pageDuration, PARAGRAPH_IDLE_MS, redrawPage } from '../utils/drawing';
import { openPdf, pdfErrorMessage, type PdfDocument } from '../utils/pdf';
import { saveBoard } from '../utils/storage';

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

type Props = {
  board: Board;
  document: DocumentRecord;
  onBack: () => void;
};

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : '작업을 완료하지 못했습니다.';
}

function lastParagraph(strokes: Stroke[]): number {
  return strokes.reduce((value, stroke) => Math.max(value, stroke.paragraph), 0);
}

export default function Editor({ board: initialBoard, document, onBack }: Props) {
  const [board, setBoard] = useState(initialBoard);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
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
  const [pdfError, setPdfError] = useState('');
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [showRecoveryBanner, setShowRecoveryBanner] = useState(
    initialBoard.savedAt === null
      ? initialBoard.updatedAt !== initialBoard.createdAt
      : initialBoard.updatedAt !== initialBoard.savedAt,
  );

  const pageWrapRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<Stroke | null>(null);
  const activeStrokeStartRef = useRef(0);
  const elapsedRef = useRef(0);
  const lastActivityRef = useRef<number | null>(null);
  const playheadRef = useRef(0);
  const speedRef = useRef(speed);
  const boardRef = useRef(board);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  speedRef.current = speed;
  boardRef.current = board;

  const currentPage = board.pages[pageNumber - 1];
  const strokes = currentPage?.strokes ?? [];
  const duration = pageDuration(strokes);
  const recoveryNeeded = showRecoveryBanner;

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
    void openPdf(document.file)
      .then((result) => {
        if (!active) {
          void result.destroy();
          return;
        }
        loaded = result;
        setPdf(result);
        setPdfError('');
      })
      .catch((reason: unknown) => setPdfError(pdfErrorMessage(reason) ?? messageFrom(reason)));
    return () => {
      active = false;
      if (loaded) void loaded.destroy();
    };
  }, [document]);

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
      const liveStroke = drawingRef.current;
      const current = boardRef.current;
      if (!liveStroke) return;
      const snapshot: Board = {
        ...current,
        updatedAt: new Date().toISOString(),
        pages: current.pages.map((page, index) =>
          index === pageNumber - 1
            ? { ...page, strokes: [...page.strokes.filter((stroke) => stroke.id !== liveStroke.id), { ...liveStroke, points: [...liveStroke.points] }] }
            : page,
        ),
      };
      void queueSave(snapshot).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isDrawing, pageNumber, queueSave]);

  useEffect(() => {
    if (!pdf || !pageWrapRef.current || !pdfCanvasRef.current || !inkCanvasRef.current) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let renderGeneration = 0;
    let renderChain: Promise<void> = Promise.resolve();

    const renderPage = () => {
      const generation = ++renderGeneration;
      renderTask?.cancel();
      renderChain = renderChain
        .catch(() => undefined)
        .then(async () => {
          if (cancelled || generation !== renderGeneration) return;
          const page = await pdf.getPage(pageNumber);
          if (cancelled || generation !== renderGeneration) return;
          const base = page.getViewport({ scale: 1 });
          const availableWidth = Math.max(
            280,
            Math.min(pageWrapRef.current?.parentElement?.clientWidth ?? 900, 1100),
          );
          const viewport = page.getViewport({ scale: availableWidth / base.width });
          const outputScale = Math.min(window.devicePixelRatio || 1, 2);

          const pdfCanvas = pdfCanvasRef.current;
          const inkCanvas = inkCanvasRef.current;
          if (!pdfCanvas || !inkCanvas) return;
          pdfCanvas.width = Math.ceil(viewport.width * outputScale);
          pdfCanvas.height = Math.ceil(viewport.height * outputScale);
          inkCanvas.width = pdfCanvas.width;
          inkCanvas.height = pdfCanvas.height;
          for (const canvas of [pdfCanvas, inkCanvas]) {
            canvas.style.width = `${viewport.width}px`;
            canvas.style.height = `${viewport.height}px`;
          }
          if (pageWrapRef.current) {
            pageWrapRef.current.style.width = `${viewport.width}px`;
            pageWrapRef.current.style.height = `${viewport.height}px`;
          }

          const context = pdfCanvas.getContext('2d');
          if (!context) throw new Error('PDF 화면을 준비하지 못했습니다.');
          const task = page.render({
            canvasContext: context,
            viewport,
            transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
          });
          renderTask = task;
          await task.promise;
          if (!cancelled && generation === renderGeneration) {
            setCanvasRevision((revision) => revision + 1);
          }
          if (renderTask === task) renderTask = null;
        })
        .catch((reason: unknown) => {
          if (reason instanceof Error && reason.name === 'RenderingCancelledException') return;
          if (!cancelled && generation === renderGeneration) {
            setPdfError(pdfErrorMessage(reason) ?? messageFrom(reason));
          }
        });
    };

    const observer = new ResizeObserver(() => void renderPage());
    if (pageWrapRef.current) observer.observe(pageWrapRef.current.parentElement ?? pageWrapRef.current);
    void renderPage();
    return () => {
      cancelled = true;
      renderGeneration += 1;
      observer.disconnect();
      renderTask?.cancel();
    };
  }, [pdf, pageNumber]);

  useEffect(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    if (!isPlaying && !isPaused) {
      redrawPage(canvas, strokes);
      return;
    }

    let frame = 0;
    let lastFrame: number | null = null;
    let lastUiUpdate = 0;
    const animate = (time: number) => {
      if (lastFrame !== null) playheadRef.current += (time - lastFrame) * speedRef.current;
      lastFrame = time;
      const head = Math.min(playheadRef.current, duration);
      redrawPage(canvas, strokes, head);
      if (time - lastUiUpdate > 100) {
        setProgress(duration > 0 ? head / duration : 1);
        lastUiUpdate = time;
      }
      if (head >= duration) {
        playheadRef.current = duration;
        setProgress(1);
        setIsPlaying(false);
        setIsPaused(false);
        return;
      }
      if (isPlaying) frame = requestAnimationFrame(animate);
    };
    if (isPlaying) frame = requestAnimationFrame(animate);
    else redrawPage(canvas, strokes, playheadRef.current);
    return () => cancelAnimationFrame(frame);
  }, [canvasRevision, duration, isPlaying, isPaused, pageNumber, strokes]);

  useEffect(() => {
    elapsedRef.current = pageDuration(strokes);
    lastActivityRef.current = null;
    playheadRef.current = 0;
    setProgress(0);
    setIsPlaying(false);
    setIsPaused(false);
    setUndoStack([]);
    setRedoStack([]);
  }, [pageNumber, board.id]);

  function updateStrokes(nextStrokes: Stroke[]) {
    const now = new Date().toISOString();
    setBoard((previous) => ({
      ...previous,
      updatedAt: now,
      pages: previous.pages.map((page, index) =>
        index === pageNumber - 1 ? { ...page, strokes: nextStrokes } : page,
      ),
    }));
    setHasUnsavedChanges(true);
    setError('');
  }

  function toPoint(event: PointerEvent<HTMLCanvasElement>, time: number): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * PAGE_UNITS),
      y: Math.round(((event.clientY - rect.top) / rect.height) * PAGE_UNITS),
      t: time,
      pressure: event.pointerType === 'mouse' ? 0.5 : Math.max(0.1, event.pressure),
    };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === 'touch' || isPlaying || !pdf) return;
    if (isPaused) {
      setIsPaused(false);
      playheadRef.current = 0;
      setProgress(0);
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const now = performance.now();
    const startTime = elapsedRef.current;
    const idleTime = lastActivityRef.current === null ? 0 : now - lastActivityRef.current;
    const paragraph = lastParagraph(strokes) + (idleTime > PARAGRAPH_IDLE_MS ? 1 : 0);
    const nextStroke: Stroke = {
      id: crypto.randomUUID(),
      tool,
      color,
      width,
      paragraph,
      points: [toPoint(event, startTime)],
    };
    drawingRef.current = nextStroke;
    activeStrokeStartRef.current = now;
    setIsDrawing(true);
    drawLiveSegment(event.currentTarget, nextStroke, nextStroke.points[0], nextStroke.points[0]);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const activeStroke = drawingRef.current;
    if (!activeStroke) return;
    const elapsed = performance.now() - activeStrokeStartRef.current;
    const point = toPoint(event, elapsedRef.current + elapsed);
    const previous = activeStroke.points[activeStroke.points.length - 1];
    activeStroke.points.push(point);
    drawLiveSegment(event.currentTarget, activeStroke, previous, point);
  }

  function handlePointerUp() {
    const activeStroke = drawingRef.current;
    if (!activeStroke) return;
    const elapsed = performance.now() - activeStrokeStartRef.current;
    elapsedRef.current += elapsed;
    lastActivityRef.current = performance.now();
    drawingRef.current = null;
    setIsDrawing(false);
    setUndoStack((history) => [...history, strokes]);
    setRedoStack([]);
    updateStrokes([...strokes, activeStroke]);
  }

  function undo() {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((history) => [...history, strokes]);
    setUndoStack((history) => history.slice(0, -1));
    elapsedRef.current = pageDuration(previous);
    updateStrokes(previous);
  }

  function redo() {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((history) => [...history, strokes]);
    setRedoStack((history) => history.slice(0, -1));
    elapsedRef.current = pageDuration(next);
    updateStrokes(next);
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
    const next = value * duration;
    playheadRef.current = next;
    setProgress(value);
    if (isPlaying) setIsPlaying(false);
    setIsPaused(true);
    const canvas = inkCanvasRef.current;
    if (canvas) redrawPage(canvas, strokes, next);
  }

  const paragraphCount = strokes.length === 0 ? 0 : lastParagraph(strokes) + 1;
  const previousPage = () => setPageNumber((current) => Math.max(1, current - 1));
  const nextPage = () => setPageNumber((current) => Math.min(document.pageCount, current + 1));

  return (
    <section className="editor">
      <div className="editor-topbar">
        <button onClick={back}>← 보관함</button>
        <div className="editor-document">
          <strong title={document.name}>{document.name}</strong>
          <span>원본 PDF는 수정되지 않습니다</span>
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
      {pdfError && <p className="msg error" role="alert">PDF를 표시하지 못했습니다: {pdfError}</p>}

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
          <button onClick={undo} disabled={undoStack.length === 0}>실행 취소</button>
          <button onClick={redo} disabled={redoStack.length === 0}>다시 실행</button>
        </div>
        <span className="toolbar-hint">펜·마우스로 필기 · 손가락으로 화면 이동</span>
      </div>

      <div className="pdf-stage">
        <div className="pdf-workspace" ref={pageWrapRef}>
          <canvas ref={pdfCanvasRef} className="pdf-canvas" aria-label={`${document.name} ${pageNumber}쪽`} />
          <canvas
            ref={inkCanvasRef}
            className={`ink-canvas${tool === 'eraser' ? ' eraser-cursor' : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            aria-label="PDF 위 필기 영역"
          />
        </div>
      </div>

      <div className="page-controls">
        <button onClick={previousPage} disabled={pageNumber <= 1 || isDrawing}>← 이전 쪽</button>
        <label>
          <span className="visually-hidden">현재 쪽</span>
          <input
            className="page-number-input"
            type="number"
            min={1}
            max={document.pageCount}
            value={pageNumber}
            disabled={isDrawing}
            onChange={(event) => {
              const target = Number(event.target.value);
              if (Number.isInteger(target) && target >= 1 && target <= document.pageCount) setPageNumber(target);
            }}
          />
          <span>/ {document.pageCount}쪽</span>
        </label>
        <button onClick={nextPage} disabled={pageNumber >= document.pageCount || isDrawing}>다음 쪽 →</button>
        <span className="page-summary">{paragraphCount}개 단락 · {strokes.length}개 획</span>
      </div>

      <div className="playback-panel">
        <div className="playback-buttons">
          {isPlaying ? (
            <button onClick={() => { setIsPlaying(false); setIsPaused(true); }}>일시정지</button>
          ) : (
            <button className="primary" onClick={startPlayback} disabled={strokes.length === 0}>
              {isPaused ? '이어 재생' : '▶ 쓴 과정 재생'}
            </button>
          )}
          <button onClick={stopPlayback} disabled={!isPlaying && !isPaused}>처음으로</button>
          <span className="toolbar-divider" />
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
        <label className="playback-progress">
          <span className="visually-hidden">재생 위치 이동</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={progress}
            onChange={(event) => seek(Number(event.target.value))}
            disabled={strokes.length === 0}
          />
        </label>
        <span className="muted playback-time">{(duration / 1000).toFixed(1)}초</span>
      </div>
    </section>
  );
}
