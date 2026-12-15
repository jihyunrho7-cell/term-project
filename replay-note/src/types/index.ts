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
  /** 레이어 쌓는 순서(클수록 위). 없으면 시간 순서 */
  layerRank?: number;
  /** 같은 값을 가진 획은 선택·이동·크기 조절을 함께 한다(그룹). */
  objectGroup?: string;
  /** 소속 레이어 그룹 id. 없으면 기본 그룹 */
  groupId?: string;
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
  /** 레이어 그룹 목록. 없으면 기본 "레이어 그룹 1" 하나 */
  layerGroups?: { id: string; name: string }[];
};

export type Folder = {
  id: string;
  name: string;
  createdAt: string;
};
