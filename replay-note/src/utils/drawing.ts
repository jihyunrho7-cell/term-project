import type { Point, Stroke } from '../types';

export const PAGE_UNITS = 10000;
export const PARAGRAPH_IDLE_MS = 5000;

function strokeStyle(ctx: CanvasRenderingContext2D, stroke: Stroke, width: number) {
  ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.32 : 1;
  ctx.strokeStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  canvas: HTMLCanvasElement,
  timeLimit = Number.POSITIVE_INFINITY,
) {
  const points = stroke.points.filter((point) => point.t <= timeLimit);
  if (points.length === 0) return;
  const scale = canvas.width / PAGE_UNITS;
  const baseWidth = stroke.width * scale;
  ctx.save();
  strokeStyle(ctx, stroke, baseWidth);
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(
      (points[0].x / PAGE_UNITS) * canvas.width,
      (points[0].y / PAGE_UNITS) * canvas.height,
      (baseWidth * Math.max(0.35, points[0].pressure || 0.5)) / 2,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = stroke.color;
    ctx.fill();
    ctx.restore();
    return;
  }
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const point = points[index];
    ctx.lineWidth = baseWidth * Math.max(0.35, point.pressure || 0.5);
    ctx.beginPath();
    ctx.moveTo((previous.x / PAGE_UNITS) * canvas.width, (previous.y / PAGE_UNITS) * canvas.height);
    ctx.lineTo((point.x / PAGE_UNITS) * canvas.width, (point.y / PAGE_UNITS) * canvas.height);
    ctx.stroke();
  }
  ctx.restore();
}

export function redrawPage(
  canvas: HTMLCanvasElement,
  strokes: Stroke[],
  timeLimit = Number.POSITIVE_INFINITY,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const stroke of strokes) drawStroke(ctx, stroke, canvas, timeLimit);
}

export function drawLiveSegment(
  canvas: HTMLCanvasElement,
  stroke: Stroke,
  from: Point,
  to: Point,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scale = canvas.width / PAGE_UNITS;
  ctx.save();
  strokeStyle(ctx, stroke, stroke.width * scale * Math.max(0.35, to.pressure || 0.5));
  ctx.beginPath();
  ctx.moveTo((from.x / PAGE_UNITS) * canvas.width, (from.y / PAGE_UNITS) * canvas.height);
  ctx.lineTo((to.x / PAGE_UNITS) * canvas.width, (to.y / PAGE_UNITS) * canvas.height);
  ctx.stroke();
  ctx.restore();
}

export type ShapeKind = 'free' | 'line' | 'rect' | 'ellipse';

type XY = { x: number; y: number };

/** 도형을 획(점 목록)으로 만든다. 재생할 때 그려지는 과정이 보이도록 시간(t)을 점마다 나눠 준다. */
export function shapePoints(
  kind: Exclude<ShapeKind, 'free'>,
  from: XY,
  to: XY,
  startTime: number,
  duration = 400,
): Point[] {
  const path: XY[] = [];
  const side = (a: XY, b: XY, steps: number, skipFirst: boolean) => {
    for (let index = skipFirst ? 1 : 0; index <= steps; index += 1) {
      const ratio = index / steps;
      path.push({ x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio });
    }
  };

  if (kind === 'line') {
    side(from, to, 24, false);
  } else if (kind === 'rect') {
    const corners: XY[] = [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }, from];
    for (let index = 0; index < 4; index += 1) side(corners[index], corners[index + 1], 16, index > 0);
  } else {
    const cx = (from.x + to.x) / 2;
    const cy = (from.y + to.y) / 2;
    const rx = Math.abs(to.x - from.x) / 2;
    const ry = Math.abs(to.y - from.y) / 2;
    const steps = 72;
    for (let index = 0; index <= steps; index += 1) {
      const angle = -Math.PI / 2 + (index / steps) * Math.PI * 2;
      path.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
    }
  }

  const last = Math.max(1, path.length - 1);
  return path.map((point, index) => ({
    x: Math.round(point.x),
    y: Math.round(point.y),
    t: startTime + Math.round((index / last) * duration),
    pressure: 0.5,
  }));
}

export function pageDuration(strokes: Stroke[]): number {
  return strokes.reduce((latest, stroke) => {
    const last = stroke.points[stroke.points.length - 1];
    return last ? Math.max(latest, last.t) : latest;
  }, 0);
}
