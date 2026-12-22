'use client';

import React, { useEffect, useState } from 'react';
import { Cog, Plus, Wrench } from 'lucide-react';
import { formatDateIST, formatINR } from '@/lib/format';
import { useApp } from '@/components/providers/AppProvider';
import { Badge, Button, Card, Input, Label, Modal, NumericInput, PageHeader, Select } from '@/components/ui/primitives';

export default function MachinesPage() {
  const { toast } = useApp();
  const [machines, setMachines] = useState<Array<Record<string, unknown>>>([]);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [maintTarget, setMaintTarget] = useState<Record<string, unknown> | null>(null);
  const [mForm, setMForm] = useState({ name: '', category: 'flex_printer', purchaseCostRupees: 0, warrantyUntil: '' });
  const [logForm, setLogForm] = useState({ description: '', costRupees: 0, technician: '', nextDueDate: '' });

  const load = () => fetch('/api/machines').then((r) => r.json()).then((d) => { setMachines(d.machines || []); setLogs(d.maintenanceLogs || []); });
  useEffect(() => { load(); }, []);

  const handleAddMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/machines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mForm) });
    if (res.ok) { toast({ title: 'Machine registered!', tone: 'success' }); setAddOpen(false); load(); }
  };

  const handleLogMaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintTarget) return;
    const res = await fetch('/api/machines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'maintenance', machineId: maintTarget.id, ...logForm }) });
    if (res.ok) { toast({ title: 'Maintenance log added!', tone: 'success' }); setMaintTarget(null); load(); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Printing Machines & Maintenance" subtitle="Track flex printers, digital presses, photocopiers, cutters, laminators, warranty & repairs" actions={<Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add Machine</Button>} />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {machines.map((m) => (
          <Card key={String(m.id)} className="p-5 space-y-3">
            <div className="flex justify-between items-start">
              <div className="flex items-center gap-2.5"><div className="h-10 w-10 rounded-xl bg-purple-500/15 dark:bg-purple-500/20 text-purple dark:text-purple-300 flex items-center justify-center"><Cog className="h-5 w-5" /></div><div><div className="font-bold text-sm text-ink">{String(m.name)}</div><div className="text-[11px] font-mono text-ink-subtle">{String(m.machine_code)}</div></div></div>
              <Badge tone={m.status === 'active' ? 'green' : 'yellow'}>{String(m.status)}</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-surface-border">
              <div><span className="text-ink-subtle block">Daily Output</span><strong className="font-mono">{String(m.daily_production_sqft)} sq.ft</strong></div>
              <div><span className="text-ink-subtle block">Power / Day</span><strong className="font-mono">{String(m.electricity_kwh)} kWh</strong></div>
              <div><span className="text-ink-subtle block">Operator</span><strong>{String(m.operator_name || '—')}</strong></div>
              <div><span className="text-ink-subtle block">Repairs Total</span><strong className="font-mono text-danger">{formatINR(Number(m.total_repair_paise))}</strong></div>
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-surface-border text-[11px]">
              <span className="text-ink-subtle">Next Service: <strong>{formatDateIST(String(m.next_maintenance_date))}</strong></span>
              <Button size="sm" variant="outline" onClick={() => setMaintTarget(m)}><Wrench className="h-3 w-3" /> Log Service</Button>
            </div>
          </Card>
        ))}
      </div>
      {logs.length > 0 && (
        <Card className="p-5">
          <h3 className="font-display font-bold text-base mb-3">Service History</h3>
          {logs.map((l) => (
            <div key={String(l.id)} className="flex justify-between text-xs py-2 border-b border-surface-border last:border-0">
              <span><strong>{String(l.machine_name)}</strong> — {String(l.description)} ({formatDateIST(String(l.service_date))})</span>
              <strong className="font-mono text-danger">{formatINR(Number(l.cost_paise))}</strong>
            </div>
          ))}
        </Card>
      )}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Printing Machine">
        <form onSubmit={handleAddMachine} className="space-y-3">
          <div><Label>Machine Name *</Label><Input required value={mForm.name} onChange={(e) => setMForm({ ...mForm, name: e.target.value })} /></div>
          <div><Label>Category</Label><Select value={mForm.category} onChange={(e) => setMForm({ ...mForm, category: e.target.value })}><option value="flex_printer">Flex Printer</option><option value="digital_printer">Digital Printer</option><option value="photocopier">Photocopier</option><option value="cutter">Vinyl Cutter</option><option value="laminator">Laminator</option></Select></div>
          <div className="grid grid-cols-2 gap-3"><div><Label>Purchase Cost ₹</Label><NumericInput min={0} value={mForm.purchaseCostRupees} onValueChange={(v) => setMForm({ ...mForm, purchaseCostRupees: v })} /></div><div><Label>Warranty Until</Label><Input type="date" value={mForm.warrantyUntil} onChange={(e) => setMForm({ ...mForm, warrantyUntil: e.target.value })} /></div></div>
          <Button type="submit" className="w-full">Register Machine</Button>
        </form>
      </Modal>
      <Modal open={Boolean(maintTarget)} onClose={() => setMaintTarget(null)} title={`Log Service: ${maintTarget?.name || ''}`}>
        <form onSubmit={handleLogMaint} className="space-y-3">
          <div><Label>Work Description *</Label><Input required value={logForm.description} onChange={(e) => setLogForm({ ...logForm, description: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3"><div><Label>Cost ₹</Label><NumericInput min={0} value={logForm.costRupees} onValueChange={(v) => setLogForm({ ...logForm, costRupees: v })} /></div><div><Label>Technician</Label><Input value={logForm.technician} onChange={(e) => setLogForm({ ...logForm, technician: e.target.value })} /></div></div>
          <div><Label>Next Maintenance Due</Label><Input type="date" value={logForm.nextDueDate} onChange={(e) => setLogForm({ ...logForm, nextDueDate: e.target.value })} /></div>
          <Button type="submit" className="w-full">Save Maintenance Log</Button>
        </form>
      </Modal>
    </div>
  );
}
