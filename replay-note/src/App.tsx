import { useState } from 'react';
import Editor from './components/Editor';
import Landing from './components/Landing';
import Library from './components/Library';
import Logo from './components/Logo';
import LoginDialog from './components/LoginDialog';
import SiteNav from './components/SiteNav';
import type { Board, DocumentRecord } from './types';
import { currentUser, loginWith, logout, type Provider, type User } from './utils/auth';

type View =
  | { name: 'landing' }
  | { name: 'library'; section?: 'market' }
  | { name: 'editor'; board: Board; document: DocumentRecord };

export default function App() {
  const [view, setView] = useState<View>({ name: 'landing' });
  const [user, setUser] = useState<User | null>(() => currentUser());
  const [loginOpen, setLoginOpen] = useState(false);

  const goLibrary = () => setView({ name: 'library' });
  const goLanding = () => setView({ name: 'landing' });
  const inEditor = view.name === 'editor';
  const handleLogin = (provider: Provider) => {
    setUser(loginWith(provider));
    setLoginOpen(false);
    goLibrary();
  };
  const handleLogout = () => {
    logout();
    setUser(null);
  };

  return (
    <>
      <a className="skip" href="#main">
        본문 바로가기
      </a>
      {view.name === 'landing' && (
        <header className="site-header">
          <div className="site-header-inner">
            <button className="brand" onClick={goLanding}>
              <Logo size={30} />
              T.note
            </button>
            <SiteNav
              user={user}
              onLogin={() => setLoginOpen(true)}
              onLogout={handleLogout}
              onStart={goLibrary}
              onMarket={() => setView({ name: 'library', section: 'market' })} />
          </div>
        </header>
      )}

      <main
        id="main"
        className={`app${inEditor ? ' app-editor' : ''}${view.name === 'landing' ? ' app-landing' : ''}${view.name === 'library' ? ' app-library' : ''}`}
      >
        {view.name === 'landing' && <Landing onStart={goLibrary} onLibrary={goLibrary} />}
        {view.name === 'library' && (
          <Library
            initialSection={view.section}
            user={user}
            onLogin={() => setLoginOpen(true)}
            onLogout={handleLogout}
            onHome={goLanding}
            onOpen={(board, document) => setView({ name: 'editor', board, document })}
          />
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

      {view.name === 'landing' && (
        <footer className="site-footer">
          <p>T.note · 원본 문서는 그대로, 필기 과정은 자동으로</p>
          <p>문서와 필기는 이 기기에만 저장됩니다. · 노지현 (20261325) · 기말 대체 과제</p>
        </footer>
      )}
      {loginOpen && (
        <LoginDialog
          onClose={() => setLoginOpen(false)}
          onLogin={handleLogin}
          onGuest={() => {
            setLoginOpen(false);
            goLibrary();
          }}
        />
      )}
    </>
  );
}
