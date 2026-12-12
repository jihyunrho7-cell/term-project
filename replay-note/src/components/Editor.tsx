import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Board, Point, Stroke, Tool } from '../types';
import { CANVAS_H, CANVAS_W, drawSegment, redraw, totalDuration } from '../utils/draw';
import { upsertBoard } from '../utils/storage';

const COLORS = ['#111827', '#dc2626', '#2563eb', '#16a34a', '#f59e0b'];
const WIDTHS = [
  { label: '얇게', value: 2 },
  { label: '보통', value: 5 },
  { label: '굵게', value: 10 },
];
const SPEEDS = [0.5, 1, 2];
const ERASER_SCALE = 3;

type Mode = 'edit' | 'playing' | 'paused';

type Props = {
  board: Board | null;
  onBack: () => void;
};

export default function Editor({ board, onBack }: Props) {
  const [title, setTitle] = useState(board?.title ?? '');
  const [strokes, setStrokes] = useState<Stroke[]>(board?.strokes ?? []);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1].value);
  const [mode, setMode] = useState<Mode>('edit');
  const [speed, setSpeed] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progressRef = useRef<HTMLProgressElement>(null);
  const idRef = useRef(board?.id ?? crypto.randomUUID());
  const createdAtRef = useRef(board?.createdAt ?? new Date().toISOString());
  const currentRef = useRef<Stroke | null>(null); // 지금 그리는 획
  const sessionStartRef = useRef<number | null>(null); // 기록 시간 기준점
  const playheadRef = useRef(0); // 재생 위치(ms)
  const speedRef = useRef(speed);
  speedRef.current = speed;

  const total = totalDuration(strokes);
  const canPlay = strokes.length > 0;

  function getCtx() {
    return canvasRef.current!.getContext('2d')!;
  }

  // 편집 모드에서는 항상 전체 획을 다시 그린다
  useEffect(() => {
    if (mode === 'edit') redraw(getCtx(), strokes);
  }, [strokes, mode]);

  // 재생 루프: 프레임 간 경과 시간 × 속도 만큼 재생 위치를 이동
  useEffect(() => {
    if (mode !== 'playing') return;
    let raf = 0;
    let last: number | null = null;

    const frame = (ts: number) => {
      if (last !== null) playheadRef.current += (ts - last) * speedRef.current;
      last = ts;
      const head = playheadRef.current;
      redraw(getCtx(), strokes, head);
      if (progressRef.current) progressRef.current.value = total > 0 ? head / total : 1;
      if (head >= total) {
        playheadRef.current = 0;
        setMode('edit');
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [mode, strokes, total]);

  function toPoint(e: PointerEvent<HTMLCanvasElement>, t: number): Point {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * c.width) / r.width,
      y: ((e.clientY - r.top) * c.height) / r.height,
      t,
    };
  }

  function handleDown(e: PointerEvent<HTMLCanvasElement>) {
    if (mode !== 'edit') return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const now = performance.now();
    if (sessionStartRef.current === null) {
      // 불러온 판서에 이어 쓰면 마지막 획 0.5초 뒤부터 시간을 이어 간다
      sessionStartRef.current = now - (strokes.length > 0 ? total + 500 : 0);
    }
    const t = Math.round(now - sessionStartRef.current);

    const stroke: Stroke = {
      tool,
      color,
      width: tool === 'eraser' ? width * ERASER_SCALE : width,
      points: [toPoint(e, t)],
    };
    currentRef.current = stroke;
    drawSegment(getCtx(), stroke, stroke.points[0], stroke.points[0]);
  }

  function handleMove(e: PointerEvent<HTMLCanvasElement>) {
    const stroke = currentRef.current;
    if (!stroke || sessionStartRef.current === null) return;
    const t = Math.round(performance.now() - sessionStartRef.current);
    const prev = stroke.points[stroke.points.length - 1];
    const next = toPoint(e, t);
    stroke.points.push(next);
    drawSegment(getCtx(), stroke, prev, next);
  }

  function handleUp() {
    const stroke = currentRef.current;
    if (!stroke) return;
    currentRef.current = null;
    setStrokes((prev) => [...prev, stroke]);
    setRedoStack([]);
    setDirty(true);
  }

  function undo() {
    if (strokes.length === 0) return;
    const rest = strokes.slice(0, -1);
    setRedoStack((r) => [...r, strokes[strokes.length - 1]]);
    setStrokes(rest);
    if (rest.length === 0) sessionStartRef.current = null;
    setDirty(true);
  }

  function redo() {
    if (redoStack.length === 0) return;
    setStrokes((s) => [...s, redoStack[redoStack.length - 1]]);
    setRedoStack((r) => r.slice(0, -1));
    setDirty(true);
  }

  function clearAll() {
    if (strokes.length === 0) return;
    if (!window.confirm('캔버스를 모두 지울까요?')) return;
    setStrokes([]);
    setRedoStack([]);
    sessionStartRef.current = null;
    setDirty(true);
  }

  function play() {
    if (!canPlay) return;
    if (mode === 'edit') playheadRef.current = 0;
    setMessage(null);
    setMode('playing');
  }

  function stop() {
    playheadRef.current = 0;
    if (progressRef.current) progressRef.current.value = 0;
    setMode('edit');
  }

  function save() {
    const trimmed = title.trim();
    if (!trimmed) {
      setMessage({ text: '제목을 입력하세요.', error: true });
      return;
    }
    const saved: Board = {
      id: idRef.current,
      title: trimmed,
      strokes,
      createdAt: createdAtRef.current,
      updatedAt: new Date().toISOString(),
    };
    if (upsertBoard(saved)) {
      setDirty(false);
      setMessage({ text: '저장했습니다.', error: false });
    } else {
      setMessage({ text: '저장 공간이 부족합니다. 보관함에서 판서를 삭제한 뒤 다시 시도하세요.', error: true });
    }
  }

  function back() {
    if (dirty && !window.confirm('저장하지 않은 변경이 있습니다. 나갈까요?')) return;
    onBack();
  }

  const editing = mode === 'edit';

  return (
    <section>
      <div className="row between">
        <button onClick={back}>← 보관함</button>
        <div className="row">
          <input
            className="title-input"
            placeholder="판서 제목"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            aria-label="판서 제목"
          />
          <button className="primary" onClick={save} disabled={!editing}>
            저장
          </button>
        </div>
      </div>

      {message && <p className={message.error ? 'msg error' : 'msg'}>{message.text}</p>}

      <div className="toolbar" role="toolbar" aria-label="필기 도구">
        <button className={tool === 'pen' ? 'active' : ''} onClick={() => setTool('pen')} disabled={!editing}>
          펜
        </button>
        <button className={tool === 'eraser' ? 'active' : ''} onClick={() => setTool('eraser')} disabled={!editing}>
          지우개
        </button>

        <span className="sep" />
        {COLORS.map((c) => (
          <button
            key={c}
            className={'swatch' + (color === c && tool === 'pen' ? ' active' : '')}
            style={{ background: c }}
            onClick={() => {
              setColor(c);
              setTool('pen');
            }}
            disabled={!editing}
            aria-label={`색상 ${c}`}
          />
        ))}

        <span className="sep" />
        {WIDTHS.map((w) => (
          <button
            key={w.value}
            className={width === w.value ? 'active' : ''}
            onClick={() => setWidth(w.value)}
            disabled={!editing}
          >
            {w.label}
          </button>
        ))}

        <span className="sep" />
        <button onClick={undo} disabled={!editing || strokes.length === 0}>
          취소
        </button>
        <button onClick={redo} disabled={!editing || redoStack.length === 0}>
          다시
        </button>
        <button className="danger" onClick={clearAll} disabled={!editing || strokes.length === 0}>
          전체 지우기
        </button>
      </div>

      <canvas
        ref={canvasRef}
        className="canvas"
        width={CANVAS_W}
        height={CANVAS_H}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
      />

      <div className="toolbar" role="toolbar" aria-label="재생">
        {mode === 'playing' ? (
          <button onClick={() => setMode('paused')}>일시정지</button>
        ) : (
          <button className="primary" onClick={play} disabled={!canPlay}>
            {mode === 'paused' ? '재개' : '▶ 재생'}
          </button>
        )}
        <button onClick={stop} disabled={editing}>
          정지
        </button>
        {SPEEDS.map((s) => (
          <button key={s} className={speed === s ? 'active' : ''} onClick={() => setSpeed(s)}>
            {s}x
          </button>
        ))}
        <progress ref={progressRef} max={1} value={0} className="progress" />
        <span className="muted">
          {canPlay ? `${(total / 1000).toFixed(1)}초` : '획을 그리면 재생할 수 있어요'}
        </span>
      </div>
    </section>
  );
}
