import type { Board, DocumentRecord } from '../types';

/** 판 파일(.tnote): 필기 기록과 원본 문서의 지문(fingerprint)을 담은 JSON. 원본 문서 자체는 담지 않는다. */
type BoardFile = {
  app: 't-note-board';
  version: 1;
  board: Board;
  document: Pick<DocumentRecord, 'name' | 'format' | 'pageCount' | 'fingerprint' | 'size' | 'paper' | 'orientation' | 'cover'>;
};

export function boardToFile(board: Board, document: DocumentRecord): Blob {
  const payload: BoardFile = {
    app: 't-note-board',
    version: 1,
    board,
    document: {
      name: document.name,
      format: document.format,
      pageCount: document.pageCount,
      fingerprint: document.fingerprint,
      size: document.size,
      paper: document.paper,
      orientation: document.orientation,
      cover: document.cover,
    },
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = filename;
  window.document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function parseBoardFile(file: File): Promise<BoardFile> {
  let data: BoardFile;
  try {
    data = JSON.parse(await file.text()) as BoardFile;
  } catch {
    throw new Error('판 파일을 읽을 수 없습니다. T.note에서 내보낸 .tnote 파일인지 확인해 주세요.');
  }
  const valid =
    data &&
    data.app === 't-note-board' &&
    data.version === 1 &&
    data.board &&
    Array.isArray(data.board.pages) &&
    data.document &&
    typeof data.document.fingerprint === 'string';
  if (!valid) throw new Error('T.note 판 파일이 아니거나 손상되었습니다.');
  return data;
}
