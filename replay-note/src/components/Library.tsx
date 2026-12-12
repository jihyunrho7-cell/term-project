import { useEffect, useRef, useState } from 'react';
import type { Board, DocumentRecord } from '../types';
import { fingerprint, openPdf, pdfErrorMessage } from '../utils/pdf';
import { documentFormat, documentFormatLabel } from '../utils/document';
import { deleteBoard, deleteDocument, loadBoards, loadDocuments, saveBoard, saveDocument } from '../utils/storage';

type Props = {
  onOpen: (board: Board, document: DocumentRecord) => void;
};

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const ACCEPTED_FORMATS = '.pdf,.doc,.docx,.ppt,.pptx,.hwp,.hwpx';

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : '요청을 처리하지 못했습니다.';
}

export default function Library({ onOpen }: Props) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    setLoading(true);
    try {
      const [nextDocuments, nextBoards] = await Promise.all([loadDocuments(), loadBoards()]);
      setDocuments(nextDocuments);
      setBoards(nextBoards);
      setError('');
    } catch (reason) {
      setError(messageFrom(reason));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createBoard(document: DocumentRecord) {
    try {
      const now = new Date().toISOString();
      const board: Board = {
        id: crypto.randomUUID(),
        documentId: document.id,
        title: `${document.name.replace(/\.[^.]+$/, '')} 판`,
        pages: Array.from({ length: Math.max(1, document.pageCount) }, (_, index) => ({
          pageNumber: index + 1,
          strokes: [],
        })),
        createdAt: now,
        updatedAt: now,
        savedAt: null,
      };
      await saveBoard(board);
      onOpen(board, document);
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  async function importDocument(file: File) {
    setWorking(true);
    setError('');
    try {
      const format = documentFormat(file.name);
      if (!format) throw new Error('PDF, Word, PowerPoint, HWP 파일만 가져올 수 있습니다.');
      if (file.size === 0 || file.size > MAX_FILE_SIZE) {
        throw new Error('문서 파일은 0보다 크고 100MB 이하여야 합니다.');
      }

      const fileFingerprint = await fingerprint(file);
      const existing = (await loadDocuments()).find((item) => item.fingerprint === fileFingerprint);
      if (existing) {
        await createBoard(existing);
        return;
      }

      let pageCount = 0;
      if (format === 'pdf') {
        const pdf = await openPdf(file);
        pageCount = pdf.numPages;
        await pdf.destroy();
      }
      const now = new Date().toISOString();
      const document: DocumentRecord = {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        pageCount,
        format,
        fingerprint: fileFingerprint,
        file: file.slice(0, file.size, file.type),
        createdAt: now,
        updatedAt: now,
      };
      await saveDocument(document);
      await createBoard(document);
    } catch (reason) {
      setError(pdfErrorMessage(reason) ?? messageFrom(reason));
    } finally {
      setWorking(false);
    }
  }

  async function handleDeleteBoard(board: Board) {
    if (!window.confirm(`"${board.title}" 판을 삭제할까요?`)) return;
    try {
      await deleteBoard(board.id);
      await refresh();
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  async function handleDeleteDocument(document: DocumentRecord) {
    if (!window.confirm(`"${document.name}"과 연결된 판을 모두 삭제할까요? 이 작업은 되돌릴 수 없습니다.`)) {
      return;
    }
    try {
      await deleteDocument(document.id);
      await refresh();
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  async function handleOpen(board: Board, documentId: string) {
    try {
      const document = documents.find((item) => item.id === documentId);
      if (!document) throw new Error('원본 문서를 찾을 수 없습니다. 문서를 다시 가져와 주세요.');
      onOpen(board, document);
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  return (
    <section className="library">
      <div className="library-heading">
        <div>
          <p className="eyebrow">내 기기에 저장</p>
          <h2>문서 보관함</h2>
          <p className="muted">문서 원본은 그대로 보관하고, 필기는 문서 위에 따로 저장합니다.</p>
        </div>
        <div>
          <input
            ref={fileInputRef}
            className="visually-hidden"
            type="file"
            accept={ACCEPTED_FORMATS}
            aria-label="문서 파일 선택"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void importDocument(file);
            }}
          />
          <button className="primary" onClick={() => fileInputRef.current?.click()} disabled={working}>
            {working ? '문서 여는 중…' : '+ 문서 가져오기'}
          </button>
        </div>
      </div>

      {error && <p className="msg error" role="alert">{error}</p>}
      {loading ? (
        <p className="empty">보관함을 불러오는 중…</p>
      ) : documents.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon" aria-hidden="true">문서</div>
          <h3>첫 문서를 가져와 보세요</h3>
          <p>PDF, Word, PowerPoint, 한글 문서를 이 기기에 저장하고, 문서 위에 필기할 수 있어요.</p>
          <button className="primary" onClick={() => fileInputRef.current?.click()} disabled={working}>
            문서 가져오기
          </button>
        </div>
      ) : (
        <div className="document-list">
          {documents.map((document) => {
            const documentBoards = boards.filter((board) => board.documentId === document.id);
            return (
              <article className="document-card" key={document.id}>
                <div className="document-card-heading">
                  <div className={`document-icon document-icon-${document.format}`} aria-hidden="true">
                    {documentFormatLabel(document.format)}
                  </div>
                  <div className="document-meta">
                    <h3 title={document.name}>{document.name}</h3>
                    <p>
                      {document.pageCount > 0 ? `${document.pageCount}쪽 · ` : ''}
                      {(document.size / (1024 * 1024)).toFixed(1)} MB
                    </p>
                  </div>
                  <button className="danger" onClick={() => void handleDeleteDocument(document)}>
                    문서 삭제
                  </button>
                </div>
                <div className="board-list">
                  {documentBoards.map((board) => (
                    <div className="board-row" key={board.id}>
                      <button className="board-open" onClick={() => void handleOpen(board, document.id)}>
                        <span className="board-title">{board.title}</span>
                        <span>
                          {board.pages.reduce((sum, page) => sum + page.strokes.length, 0)}개 획
                          {' · '}
                          {board.savedAt && board.updatedAt === board.savedAt
                            ? `저장 ${new Date(board.savedAt).toLocaleDateString('ko-KR')}`
                            : '임시본 · 복구 가능'}
                        </span>
                      </button>
                      <button className="icon-button danger" onClick={() => void handleDeleteBoard(board)} aria-label={`${board.title} 삭제`}>
                        삭제
                      </button>
                    </div>
                  ))}
                </div>
                <button className="new-board-button" onClick={() => void createBoard(document)} disabled={working}>
                  + 이 문서에 새 판 만들기
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
