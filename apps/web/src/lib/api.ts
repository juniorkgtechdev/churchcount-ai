export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:3001';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  churchId: string | null;
  church?: { id: string; name: string; slug: string; timezone: string } | null;
  roles: string[];
  permissions: string[];
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem('cc_access_token');
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem('cc_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setAuth(token: string, user: AuthUser) {
  window.localStorage.setItem('cc_access_token', token);
  window.localStorage.setItem('cc_user', JSON.stringify(user));
}

export function clearAuth() {
  window.localStorage.removeItem('cc_access_token');
  window.localStorage.removeItem('cc_user');
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/login')) {
    clearAuth();
    window.location.href = '/login';
    throw new Error('Sessão expirada');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(Array.isArray(errBody.message) ? errBody.message.join(', ') : errBody.message || `Erro HTTP ${res.status}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}
