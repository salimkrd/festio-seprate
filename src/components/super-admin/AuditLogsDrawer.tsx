'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { AlertCircle, History, Loader2, RefreshCw, X } from 'lucide-react';
import type { AuditLogEntry } from '@/types/fest';

interface AuditLogsDrawerProps {
  open: boolean;
  currentUser: User | null;
  onClose: () => void;
}

export function AuditLogsDrawer({ open, currentUser, onClose }: AuditLogsDrawerProps) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(Boolean(open && currentUser));
  const [error, setError] = useState('');

  const loadLogs = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    setError('');
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch('/api/super-admin/audit-logs?limit=60', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load audit logs.');
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch audit logs.');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!open || !currentUser) return;
    let active = true;
    getSupabaseAccessToken()
      .then((token) =>
        fetch('/api/super-admin/audit-logs?limit=60', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        })
      )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not load audit logs.');
        if (active) setLogs(Array.isArray(data.logs) ? data.logs : []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to fetch audit logs.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, currentUser]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Platform Audit Logs"
    >
      <div className="relative flex h-full w-full max-w-xl flex-col border-l border-[#C7D2FE] bg-[#F8FAFF] text-[#0F172A] shadow-2xl">
        <div
          className="h-1.5 w-full bg-gradient-to-r from-[#4F46E5] via-[#14B8A6] to-[#F59E0B]"
          aria-hidden="true"
        />

        <header className="border-b border-[#DCE4F7] bg-white/90 px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
              <History className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Platform Audit Logs</h2>
              <p className="text-xs text-[#475569]">Recent Super Admin &amp; registry actions</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadLogs}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-white px-3 text-xs font-semibold text-[#1E1B4B] hover:bg-[#E0E7FF] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close audit logs"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#C7D2FE] bg-white text-[#475569] hover:bg-[#E0E7FF] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs text-[#9F1239]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#F43F5E]" />
              <span>{error}</span>
            </div>
          )}

          {loading && logs.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#475569]">
              <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" />
              <span>Loading audit logs...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#C7D2FE] bg-white p-8 text-center text-xs text-[#475569]">
              No audit events recorded yet.
            </div>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.id}
                className="rounded-2xl border border-[#DCE4F7] bg-white p-4 space-y-1.5 text-xs shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-[#EEF2FF] border border-[#C7D2FE] px-2.5 py-0.5 text-[11px] font-bold text-[#3730A3]">
                    {entry.action}
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : '—'}
                  </span>
                </div>
                <p className="text-[#334155]">
                  Actor: <strong className="text-[#0F172A]">{entry.actorEmail || entry.actorId || 'System'}</strong>
                  {entry.targetDocId ? (
                    <>
                      {' '}· Target: <code className="font-mono text-[#4338CA]">{entry.targetDocId}</code>
                    </>
                  ) : null}
                </p>
                {entry.details && Object.keys(entry.details).length > 0 && (
                  <p className="rounded-lg bg-[#F8FAFF] px-2.5 py-1.5 font-mono text-[11px] text-[#475569] break-all">
                    {JSON.stringify(entry.details)}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
