import { useEffect, useState } from 'react';
import ProtectedRoute from '../../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../../components/AppShell/AppShell';
import api from '../../services/api';
import { History, RefreshCw, Loader2 } from 'lucide-react';

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [entityType, setEntityType] = useState('All');
  const [loading, setLoading] = useState(true);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (entityType !== 'All') params.append('entityType', entityType);
      const res = await api.get(`/admin/audit-logs?${params.toString()}`);
      setLogs(res.data.data?.items || []);
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, [entityType]);

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
            <div>
              <h1 className="text-2xl font-bold font-display text-white flex items-center gap-2.5">
                <History className="h-6 w-6 text-brand-400" />
                <span>Publishing & Governance History</span>
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                Audit trail of document uploads, content edits, review approvals, publishing, archival, and role changes
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <select
                value={entityType}
                onChange={(e) => setEntityType(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Entities</option>
                <option value="Document">Documents</option>
                <option value="PortalEntry">Portal Entries</option>
                <option value="User">Users & Roles</option>
              </select>
              <button
                type="button"
                onClick={fetchLogs}
                className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="glass-panel overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-5 py-3.5">Timestamp</th>
                    <th className="px-5 py-3.5">Action</th>
                    <th className="px-5 py-3.5">Entity</th>
                    <th className="px-5 py-3.5">Transition</th>
                    <th className="px-5 py-3.5">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {loading ? (
                    <tr>
                      <td colSpan="5" className="px-5 py-8 text-center">
                        <Loader2 className="h-5 w-5 animate-spin mx-auto text-brand-400" />
                      </td>
                    </tr>
                  ) : logs.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="px-5 py-8 text-center text-slate-500">
                        No governance actions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => (
                      <tr key={log._id} className="hover:bg-slate-900/50">
                        <td className="px-5 py-3.5 text-[11px] text-slate-400 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="rounded bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-300">
                            {log.action}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="text-[10px] text-slate-500 uppercase mr-1.5">{log.entityType}</span>
                          <span className="font-semibold text-slate-200">{log.entityTitle}</span>
                        </td>
                        <td className="px-5 py-3.5 text-[11px] text-slate-400">
                          {log.fromStatus || '—'} → {log.toStatus || '—'}
                        </td>
                        <td className="px-5 py-3.5 text-[11px] text-slate-300">
                          {log.actor?.name || log.actorName || 'System'}{' '}
                          <span className="text-slate-500">({log.actor?.role || log.actorRole})</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
