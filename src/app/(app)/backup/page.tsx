'use client';

import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Download, RotateCcw } from 'lucide-react';
import { formatDateTimeIST } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Modal, PageHeader } from '@/components/ui/primitives';

export default function BackupPage() {
  const { toast } = useApp();
  const wsLabel = 'PRINT HUB SHOP DB';
  const [backups, setBackups] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const load = () => fetch('/api/admin?section=backups').then((r) => r.json()).then((d) => setBackups(d.backups || []));
  useEffect(() => { load(); }, []);

  const createBackup = async () => {
    setBusy(true);
    const res = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create_backup' }) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Backup snapshot created!', description: d.backup.fileName, tone: 'success' });
    load();
  };

  const confirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    const res = await fetch('/api/admin/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: restoreTarget, confirm: true }) });
    const d = await res.json();
    setRestoring(false);
    setRestoreTarget(null);
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Database Restored Successfully!', tone: 'success' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Backup & Restore"
        subtitle={`Workspace: ${wsLabel} — Creates SHA-256 verified JSON database snapshots`}
        actions={<Button size="sm" onClick={createBackup} disabled={busy}><DatabaseBackup className="h-4 w-4" /> {busy ? 'Creating...' : 'Create Manual Backup'}</Button>}
      />
      <Card className="p-5">
        {backups.length === 0 ? (
          <p className="text-xs text-ink-subtle py-8 text-center">No backups yet. Click &quot;Create Manual Backup&quot; above to save a verified snapshot.</p>
        ) : (
          <div className="space-y-2.5">
            {backups.map((b) => (
              <div key={String(b.id)} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-surface-low border border-surface-border text-xs">
                <div>
                  <div className="font-mono font-bold text-ink">{String(b.file_name)}</div>
                  <div className="text-ink-subtle">{formatDateTimeIST(String(b.created_at))} · {(Number(b.size_bytes) / 1024).toFixed(1)} KB · SHA256: <span className="font-mono">{String(b.checksum || '').slice(0, 12)}</span></div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={b.status === 'restored' ? 'purple' : 'green'}>{String(b.backup_type)} / {String(b.status)}</Badge>
                  <a href={`/api/admin?section=backups&download=${encodeURIComponent(String(b.file_name))}`}><Button size="sm" variant="outline"><Download className="h-3.5 w-3.5" /></Button></a>
                  <Button size="sm" variant="outline" onClick={() => setRestoreTarget(String(b.file_name))}><RotateCcw className="h-3.5 w-3.5" /> Restore</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(restoreTarget)}
        onClose={() => !restoring && setRestoreTarget(null)}
        title="Confirm Database Restore"
        subtitle="A safety pre-restore backup will be created automatically before restoring."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/30 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            You are about to restore snapshot <strong className="font-mono break-all">{restoreTarget}</strong> into the active <strong>{wsLabel}</strong> workspace.
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setRestoreTarget(null)} disabled={restoring}>Cancel</Button>
            <Button size="sm" variant="danger" onClick={confirmRestore} disabled={restoring}>
              <RotateCcw className="h-3.5 w-3.5" /> {restoring ? 'Restoring...' : 'Yes, Restore Snapshot'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
