import { useRef, useState } from 'react';
import Editor from './components/Editor';
import Landing from './components/Landing';
import Library from './components/Library';
import Logo from './components/Logo';
import LoginDialog from './components/LoginDialog';
import SiteNav from './components/SiteNav';
import type { Board, DocumentRecord } from './types';
import PlanDialog from './components/PlanDialog';
import ResetPasswordDialog from './components/ResetPasswordDialog';
import { claimPage, currentUser, logout, readRecoveryToken, setPlan, type User } from './utils/auth';

type View =
  | { name: 'landing' }
  | { name: 'library'; section?: 'market' }
  | { name: 'editor'; board: Board; document: DocumentRecord };

export default function App() {
  const [view, setView] = useState<View>({ name: 'landing' });
  const [user, setUser] = useState<User | null>(() => currentUser());
  const [loginOpen, setLoginOpen] = useState(false);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(() => readRecoveryToken());
  const [planReason, setPlanReason] = useState<string | null>(null);
  const pendingRef = useRef<View | null>(null);

  // 로그인한 사람만 보관함·편집기를 쓸 수 있다.
  const enter = (next: View) => {
    if (!user) {
      pendingRef.current = next;
      setLoginOpen(true);
      return;
    }
    setView(next);
  };
  const goLibrary = () => enter({ name: 'library' });
  const goLanding = () => setView({ name: 'landing' });
  const inEditor = view.name === 'editor';
  const handleLogin = (next: User) => {
    setUser(next);
    setLoginOpen(false);
    setView(pendingRef.current ?? { name: 'library' });
    pendingRef.current = null;
  };
  const handleLogout = () => {
    logout();
    setUser(null);
    setView({ name: 'landing' });
  };
  const claim = (pageKey: string) => {
    if (!user || claimPage(user, pageKey)) return true;
    setPlanReason('이번 주 무료 필기 한도(5쪽)를 다 썼어요. 프로로 업그레이드하면 무제한으로 쓸 수 있어요.');
    return false;
  };

  return (
    <>
      <div className="version-badge" aria-label="앱 버전">T.note {__APP_VERSION__}</div>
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
              onMarket={() => enter({ name: 'library', section: 'market' })} />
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
            onPlan={() => setPlanReason('')}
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
            onClaimPage={claim}
          />
        )}
      </main>

      {view.name === 'landing' && (
        <footer className="site-footer">
          <p>T.note · 원본 문서는 그대로, 필기 과정은 자동으로</p>
          <p>문서와 필기는 이 기기에만 저장됩니다. · 노지현 (20261325) · 기말 대체 과제</p>
          <p className="app-version">{__APP_VERSION__}</p>
        </footer>
      )}
      {recoveryToken && (
        <ResetPasswordDialog
          token={recoveryToken}
          onDone={() => {
            window.history.replaceState(null, '', window.location.pathname);
            setRecoveryToken(null);
            setLoginOpen(true);
          }}
        />
      )}
      {loginOpen && <LoginDialog onClose={() => setLoginOpen(false)} onDone={handleLogin} initialMode={pendingRef.current ? 'signup' : 'login'} />}
      {planReason !== null && user && (
        <PlanDialog
          user={user}
          reason={planReason}
          onClose={() => setPlanReason(null)}
          onChange={(plan) => {
            const updated = setPlan(user.id, plan);
            if (updated) setUser(updated);
            setPlanReason(null);
          }}
        />
      )}
    </>
  );
}
