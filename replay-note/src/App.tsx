import { useState } from 'react';
import Editor from './components/Editor';
import Landing from './components/Landing';
import Library from './components/Library';
import type { Board, DocumentRecord } from './types';

type View =
  | { name: 'landing' }
  | { name: 'library' }
  | { name: 'editor'; board: Board; document: DocumentRecord };

export default function App() {
  const [view, setView] = useState<View>({ name: 'landing' });

  const goLibrary = () => setView({ name: 'library' });

  return (
    <>
      <a className="skip" href="#main">
        본문 바로가기
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <button className="brand" onClick={() => setView({ name: 'landing' })}>
            T.note
          </button>
          <nav className="row" aria-label="주 메뉴">
            <button className="link" onClick={() => setView({ name: 'landing' })}>
              소개
            </button>
            <button className="link" onClick={goLibrary}>
              문서 보관함
            </button>
            <button className="primary" onClick={goLibrary}>
              PDF 열기
            </button>
          </nav>
        </div>
      </header>

      <main id="main" className={`app${view.name === 'editor' ? ' app-editor' : ''}`}>
        {view.name === 'landing' && <Landing onStart={goLibrary} onLibrary={goLibrary} />}
        {view.name === 'library' && (
          <Library onOpen={(board, document) => setView({ name: 'editor', board, document })} />
        )}
        {view.name === 'editor' && (
          <Editor
            key={view.board.id}
            board={view.board}
            document={view.document}
            onBack={goLibrary}
          />
        )}
      </main>

      {view.name !== 'editor' && (
        <footer className="site-footer">
          <p>T.note · 원본 문서는 그대로, 필기 과정은 자동으로</p>
          <p>필기와 PDF는 이 기기에만 저장됩니다.</p>
        </footer>
      )}
    </>
  );
}
