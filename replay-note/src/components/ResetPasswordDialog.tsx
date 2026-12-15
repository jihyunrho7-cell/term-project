import { useState, type FormEvent } from 'react';
import { setNewPassword } from '../utils/auth';
import Logo from './Logo';

type Props = { token: string; onDone: () => void };

/** 비밀번호 재설정 메일의 링크로 들어오면 새 비밀번호를 정하는 창 */
export default function ResetPasswordDialog({ token, onDone }: Props) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await setNewPassword(token, password);
      setFinished(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '문제가 생겼어요. 링크가 만료됐다면 메일을 다시 요청해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop">
      <form className="dialog login" role="dialog" aria-modal="true" aria-label="새 비밀번호 정하기" onSubmit={submit}>
        <Logo size={44} />
        <h3>새 비밀번호 정하기</h3>
        {finished ? (
          <>
            <p className="login-notice" role="status">
              비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.
            </p>
            <button type="button" className="lib-new-btn login-submit" onClick={onDone}>
              로그인하러 가기
            </button>
          </>
        ) : (
          <>
            <label className="login-field">
              새 비밀번호
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" placeholder="8자 이상" required />
            </label>
            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="lib-new-btn login-submit" disabled={busy}>
              {busy ? '저장 중…' : '비밀번호 바꾸기'}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
