import type {
  AiBallCommentary,
  AiInningsSummary,
  BallEvent,
  ChatMessage,
  CricketMatch,
  LeaderboardEntry,
  PredictionMarket,
  PredictionOption,
  PredictionRecord,
  UserProfile,
} from '../types/cricket';

async function request<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  getMatches: () =>
    request<{ matches: CricketMatch[]; simulator?: import('../types/cricket').SimulatorStatus }>(
      '/api/matches',
    ),

  getMatch: (id: string) =>
    request<{
      match: CricketMatch;
      latestSeq?: number;
      simulator?: import('../types/cricket').SimulatorStatus;
    }>(`/api/matches/${encodeURIComponent(id)}`),

  getDemoMatch: () =>
    request<{
      match: CricketMatch;
      latestSeq: number;
      simulator: import('../types/cricket').SimulatorStatus;
    }>('/api/matches/demo'),

  getBallsAfter: (matchId: string, afterSeq: number, limit = 100) =>
    request<{
      matchId: string;
      afterSeq: number;
      latestSeq: number;
      balls: import('../types/cricket').ReplayBallFrame[];
    }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?afterSeq=${encodeURIComponent(String(afterSeq))}&limit=${encodeURIComponent(String(limit))}`,
    ),

  getReplay: (matchId: string, fromSeq = 1, toSeq?: number) => {
    const qs = new URLSearchParams({ fromSeq: String(fromSeq) });
    if (typeof toSeq === 'number') qs.set('toSeq', String(toSeq));
    return request<{
      matchId: string;
      fromSeq: number;
      toSeq: number;
      latestSeq: number;
      count: number;
      frames: import('../types/cricket').ReplayBallFrame[];
    }>(`/api/matches/${encodeURIComponent(matchId)}/replay?${qs.toString()}`);
  },

  getSimulatorStatus: () =>
    request<{ status: import('../types/cricket').SimulatorStatus }>('/api/simulator/status'),

  startSimulator: (intervalMs = 3000) =>
    request<{ status: import('../types/cricket').SimulatorStatus; match: CricketMatch }>(
      '/api/simulator/start',
      { method: 'POST', body: JSON.stringify({ intervalMs }) },
    ),

  pauseSimulator: () =>
    request<{ status: import('../types/cricket').SimulatorStatus; match: CricketMatch }>(
      '/api/simulator/pause',
      { method: 'POST' },
    ),

  stepSimulator: () =>
    request<{
      ball: import('../types/cricket').ReplayBallFrame;
      match: CricketMatch;
      status: import('../types/cricket').SimulatorStatus;
    }>('/api/simulator/step', { method: 'POST' }),

  resetSimulator: (warmupBalls = 0, autoStart = true) =>
    request<{ match: CricketMatch; status: import('../types/cricket').SimulatorStatus }>(
      '/api/simulator/reset',
      { method: 'POST', body: JSON.stringify({ warmupBalls, autoStart }) },
    ),

  completeOverSimulator: () =>
    request<{
      ballsRequested: number;
      lastBall: import('../types/cricket').ReplayBallFrame | null;
      match: CricketMatch;
      status: import('../types/cricket').SimulatorStatus;
    }>('/api/simulator/complete-over', { method: 'POST' }),

  getLiveChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/live/chat/${encodeURIComponent(matchId)}`),

  postLiveChat: (
    matchId: string,
    payload: {
      userId: string;
      userName: string;
      teamSupport: string;
      text: string;
      avatarUrl?: string;
    },
  ) =>
    request<{ message: ChatMessage; moderation: { allowed: boolean; source: 'ai' | 'rules' } }>(
      `/api/live/chat/${encodeURIComponent(matchId)}`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  likeLiveChat: (matchId: string, messageId: string) =>
    request<{ message: ChatMessage }>(
      `/api/live/chat/${encodeURIComponent(matchId)}/${encodeURIComponent(messageId)}/like`,
      { method: 'POST' },
    ),

  deleteLiveChat: (matchId: string, messageId: string, userId: string, isAdmin: boolean) =>
    request<{ ok: boolean }>(
      `/api/live/chat/${encodeURIComponent(matchId)}/${encodeURIComponent(messageId)}`,
      { method: 'DELETE', body: JSON.stringify({ userId, isAdmin }) },
    ),

  getLivePredictions: (matchId?: string, userId?: string) => {
    const qs = new URLSearchParams();
    if (matchId) qs.set('matchId', matchId);
    if (userId) qs.set('userId', userId);
    const query = qs.toString();
    return request<{
      predictions: PredictionRecord[];
      participant: {
        userId: string;
        name: string;
        points: number;
        predictionsTotal: number;
        predictionsWon: number;
        streak: number;
      } | null;
    }>(`/api/live/predictions${query ? `?${query}` : ''}`);
  },

  placeLivePrediction: (payload: {
    matchId: string;
    userId: string;
    userName: string;
    favoriteTeam?: string;
    avatarUrl?: string;
    pickId: string;
    targetOverNumber: number;
    stakePoints: number;
  }) =>
    request<{
      prediction: PredictionRecord;
      participant: {
        userId: string;
        name: string;
        points: number;
        predictionsTotal: number;
        predictionsWon: number;
        streak: number;
      };
      leaderboard: LeaderboardEntry[];
    }>('/api/live/predictions', { method: 'POST', body: JSON.stringify(payload) }),

  getLiveLeaderboard: () => request<{ leaderboard: LeaderboardEntry[] }>('/api/live/leaderboard'),

  simulateBall: (matchId: string, token?: string | null) =>
    request<{
      match: CricketMatch;
      event: BallEvent | null;
      resolvedPredictions: PredictionRecord[];
      updatedUser: UserProfile | null;
    }>(`/api/matches/${encodeURIComponent(matchId)}/simulate-ball`, { method: 'POST' }, token),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  postChat: (matchId: string, text: string, token: string) =>
    request<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: 'POST', body: JSON.stringify({ text }) },
      token,
    ),

  likeChat: (messageId: string) =>
    request<{ message: ChatMessage }>(
      `/api/chat/${encodeURIComponent(messageId)}/like`,
      { method: 'POST' },
    ),

  getPredictionOptions: () =>
    request<{ options: Record<PredictionMarket, PredictionOption[]> }>('/api/predictions/options'),

  getPredictions: (matchId?: string, mine?: boolean, token?: string | null) => {
    const qs = new URLSearchParams();
    if (matchId) qs.set('matchId', matchId);
    if (mine) qs.set('mine', '1');
    const query = qs.toString();
    return request<{ predictions: PredictionRecord[] }>(
      `/api/predictions${query ? `?${query}` : ''}`,
      {},
      token,
    );
  },

  createPrediction: (
    payload: { matchId: string; market: PredictionMarket; pickId: string; stakePoints: number },
    token: string,
  ) =>
    request<{ prediction: PredictionRecord; user: UserProfile }>(
      '/api/predictions',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  getLeaderboard: () => request<{ leaderboard: LeaderboardEntry[] }>('/api/leaderboard'),

  signup: (payload: { name: string; email: string; password: string; favoriteTeam: string }) =>
    request<{ user: UserProfile; token: string }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ user: UserProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginDemo: () =>
    request<{ user: UserProfile; token: string }>('/api/auth/demo', { method: 'POST' }),

  logout: (token: string) =>
    request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  generateBallCommentaryAI: (matchId: string, ballId?: string, seq?: number) =>
    request<{ commentary: AiBallCommentary }>('/api/ai/commentary', {
      method: 'POST',
      body: JSON.stringify({ matchId, ballId, seq }),
    }),

  askMatchAI: (
    matchId: string,
    question: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
  ) =>
    request<{ answer: string; timestamp: string }>('/api/ai/ask', {
      method: 'POST',
      body: JSON.stringify({ matchId, question, history }),
    }),

  getCachedInningsSummary: (matchId: string, inningsIndex?: number) => {
    const qs =
      typeof inningsIndex === 'number'
        ? `?inningsIndex=${encodeURIComponent(String(inningsIndex))}`
        : '';
    return request<{ summary: AiInningsSummary | null }>(
      `/api/ai/summary/${encodeURIComponent(matchId)}${qs}`,
    );
  },

  getInningsSummaryAI: (matchId: string, inningsIndex?: number) =>
    request<{ summary: AiInningsSummary }>('/api/ai/summary', {
      method: 'POST',
      body: JSON.stringify({
        matchId,
        ...(typeof inningsIndex === 'number' ? { inningsIndex } : {}),
      }),
    }),
};
