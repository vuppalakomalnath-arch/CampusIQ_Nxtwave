import { useEffect, useState } from 'react';
import Link from 'next/link';
import ProtectedRoute from '../../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../../components/AppShell/AppShell';
import api from '../../services/api';
import { CheckSquare, FileText, FolderKanban, CheckCircle2, RotateCcw, Eye, Loader2, AlertCircle } from 'lucide-react';

export default function AdminReviewQueuePage() {
  const [queue, setQueue] = useState({ documents: [], portalEntries: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const fetchQueue = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/review-queue');
      setQueue(res.data.data || { documents: [], portalEntries: [] });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load review queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, []);

  const handleDocDecision = async (id, action) => {
    setError('');
    try {
      await api.post(`/documents/${id}/${action}`);
      setMessage(`Document ${action === 'publish' ? 'approved & published' : 'returned to READY state'}.`);
      await fetchQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update document status.');
    }
  };

  const handlePortalDecision = async (id, action) => {
    setError('');
    try {
      await api.post(`/admin/portal-entries/${id}/${action}`);
      setMessage(`Portal entry ${action === 'publish' ? 'approved & published' : 'returned to DRAFT'}.`);
      await fetchQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update portal entry.');
    }
  };

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          <div className="border-b border-slate-800 pb-6">
            <h1 className="text-2xl font-bold font-display text-white flex items-center gap-2.5">
              <CheckSquare className="h-6 w-6 text-purple-400" />
              <span>Publishing Approval & Review Queue</span>
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Review submitted documents and structured portal content before making them visible to students
            </p>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {message && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-300">
              {message}
            </div>
          )}

          {loading ? (
            <div className="glass-panel rounded-2xl p-12 flex justify-center">
              <Loader2 className="h-7 w-7 animate-spin text-brand-400" />
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Pending Documents */}
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-brand-400" />
                  <span>Documents Awaiting Review ({queue.documents.length})</span>
                </h2>

                {queue.documents.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                    No documents currently awaiting review.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {queue.documents.map((doc) => (
                      <div key={doc._id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-slate-100">{doc.title}</h3>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {doc.department} • {doc.chunkCount || 0} chunks • v{doc.currentVersion || 1}
                            </p>
                          </div>
                          <Link
                            href={`/admin/documents/${doc._id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-semibold text-brand-300 hover:bg-slate-700"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Inspect</span>
                          </Link>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDocDecision(doc._id, 'publish')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve & Publish</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDocDecision(doc._id, 'unpublish')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Return to Ready</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Pending Portal Entries */}
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <FolderKanban className="h-4 w-4 text-purple-400" />
                  <span>Portal Entries & Revisions ({queue.portalEntries.length})</span>
                </h2>

                {queue.portalEntries.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                    No portal entries awaiting review.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {queue.portalEntries.map((entry) => {
                      const rev = entry.pendingRevision;
                      const displayTitle = rev ? rev.title || entry.title : entry.title;
                      const displaySummary = rev ? rev.summary || rev.content : entry.summary || entry.content;
                      return (
                        <div key={entry._id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-300">
                                {entry.section}
                              </span>
                              {rev && (
                                <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                  Pending Revision
                                </span>
                              )}
                            </div>
                            <h3 className="font-bold text-slate-100 mt-1.5">{displayTitle}</h3>
                            {displaySummary && <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{displaySummary}</p>}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handlePortalDecision(entry._id, 'publish')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{rev ? 'Approve Revision' : 'Approve & Publish'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePortalDecision(entry._id, 'unpublish')}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-800"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Move to Draft</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
