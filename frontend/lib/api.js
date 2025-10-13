import axios from 'axios';

function readBaseUrl() {
  const raw = (process.env.NEXT_PUBLIC_API_BASE_URL || '').trim();
  if (!raw) throw new Error('NEXT_PUBLIC_API_BASE_URL is not set');
  if (!/^https?:\/\//i.test(raw)) throw new Error('NEXT_PUBLIC_API_BASE_URL must include http(s)://');
  return raw.replace(/\/$/, '');
}

export const api = axios.create({
  baseURL: readBaseUrl(),
  withCredentials: true, // send & receive cookies cross-site
  headers: { 'Content-Type': 'application/json' },
});

// if your backend uses cookie+header CSRF, keep these names in sync:
api.defaults.xsrfCookieName = 'csrftoken';
api.defaults.xsrfHeaderName = 'X-CSRF-Token';

// debug at runtime
if (typeof window !== 'undefined') {
  console.log('[API] baseURL =', api.defaults.baseURL);
}
