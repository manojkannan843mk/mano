import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Send,
  Sparkles,
  FileText,
  RefreshCw,
  AlertCircle,
  Radio,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  AiBallCommentary,
  AiChatMessage,
  AiInningsSummary,
  CricketMatch,
} from '../types/cricket';
import {
  detectLatestCompletedInnings,
  getInningsOptions,
} from '../utils/aiContext';
import { formatOvers } from '../utils/cricket';

interface AiStudioViewProps {
  matches: CricketMatch[];
  selectedMatch: CricketMatch;
  autoDemoSummary?: AiInningsSummary | null;
  onSelectMatch: (matchId: string) => void;
}

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'How many runs are required?',
  'Which bowler has been the most effective?',
];

export function AiStudioView({
  matches,
  selectedMatch,
  autoDemoSummary = null,
  onSelectMatch,
}: AiStudioViewProps) {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [ballCall, setBallCall] = useState<AiBallCommentary | null>(null);
  const [ballLoading, setBallLoading] = useState(false);
  const [ballError, setBallError] = useState<string | null>(null);

  const inningsOptions = useMemo(() => getInningsOptions(selectedMatch), [selectedMatch]);
  const latestCompleted = useMemo(
    () => detectLatestCompletedInnings(selectedMatch),
    [selectedMatch],
  );
  const [selectedInningsIdx, setSelectedInningsIdx] = useState<number | undefined>(() => {
    if (latestCompleted) return latestCompleted.inningsIndex;
    return inningsOptions.length > 0 ? inningsOptions[inningsOptions.length - 1].inningsIndex : undefined;
  });

  const [summary, setSummary] = useState<AiInningsSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const autoTriggeredKeysRef = useRef<Set<string>>(new Set());

  const activeInn =
    selectedMatch.innings.length > 0
      ? selectedMatch.innings[selectedMatch.innings.length - 1]
      : null;
  const latestBall = selectedMatch.commentary[0] ?? null;

  // Keep selected innings valid when switching matches
  useEffect(() => {
    if (latestCompleted) {
      setSelectedInningsIdx(latestCompleted.inningsIndex);
    } else if (inningsOptions.length > 0) {
      setSelectedInningsIdx(inningsOptions[inningsOptions.length - 1].inningsIndex);
    } else {
      setSelectedInningsIdx(undefined);
    }
  }, [selectedMatch.id, latestCompleted?.inningsIndex, inningsOptions.length]);

  // Accept live Socket.IO pushed auto-summary for demo match
  useEffect(() => {
    if (selectedMatch.id === 'demo' && autoDemoSummary) {
      setSummary(autoDemoSummary);
      if (typeof autoDemoSummary.inningsIndex === 'number') {
        setSelectedInningsIdx(autoDemoSummary.inningsIndex);
      }
      setSummaryError(null);
    }
  }, [selectedMatch.id, autoDemoSummary]);

  // Load cached auto-generated summary for completed innings (live end-of-innings triggers generation on the server)
  useEffect(() => {
    const completedTarget = inningsOptions.find(
      (o) => o.inningsIndex === selectedInningsIdx && o.completed,
    );
    if (!completedTarget) return;
    if (autoTriggeredKeysRef.current.has(completedTarget.key)) return;
    autoTriggeredKeysRef.current.add(completedTarget.key);

    let cancelled = false;
    void (async () => {
      try {
        const cached = await api.getCachedInningsSummary(
          selectedMatch.id,
          completedTarget.inningsIndex,
        );
        if (!cancelled && cached.summary) {
          setSummary(cached.summary);
        }
      } catch {
        // Non-fatal cache lookup miss; user can click Generate Innings Summary
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedMatch.id, selectedInningsIdx, inningsOptions]);

  const handleMatchSwitch = (matchId: string) => {
    onSelectMatch(matchId);
    setMessages([]);
    setSummary(null);
    setChatError(null);
    setSummaryError(null);
    setBallCall(null);
    setBallError(null);
  };

  const handleGenerateBallCommentary = async () => {
    if (!latestBall) {
      setBallError('No deliveries recorded yet for this match.');
      return;
    }
    setBallLoading(true);
    setBallError(null);
    try {
      const res = await api.generateBallCommentaryAI(
        selectedMatch.id,
        latestBall.id,
        latestBall.seq,
      );
      setBallCall(res.commentary);
    } catch (err) {
      setBallError(
        err instanceof Error
          ? err.message
          : 'Unable to generate AI ball commentary right now.',
      );
    } finally {
      setBallLoading(false);
    }
  };

  const askQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (trimmed.length < 2) {
      setChatError('Enter a question about the match.');
      return;
    }

    const userMsg: AiChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: 'Now',
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setQuestion('');
    setAsking(true);
    setChatError(null);

    try {
      const res = await api.askMatchAI(
        selectedMatch.id,
        trimmed,
        nextHistory.map((m) => ({ role: m.role, content: m.content })),
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.answer,
          timestamp: res.timestamp,
        },
      ]);
    } catch (err) {
      setChatError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the AI analyst right now.',
      );
    } finally {
      setAsking(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(question);
  };

  const handleGenerateSummary = async (overrideIdx?: number) => {
    const targetIdx = overrideIdx ?? selectedInningsIdx;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await api.getInningsSummaryAI(selectedMatch.id, targetIdx);
      setSummary(res.summary);
    } catch (err) {
      setSummaryError(
        err instanceof Error
          ? err.message
          : 'Unable to generate innings summary right now.',
      );
    } finally {
      setSummaryLoading(false);
    }
  };

  const highlightsList =
    summary?.highlights && summary.highlights.length > 0
      ? summary.highlights.slice(0, 3)
      : (summary?.turningPoints ?? []).slice(0, 3);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-4xl font-bold text-white tracking-tight">
            AI Match Studio
          </h1>
          <p className="text-sm text-slate-300">
            Live AI commentary, Ask the Match Q&amp;A, and end-of-innings summaries grounded in actual match data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleMatchSwitch(m.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                m.id === selectedMatch.id
                  ? 'border-sky-400 bg-sky-600/20 text-sky-200'
                  : 'border-[#223654] bg-[#0F1C30] text-slate-300 hover:border-slate-500'
              }`}
            >
              {m.id === 'demo' ? 'DEMO · ' : ''}
              {m.teamB.shortName} vs {m.teamA.shortName}
            </button>
          ))}
        </div>
      </div>

      {/* Top Strip: AI Ball Commentary */}
      <section className="rounded-2xl border border-[#223654] bg-[#0F1C30] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-sky-400" aria-hidden="true" />
              AI Ball Commentary
            </h2>
            <p className="text-xs text-slate-400 tabular-nums">
              {latestBall
                ? `Latest delivery: ${latestBall.overLabel} · ${latestBall.bowler} to ${latestBall.batter} [${latestBall.badgeLabel}] · ${latestBall.scoreAfter}`
                : 'No deliveries recorded for this match yet.'}
            </p>
          </div>
          <button
            type="button"
            disabled={ballLoading || !latestBall}
            onClick={() => void handleGenerateBallCommentary()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {ballLoading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {ballLoading ? 'Generating…' : 'Generate Commentary'}
          </button>
        </div>

        {ballError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
            <span>{ballError}</span>
          </div>
        )}

        {ballCall && (
          <div className="rounded-xl border border-sky-500/30 bg-[#0B1526] px-4 py-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-sky-300">
                Over {ballCall.overLabel} · {ballCall.headline}
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums">
                AI generated · {ballCall.generatedAt}
              </span>
            </div>
            <p className="text-sm text-slate-100 leading-relaxed">{ballCall.commentary}</p>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: AI Ask the Match Chatbot */}
        <section className="lg:col-span-7 flex flex-col rounded-2xl border border-[#223654] bg-[#0F1C30] overflow-hidden min-h-[540px]">
          <div className="border-b border-[#223654] px-6 py-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-sky-400" aria-hidden="true" />
                Ask the Match
              </h2>
              <p className="text-xs text-slate-400 tabular-nums">
                Context: {selectedMatch.teamB.name} vs {selectedMatch.teamA.name}
                {activeInn
                  ? ` · ${activeInn.teamCode} ${activeInn.runs}/${activeInn.wickets} (${formatOvers(activeInn.balls)} ov)`
                  : ' · Preview'}
              </p>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto scrollbar-thin px-6 py-5 space-y-4">
            {messages.length === 0 ? (
              <div className="space-y-5 py-6">
                <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
                  Ask anything about the live scorecard, top scorers, bowling figures, or chase
                  target. Answers use only the verified match statistics.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={asking}
                      onClick={() => void askQuestion(q)}
                      className="text-left rounded-xl border border-[#223654] bg-[#0B1526] px-4 py-3 text-xs font-medium text-slate-200 hover:border-sky-500/70 hover:bg-[#132238] transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed space-y-1 ${
                      msg.role === 'user'
                        ? 'bg-emerald-600 text-white'
                        : 'border border-[#223654] bg-[#0B1526] text-slate-100'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                    <div
                      className={`text-[11px] ${
                        msg.role === 'user' ? 'text-emerald-100/80 text-right' : 'text-slate-400'
                      }`}
                    >
                      {msg.role === 'user' ? 'You' : 'AI Analyst'} · {msg.timestamp}
                    </div>
                  </div>
                </div>
              ))
            )}

            {asking && (
              <div className="flex justify-start">
                <div className="rounded-xl border border-[#223654] bg-[#0B1526] px-4 py-3 text-xs text-slate-300">
                  Checking verified match stats…
                </div>
              </div>
            )}

            {chatError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
                <span>{chatError}</span>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={handleFormSubmit}
            className="border-t border-[#223654] bg-[#0B1526] p-4 flex items-center gap-2.5"
          >
            <label htmlFor="ai-question-input" className="sr-only">
              Ask a question about the match
            </label>
            <input
              id="ai-question-input"
              type="text"
              maxLength={500}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask who is top scorer, current run rate, or runs required…"
              className="flex-1 rounded-lg border border-[#223654] bg-[#0F1C30] px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking}
              aria-label="Ask AI analyst"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Ask</span>
            </button>
          </form>
        </section>

        {/* Right: AI Innings Summary */}
        <section className="lg:col-span-5 rounded-2xl border border-[#223654] bg-[#0F1C30] p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              AI Innings Summary
            </h2>
            <p className="text-xs text-slate-400">
              Auto-generated when an innings ends with three key highlights
            </p>
          </div>

          {inningsOptions.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select innings">
              {inningsOptions.map((opt) => {
                const active = selectedInningsIdx === opt.inningsIndex;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setSelectedInningsIdx(opt.inningsIndex);
                      setSummary(null);
                      setSummaryError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-emerald-400 bg-emerald-600/20 text-emerald-200'
                        : 'border-[#223654] bg-[#0B1526] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {opt.label} · {opt.completed ? 'Final' : 'Live'}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={summaryLoading}
            onClick={() => void handleGenerateSummary(selectedInningsIdx)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${summaryLoading ? 'animate-spin' : ''}`} />
            {summaryLoading
              ? 'Generating Summary…'
              : summary
                ? 'Refresh Summary'
                : 'Generate Innings Summary'}
          </button>

          {summaryError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/30 p-3.5 text-xs text-red-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
              <span>{summaryError}</span>
            </div>
          )}

          {summary ? (
            <div className="space-y-4 text-sm">
              <div className="border-t border-[#223654] pt-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {summary.inningsLabel
                      ? `${summary.inningsLabel} · ${summary.isInningsComplete ? 'Innings Complete' : 'Live Snapshot'}`
                      : 'Match Summary'}
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    Updated {summary.generatedAt}
                  </span>
                </div>
                <h3 className="font-display text-2xl font-bold text-white leading-tight">
                  {summary.headline}
                </h3>
                <p className="text-slate-300 leading-relaxed">{summary.overview}</p>
              </div>

              <div className="space-y-2.5 border-t border-[#223654] pt-4">
                <h4 className="text-xs font-semibold text-white">Three Key Highlights</h4>
                <ol className="space-y-2">
                  {highlightsList.map((pt, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 rounded-lg bg-[#0B1526] border border-[#223654] px-3 py-2 text-xs text-slate-200 leading-relaxed"
                    >
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-600/25 font-mono text-[11px] font-semibold text-emerald-300">
                        {i + 1}
                      </span>
                      <span>{pt}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {summary.keyPlayers.length > 0 && (
                <div className="space-y-2 border-t border-[#223654] pt-4">
                  <h4 className="text-xs font-semibold text-slate-200">Standout Performers</h4>
                  <div className="divide-y divide-[#223654]/60">
                    {summary.keyPlayers.map((kp, i) => (
                      <div key={i} className="py-2 text-xs">
                        <span className="font-semibold text-white">{kp.name}</span>
                        <span className="text-slate-400"> · {kp.team}</span>
                        <p className="text-slate-300 mt-0.5">{kp.impact}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.phaseMomentum.length > 0 && (
                <div className="space-y-2 border-t border-[#223654] pt-4">
                  <h4 className="text-xs font-semibold text-slate-200">Phase Momentum</h4>
                  <div className="space-y-2">
                    {summary.phaseMomentum.map((pm, i) => (
                      <div key={i} className="text-xs">
                        <span className="font-semibold text-sky-300">{pm.phase}:</span>{' '}
                        <span className="font-medium text-white">{pm.leader}</span>
                        <p className="text-slate-400">{pm.note}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.tacticalOutlook && (
                <div className="border-t border-[#223654] pt-4">
                  <h4 className="text-xs font-semibold text-slate-200 mb-1">Tactical Outlook</h4>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {summary.tacticalOutlook}
                  </p>
                </div>
              )}
            </div>
          ) : (
            !summaryLoading && (
              <div className="rounded-xl border border-dashed border-[#223654] p-6 text-center text-xs text-slate-400 leading-relaxed">
                Select an innings or click &ldquo;Generate Innings Summary&rdquo; for a grounded
                summary with three key highlights.
              </div>
            )
          )}
        </section>
      </div>
    </div>
  );
}
