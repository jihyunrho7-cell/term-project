import { useEffect, useRef, useState } from 'react';
import type { Board, DocumentRecord, Orientation, PaperKind } from '../types';
import { fingerprint, openPdf, pdfErrorMessage } from '../utils/pdf';
import { documentFormat, documentFormatLabel } from '../utils/document';
import { pageAspect, PAPERS, paperStyle } from '../utils/paper';
import { deleteBoard, deleteDocument, loadBoards, loadDocuments, saveBoard, saveDocument } from '../utils/storage';
import Icon from './Icon';
import Logo from './Logo';

type Props = {
  onOpen: (board: Board, document: DocumentRecord) => void;
  onHome: () => void;
};

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const ACCEPTED_FORMATS = '.pdf,.doc,.docx,.ppt,.pptx,.hwp,.hwpx';
const COVERS = ['#ae9b83', '#6d8fbf', '#7aa58a', '#c98a98', '#4b5563'];

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : '요청을 처리하지 못했습니다.';
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function Library({ onOpen, onHome }: Props) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menuOpen]);

  async function createBoard(document: DocumentRecord) {
    try {
      const now = new Date().toISOString();
      const board: Board = {
        id: crypto.randomUUID(),
        documentId: document.id,
        title: document.format === 'note' ? document.name : `${document.name.replace(/\.[^.]+$/, '')} 판`,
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

  async function createNotebook(title: string, paper: PaperKind, orientation: Orientation, cover: string) {
    setWorking(true);
    try {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const document: DocumentRecord = {
        id,
        name: title.trim() || '이름 없는 노트북',
        size: 0,
        pageCount: 1,
        format: 'note',
        fingerprint: `note:${id}`,
        file: new Blob([]),
        paper,
        orientation,
        cover,
        createdAt: now,
        updatedAt: now,
      };
      await saveDocument(document);
      setDialogOpen(false);
      await createBoard(document);
    } catch (reason) {
      setError(messageFrom(reason));
    } finally {
      setWorking(false);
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

  async function handleDelete(board: Board) {
    if (!window.confirm(`"${board.title}"을(를) 삭제할까요? 이 작업은 되돌릴 수 없습니다.`)) return;
    try {
      const siblings = boards.filter((item) => item.documentId === board.documentId && item.id !== board.id);
      if (siblings.length === 0) await deleteDocument(board.documentId);
      else await deleteBoard(board.id);
      await refresh();
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  function handleOpen(board: Board) {
    const document = documents.find((item) => item.id === board.documentId);
    if (!document) {
      setError('원본 문서를 찾을 수 없습니다. 문서를 다시 가져와 주세요.');
      return;
    }
    onOpen(board, document);
  }

  return (
    <div className="lib">
      <aside className="lib-side" aria-label="보관함 메뉴">
        <button className="lib-brand" onClick={onHome} aria-label="T.note 소개 화면으로">
          <Logo size={34} />
          <span>T.note</span>
        </button>
        <nav>
          <button className="lib-nav on" aria-current="page">
            <Icon name="folder" size={20} />
            문서
          </button>
          <button className="lib-nav" onClick={onHome}>
            <Icon name="home" size={20} />
            소개 화면
          </button>
        </nav>
        <p className="lib-side-note">문서와 필기는 이 기기에만 저장돼요.</p>
      </aside>

      <section className="lib-main">
        <div className="lib-head">
          <h2>문서</h2>
          <div className="lib-new" ref={menuRef}>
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
            <button
              className="lib-new-btn"
              onClick={() => setMenuOpen((value) => !value)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              disabled={working}
            >
              <Icon name="plus" size={18} />
              {working ? '여는 중…' : '신규'}
            </button>
            {menuOpen && (
              <div className="lib-menu" role="menu">
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setDialogOpen(true);
                  }}
                >
                  <Icon name="notebook" size={18} />
                  노트북
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  <Icon name="import" size={18} />
                  불러오기 (PDF·Word·PPT·한글)
                </button>
              </div>
            )}
          </div>
        </div>

        {error && <p className="msg error" role="alert">{error}</p>}

        {loading ? (
          <p className="empty">보관함을 불러오는 중…</p>
        ) : boards.length === 0 ? (
          <div className="lib-empty">
            <div className="lib-empty-cover" aria-hidden="true" />
            <h3>첫 노트를 만들어 보세요</h3>
            <p>빈 노트북에 바로 쓰거나, PDF·Word·PowerPoint·한글 문서를 불러와 그 위에 필기할 수 있어요.</p>
            <div className="lib-empty-actions">
              <button className="lib-new-btn" onClick={() => setDialogOpen(true)}>
                <Icon name="notebook" size={18} />
                노트북 만들기
              </button>
              <button className="lib-ghost" onClick={() => fileInputRef.current?.click()}>
                문서 불러오기
              </button>
            </div>
          </div>
        ) : (
          <ul className="lib-grid">
            {boards.map((board) => {
              const document = documents.find((item) => item.id === board.documentId);
              const isNote = document?.format === 'note';
              const strokeCount = board.pages.reduce((sum, page) => sum + page.strokes.length, 0);
              return (
                <li key={board.id} className="lib-item">
                  <button className="lib-card" onClick={() => handleOpen(board)} aria-label={`${board.title} 열기`}>
                    {isNote ? (
                      <span className="cover note-cover" style={{ background: document?.cover ?? COVERS[0] }}>
                        <span className="cover-spine" />
                        <span className="cover-label" />
                        <span className="cover-lines" />
                      </span>
                    ) : (
                      <span className={`cover doc-cover doc-${document?.format ?? 'pdf'}`}>
                        <span className="doc-badge">{document ? documentFormatLabel(document.format) : '문서'}</span>
                        <span className="doc-lines" />
                      </span>
                    )}
                  </button>
                  <div className="lib-meta">
                    <div>
                      <strong title={board.title}>{board.title}</strong>
                      <span>{formatDate(board.updatedAt)}</span>
                      <span>
                        {board.pages.length}쪽 · {strokeCount}획
                      </span>
                    </div>
                    <button
                      className="lib-del"
                      onClick={() => void handleDelete(board)}
                      aria-label={`${board.title} 삭제`}
                      title="삭제"
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {dialogOpen && (
        <NewNotebookDialog
          busy={working}
          onCancel={() => setDialogOpen(false)}
          onCreate={(title, paper, orientation, cover) => void createNotebook(title, paper, orientation, cover)}
        />
      )}
    </div>
  );
}

type DialogProps = {
  busy: boolean;
  onCancel: () => void;
  onCreate: (title: string, paper: PaperKind, orientation: Orientation, cover: string) => void;
};

function NewNotebookDialog({ busy, onCancel, onCreate }: DialogProps) {
  const [title, setTitle] = useState('');
  const [paper, setPaper] = useState<PaperKind>('grid');
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [cover, setCover] = useState(COVERS[0]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const renderPaper = (key: PaperKind, label: string) => (
    <button
      key={key}
      className={`paper-option${paper === key ? ' selected' : ''}`}
      onClick={() => setPaper(key)}
      aria-pressed={paper === key}
    >
      <span
        className="paper-thumb"
        style={{ aspectRatio: `1 / ${pageAspect(orientation)}`, ...paperStyle(key, 92) }}
      />
      <span className="paper-label">{label}</span>
    </button>
  );

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="새 노트북 만들기">
        <div className="dialog-body">
          <div className="dialog-left">
            <label className="dialog-field">
              <span>제목</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="이름 없는 노트북"
                autoFocus
              />
            </label>
            <div className="dialog-field">
              <span>표지</span>
              <div className="cover-picker">
                <span className="cover note-cover preview" style={{ background: cover }}>
                  <span className="cover-spine" />
                  <span className="cover-label" />
                  <span className="cover-lines" />
                </span>
                <div className="cover-colors">
                  {COVERS.map((value) => (
                    <button
                      key={value}
                      className={`cover-color${cover === value ? ' selected' : ''}`}
                      style={{ background: value }}
                      onClick={() => setCover(value)}
                      aria-label={`표지 색상 ${value}`}
                      aria-pressed={cover === value}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="dialog-field">
              <span>종이</span>
              <span
                className="paper-preview"
                style={{ aspectRatio: `1 / ${pageAspect(orientation)}`, ...paperStyle(paper, 150) }}
              />
              <strong className="paper-name">{PAPERS.find((item) => item.key === paper)?.label}</strong>
            </div>
          </div>

          <div className="dialog-right">
            <div className="dialog-topbar">
              <div className="orient" role="group" aria-label="방향">
                <button
                  className={orientation === 'portrait' ? 'on' : ''}
                  onClick={() => setOrientation('portrait')}
                  aria-pressed={orientation === 'portrait'}
                >
                  세로
                </button>
                <button
                  className={orientation === 'landscape' ? 'on' : ''}
                  onClick={() => setOrientation('landscape')}
                  aria-pressed={orientation === 'landscape'}
                >
                  가로
                </button>
              </div>
            </div>
            <h3>필수</h3>
            <div className="paper-row">{PAPERS.filter((p) => p.group === 'basic').map((p) => renderPaper(p.key, p.label))}</div>
            <h3>필기용 종이</h3>
            <div className="paper-row">{PAPERS.filter((p) => p.group === 'study').map((p) => renderPaper(p.key, p.label))}</div>
          </div>
        </div>
        <div className="dialog-foot">
          <button className="lib-ghost" onClick={onCancel}>
            취소
          </button>
          <button className="lib-new-btn" onClick={() => onCreate(title, paper, orientation, cover)} disabled={busy}>
            노트북 생성
          </button>
        </div>
      </div>
    </div>
  );
}
