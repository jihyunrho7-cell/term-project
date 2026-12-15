/*
 * 계정 · 요금제 · 주간 사용량.
 * 이 앱에는 서버가 없어서 계정은 이 기기의 브라우저(localStorage)에 저장됩니다.
 * 비밀번호는 원문이 아니라 PBKDF2(SHA-256, 12만 회) 해시와 임의 salt 로만 저장해요.
 * 다른 기기와는 동기화되지 않으며, 서버(예: Supabase·Firebase)를 연결하면 같은 함수 이름으로 교체할 수 있어요.
 */

export type Plan = 'free' | 'pro';

export type User = { id: string; email: string; name: string; plan: Plan };

type Account = User & { salt: string; hash: string; createdAt: string };

export const FREE_WEEKLY_PAGES = 5;

const ACCOUNTS_KEY = 't-note-accounts';
const SESSION_KEY = 't-note-session';
const USAGE_KEY = 't-note-usage';

function readAccounts(): Account[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? '[]') as Account[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: Account[]) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

async function hashPassword(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(salt),
      iterations: 120000,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return toHex(bits);
}

const publicUser = ({ id, email, name, plan }: Account): User => ({ id, email, name, plan });

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

async function signUpLocal(email: string, password: string, name: string): Promise<User | null> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  if (!cleanName) throw new Error('이름을 입력하세요.');
  if (!validateEmail(cleanEmail)) throw new Error('이메일 형식이 올바르지 않아요.');
  if (password.length < 8) throw new Error('비밀번호는 8자 이상이어야 해요.');
  const accounts = readAccounts();
  if (accounts.some((account) => account.email === cleanEmail)) throw new Error('이미 가입된 이메일이에요. 로그인해 주세요.');
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const account: Account = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    name: cleanName,
    plan: 'free',
    salt,
    hash: await hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  writeAccounts([...accounts, account]);
  localStorage.setItem(SESSION_KEY, account.id);
  localStorage.setItem('t-note-last-email', cleanEmail);
  return publicUser(account);
}

async function logInLocal(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  const account = readAccounts().find((item) => item.email === cleanEmail);
  if (!account || (await hashPassword(password, account.salt)) !== account.hash) {
    throw new Error('이메일 또는 비밀번호가 올바르지 않아요.');
  }
  localStorage.setItem(SESSION_KEY, account.id);
  localStorage.setItem('t-note-last-email', cleanEmail);
  return publicUser(account);
}

function hasAccountsLocal(): boolean {
  return readAccounts().length > 0;
}

/** 마지막으로 쓴 이메일(로그인 칸 자동 채우기). */
export function lastEmail(): string {
  try {
    return localStorage.getItem('t-note-last-email') ?? '';
  } catch {
    return '';
  }
}

function currentUserLocal(): User | null {
  const id = localStorage.getItem(SESSION_KEY);
  const account = id ? readAccounts().find((item) => item.id === id) : undefined;
  return account ? publicUser(account) : null;
}

function logoutLocal() {
  localStorage.removeItem(SESSION_KEY);
}

/** 요금제를 바꾼다. (결제 연동 전이라 시연용으로 즉시 전환돼요.) */
function setPlanLocal(userId: string, plan: Plan): User | null {
  const accounts = readAccounts();
  const index = accounts.findIndex((item) => item.id === userId);
  if (index < 0) return null;
  accounts[index] = { ...accounts[index], plan };
  writeAccounts(accounts);
  return publicUser(accounts[index]);
}

/* ---- 서버 계정(Supabase) ----
 * VITE_SUPABASE_URL 과 VITE_SUPABASE_ANON_KEY 가 빌드에 들어 있으면 계정을 서버에 저장한다.
 * 그러면 어느 브라우저·기기에서든 같은 계정으로 로그인되고, 비밀번호 재설정 메일도 서버가 보내 준다.
 * 값이 없으면 위의 이 기기 저장 방식으로 동작한다. */

// 공개용(publishable) 키라서 코드에 있어도 안전하다. 환경 변수가 있으면 그것을 우선 쓴다.
const SB_URL = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) || 'https://gvjwuffqsewhoofsvinr.supabase.co').replace(/\/+$/, '');
const SB_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || 'sb_publishable_AfoJENbzpOYZ_S1PjK5FAQ_vG8mpMhH';
export const serverAuth = Boolean(SB_URL && SB_KEY);

const SB_SESSION_KEY = 't-note-sb-session';

type SbUser = { id: string; email?: string; user_metadata?: { name?: string; plan?: Plan } };
type SbSession = { access_token: string; refresh_token?: string; user: SbUser };

const toUser = (user: SbUser): User => ({
  id: user.id,
  email: user.email ?? '',
  name: user.user_metadata?.name ?? (user.email ?? '').split('@')[0],
  plan: user.user_metadata?.plan === 'pro' ? 'pro' : 'free',
});

function readSbSession(): SbSession | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(SB_SESSION_KEY) ?? 'null') as SbSession | null;
    return parsed && parsed.access_token && parsed.user ? parsed : null;
  } catch {
    return null;
  }
}

function sbMessage(status: number, body: { msg?: string; message?: string; error_description?: string; error_code?: string }): string {
  const text = `${body.error_code ?? ''} ${body.msg ?? body.message ?? body.error_description ?? ''}`.toLowerCase();
  if (text.includes('invalid login') || text.includes('invalid_credentials')) return '이메일 또는 비밀번호가 올바르지 않아요.';
  if (text.includes('email not confirmed') || text.includes('email_not_confirmed')) return '이메일 확인이 아직이에요. 받은 편지함의 확인 메일에서 링크를 눌러 주세요.';
  if (text.includes('already') || text.includes('user_already_exists')) return '이미 가입된 이메일이에요. 로그인해 주세요.';
  if (text.includes('rate limit') || text.includes('over_email_send_rate_limit') || status === 429) return '메일을 너무 자주 요청했어요. 잠시 뒤에 다시 시도해 주세요.';
  if (text.includes('password') && (text.includes('weak') || text.includes('at least'))) return '비밀번호가 너무 짧거나 쉬워요. 8자 이상으로 해 주세요.';
  if (text.includes('same_password') || text.includes('different from the old')) return '이전과 다른 비밀번호를 입력해 주세요.';
  return '요청을 처리하지 못했어요. 잠시 뒤에 다시 시도해 주세요.';
}

async function sbFetch<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${SB_URL}/auth/v1${path}`, {
      method: init.method ?? 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SB_KEY,
        Authorization: `Bearer ${init.token ?? SB_KEY}`,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  const text = await response.text();
  const data = (text ? JSON.parse(text) : {}) as T & { msg?: string; message?: string; error_description?: string; error_code?: string };
  if (!response.ok) throw new Error(sbMessage(response.status, data));
  return data;
}

async function signUpServer(email: string, password: string, name: string): Promise<User | null> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  if (!cleanName) throw new Error('이름을 입력하세요.');
  if (!validateEmail(cleanEmail)) throw new Error('이메일 형식이 올바르지 않아요.');
  if (password.length < 8) throw new Error('비밀번호는 8자 이상이어야 해요.');
  const data = await sbFetch<Partial<SbSession> & Partial<SbUser> & { user?: SbUser }>(`/signup?redirect_to=${encodeURIComponent(window.location.origin)}`, {
    body: { email: cleanEmail, password, data: { name: cleanName, plan: 'free' } },
  });
  localStorage.setItem('t-note-last-email', cleanEmail);
  // 메일 확인을 켜 둔 프로젝트는 세션 없이 돌아온다 → 확인 메일을 보냈다는 뜻
  if (!data.access_token || !data.user) return null;
  localStorage.setItem(SB_SESSION_KEY, JSON.stringify({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user }));
  return toUser(data.user);
}

async function logInServer(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  const data = await sbFetch<SbSession>('/token?grant_type=password', { body: { email: cleanEmail, password } });
  localStorage.setItem(SB_SESSION_KEY, JSON.stringify({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user }));
  localStorage.setItem('t-note-last-email', cleanEmail);
  return toUser(data.user);
}

export async function signUp(email: string, password: string, name: string): Promise<User | null> {
  return serverAuth ? signUpServer(email, password, name) : signUpLocal(email, password, name);
}

export async function logIn(email: string, password: string): Promise<User> {
  return serverAuth ? logInServer(email, password) : logInLocal(email, password);
}

export function hasAccounts(): boolean {
  return serverAuth ? false : hasAccountsLocal();
}

export function currentUser(): User | null {
  if (!serverAuth) return currentUserLocal();
  const session = readSbSession();
  return session ? toUser(session.user) : null;
}

export function logout() {
  if (!serverAuth) {
    logoutLocal();
    return;
  }
  localStorage.removeItem(SB_SESSION_KEY);
}

export function setPlan(userId: string, plan: Plan): User | null {
  if (!serverAuth) return setPlanLocal(userId, plan);
  const session = readSbSession();
  if (!session || session.user.id !== userId) return null;
  const user: SbUser = { ...session.user, user_metadata: { ...session.user.user_metadata, plan } };
  localStorage.setItem(SB_SESSION_KEY, JSON.stringify({ ...session, user }));
  void sbFetch('/user', { method: 'PUT', token: session.access_token, body: { data: { plan } } }).catch(() => undefined);
  return toUser(user);
}

/** 비밀번호 재설정 메일을 보낸다. 가입 여부와 상관없이 같은 안내를 보여 주기 위해 오류는 숨긴다. */
export async function requestPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!validateEmail(cleanEmail)) throw new Error('이메일 형식이 올바르지 않아요.');
  if (!serverAuth) throw new Error('비밀번호 재설정 메일은 서버 계정을 연결한 뒤에 쓸 수 있어요.');
  await sbFetch(`/recover?redirect_to=${encodeURIComponent(window.location.origin)}`, { body: { email: cleanEmail } });
}

/** 재설정 메일의 링크로 들어왔을 때 주소(#)에 담긴 임시 토큰을 꺼낸다. */
export function readRecoveryToken(): string | null {
  if (!serverAuth) return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return params.get('type') === 'recovery' ? params.get('access_token') : null;
}

export async function setNewPassword(token: string, password: string): Promise<void> {
  if (password.length < 8) throw new Error('비밀번호는 8자 이상이어야 해요.');
  await sbFetch('/user', { method: 'PUT', token, body: { password } });
}

/* ---- 주간 사용량: 이번 주(월요일 시작)에 필기한 서로 다른 쪽 수 ---- */

function weekKey(date = new Date()): string {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return `${monday.getFullYear()}-${monday.getMonth() + 1}-${monday.getDate()}`;
}

type Usage = Record<string, { week: string; pages: string[] }>;

function readUsage(): Usage {
  try {
    return JSON.parse(localStorage.getItem(USAGE_KEY) ?? '{}') as Usage;
  } catch {
    return {};
  }
}

export function weeklyPagesUsed(userId: string): number {
  const entry = readUsage()[userId];
  return entry && entry.week === weekKey() ? entry.pages.length : 0;
}

/** 이 쪽에 필기해도 되는지 확인하고, 처음 쓰는 쪽이면 사용량에 기록한다. */
export function claimPage(user: User, pageKey: string): boolean {
  if (user.plan === 'pro') return true;
  const usage = readUsage();
  const week = weekKey();
  const entry = usage[user.id] && usage[user.id].week === week ? usage[user.id] : { week, pages: [] as string[] };
  if (entry.pages.includes(pageKey)) return true;
  if (entry.pages.length >= FREE_WEEKLY_PAGES) return false;
  entry.pages.push(pageKey);
  usage[user.id] = entry;
  localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
  return true;
}
