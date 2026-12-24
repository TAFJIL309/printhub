'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Mail, PauseCircle, Pencil, PlayCircle, Plus, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { formatDateTimeIST } from '@/lib/format';
import { Badge, Button, Card, Input, Label, Modal, PageHeader, Select } from '@/components/ui/primitives';

interface RoleRow {
  id: string;
  slug: string;
  name: string;
  permissions: string[];
}

interface PermRow {
  key: string;
  label: string;
  category: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  is_owner: number | boolean;
  is_active: number | boolean;
  last_login_at: string | null;
  role_names: string | null;
}

export default function PermissionsPage() {
  const router = useRouter();
  const { user, toast, refreshSession } = useApp();
  const [data, setData] = useState<{
    roles?: RoleRow[];
    permissions?: PermRow[];
    users?: UserRow[];
    masterPasswordSet?: boolean;
  }>({});
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<UserRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRoleSlug, setEditRoleSlug] = useState('owner');
  const [editPassword, setEditPassword] = useState('');
  const [removeTarget, setRemoveTarget] = useState<UserRow | null>(null);
  const [saving, setSaving] = useState(false);

  // Master password modal/state
  const [mpOpen, setMpOpen] = useState(false);
  const [mpValue, setMpValue] = useState('');
  const [mpConfirm, setMpConfirm] = useState('');
  const [mpRemoveOpen, setMpRemoveOpen] = useState(false);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRoleSlug, setNewRoleSlug] = useState('owner');

  const load = () =>
    fetch('/api/admin?section=permissions', { cache: 'no-store' })
      .then((r) => r.json())
      .then(setData);

  useEffect(() => {
    load();
  }, []);

  const roles = data.roles || [];
  const permissions = data.permissions || [];
  const users = data.users || [];
  const activeOwnerCount = users.filter((u) => Boolean(u.is_owner) && Boolean(u.is_active)).length;

  const toggle = async (roleId: string, permKey: string, enabled: boolean) => {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_permission', roleId, permKey, enabled }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({ title: 'Permission updated!', tone: 'success' });
    load();
  };

  const handleSaveMasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mpValue.length < 6) return toast({ title: 'Master Password kam se kam 6 characters ka hona chahiye.', tone: 'warning' });
    if (mpValue !== mpConfirm) return toast({ title: 'Dono passwords match nahi kar rahe.', tone: 'error' });
    setSaving(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_master_password', password: mpValue }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
      toast({
        title: 'Master Password Saved!',
        description: 'Ab backup password login me kisi bhi authorized email ke saath ye Master Password kaam karega.',
        tone: 'success',
      });
      setMpValue('');
      setMpConfirm('');
      setMpOpen(false);
      load();
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMasterPassword = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove_master_password' }),
      });
      const d = await res.json();
      if (!res.ok) return toast({ title: d.error || 'Failed', tone: 'error' });
      toast({ title: 'Master Password Disabled', tone: 'success' });
      setMpRemoveOpen(false);
      load();
    } finally {
      setSaving(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_authorized_user',
          name: newName.trim(),
          email: newEmail.trim().toLowerCase(),
          roleSlug: newRoleSlug,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not add email', tone: 'error' });
        return;
      }
      toast({
        title: 'Authorized Email Added!',
        description: `${d.email} ab Google Sign-In se login kar sakta hai.`,
        tone: 'success',
      });
      setNewName('');
      setNewEmail('');
      setNewRoleSlug('owner');
      setAddOpen(false);
      load();
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (u: UserRow) => {
    setEditTarget(u);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditPassword('');
    const firstRoleName = String(u.role_names || '').split(',')[0]?.trim().toLowerCase();
    const matched = roles.find((r) => r.name.toLowerCase() === firstRoleName || r.slug === firstRoleName);
    setEditRoleSlug(matched?.slug || (Boolean(u.is_owner) ? 'owner' : roles[0]?.slug || 'owner'));
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_authorized_user',
          targetUserId: editTarget.id,
          name: editName.trim(),
          email: editEmail.trim().toLowerCase(),
          roleSlug: editRoleSlug,
          newPassword: editPassword ? editPassword : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not update user', tone: 'error' });
        return;
      }
      toast({
        title: 'Account Updated!',
        description: `${editName.trim()} (${editEmail.trim()})${editPassword ? ' · Password changed' : ''}`,
        tone: 'success',
      });
      const wasSelf = editTarget.id === user?.id;
      setEditTarget(null);
      setEditPassword('');
      load();
      if (wasSelf) refreshSession();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (target: UserRow) => {
    const nextActive = !Boolean(target.is_active);
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_user_active', targetUserId: target.id, active: nextActive }),
    });
    const d = await res.json();
    if (!res.ok) return toast({ title: d.error, tone: 'error' });
    toast({
      title: nextActive ? `${target.email} activated!` : `${target.email} paused!`,
      tone: 'success',
    });
    load();
  };

  const handleRemoveUser = async () => {
    if (!removeTarget) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove_authorized_user', targetUserId: removeTarget.id }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ title: d.error || 'Could not remove email', tone: 'error' });
        return;
      }
      toast({
        title: 'Access Removed',
        description: `${removeTarget.email} ab login nahi kar sakega.`,
        tone: 'success',
      });
      setRemoveTarget(null);
      if (d.removedSelf) {
        await fetch('/api/auth/logout', { method: 'POST' });
        router.replace('/login');
        return;
      }
      load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Authorized Google Accounts & Permissions"
        subtitle="Yahan se Gmail accounts, passwords, aur Master Password manage karein"
        badge={
          <Badge tone="green">
            <ShieldCheck className="h-3 w-3" /> Server-Enforced
          </Badge>
        }
        actions={
          user?.isOwner ? (
            <Button onClick={() => setAddOpen(true)}>
              <UserPlus className="h-4 w-4" /> Add Authorized Email
            </Button>
          ) : undefined
        }
      />

      {/* Master Backup Password Card */}
      {user?.isOwner && (
        <Card className="p-5 bg-gradient-to-br from-blue-500/5 via-purple/5 to-cyan/5 border-electric-blue/25 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-electric-blue/15 text-electric-blue flex items-center justify-center shrink-0">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display font-bold text-sm text-ink">Master Backup Password</h3>
                <Badge tone={data.masterPasswordSet ? 'green' : 'yellow'}>
                  {data.masterPasswordSet ? 'Active' : 'Not Set'}
                </Badge>
              </div>
              <p className="text-xs text-ink-subtle mt-0.5">
                Login page ke backup password login me kisi bhi authorized email (jaise <span className="font-mono">printhub725@gmail.com</span>) ke saath kaam karta hai. Encrypted (scrypt) saved hota hai.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => { setMpValue(''); setMpConfirm(''); setMpOpen(true); }}>
              <KeyRound className="h-3.5 w-3.5" /> {data.masterPasswordSet ? 'Change Master Password' : 'Set Master Password'}
            </Button>
            {data.masterPasswordSet && (
              <Button size="sm" variant="outline" className="text-danger" onClick={() => setMpRemoveOpen(true)}>
                <Trash2 className="h-3.5 w-3.5" /> Disable
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Authorized Google Login Users */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-base text-ink">
              Authorized Login Emails ({users.length})
            </h3>
            <p className="text-xs text-ink-subtle mt-0.5">
              Sirf neeche list kiye hue active Google emails hi login kar sakte hain.
            </p>
          </div>
          {user?.isOwner && (
            <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Email
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {users.map((u) => {
            const isSelf = u.id === user?.id;
            const isActive = Boolean(u.is_active);
            const isOwner = Boolean(u.is_owner);
            const canRemove = !(isOwner && activeOwnerCount <= 1);
            return (
              <div
                key={u.id}
                className={`p-4 rounded-2xl border space-y-3 transition-colors ${
                  isActive
                    ? 'bg-surface-low border-surface-border'
                    : 'bg-red-500/5 border-red-500/25 opacity-80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-sm text-ink truncate">{u.name}</span>
                      {isOwner && <Badge tone="green">Owner</Badge>}
                      {isSelf && <Badge tone="blue">You</Badge>}
                      {!isActive && <Badge tone="red">Paused</Badge>}
                    </div>
                    <div className="text-xs text-ink-subtle font-mono truncate mt-0.5 flex items-center gap-1">
                      <Mail className="h-3 w-3 shrink-0" /> {u.email}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-ink-subtle">
                  <Badge tone="blue">{u.role_names || (isOwner ? 'Owner' : 'Staff')}</Badge>
                  <span>
                    {u.last_login_at ? `Last: ${formatDateTimeIST(u.last_login_at)}` : 'Not signed in yet'}
                  </span>
                </div>

                {user?.isOwner && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-surface-border">
                    <Button variant="outline" size="sm" onClick={() => openEditModal(u)}>
                      <Pencil className="h-3.5 w-3.5 text-electric-blue" /> Edit
                    </Button>
                    {!isSelf && (
                      <Button variant="outline" size="sm" className="flex-1" onClick={() => handleToggleActive(u)}>
                        {isActive ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-600" /> Pause
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-green" /> Activate
                          </>
                        )}
                      </Button>
                    )}
                    {canRemove && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRemoveTarget(u)}
                        className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                        aria-label={`Remove ${u.email}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Role & Permission Matrix */}
      <Card className="p-5 overflow-x-auto">
        <h3 className="font-display font-bold text-base text-ink mb-3">Role Permissions Matrix</h3>
        <table className="w-full text-xs">
          <thead className="border-b border-surface-border">
            <tr>
              <th className="py-2.5 px-3 text-left sticky left-0 bg-surface-card">Permission</th>
              {roles.map((r) => (
                <th key={r.id} className="py-2.5 px-2 text-center">
                  {r.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {permissions.map((p) => (
              <tr key={p.key} className="hover:bg-surface-low/50">
                <td className="py-2.5 px-3 sticky left-0 bg-surface-card">
                  <div className="font-semibold text-ink">{p.label}</div>
                  <div className="text-[10px] font-mono text-ink-subtle">{p.key}</div>
                </td>
                {roles.map((r) => {
                  const checked = r.permissions.includes(p.key);
                  return (
                    <td key={r.id} className="py-2.5 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!user?.isOwner || r.slug === 'owner'}
                        onChange={(e) => toggle(r.id, p.key, e.target.checked)}
                        className="accent-electric-blue h-4 w-4 cursor-pointer disabled:opacity-50"
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* Master Password Modal */}
      <Modal
        open={mpOpen}
        onClose={() => setMpOpen(false)}
        title={data.masterPasswordSet ? 'Change Master Password' : 'Set Master Password'}
      >
        <form onSubmit={handleSaveMasterPassword} className="space-y-4">
          <p className="text-xs text-ink-subtle">
            Ye password backup login form par kisi bhi authorized email ke saath login karne ke liye use hoga (Google Sign-In hamesha primary rahega).
          </p>
          <div>
            <Label htmlFor="mp-new">New Master Password</Label>
            <Input id="mp-new" type="password" required minLength={6} placeholder="Min 6 characters" value={mpValue} onChange={(e) => setMpValue(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="mp-confirm">Confirm Master Password</Label>
            <Input id="mp-confirm" type="password" required minLength={6} placeholder="Re-enter password" value={mpConfirm} onChange={(e) => setMpConfirm(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMpOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Master Password'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={mpRemoveOpen} onClose={() => setMpRemoveOpen(false)} title="Disable Master Password?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">Disable karne par Master Password login band ho jayega (Google Sign-In & individual passwords kaam karte rahenge).</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMpRemoveOpen(false)}>Cancel</Button>
            <Button variant="danger" disabled={saving} onClick={handleRemoveMasterPassword}>Disable</Button>
          </div>
        </div>
      </Modal>

      {/* Add Authorized Email Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Authorized Google Email">
        <form onSubmit={handleAddUser} className="space-y-4">
          <div>
            <Label htmlFor="auth-name">Name</Label>
            <Input id="auth-name" required placeholder="e.g. Muzzafar Hussain" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="auth-email">Google Email Address</Label>
            <Input id="auth-email" type="email" required placeholder="example@gmail.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="auth-role">Role / Access Level</Label>
            <Select id="auth-role" value={newRoleSlug} onChange={(e) => setNewRoleSlug(e.target.value)}>
              {roles.length > 0 ? (
                roles.map((r) => <option key={r.id} value={r.slug}>{r.name}</option>)
              ) : (
                <>
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="manager">Manager</option>
                  <option value="cashier">Cashier</option>
                </>
              )}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Adding...' : 'Add & Allow Login'}</Button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal (Name, Email, Role, Optional Password) */}
      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title="Edit Account, Email & Password">
        <form onSubmit={handleEditUser} className="space-y-3.5">
          <div>
            <Label htmlFor="edit-auth-name">Display Name</Label>
            <Input id="edit-auth-name" required value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Enter name" />
          </div>
          <div>
            <Label htmlFor="edit-auth-email">Email Address</Label>
            <Input id="edit-auth-email" type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="edit-auth-role">Role / Access Level</Label>
            <Select id="edit-auth-role" value={editRoleSlug} onChange={(e) => setEditRoleSlug(e.target.value)}>
              {roles.map((r) => <option key={r.id} value={r.slug}>{r.name}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="edit-auth-pw">New Password (optional — leave blank to keep current)</Label>
            <Input id="edit-auth-pw" type="password" minLength={6} placeholder="Min 6 characters" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Remove Modal */}
      <Modal open={Boolean(removeTarget)} onClose={() => setRemoveTarget(null)} title="Remove Authorized Email?">
        <div className="space-y-4">
          <p className="text-sm text-ink-subtle">
            Kya aap <strong className="text-ink font-mono">{removeTarget?.email}</strong> ko remove karna chahte hain? Iska login turant logout aur block ho jayega (purane bills safe rahenge).
            {removeTarget?.id === user?.id && (
              <span className="block mt-2 text-amber-700 dark:text-amber-300 font-semibold">
                Warning: Ye aapka abhi wala logged-in account hai — remove karne par aap logout ho jayenge aur dusre Owner email se login karna hoga.
              </span>
            )}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button type="button" variant="danger" disabled={saving} onClick={handleRemoveUser}>
              {saving ? 'Removing...' : 'Yes, Remove Access'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
