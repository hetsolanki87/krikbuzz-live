const TOKEN_KEY = 'krikbuzz_auth_token';
const USER_KEY = 'krikbuzz_auth_user';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function storeAuth(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);

    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const authToken = token ?? getStoredToken();
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: () => request('/api/auth/me'),

  getMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  getBallsSince: (id, since = 0) =>
    request(`/api/matches/${encodeURIComponent(id)}/balls?since=${encodeURIComponent(since)}`),

  getLeaderboard: (id) => request(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  getMyPredictions: (id) => request(`/api/matches/${encodeURIComponent(id)}/predictions`),
  placePrediction: (id, payload) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: payload,
    }),

  getChat: (id) => request(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id, text) =>
    request(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: { text },
    }),

  getReactions: (id) => request(`/api/matches/${encodeURIComponent(id)}/reactions`),
  sendReaction: (id, type) =>
    request(`/api/matches/${encodeURIComponent(id)}/reactions`, {
      method: 'POST',
      body: { type },
    }),

  askMatch: (id, question) =>
    request(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: { question },
    }),

  simulate: (id, options) =>
    request(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: options,
    }),
};
