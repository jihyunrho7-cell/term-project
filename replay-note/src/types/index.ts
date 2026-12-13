export type Tool = 'pen' | 'highlighter' | 'eraser';
export type DocumentFormat = 'pdf' | 'doc' | 'docx' | 'ppt' | 'pptx' | 'hwp' | 'hwpx' | 'note';

export type PaperKind = 'blank' | 'dotted' | 'lined-narrow' | 'lined-wide' | 'grid' | 'cornell' | 'legal';
export type Orientation = 'portrait' | 'landscape';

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
  paper?: PaperKind;
  orientation?: Orientation;
  cover?: string;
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
  /** 들어 있는 폴더 id. 없거나 null이면 최상위 */
  folderId?: string | null;
  /** 3초 구간 이름 직접 지정: 키는 "쪽:구간번호" */
  groupNames?: Record<string, string>;
};

export type Folder = {
  id: string;
  name: string;
  createdAt: string;
};
