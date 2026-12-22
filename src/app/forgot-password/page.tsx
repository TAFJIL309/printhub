'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Mail } from 'lucide-react';
import { PrintHubLogo } from '@/components/brand/PrintHubLogo';
import { Button, Card, Input, Label } from '@/components/ui/primitives';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [reply, setReply] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    setReply(data.message || data.error);
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-5">
      <Card className="w-full max-w-md p-7 space-y-5">
        <PrintHubLogo showSubline />
        <div>
          <h1 className="font-display font-bold text-2xl text-ink">Password Recovery</h1>
          <p className="text-sm text-ink-subtle mt-1">Enter your registered email to request a reset link.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label>Registered Email</Label>
            <div className="relative">
              <Mail className="h-4 w-4 text-ink-subtle absolute left-3.5 top-3" />
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="pl-10" placeholder="printhub725@gmail.com" />
            </div>
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading ? 'Checking provider...' : 'Request Password Reset'}
          </Button>
        </form>
        {reply && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            {reply}
          </div>
        )}
        <Link href="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-electric-blue hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
        </Link>
      </Card>
    </div>
  );
}
