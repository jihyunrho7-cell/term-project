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

export function pageDuration(strokes: Stroke[]): number {
  return strokes.reduce((latest, stroke) => {
    const last = stroke.points[stroke.points.length - 1];
    return last ? Math.max(latest, last.t) : latest;
  }, 0);
}
