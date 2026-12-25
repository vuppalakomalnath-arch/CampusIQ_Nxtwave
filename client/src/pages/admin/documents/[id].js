import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import ProtectedRoute from '../../../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../../../components/AppShell/AppShell';
import api from '../../../services/api';
import { useAuthStore } from '../../../store/authStore';
import {
  FileText,
  ArrowLeft,
  RefreshCw,
  History,
  Sparkles,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  Upload,
  Layers,
  RotateCcw,
  Eye,
  Trash2,
} from 'lucide-react';

export default function DocumentDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'admin';

  const [doc, setDoc] = useState(null);
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reprocessing, setReprocessing] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractResult, setExtractResult] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [actionError, setActionError] = useState('');

  const fetchDetails = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [docRes, verRes] = await Promise.all([
        api.get(`/documents/${id}`),
        api.get(`/documents/${id}/versions`),
      ]);
      setDoc(docRes.data.data);
      setVersions(verRes.data.data || []);
    } catch (err) {
      console.error('Failed to load document details:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [id]);

  const handleReprocess = async () => {
    setReprocessing(true);
    try {
      await api.post(`/documents/${id}/reprocess`);
      await fetchDetails();
    } catch (err) {
      console.error('Reprocess failed:', err);
    } finally {
      setReprocessing(false);
    }
  };

  const handleRestore = async (versionNum) => {
    if (!confirm(`Restore document to version ${versionNum}?`)) return;
    try {
      await api.post(`/documents/${id}/restore/${versionNum}`);
      fetchDetails();
    } catch (err) {
      console.error('Version restore failed:', err);
    }
  };

  const handleLifecycleAction = async (action) => {
    setActionError('');
    try {
      await api.post(`/documents/${id}/${action}`);
      await fetchDetails();
    } catch (err) {
      setActionError(err.response?.data?.message || `Action ${action} failed`);
    }
  };

  const handleArchive = async () => {
    if (!confirm('Are you sure you want to archive this document?')) return;
    setActionError('');
    try {
      await api.delete(`/documents/${id}`);
      await fetchDetails();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to archive document');
    }
  };

  const handleExtractDrafts = async () => {
    setExtracting(true);
    setActionError('');
    setExtractResult(null);
    try {
      const res = await api.post(`/admin/documents/${id}/extract`);
      setExtractResult(res.data.data);
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to extract draft portal entries');
    } finally {
      setExtracting(false);
    }
  };

  const handleLoadPreview = async () => {
    if (!id || !doc) return;
    setLoadingPreview(true);
    setPreviewError('');
    if (previewUrl) window.URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewText('');
    try {
      const res = await api.get(`/documents/${id}/file`, { responseType: 'blob' });
      const mime = doc.mimeType || res.data?.type || 'application/octet-stream';
      if (mime.startsWith('text/') || doc.originalFilename?.endsWith('.txt') || doc.originalFilename?.endsWith('.md')) {
        setPreviewText(await res.data.text());
      } else {
        setPreviewUrl(window.URL.createObjectURL(new Blob([res.data], { type: mime })));
      }
    } catch (err) {
      let msg = err.response?.data?.message;
      if (!msg && err.response?.data instanceof Blob) {
        try {
          msg = JSON.parse(await err.response.data.text())?.message;
        } catch {
          // ignore
        }
      }
      setPreviewError(msg || 'Protected document binary could not be loaded (may require re-upload to Supabase).');
    } finally {
      setLoadingPreview(false);
    }
  };

  if (loading || !doc) {
    return (
      <ProtectedRoute allowedRoles={['admin', 'faculty']}>
        <AppShell>
          <div className="p-8 text-center text-slate-400">Loading document details...</div>
        </AppShell>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute allowedRoles={['admin', 'faculty']}>
      <AppShell>
        <div className="space-y-6 max-w-5xl mx-auto">
          {/* Top Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
            <div className="flex items-center gap-3">
              <Link
                href="/admin/documents"
                className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-brand-500/10 px-2 py-0.5 text-[10px] font-bold text-brand-400 border border-brand-500/20">
                    Version {doc.currentVersion}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      doc.status === 'PUBLISHED'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : doc.status === 'IN_REVIEW'
                        ? 'bg-purple-500/15 text-purple-300'
                        : doc.status === 'READY'
                        ? 'bg-cyan-500/10 text-cyan-300'
                        : 'bg-amber-500/10 text-amber-400'
                    }`}
                  >
                    {doc.status}
                  </span>
                </div>
                <h1 className="text-xl font-bold font-display text-white mt-1">{doc.title}</h1>
              </div>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                {doc.status === 'READY' && (
                  <button
                    onClick={() => handleLifecycleAction('review')}
                    className="flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs font-semibold text-purple-300 hover:bg-purple-500/20 transition"
                  >
                    <span>Submit for Review</span>
                  </button>
                )}
                {(doc.status === 'READY' || doc.status === 'IN_REVIEW') && (
                  <button
                    onClick={() => handleLifecycleAction('publish')}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Publish</span>
                  </button>
                )}
                {(doc.status === 'PUBLISHED' || doc.status === 'IN_REVIEW') && (
                  <button
                    onClick={() => handleLifecycleAction('unpublish')}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 transition"
                  >
                    <span>Unpublish</span>
                  </button>
                )}
                {doc.status === 'ARCHIVED' && (
                  <button
                    onClick={() => handleLifecycleAction('restore')}
                    className="flex items-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-500/30 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/30 transition"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                )}
                {doc.status !== 'ARCHIVED' && (
                  <button
                    onClick={handleArchive}
                    className="flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Archive</span>
                  </button>
                )}
                <button
                  onClick={handleReprocess}
                  disabled={reprocessing}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
                  <span>{doc.status === 'FAILED' ? 'Retry Processing' : 'Reprocess Chunks'}</span>
                </button>
                {doc.chunkCount > 0 && ['READY', 'IN_REVIEW', 'PUBLISHED'].includes(doc.status) && (
                  <button
                    onClick={handleExtractDrafts}
                    disabled={extracting}
                    className="flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition disabled:opacity-50"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${extracting ? 'animate-spin' : ''}`} />
                    <span>{extracting ? 'Extracting...' : 'Extract Draft Portal Entries'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {extractResult && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold">
                  Extracted {extractResult.createdCount} draft portal entries ({extractResult.skippedDuplicates?.length || 0} duplicates skipped)
                </p>
                <p className="text-[11px] text-emerald-300/80 mt-0.5">
                  All extracted entries remain in DRAFT status until verified and published in Portal CMS.
                </p>
              </div>
              <Link
                href="/admin/portal"
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition"
              >
                Review Drafts in CMS
              </Link>
            </div>
          )}

          {actionError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {actionError}
            </div>
          )}

          {doc.processingError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Processing Error</p>
                <p className="mt-0.5">{doc.processingError}</p>
              </div>
            </div>
          )}

          {(doc.description || doc.section) && (
            <div className="glass-panel rounded-2xl p-4 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-3">
              <p className="text-slate-300">{doc.description || 'No description provided.'}</p>
              {doc.section && (
                <span className="rounded-full bg-brand-500/10 border border-brand-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300">
                  Section: {doc.section}
                </span>
              )}
            </div>
          )}

          {/* Protected Admin Preview */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <Eye className="h-4 w-4 text-brand-400" />
                <span>Protected Staff Document Preview</span>
              </h2>
              <button
                type="button"
                onClick={handleLoadPreview}
                disabled={loadingPreview}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-brand-300 hover:bg-slate-700 transition"
              >
                {loadingPreview ? 'Loading...' : previewUrl || previewText ? 'Reload Preview' : 'Load File Preview'}
              </button>
            </div>
            {previewError && <p className="text-xs text-amber-300">{previewError}</p>}
            {previewText && (
              <pre className="max-h-72 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-200 whitespace-pre-wrap font-sans">
                {previewText}
              </pre>
            )}
            {previewUrl && (
              <iframe src={previewUrl} title="Protected Admin Preview" className="w-full h-96 rounded-xl border border-slate-800 bg-slate-950" />
            )}
          </div>

          {/* Stats Bar */}
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="glass-panel rounded-2xl p-4">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">Indexed Chunks</span>
              <p className="mt-1 text-2xl font-extrabold text-brand-400">{doc.chunkCount || 0}</p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">Words Extracted</span>
              <p className="mt-1 text-2xl font-extrabold text-slate-100">
                {doc.extractedTextMetadata?.wordCount?.toLocaleString() || 0}
              </p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">OCR Status</span>
              <p className="mt-1 text-base font-bold text-slate-200">{doc.ocrStatus || 'NOT_REQUIRED'}</p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">Department Scope</span>
              <p className="mt-1 text-base font-bold text-slate-200">{doc.department}</p>
            </div>
          </div>

          {/* AI Executive Summary Card */}
          {doc.summary && (
            <div className="glass-panel rounded-2xl p-6">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 mb-2">
                <Sparkles className="h-4 w-4 text-amber-400" />
                <span>AI Executive Summary</span>
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/60 p-4 rounded-xl border border-slate-800">
                {doc.summary}
              </p>
            </div>
          )}

          {/* AI Generated FAQs */}
          {doc.faqList && doc.faqList.length > 0 && (
            <div className="glass-panel rounded-2xl p-6">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 mb-3">
                <HelpCircle className="h-4 w-4 text-brand-400" />
                <span>Extracted FAQs ({doc.faqList.length})</span>
              </h2>
              <div className="space-y-3">
                {doc.faqList.map((faq, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs">
                    <p className="font-semibold text-slate-200">Q: {faq.question}</p>
                    <p className="mt-1 text-slate-400 leading-relaxed">A: {faq.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Document Version History */}
          <div className="glass-panel rounded-2xl p-6">
            <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2 mb-4">
              <History className="h-4 w-4 text-purple-400" />
              <span>Version History & Audit Trail</span>
            </h2>

            <div className="space-y-2.5">
              {versions.map((ver) => (
                <div
                  key={ver._id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-200">v{ver.versionNumber}</span>
                    <span className="text-slate-400">{ver.changeNotes || 'Document upload'}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">
                      {new Date(ver.createdAt).toLocaleDateString()}
                    </span>
                    {ver.versionNumber !== doc.currentVersion && (
                      <button
                        onClick={() => handleRestore(ver.versionNumber)}
                        className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-brand-300 hover:bg-slate-700"
                      >
                        Restore
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
