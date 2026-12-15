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

export async function signUp(email: string, password: string, name: string): Promise<User> {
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

export async function logIn(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  const account = readAccounts().find((item) => item.email === cleanEmail);
  if (!account || (await hashPassword(password, account.salt)) !== account.hash) {
    throw new Error('이메일 또는 비밀번호가 올바르지 않아요.');
  }
  localStorage.setItem(SESSION_KEY, account.id);
  localStorage.setItem('t-note-last-email', cleanEmail);
  return publicUser(account);
}

export function hasAccounts(): boolean {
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

export function currentUser(): User | null {
  const id = localStorage.getItem(SESSION_KEY);
  const account = id ? readAccounts().find((item) => item.id === id) : undefined;
  return account ? publicUser(account) : null;
}

export function logout() {
  localStorage.removeItem(SESSION_KEY);
}

/** 요금제를 바꾼다. (결제 연동 전이라 시연용으로 즉시 전환돼요.) */
export function setPlan(userId: string, plan: Plan): User | null {
  const accounts = readAccounts();
  const index = accounts.findIndex((item) => item.id === userId);
  if (index < 0) return null;
  accounts[index] = { ...accounts[index], plan };
  writeAccounts(accounts);
  return publicUser(accounts[index]);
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
