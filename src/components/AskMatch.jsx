import { useRef, useState } from 'react';
import { Bot, Mic, MicOff, Send, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current score and target?',
  'What happened in over 1?',
  'How many extras have been conceded?',
];

export function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  async function submitQuestion(qText) {
    const trimmed = String(qText || '').trim();
    if (!trimmed) return;
    setAsking(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        ...prev,
        {
          id: Date.now(),
          question: trimmed,
          answer: res.answer,
          refused: res.refused,
          citations: res.citations || [],
        },
      ]);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Unable to reach Ask the Match.');
    } finally {
      setAsking(false);
    }
  }

  function handleVoiceToggle() {
    if (!speechSupported) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setQuestion(transcript);
        submitQuestion(transcript);
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  }

  return (
    <section
      aria-label="Ask the Match AI"
      className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Ask the Match</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          Grounded Data Only
        </span>
      </div>

      {/* Suggestion chips */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={asking}
            onClick={() => submitQuestion(q)}
            className="rounded-full border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-400/50 hover:text-emerald-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Q&A History */}
      <div className="mt-3 max-h-64 space-y-2.5 overflow-y-auto pr-1" aria-live="polite">
        {history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
            Ask anything about recorded runs, wickets, overs, strike rates, or extras. Out-of-scope
            questions are strictly refused.
          </div>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
            >
              <div className="font-semibold text-emerald-300">Q: {item.question}</div>
              <p className={`text-sm leading-relaxed ${item.refused ? 'text-amber-200' : 'text-slate-100'}`}>
                {item.answer}
              </p>
              {item.citations.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {item.citations.map((c) => (
                    <span
                      key={c}
                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400"
                    >
                      Source: {c}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs text-rose-300">
          {error}
        </p>
      )}

      {/* Input Form + Voice Ask */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="mt-3 flex items-center gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about top scorer, over 2, target..."
          className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
        />
        {speechSupported && (
          <button
            type="button"
            onClick={handleVoiceToggle}
            aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
            title={listening ? 'Listening...' : 'Voice Ask'}
            className={`rounded-xl border p-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              listening
                ? 'border-rose-400 bg-rose-500/20 text-rose-300 animate-pulse'
                : 'border-slate-700 bg-slate-950 text-slate-300 hover:text-emerald-300'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={asking || !question.trim()}
          aria-label="Submit question"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
