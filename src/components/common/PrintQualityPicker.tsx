'use client';

import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { Button, Input, Label } from '@/components/ui/primitives';

export const DEFAULT_PRINT_QUALITIES = [
  'Star',
  'Semi',
  'Medium',
  'Low',
];

const LS_KEY = 'ph_print_qualities_v2';
const EVENT_NAME = 'ph:print-qualities-updated';

function readLocalQualities(): string[] {
  if (typeof window === 'undefined') return DEFAULT_PRINT_QUALITIES;
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_PRINT_QUALITIES;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length > 0) {
      return arr.map((x) => String(x || '').trim()).filter(Boolean);
    }
  } catch {
    // ignore
  }
  return DEFAULT_PRINT_QUALITIES;
}

function saveLocalQualities(list: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: list }));
  } catch {
    // ignore
  }
}

export function PrintQualityPicker({
  value,
  onChange,
  label = 'Print Quality',
  compact = false,
}: {
  value: string;
  onChange: (quality: string) => void;
  label?: string;
  compact?: boolean;
}) {
  const { toast } = useApp();
  const [qualities, setQualities] = useState<string[]>(DEFAULT_PRINT_QUALITIES);
  const [editing, setEditing] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [draftList, setDraftList] = useState<string[]>(DEFAULT_PRINT_QUALITIES);
  const [newQuality, setNewQuality] = useState('');
  const [saving, setSaving] = useState(false);

  const isPresetSelected = qualities.includes(value);
  const showCustomInput = customOpen || (Boolean(value.trim()) && !isPresetSelected);

  useEffect(() => {
    const local = readLocalQualities();
    setQualities(local);
    setDraftList(local);

    let active = true;
    fetch('/api/admin', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active) return;
        const remote = d?.settings?.print_qualities;
        if (Array.isArray(remote) && remote.length > 0) {
          const clean = remote.map((x: unknown) => String(x || '').trim()).filter(Boolean);
          if (clean.length > 0) {
            setQualities(clean);
            setDraftList(clean);
            try {
              window.localStorage.setItem(LS_KEY, JSON.stringify(clean));
            } catch {
              // ignore
            }
          }
        }
      })
      .catch(() => undefined);

    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail) && detail.length > 0) {
        setQualities(detail);
        setDraftList(detail);
      }
    };
    window.addEventListener(EVENT_NAME, onSync);
    return () => {
      active = false;
      window.removeEventListener(EVENT_NAME, onSync);
    };
  }, []);

  const persistQualities = async (nextRaw: string[]) => {
    const cleaned = Array.from(new Set(nextRaw.map((s) => s.trim()).filter(Boolean)));
    if (cleaned.length === 0) {
      toast({ title: 'Kam se kam 1 quality rehni chahiye.', tone: 'warning' });
      return;
    }
    setSaving(true);
    setQualities(cleaned);
    setDraftList(cleaned);
    saveLocalQualities(cleaned);
    if (!cleaned.includes(value)) onChange(cleaned[0]);

    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_settings',
          settingKey: 'print_qualities',
          settingValue: cleaned,
        }),
      });
      if (res.ok) {
        toast({ title: 'Print qualities saved to database!', tone: 'success' });
      } else {
        toast({
          title: 'Saved locally on this device',
          description: 'Global DB sync requires Owner/Admin permission.',
          tone: 'info',
        });
      }
    } catch {
      toast({ title: 'Saved locally on this device.', tone: 'info' });
    } finally {
      setSaving(false);
      setEditing(false);
      setNewQuality('');
    }
  };

  const handleAddDraft = () => {
    const clean = newQuality.trim();
    if (!clean) return;
    if (draftList.some((q) => q.toLowerCase() === clean.toLowerCase())) {
      toast({ title: `"${clean}" already exists.`, tone: 'warning' });
      return;
    }
    setDraftList((prev) => [...prev, clean]);
    setNewQuality('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label className="mb-0">{label}</Label>
        <button
          type="button"
          onClick={() => {
            setDraftList(qualities);
            setNewQuality('');
            setEditing((e) => !e);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-electric-blue dark:text-cyan hover:underline"
        >
          {editing ? (
            <>
              <X className="h-3 w-3" /> Close Editor
            </>
          ) : (
            <>
              <Pencil className="h-3 w-3" /> Edit / Add Quality
            </>
          )}
        </button>
      </div>

      {/* Quick Selectable Chips + Customize */}
      <div className={`flex flex-wrap gap-1.5 ${compact ? '' : 'pt-0.5'}`}>
        {qualities.map((q) => {
          const active = !customOpen && value === q;
          return (
            <button
              key={q}
              type="button"
              onClick={() => {
                setCustomOpen(false);
                onChange(q);
              }}
              className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold border transition-all ${
                active
                  ? 'bg-electric-blue text-white border-electric-blue shadow-sm'
                  : 'bg-surface-card border-surface-border text-ink-muted hover:text-ink hover:border-electric-blue/50'
              }`}
            >
              {q}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            setCustomOpen(true);
            setCustomText(!isPresetSelected ? value : '');
          }}
          className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold border transition-all ${
            showCustomInput
              ? 'bg-purple text-white border-purple shadow-sm'
              : 'bg-surface-card border-dashed border-surface-border text-ink-muted hover:text-ink hover:border-purple/50'
          }`}
        >
          Customize
        </button>
      </div>

      {/* Inline Custom Quality Text Box */}
      {showCustomInput && (
        <div className="pt-0.5">
          <Input
            value={!isPresetSelected ? value : customText}
            onChange={(e) => {
              const v = e.target.value;
              setCustomText(v);
              onChange(v);
            }}
            placeholder="Custom quality likhein (e.g. Black Back, High Gloss, UV)..."
            className="h-9 text-xs"
            autoFocus={customOpen}
          />
        </div>
      )}

      {/* Inline Editable Manager (Add / Rename / Delete / Save) */}
      {editing && (
        <div className="rounded-xl bg-surface-card border border-electric-blue/35 p-3 space-y-2.5 shadow-sm">
          <div className="text-[11px] font-semibold text-ink-subtle">
            Apni print qualities rename, add ya delete karein (e.g. Star, Medium, Semi, Normal):
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {draftList.map((item, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <Input
                  value={item}
                  onChange={(e) =>
                    setDraftList((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
                  }
                  className="h-8 text-xs flex-1"
                  aria-label={`Quality option ${idx + 1}`}
                />
                <button
                  type="button"
                  onClick={() => setDraftList((prev) => prev.filter((_, i) => i !== idx))}
                  disabled={draftList.length <= 1}
                  className="h-8 w-8 rounded-lg border border-surface-border flex items-center justify-center text-danger hover:bg-red-500/10 disabled:opacity-40 shrink-0"
                  title="Delete quality"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pt-1 border-t border-surface-border">
            <Input
              value={newQuality}
              onChange={(e) => setNewQuality(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddDraft();
                }
              }}
              placeholder="Nayi quality add karein (e.g. Black Back Flex)"
              className="h-8 text-xs flex-1"
            />
            <Button type="button" size="sm" variant="outline" onClick={handleAddDraft} className="h-8">
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDraftList(DEFAULT_PRINT_QUALITIES)}
              className="text-[10.5px] font-semibold text-ink-subtle hover:text-ink underline"
            >
              Reset Defaults
            </button>
            <div className="flex gap-1.5">
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="emerald"
                className="h-8"
                disabled={saving}
                onClick={() => {
                  const finalDraft = newQuality.trim() ? [...draftList, newQuality.trim()] : draftList;
                  persistQualities(finalDraft);
                }}
              >
                <Check className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Qualities'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
