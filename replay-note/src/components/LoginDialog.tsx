import { useEffect } from 'react';
import type { Provider } from '../utils/auth';
import Logo from './Logo';

type Props = {
  onClose: () => void;
  onLogin: (provider: Provider) => void;
  onGuest: () => void;
};

export default function LoginDialog({ onClose, onLogin, onGuest }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog login" role="dialog" aria-modal="true" aria-label="로그인 또는 회원가입">
        <Logo size={44} />
        <h3>T.note 시작하기</h3>
        <p className="login-sub">처음이면 자동으로 가입돼요. 계정이 하나로 통합돼요.</p>
        <button className="sns kakao" onClick={() => onLogin('kakao')}>
          <span className="sns-mark" aria-hidden="true">K</span>
          카카오로 계속하기
        </button>
        <button className="sns naver" onClick={() => onLogin('naver')}>
          <span className="sns-mark" aria-hidden="true">N</span>
          네이버로 계속하기
        </button>
        <button className="sns google" onClick={() => onLogin('google')}>
          <span className="sns-mark" aria-hidden="true">G</span>
          구글로 계속하기
        </button>
        <div className="login-or">또는</div>
        <button className="lib-ghost login-guest" onClick={onGuest}>
          회원가입 없이 비회원으로 사용
        </button>
        <p className="login-fine">
          시연용 로그인이에요. 실제 카카오·네이버·구글 연동은 서비스 등록 후 연결되며, 지금은 계정과 문서가 이 기기에만 저장돼요.
        </p>
      </div>
    </div>
  );
}
