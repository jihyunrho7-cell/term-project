import { useEffect } from 'react';
import { FREE_WEEKLY_PAGES, weeklyPagesUsed, type User } from '../utils/auth';

type Props = {
  user: User;
  reason?: string;
  onClose: () => void;
  onChange: (plan: 'free' | 'pro') => void;
};

export default function PlanDialog({ user, reason, onClose, onChange }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const used = weeklyPagesUsed(user.id);

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog plan-dialog" role="dialog" aria-modal="true" aria-label="요금제">
        <h3>요금제</h3>
        {reason && <p className="plan-reason">{reason}</p>}
        <div className="plan-cards">
          <div className={`plan-card${user.plan === 'free' ? ' current' : ''}`}>
            <strong>무료</strong>
            <p>일주일에 {FREE_WEEKLY_PAGES}쪽까지 필기</p>
            <small>
              이번 주 {used} / {FREE_WEEKLY_PAGES}쪽 사용
            </small>
            {user.plan === 'free' ? <span className="plan-now">사용 중</span> : <button onClick={() => onChange('free')}>무료로 변경</button>}
          </div>
          <div className={`plan-card pro${user.plan === 'pro' ? ' current' : ''}`}>
            <strong>프로</strong>
            <p>쪽 수 제한 없이 무제한 필기</p>
            <small>필기 과정 재생·레이어·그룹 기능 모두 사용</small>
            {user.plan === 'pro' ? <span className="plan-now">사용 중</span> : <button onClick={() => onChange('pro')}>프로로 업그레이드</button>}
          </div>
        </div>
        <p className="login-fine">지금은 시연 버전이라 실제 결제 없이 바로 전환돼요. 정식 서비스에서는 결제 연동 후 적용돼요.</p>
        <button className="lib-ghost" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}
