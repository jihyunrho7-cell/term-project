export type Point = { x: number; y: number; t: number };

export type Tool = 'pen' | 'eraser';

export type Stroke = {
  tool: Tool;
  color: string;
  width: number;
  points: Point[];
};

export type Board = {
  id: string;
  title: string;
  strokes: Stroke[];
  createdAt: string;
  updatedAt: string;
};
