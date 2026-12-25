import { useEffect, useState, type FormEvent } from 'react';
import { Send, ThumbsUp, Trash2, ShieldCheck } from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import {
  deleteChatMessage,
  likeChatMessage,
  sendChatMessage,
  subscribeChatMessages,
} from '../services/firestoreService';
import { api } from '../services/api';
import { extractFriendlyErrorMessage } from '../firebase';
import type { ChatMessage, UserProfile } from '../types/cricket';

interface FanChatPanelProps {
  matchId: string;
  matchLabel: string;
  user: UserProfile | null;
  isUsingSamplePreview?: boolean;
  onRequestAuth: () => void;
}

export function FanChatPanel({
  matchId,
  matchLabel,
  user,
  isUsingSamplePreview = false,
  onRequestAuth,
}: FanChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const isDemo = matchId === 'demo';
  const isAdmin = user?.role === 'admin' && Boolean(user.emailVerified);
  const canPost = isDemo
    ? Boolean(user)
    : Boolean(user && user.emailVerified && !isUsingSamplePreview);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setStatusNote(null);

    if (isDemo) {
      let active = true;
      void api
        .getLiveChat('demo')
        .then((res) => {
          if (active) {
            setMessages(res.messages);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (active) {
            setError(err instanceof Error ? err.message : 'Unable to load live chat.');
            setLoading(false);
          }
        });

      const socket: Socket = io({
        path: '/socket.io',
        transports: ['websocket', 'polling'],
      });
      socket.on('connect', () => {
        socket.emit('chat:join', { matchId: 'demo' });
      });
      socket.on('chat:message', (payload: { matchId: string; message: ChatMessage }) => {
        if (!active || payload.matchId !== 'demo') return;
        setMessages((prev) =>
          prev.some((m) => m.id === payload.message.id)
            ? prev
            : [...prev, payload.message],
        );
      });
      socket.on('chat:liked', (payload: { matchId: string; message: ChatMessage }) => {
        if (!active || payload.matchId !== 'demo') return;
        setMessages((prev) =>
          prev.map((m) => (m.id === payload.message.id ? payload.message : m)),
        );
      });
      socket.on('chat:deleted', (payload: { matchId: string; messageId: string }) => {
        if (!active || payload.matchId !== 'demo') return;
        setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
      });

      return () => {
        active = false;
        socket.emit('chat:leave', { matchId: 'demo' });
        socket.disconnect();
      };
    }

    const unsub = subscribeChatMessages(
      matchId,
      (rows) => {
        setMessages(rows);
        setLoading(false);
      },
      (err) => {
        setError(extractFriendlyErrorMessage(err));
        setLoading(false);
      },
    );
    return () => unsub();
  }, [matchId, isDemo]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequestAuth();
      return;
    }
    const trimmed = draft.trim();
    if (trimmed.length < 2) {
      setError('Write at least 2 characters before sending.');
      return;
    }

    if (isDemo) {
      setSending(true);
      setError(null);
      setStatusNote(null);
      try {
        const res = await api.postLiveChat('demo', {
          userId: user.id,
          userName: user.name,
          teamSupport: user.favoriteTeam,
          text: trimmed,
          avatarUrl: user.avatarUrl,
        });
        setDraft('');
        setStatusNote(
          res.moderation.source === 'ai'
            ? 'Sent · Checked by AI moderation'
            : 'Sent',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send message.');
      } finally {
        setSending(false);
      }
      return;
    }

    if (!user.emailVerified) {
      setError('Verify your email address first to post in fan chat.');
      return;
    }
    if (isUsingSamplePreview) {
      setError('An admin must publish this match to Firestore before live chat opens.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      await sendChatMessage(matchId, user, trimmed);
      setDraft('');
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleLike = async (messageId: string) => {
    if (isDemo) {
      try {
        await api.likeLiveChat('demo', messageId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to cheer message.');
      }
      return;
    }

    if (!canPost) {
      if (!user) {
        onRequestAuth();
      } else {
        setError('Verify your email address to cheer messages.');
      }
      return;
    }
    try {
      await likeChatMessage(matchId, messageId);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    }
  };

  const handleDelete = async (messageId: string) => {
    if (isDemo && user) {
      try {
        await api.deleteLiveChat('demo', messageId, user.id, isAdmin);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to delete message.');
      }
      return;
    }
    try {
      await deleteChatMessage(matchId, messageId);
    } catch (err) {
      setError(extractFriendlyErrorMessage(err));
    }
  };

  return (
    <div className="flex flex-col rounded-xl border border-[#223654] bg-[#0F1C30] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#223654] px-5 py-3.5">
        <div>
          <h3 className="font-display text-lg font-bold tracking-wide text-slate-100">
            Live Fan Chat
          </h3>
          <p className="text-xs text-slate-400">
            {matchLabel} · {messages.length} {messages.length === 1 ? 'message' : 'messages'}
          </p>
        </div>
        {isDemo && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Real-time · AI-moderated
          </span>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto scrollbar-thin px-5 py-4 max-h-[380px] min-h-[260px]">
        {loading ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-12 rounded-lg bg-[#15253D]" />
            <div className="h-12 rounded-lg bg-[#15253D]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">
            No fan messages yet for this match. Start the conversation below.
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = Boolean(user && msg.userId === user.id);
            const canDelete = isSelf || isAdmin;
            const initials = msg.userName
              .split(' ')
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();
            return (
              <div
                key={msg.id}
                className="flex items-start gap-3 border-b border-[#223654]/50 pb-3.5 last:border-b-0 last:pb-0"
              >
                {msg.avatarUrl ? (
                  <img
                    src={msg.avatarUrl}
                    alt={msg.userName}
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 rounded-full object-cover shrink-0 border border-[#2A4266]"
                  />
                ) : (
                  <div className="h-9 w-9 rounded-full bg-[#1B2F4D] text-xs font-semibold text-sky-300 flex items-center justify-center shrink-0 border border-[#2A4266]">
                    {initials}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-100">
                      {msg.userName}
                      {isSelf && <span className="ml-1.5 text-emerald-400 font-normal">(You)</span>}
                      <span className="ml-2 text-slate-400 font-normal">
                        {msg.teamSupport} · {msg.timestamp}
                      </span>
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleLike(msg.id)}
                        aria-label={`Cheer message by ${msg.userName}`}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer tabular-nums"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        <span>{msg.likes}</span>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(msg.id)}
                          aria-label={`Delete message by ${msg.userName}`}
                          className="text-slate-500 hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed break-words">{msg.text}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-[#223654] bg-[#0B1526] p-4 space-y-2">
        {error && (
          <p className="text-xs text-red-400" role="alert">
            {error}
          </p>
        )}
        {!error && statusNote && (
          <p className="text-[11px] text-emerald-400">{statusNote}</p>
        )}
        {user ? (
          canPost ? (
            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <label htmlFor="fan-chat-input" className="sr-only">
                Write a fan chat message
              </label>
              <input
                id="fan-chat-input"
                type="text"
                maxLength={280}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Share your take on the over (rate-limited & moderated)…"
                className="flex-1 rounded-lg border border-[#223654] bg-[#0F1C30] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending}
                aria-label="Send chat message"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">{sending ? 'Checking…' : 'Send'}</span>
              </button>
            </form>
          ) : isUsingSamplePreview ? (
            <p className="text-xs text-sky-300">
              Previewing sample match data. Fan chat opens as soon as an admin publishes matches to Firestore.
            </p>
          ) : (
            <p className="text-xs text-amber-300">
              Please verify your email address using the link in your inbox to post messages and cheer deliveries.
            </p>
          )
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              Sign in to join the match conversation and cheer deliveries.
            </p>
            <button
              type="button"
              onClick={onRequestAuth}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In to Chat
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
