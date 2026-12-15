import { useEffect, useRef, useState } from 'react';
import type { Board, DocumentRecord, Folder, Orientation, PaperKind } from '../types';
import { fingerprint, openPdf, pdfErrorMessage } from '../utils/pdf';
import { boardToFile, downloadBlob, parseBoardFile } from '../utils/boardFile';
import { documentFormat, documentFormatLabel } from '../utils/document';
import { pageAspect, PAPERS, paperStyle } from '../utils/paper';
import {
  deleteBoard,
  deleteDocument,
  deleteFolder,
  loadBoards,
  loadDocuments,
  loadFolders,
  saveBoard,
  saveDocument,
  saveFolder,
} from '../utils/storage';
import type { User } from '../utils/auth';
import Icon from './Icon';
import Logo from './Logo';
import Market from './Market';

type Props = {
  onOpen: (board: Board, document: DocumentRecord) => void;
  onHome: () => void;
  initialSection?: 'market';
  user: User | null;
  onLogin: () => void;
  onLogout: () => void;
  onPlan: () => void;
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

export default function Library({ onOpen, onHome, initialSection, user, onLogin, onLogout, onPlan }: Props) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [currentFolder, setCurrentFolder] = useState<string | null>(null);
  const [section, setSection] = useState<'docs' | 'market'>(initialSection ?? 'docs');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const boardInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  async function refresh() {
    setLoading(true);
    try {
      const [nextDocuments, nextBoards, nextFolders] = await Promise.all([loadDocuments(), loadBoards(), loadFolders()]);
      setDocuments(nextDocuments);
      setBoards(nextBoards);
      setFolders(nextFolders);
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
        folderId: currentFolder,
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

  function exportBoard(board: Board, document: DocumentRecord | undefined) {
    if (!document) {
      setError('원본 문서를 찾을 수 없어 내보낼 수 없습니다.');
      return;
    }
    downloadBlob(boardToFile(board, document), `${board.title.replace(/[\\/:*?"<>|]/g, '_')}.tnote`);
  }

  async function importBoardFile(file: File) {
    setWorking(true);
    setError('');
    try {
      const data = await parseBoardFile(file);
      let document = (await loadDocuments()).find((item) => item.fingerprint === data.document.fingerprint);
      if (!document) {
        if (data.document.format !== 'note') {
          throw new Error(`원본 문서 "${data.document.name}"을(를) 먼저 불러온 뒤 판 파일을 열어 주세요. (문서 지문이 일치해야 해요)`);
        }
        const now = new Date().toISOString();
        document = {
          id: crypto.randomUUID(),
          name: data.document.name,
          size: 0,
          pageCount: data.document.pageCount,
          format: 'note',
          fingerprint: data.document.fingerprint,
          file: new Blob([]),
          paper: data.document.paper,
          orientation: data.document.orientation,
          cover: data.document.cover,
          createdAt: now,
          updatedAt: now,
        };
        await saveDocument(document);
      }
      const now = new Date().toISOString();
      const board: Board = {
        ...data.board,
        id: crypto.randomUUID(),
        documentId: document.id,
        title: `${data.board.title} (가져옴)`,
        createdAt: now,
        updatedAt: now,
        savedAt: now,
        folderId: currentFolder,
      };
      await saveBoard(board);
      await refresh();
      setSection('docs');
    } catch (reason) {
      setError(messageFrom(reason));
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

  async function createFolder() {
    const name = window.prompt('새 폴더 이름을 입력하세요.', '새 폴더')?.trim();
    if (!name) return;
    try {
      const folder: Folder = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() };
      await saveFolder(folder);
      await refresh();
      setCurrentFolder(folder.id);
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  async function renameFolder(folder: Folder) {
    const name = window.prompt('폴더 이름을 바꿔요.', folder.name)?.trim();
    if (!name || name === folder.name) return;
    try {
      await saveFolder({ ...folder, name });
      await refresh();
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  async function removeFolder(folder: Folder) {
    if (!window.confirm(`"${folder.name}" 폴더를 삭제할까요? 안에 있는 노트는 삭제되지 않고 최상위로 옮겨져요.`)) return;
    try {
      await deleteFolder(folder.id);
      if (currentFolder === folder.id) setCurrentFolder(null);
      await refresh();
    } catch (reason) {
      setError(messageFrom(reason));
    }
  }

  async function moveBoard(board: Board, folderId: string | null) {
    try {
      await saveBoard({ ...board, folderId });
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

  const activeFolder = folders.find((folder) => folder.id === currentFolder) ?? null;
  const visibleBoards = boards.filter((board) => {
    const inFolder = board.folderId && folders.some((folder) => folder.id === board.folderId) ? board.folderId : null;
    return inFolder === (activeFolder ? activeFolder.id : null);
  });
  const showFolderCards = !activeFolder && folders.length > 0;

  return (
    <div className="lib">
      <aside className="lib-side" aria-label="보관함 메뉴">
        <button className="lib-brand" onClick={onHome} aria-label="T.note 소개 화면으로">
          <Logo size={34} />
          <span>T.note</span>
        </button>
        <nav>
          <button
            className={`lib-nav${section === 'docs' && currentFolder === null ? ' on' : ''}`}
            aria-current={section === 'docs' && currentFolder === null ? 'page' : undefined}
            onClick={() => {
              setSection('docs');
              setCurrentFolder(null);
            }}
          >
            <Icon name="notebook" size={20} />
            모든 문서
          </button>
          {folders.map((folder) => (
            <button
              key={folder.id}
              className={`lib-nav lib-nav-folder${section === 'docs' && currentFolder === folder.id ? ' on' : ''}`}
              aria-current={section === 'docs' && currentFolder === folder.id ? 'page' : undefined}
              onClick={() => {
                setSection('docs');
                setCurrentFolder(folder.id);
              }}
            >
              <Icon name="folder" size={20} />
              <span>{folder.name}</span>
            </button>
          ))}
          <button
            className={`lib-nav${section === 'market' ? ' on' : ''}`}
            aria-current={section === 'market' ? 'page' : undefined}
            onClick={() => setSection('market')}
          >
            <Icon name="market" size={20} />
            마켓
          </button>
          <button className="lib-nav" onClick={onHome}>
            <Icon name="home" size={20} />
            소개 화면
          </button>
        </nav>
        <div className="lib-account">
          <strong>{user ? user.name : '로그인이 필요해요'}</strong>
          {user && (
            <button className="lib-plan" onClick={onPlan}>
              {user.plan === 'pro' ? '프로 · 무제한' : '무료 · 주 5쪽 (업그레이드)'}
            </button>
          )}
          <button onClick={user ? onLogout : onLogin}>{user ? '로그아웃' : '로그인 · 회원가입'}</button>
        </div>
        <p className="lib-side-note">문서와 필기는 이 기기에만 저장돼요.</p>
      </aside>

      {section === 'market' && <Market />}
      <section className="lib-main" hidden={section === 'market'}>
        <div className="lib-head">
          <h2>
            {activeFolder ? (
              <>
                <button className="lib-crumb" onClick={() => setCurrentFolder(null)}>
                  문서
                </button>
                <span className="lib-crumb-sep" aria-hidden="true">
                  ›
                </span>
                {activeFolder.name}
              </>
            ) : (
              '문서'
            )}
          </h2>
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
            <input
              ref={boardInputRef}
              className="visually-hidden"
              type="file"
              accept=".tnote,application/json"
              aria-label="판 파일 선택"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void importBoardFile(file);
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
                    void createFolder();
                  }}
                >
                  <Icon name="folder" size={18} />
                  폴더
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  <Icon name="import" size={18} />
                  PDF·문서 불러오기 (추천)
                </button>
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
                    boardInputRef.current?.click();
                  }}
                >
                  <Icon name="import" size={18} />
                  판 파일 열기 (.tnote)
                </button>
              </div>
            )}
          </div>
        </div>

        {error && <p className="msg error" role="alert">{error}</p>}

        {loading ? (
          <p className="empty">보관함을 불러오는 중…</p>
        ) : visibleBoards.length === 0 && !showFolderCards ? (
          <div className="lib-empty">
            <div className="lib-empty-cover" aria-hidden="true" />
            <h3>{activeFolder ? '이 폴더는 비어 있어요' : '첫 노트를 만들어 보세요'}</h3>
            <p>수업 자료 PDF를 불러와 그 위에 필기해 보세요. Word·PowerPoint·한글 문서도 되고, 빈 노트북에 바로 써도 돼요.</p>
            <div className="lib-empty-actions">
              <button className="lib-new-btn" onClick={() => fileInputRef.current?.click()}>
                <Icon name="import" size={18} />
                PDF 불러와서 필기하기
              </button>
              <button className="lib-ghost" onClick={() => setDialogOpen(true)}>
                빈 노트북 만들기
              </button>
            </div>
          </div>
        ) : (
          <ul className="lib-grid">
            {showFolderCards &&
              folders.map((folder) => {
                const count = boards.filter((board) => board.folderId === folder.id).length;
                return (
                  <li key={folder.id} className="lib-item lib-folder">
                    <button
                      className="lib-card"
                      onClick={() => setCurrentFolder(folder.id)}
                      aria-label={`${folder.name} 폴더 열기`}
                    >
                      <span className="cover folder-cover">
                        <Icon name="folder" size={64} />
                      </span>
                    </button>
                    <div className="lib-meta">
                      <div>
                        <strong title={folder.name}>{folder.name}</strong>
                        <span>노트 {count}개</span>
                      </div>
                      <span className="lib-actions">
                        <button
                          className="lib-del"
                          onClick={() => void renameFolder(folder)}
                          aria-label={`${folder.name} 이름 바꾸기`}
                          title="이름 바꾸기"
                        >
                          <Icon name="pen" size={18} />
                        </button>
                        <button
                          className="lib-del"
                          onClick={() => void removeFolder(folder)}
                          aria-label={`${folder.name} 폴더 삭제`}
                          title="폴더 삭제"
                        >
                          <Icon name="trash" size={18} />
                        </button>
                      </span>
                    </div>
                  </li>
                );
              })}
            {visibleBoards.map((board) => {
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
                    {folders.length > 0 && (
                      <select
                        className="lib-move"
                        value={board.folderId ?? ''}
                        onChange={(event) => void moveBoard(board, event.target.value || null)}
                        aria-label={`${board.title} 폴더 이동`}
                        title="폴더로 이동"
                      >
                        <option value="">폴더 없음</option>
                        {folders.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {folder.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      className="lib-del lib-export"
                      onClick={() => exportBoard(board, document)}
                      aria-label={`${board.title} 판 파일로 내보내기`}
                      title="판 파일(.tnote)로 내보내기"
                    >
                      <Icon name="export" size={18} />
                    </button>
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
