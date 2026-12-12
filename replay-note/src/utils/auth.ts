export type Provider = 'kakao' | 'naver' | 'google';

export type User = { provider: Provider; name: string };

export const PROVIDERS: { key: Provider; label: string }[] = [
  { key: 'kakao', label: '카카오' },
  { key: 'naver', label: '네이버' },
  { key: 'google', label: '구글' },
];

const KEY = 't-note-user';

/*
 * 시연용 로그인입니다.
 * 실제 카카오·네이버·구글 로그인은 각 사업자 개발자 콘솔에서 앱을 등록해 받은 키와 서비스 주소(도메인)가 있어야 연결할 수 있어요.
 * 이 앱에는 서버가 없어서 계정 정보는 이 기기의 브라우저에만 저장되고, 다른 기기와 동기화되지 않습니다.
 * 키를 받은 뒤에는 loginWith 안에서 각 사업자의 로그인 SDK를 호출하도록 바꾸면 됩니다.
 */
export function loginWith(provider: Provider): User {
  const label = PROVIDERS.find((item) => item.key === provider)?.label ?? '';
  const user: User = { provider, name: `${label} 사용자` };
  localStorage.setItem(KEY, JSON.stringify(user));
  return user;
}

export function currentUser(): User | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as User;
    return PROVIDERS.some((item) => item.key === parsed.provider) ? parsed : null;
  } catch {
    return null;
  }
}

export function logout() {
  localStorage.removeItem(KEY);
}
