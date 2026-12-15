import { useEffect, useState, type FormEvent } from 'react';
import { hasAccounts, lastEmail, logIn, requestPasswordReset, serverAuth, signUp, type User } from '../utils/auth';
import Logo from './Logo';

type Props = {
  onClose: () => void;
  onDone: (user: User) => void;
  initialMode?: 'login' | 'signup';
  reason?: string;
};

export default function LoginDialog({ onClose, onDone, initialMode = 'login', reason }: Props) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>(initialMode === 'signup' && (serverAuth || hasAccounts()) ? 'login' : initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(() => lastEmail());
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'forgot') {
        await requestPasswordReset(email);
        setNotice('가입한 이메일이라면 비밀번호를 다시 정하는 링크를 보냈어요. 받은 편지함(스팸함도)을 확인해 주세요.');
        return;
      }
      const user = mode === 'signup' ? await signUp(email, password, name) : await logIn(email, password);
      if (!user) {
        setNotice('확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.');
        setMode('login');
        return;
      }
      onDone(user);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '문제가 생겼어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="dialog login" role="dialog" aria-modal="true" aria-label="로그인 또는 회원가입" onSubmit={submit}>
        <Logo size={44} />
        <h3>{mode === 'signup' ? '회원가입' : mode === 'forgot' ? '비밀번호 찾기' : '로그인'}</h3>
        <p className="login-sub">{mode === 'forgot' ? '가입한 이메일을 입력하면 비밀번호를 다시 정하는 링크를 보내 드려요.' : reason ?? 'T.note는 로그인 후 사용할 수 있어요. 무료 계정은 일주일에 5쪽까지 필기할 수 있어요.'}</p>
        {mode === 'signup' && (
          <label className="login-field">
            이름
            <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" placeholder="홍길동" />
          </label>
        )}
        <label className="login-field">
          이메일
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            placeholder="name@example.com"
            required
          />
        </label>
        {mode !== 'forgot' && (
        <label className="login-field">
          비밀번호
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder={mode === 'signup' ? '8자 이상' : '비밀번호'}
            required
          />
        </label>
        )}
        {mode === 'login' && serverAuth && (
          <button type="button" className="login-link" onClick={() => { setMode('forgot'); setError(''); setNotice(''); }}>
            비밀번호를 잊으셨나요?
          </button>
        )}
        {notice && (
          <p className="login-notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="lib-new-btn login-submit" disabled={busy}>
          {busy ? '확인 중…' : mode === 'signup' ? '가입하고 시작하기' : mode === 'forgot' ? '재설정 메일 보내기' : '로그인'}
        </button>
        <button
          type="button"
          className="lib-ghost login-guest"
          onClick={() => {
            setMode(mode === 'signup' || mode === 'forgot' ? 'login' : 'signup');
            setError('');
            setNotice('');
          }}
        >
          {mode === 'signup' || mode === 'forgot' ? '로그인으로 돌아가기' : '처음이에요 · 회원가입'}
        </button>
        <p className="login-fine">
          {serverAuth
            ? '계정은 서버에 안전하게 저장돼서 어느 기기·브라우저에서든 같은 이메일로 로그인할 수 있어요. 노트와 문서는 아직 이 기기에만 저장돼요.'
            : '계정은 이 기기의 브라우저에 저장되고 비밀번호는 암호화(해시)되어 저장돼요. 다른 기기와는 동기화되지 않아요.'}
        </p>
      </form>
    </div>
  );
}
