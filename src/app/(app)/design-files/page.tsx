'use client';

import React, { useEffect, useState } from 'react';
import { Download, FileUp, FolderKanban, Search } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, PageHeader, Select } from '@/components/ui/primitives';

export default function DesignFilesPage() {
  const { toast } = useApp();
  const [files, setFiles] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [q, setQ] = useState('');
  const [custId, setCustId] = useState('');

  const load = () => fetch(`/api/design-files?q=${encodeURIComponent(q)}`).then((r) => r.json()).then((d) => setFiles(d.files || []));
  useEffect(() => {
    load();
    fetch('/api/customers').then((r) => r.json()).then((d) => setCustomers(d.customers || []));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (custId) fd.append('customerId', custId);
    const res = await fetch('/api/design-files', { method: 'POST', body: fd });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: `Uploaded ${d.fileName}`, tone: 'success' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Design File Manager" subtitle="Private storage for customer JPG, PNG, PDF, SVG, CDR, PSD & AI design files" />
      <Card className="p-4 flex flex-col sm:flex-row gap-3 items-end">
        <div className="flex-1 w-full"><Label>Search by Customer, Mobile or File</Label><div className="relative"><Search className="h-4 w-4 absolute left-3 top-3 text-ink-subtle" /><Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} className="pl-9" placeholder="Search files..." /></div></div>
        <div className="w-full sm:w-56"><Label>Link to Customer</Label><Select value={custId} onChange={(e) => setCustId(e.target.value)}><option value="">General</option>{customers.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}</Select></div>
        <label className="h-10 px-4 rounded-xl bg-electric-blue text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-blue-700 shrink-0">
          <FileUp className="h-4 w-4" /> Upload Artwork
          <input type="file" accept=".jpg,.jpeg,.png,.pdf,.svg,.cdr,.psd,.ai,.webp" className="hidden" onChange={handleUpload} />
        </label>
      </Card>

      {files.length === 0 ? (
        <Card className="p-12 text-center text-sm text-ink-subtle"><FolderKanban className="h-10 w-10 mx-auto mb-3 opacity-40" />No design files uploaded yet. Upload CDR, PDF, PSD, AI, SVG or image proofs above.</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {files.map((f) => (
            <Card key={String(f.id)} className="p-4 space-y-2.5">
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-ink truncate">{String(f.file_name)}</div>
                  <div className="text-[11px] text-ink-subtle">{String(f.customer_name || 'Unlinked')} · v{String(f.version_number)} · {(Number(f.file_size_bytes) / 1024).toFixed(1)} KB</div>
                </div>
                <Badge tone={f.approval_status === 'approved' ? 'green' : 'yellow'}>{String(f.file_ext).toUpperCase()}</Badge>
              </div>
              <div className="text-[10px] text-ink-subtle">{formatDateTimeIST(String(f.created_at))}</div>
              <div className="flex gap-2">
                <a href={`/api/design-files?download=${f.id}`} className="flex-1">
                  <Button variant="outline" size="sm" className="w-full"><Download className="h-3.5 w-3.5" /> Download</Button>
                </a>
                <Button
                  size="sm"
                  variant={f.approval_status === 'approved' ? 'emerald' : 'primary'}
                  onClick={async () => {
                    await fetch('/api/design-files', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: f.id, approvalStatus: 'approved' }) });
                    load();
                  }}
                >
                  Approve
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
