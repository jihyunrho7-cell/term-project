export type Tool = 'pen' | 'highlighter' | 'eraser';
export type DocumentFormat = 'pdf' | 'doc' | 'docx' | 'ppt' | 'pptx' | 'hwp' | 'hwpx';

export type Point = {
  x: number;
  y: number;
  t: number;
  pressure: number;
};

export type Stroke = {
  id: string;
  tool: Tool;
  color: string;
  width: number;
  paragraph: number;
  points: Point[];
};

export type BoardPage = {
  pageNumber: number;
  strokes: Stroke[];
};

export type DocumentRecord = {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  format: DocumentFormat;
  fingerprint: string;
  file: Blob;
  createdAt: string;
  updatedAt: string;
};

export type Board = {
  id: string;
  documentId: string;
  title: string;
  pages: BoardPage[];
  createdAt: string;
  updatedAt: string;
  savedAt: string | null;
};
