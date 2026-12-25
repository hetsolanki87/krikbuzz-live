import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, MessageSquare, Send } from 'lucide-react';
import { api } from '../api.js';

export function FanChat({ matchId, messages, user, onOpenAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      await api.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      setError(err.message || 'Unable to send message.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Live Fan Chat"
      className="flex h-[440px] flex-col rounded-2xl border border-slate-800 bg-slate-900/70"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Fan Stand Chat</h2>
        </div>
        <span className="text-[11px] text-slate-400">AI Moderated • 5 msgs / 10s</span>
      </div>

      <div
        ref={listRef}
        className="flex-1 space-y-2.5 overflow-y-auto p-3.5"
        aria-live="polite"
        aria-label="Chat messages"
      >
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-400">
            No messages yet. Cheer for your side!
          </div>
        ) : (
          messages.map((m) => {
            const isMe = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isMe
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-200">{m.userName}</span>
                    {m.userRole === 'admin' && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                        Admin
                      </span>
                    )}
                  </div>
                  <time className="text-[10px] text-slate-500">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p className="mt-1 break-words text-sm text-slate-100">{m.text}</p>
              </div>
            );
          })
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs text-rose-200"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-slate-800 p-3">
        <label htmlFor="fan-chat-input" className="sr-only">
          Send a chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Say something to the crowd...' : 'Sign in to join fan chat...'}
          onFocus={() => {
            if (!user) onOpenAuth();
          }}
          className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || (user && !text.trim())}
          aria-label="Send message"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
