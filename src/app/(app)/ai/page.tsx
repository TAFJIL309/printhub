'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Mic, Send, Shield } from 'lucide-react';
import { Badge, Button, Card, Input, PageHeader } from '@/components/ui/primitives';

interface ChatMsg {
  role: 'user' | 'ai';
  text: string;
  dataType?: 'actual' | 'forecast' | 'mixed';
  cards?: Array<{ label: string; value: string; tone?: string }>;
  actions?: Array<{ label: string; href: string }>;
  suggestions?: string[];
  requiresConfirmation?: boolean;
  confirmationPrompt?: string;
}

const STARTERS = [
  'Aaj kya smart decision lena chahiye?',
  'Kaun sa maal bik nahi raha (Dead stock)?',
  'Aaj kitna sale hua?',
  'Aaj ka profit kitna hai?',
  'Kis customer ka paisa baki hai?',
  'Kaun sa product khatam hone wala hai?',
  'Is month ka total kharcha batao.',
  'Aaj kitne printing orders pending hain?',
  'Sabse zyada bikne wala item kaun sa hai?',
  'Kal ka delivery list dikhao?',
  'Supplier ka kitna payment baki hai?',
  'Forecast next 7 days sales',
];

export default function AiAssistantPage() {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'ai',
      text: 'Namaste! Main PRINT HUB AI hoon. Aap mujhse Hindi, English ya Hinglish mein apne authorized shop data ke bare mein pooch sakte hain. Actual data aur predictions hamesha alag dikhaye jaate hain.',
      dataType: 'actual',
      suggestions: STARTERS.slice(0, 6),
    },
  ]);

  const ask = async (q: string) => {
    if (!q.trim()) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q }),
      });
      const d = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          text: d.answer || d.error,
          dataType: d.dataType,
          cards: d.cards,
          actions: d.actions,
          suggestions: d.suggestions,
          requiresConfirmation: d.requiresConfirmation,
          confirmationPrompt: d.confirmationPrompt,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleVoice = () => {
    const Speech = (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!Speech) return;
    const rec = new Speech();
    rec.lang = 'hi-IN';
    rec.onresult = (e) => {
      const txt = e.results[0]?.[0]?.transcript;
      if (txt) ask(txt);
    };
    rec.start();
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <PageHeader
        title="Business Assistant"
        subtitle="Ask questions in English, Hindi & Hinglish using your live shop records"
        badge={<Badge tone="slate"><Shield className="h-3 w-3" /> Read-Only</Badge>}
      />

      <Card className="p-4 sm:p-5 space-y-4 min-h-[420px] flex flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto max-h-[500px] pr-1">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-electric-blue text-white'
                    : 'bg-surface-low border border-surface-border text-ink'
                }`}
              >
                {m.role === 'ai' && m.dataType && (
                  <div className="mb-1.5">
                    <Badge tone={m.dataType === 'forecast' ? 'yellow' : m.dataType === 'mixed' ? 'purple' : 'green'}>
                      {m.dataType === 'forecast' ? 'ESTIMATED FORECAST' : m.dataType === 'mixed' ? 'ACTUAL + SUGGESTION' : 'ACTUAL DB DATA'}
                    </Badge>
                  </div>
                )}
                <p>{m.text}</p>
                {m.cards && m.cards.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                    {m.cards.map((c, i) => (
                      <div key={i} className="rounded-xl bg-surface-card border border-surface-border p-2.5">
                        <div className="text-[10px] text-ink-subtle truncate">{c.label}</div>
                        <div className="font-mono font-bold text-sm text-ink mt-0.5">{c.value}</div>
                      </div>
                    ))}
                  </div>
                )}
                {m.actions && m.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-3 pt-2.5 border-t border-surface-border">
                    {m.actions.map((act) => (
                      <Link key={`${act.href}-${act.label}`} href={act.href}>
                        <Button size="sm" variant="outline" className="h-7 text-[11px]">
                          {act.label}
                        </Button>
                      </Link>
                    ))}
                  </div>
                )}
                {m.requiresConfirmation && (
                  <div className="mt-3 pt-2.5 border-t border-surface-border flex items-center justify-between gap-2 text-xs">
                    <span>{m.confirmationPrompt}</span>
                    <Link href="/khata"><Button size="sm" variant="emerald">Review Khata</Button></Link>
                  </div>
                )}
              </div>
              {m.suggestions && m.suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {m.suggestions.map((s) => (
                    <button key={s} onClick={() => ask(s)} className="text-[11px] font-medium px-2.5 py-1 rounded-full border border-surface-border bg-surface-card hover:border-electric-blue hover:text-electric-blue transition-colors">
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {loading && <div className="text-xs text-ink-subtle animate-pulse">Querying authorized shop ledger...</div>}
        </div>

        <form onSubmit={(e) => { e.preventDefault(); ask(input); }} className="flex gap-2 pt-3 border-t border-surface-border">
          <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask: Aaj kitna sale hua? / Kis customer ka paisa baki hai?" />
          <Button type="button" variant="outline" size="icon" onClick={handleVoice} title="Voice Search (Hindi/English)"><Mic className="h-4 w-4" /></Button>
          <Button type="submit" disabled={loading}><Send className="h-4 w-4" /> Ask</Button>
        </form>
      </Card>

      <div className="flex flex-wrap gap-1.5">
        {STARTERS.map((q) => (
          <button key={q} onClick={() => ask(q)} className="text-xs px-3 py-1.5 rounded-full bg-surface-card border border-surface-border hover:bg-blue-500/10 hover:text-electric-blue">
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
