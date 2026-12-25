import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import ProtectedRoute from '../../../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../../../components/AppShell/AppShell';
import api from '../../../services/api';
import { PORTAL_SECTION_CONFIG, PORTAL_SECTION_LIST } from '../../../utils/portalSectionsConfig';
import {
  FolderKanban,
  Plus,
  Search,
  Edit3,
  Eye,
  Send,
  CheckCircle2,
  Archive,
  RotateCcw,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  FileSearch,
  X,
  Loader2,
  Clock,
} from 'lucide-react';

const STATUS_BADGES = {
  DRAFT: 'bg-slate-800 text-slate-300 border border-slate-700',
  IN_REVIEW: 'bg-purple-500/15 text-purple-300 border border-purple-500/30',
  PUBLISHED: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  ARCHIVED: 'bg-slate-900 text-slate-500 border border-slate-800',
};

const VERIFICATION_BADGES = {
  EXTRACTED: 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30',
  VERIFIED: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  INCOMPLETE: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
  REJECTED: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
};

export default function AdminPortalCMSPage() {
  const router = useRouter();
  const [entries, setEntries] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const [sectionFilter, setSectionFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [verificationFilter, setVerificationFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [verificationNotesInput, setVerificationNotesInput] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);

  const [formState, setFormState] = useState({
    section: 'circulars',
    category: 'Academic',
    title: '',
    department: 'General',
    priority: 'normal',
    summary: '',
    content: '',
    document: '',
    metadata: {},
  });

  const fetchEntries = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (sectionFilter !== 'All') params.append('section', sectionFilter);
      if (statusFilter !== 'All') params.append('status', statusFilter);
      if (verificationFilter !== 'All') params.append('verificationStatus', verificationFilter);
      if (search.trim()) params.append('search', search.trim());

      const [entriesRes, docsRes] = await Promise.all([
        api.get(`/admin/portal-entries?${params.toString()}`),
        api.get('/documents'),
      ]);
      setEntries(entriesRes.data.data?.items || []);
      setDocuments(docsRes.data.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load portal content entries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, [sectionFilter, statusFilter, verificationFilter]);

  useEffect(() => {
    if (!router.isReady) return;
    if (router.query.section && PORTAL_SECTION_CONFIG[router.query.section]) {
      setSectionFilter(router.query.section);
    }
    if (router.query.new === '1') {
      openCreateModal();
    }
  }, [router.isReady, router.query.new, router.query.section]);

  const openCreateModal = () => {
    const defaultSection = sectionFilter !== 'All' ? sectionFilter : 'circulars';
    const cfg = PORTAL_SECTION_CONFIG[defaultSection];
    setEditingEntry(null);
    setPreviewMode(false);
    setFormState({
      section: defaultSection,
      category: cfg?.defaultCategory || 'General',
      title: '',
      department: 'General',
      priority: 'normal',
      summary: '',
      content: '',
      document: '',
      metadata: {},
    });
    setModalOpen(true);
  };

  const openEditModal = (entry) => {
    const source = entry.status === 'PUBLISHED' && entry.pendingRevision ? { ...entry, ...entry.pendingRevision } : entry;
    setEditingEntry(entry);
    setVerificationNotesInput(entry.verificationNotes || '');
    setPreviewMode(false);
    setFormState({
      section: source.section || 'circulars',
      category: source.category || 'General',
      title: source.title || '',
      department: source.department || 'General',
      priority: source.priority || 'normal',
      summary: source.summary || '',
      content: source.content || '',
      document: source.document?._id || source.document || '',
      metadata: { ...(source.metadata || {}) },
    });
    setModalOpen(true);
  };

  const handleSectionChange = (newSection) => {
    const cfg = PORTAL_SECTION_CONFIG[newSection];
    setFormState((prev) => ({
      ...prev,
      section: newSection,
      category: cfg?.defaultCategory || 'General',
    }));
  };

  const handleMetaChange = (key, rawVal, fieldType) => {
    const value =
      fieldType === 'array'
        ? rawVal
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : rawVal;

    setFormState((prev) => ({
      ...prev,
      metadata: {
        ...prev.metadata,
        [key]: value,
      },
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...formState,
        document: formState.document || null,
      };
      if (editingEntry) {
        const res = await api.put(`/admin/portal-entries/${editingEntry._id}`, payload);
        setFeedbackMsg(res.data.message || 'Entry updated.');
      } else {
        await api.post('/admin/portal-entries', payload);
        setFeedbackMsg('Draft portal entry created.');
      }
      setModalOpen(false);
      await fetchEntries();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save portal entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (id, action) => {
    setError('');
    try {
      const res = await api.post(`/admin/portal-entries/${id}/${action}`);
      setFeedbackMsg(res.data.message || `Action ${action} completed.`);
      await fetchEntries();
    } catch (err) {
      setError(err.response?.data?.message || `Action ${action} failed.`);
    }
  };

  const handleVerify = async (id, verificationStatus, notes = '') => {
    setError('');
    try {
      const res = await api.post(`/admin/portal-entries/${id}/verify`, {
        verificationStatus,
        verificationNotes: notes,
      });
      setFeedbackMsg(res.data.message || `Verification updated to ${verificationStatus}.`);
      if (editingEntry && editingEntry._id === id) {
        setEditingEntry(res.data.data);
      }
      await fetchEntries();
    } catch (err) {
      setError(err.response?.data?.message || 'Verification update failed.');
    }
  };

  const activeConfig = PORTAL_SECTION_CONFIG[formState.section] || PORTAL_SECTION_CONFIG.circulars;

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
            <div>
              <h1 className="text-2xl font-bold font-display text-white flex items-center gap-2.5">
                <FolderKanban className="h-6 w-6 text-brand-400" />
                <span>Portal Content CMS</span>
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                Author, review, publish, and govern verified content across all 9 student portal sections
              </p>
            </div>

            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-brand-500/20 hover:from-brand-500 hover:to-cyan-400 transition"
            >
              <Plus className="h-4 w-4" />
              <span>Create Portal Entry</span>
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {feedbackMsg && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-300">
              <span>{feedbackMsg}</span>
              <button type="button" onClick={() => setFeedbackMsg('')} className="text-emerald-200 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Filters */}
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-1 items-center gap-2 min-w-[220px] rounded-xl bg-slate-900 px-3 py-1.5 border border-slate-800">
              <Search className="h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchEntries()}
                placeholder="Search title, summary, or department..."
                className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All 9 Sections</option>
                {PORTAL_SECTION_LIST.map((sec) => (
                  <option key={sec.key} value={sec.key}>
                    {sec.label}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Statuses</option>
                <option value="DRAFT">Draft</option>
                <option value="IN_REVIEW">In Review</option>
                <option value="PUBLISHED">Published</option>
                <option value="PENDING_REVISION">Published + Pending Edit</option>
                <option value="ARCHIVED">Archived</option>
              </select>

              <select
                value={verificationFilter}
                onChange={(e) => setVerificationFilter(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Verification</option>
                <option value="EXTRACTED">Extracted (Needs Review)</option>
                <option value="VERIFIED">Verified</option>
                <option value="INCOMPLETE">Incomplete</option>
                <option value="REJECTED">Rejected</option>
              </select>

              <button
                type="button"
                onClick={fetchEntries}
                className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
                title="Refresh"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Entries List */}
          <div className="glass-panel overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-5 py-3.5">Title & Summary</th>
                    <th className="px-5 py-3.5">Section</th>
                    <th className="px-5 py-3.5">Department</th>
                    <th className="px-5 py-3.5">Lifecycle & Verification</th>
                    <th className="px-5 py-3.5 text-right">Governance Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {loading ? (
                    <tr>
                      <td colSpan="5" className="px-5 py-10 text-center text-slate-400">
                        <Loader2 className="h-5 w-5 animate-spin mx-auto text-brand-400" />
                      </td>
                    </tr>
                  ) : entries.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="px-5 py-10 text-center text-slate-500">
                        No portal entries match your filters yet. Click "Create Portal Entry" to author verified content.
                      </td>
                    </tr>
                  ) : (
                    entries.map((entry) => {
                      const hasRevision = entry.status === 'PUBLISHED' && Boolean(entry.pendingRevision);
                      return (
                        <tr key={entry._id} className="hover:bg-slate-900/50 transition">
                          <td className="px-5 py-3.5 max-w-md">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-100 truncate">{entry.title}</span>
                              {hasRevision && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-500/30">
                                  <Clock className="h-2.5 w-2.5" />
                                  <span>Pending Edit ({entry.pendingRevision.status})</span>
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">{entry.summary || entry.content || entry.category}</p>
                          </td>

                          <td className="px-5 py-3.5 text-slate-300">
                            {PORTAL_SECTION_CONFIG[entry.section]?.label || entry.section}
                            <span className="block text-[10px] text-slate-500">{entry.category}</span>
                          </td>

                          <td className="px-5 py-3.5 text-slate-400">{entry.department || 'General'}</td>

                          <td className="px-5 py-3.5">
                            <div className="flex flex-col items-start gap-1">
                              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${STATUS_BADGES[entry.status] || STATUS_BADGES.DRAFT}`}>
                                {entry.status} (r{entry.revision || 1})
                              </span>
                              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${VERIFICATION_BADGES[entry.verificationStatus || 'EXTRACTED'] || VERIFICATION_BADGES.EXTRACTED}`}>
                                {entry.verificationStatus === 'VERIFIED' ? <ShieldCheck className="h-2.5 w-2.5" /> : entry.extractionWarnings?.length > 0 ? <AlertTriangle className="h-2.5 w-2.5" /> : null}
                                <span>{entry.verificationStatus || 'EXTRACTED'}</span>
                              </span>
                            </div>
                          </td>

                          <td className="px-5 py-3.5 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {entry.status !== 'ARCHIVED' && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(entry)}
                                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700 inline-flex items-center gap-1"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  <span>{entry.status === 'PUBLISHED' ? 'Edit Revision' : 'Edit'}</span>
                                </button>
                              )}

                              {(entry.status === 'DRAFT' || (hasRevision && entry.pendingRevision.status === 'DRAFT')) && (
                                <button
                                  type="button"
                                  onClick={() => handleAction(entry._id, 'review')}
                                  className="rounded-lg bg-purple-500/15 border border-purple-500/30 px-2.5 py-1 text-[10px] font-semibold text-purple-300 hover:bg-purple-500/25 inline-flex items-center gap-1"
                                >
                                  <Send className="h-3 w-3" />
                                  <span>Submit Review</span>
                                </button>
                              )}

                              {(entry.status === 'DRAFT' || entry.status === 'IN_REVIEW' || hasRevision) && entry.verificationStatus !== 'INCOMPLETE' && entry.verificationStatus !== 'REJECTED' && (
                                <button
                                  type="button"
                                  onClick={() => handleAction(entry._id, 'publish')}
                                  className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25 inline-flex items-center gap-1"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>{hasRevision ? 'Approve Revision' : 'Publish'}</span>
                                </button>
                              )}

                              {entry.status !== 'PUBLISHED' && entry.verificationStatus !== 'VERIFIED' && entry.verificationStatus !== 'REJECTED' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerify(entry._id, 'VERIFIED', entry.verificationNotes || 'Approved by admin')}
                                  className="rounded-lg bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/25 inline-flex items-center gap-1"
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>Verify</span>
                                </button>
                              )}

                              {entry.status === 'PUBLISHED' && (
                                <button
                                  type="button"
                                  onClick={() => handleAction(entry._id, 'unpublish')}
                                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:bg-slate-700"
                                >
                                  Unpublish
                                </button>
                              )}

                              {entry.status !== 'ARCHIVED' ? (
                                <button
                                  type="button"
                                  onClick={() => handleAction(entry._id, 'archive')}
                                  className="rounded-lg bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20"
                                  title="Archive Entry"
                                >
                                  <Archive className="h-3 w-3" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleAction(entry._id, 'restore')}
                                  className="rounded-lg bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25 inline-flex items-center gap-1"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Restore</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Author / Revision / Preview Modal */}
          {modalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto">
              <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-950 p-6 shadow-2xl space-y-5 my-8 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      {editingEntry
                        ? editingEntry.status === 'PUBLISHED'
                          ? 'Stage Pending Revision (Live Published Copy Unchanged)'
                          : 'Edit Portal Entry'
                        : 'Create Draft Portal Entry'}
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Only verified facts should be saved. Students will only see approved and published entries.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewMode((p) => !p)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-brand-300 hover:bg-slate-700"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{previewMode ? 'Back to Editor' : 'Student Preview'}</span>
                    </button>
                    <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white">
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {editingEntry && (editingEntry.sourceExcerpt || (editingEntry.extractionWarnings && editingEntry.extractionWarnings.length > 0) || editingEntry.sourceDocument) && (
                  <div className="rounded-xl border border-cyan-500/25 bg-slate-900/90 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                        <FileSearch className="h-4 w-4" />
                        <span>Source Traceability & Administrator Verification</span>
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${VERIFICATION_BADGES[editingEntry.verificationStatus || 'EXTRACTED']}`}>
                        {editingEntry.verificationStatus || 'EXTRACTED'}
                      </span>
                    </div>

                    {editingEntry.extractionWarnings?.length > 0 && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 space-y-1">
                        <p className="font-bold flex items-center gap-1">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Verification Warnings</span>
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {editingEntry.extractionWarnings.map((w, idx) => (
                            <li key={idx}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {editingEntry.sourceExcerpt && (
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                          Original Extracted Passage ({editingEntry.document?.title || 'Official Source Document'})
                        </p>
                        <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-300 font-sans">
                          {editingEntry.sourceExcerpt}
                        </pre>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <input
                        type="text"
                        value={verificationNotesInput}
                        onChange={(e) => setVerificationNotesInput(e.target.value)}
                        placeholder="Verification note (e.g. Verified against official prospectus)"
                        className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleVerify(editingEntry._id, 'VERIFIED', verificationNotesInput)}
                          className="rounded-lg bg-emerald-600/20 border border-emerald-500/30 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-600/30"
                        >
                          Mark Verified
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerify(editingEntry._id, 'INCOMPLETE', verificationNotesInput)}
                          className="rounded-lg bg-amber-600/20 border border-amber-500/30 px-2.5 py-1.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-600/30"
                        >
                          Flag Incomplete
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerify(editingEntry._id, 'REJECTED', verificationNotesInput)}
                          className="rounded-lg bg-rose-600/20 border border-rose-500/30 px-2.5 py-1.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-600/30"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {previewMode ? (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[10px] font-bold text-brand-300">
                        {formState.category || activeConfig.label}
                      </span>
                      <span className="text-[10px] text-slate-400">{formState.department}</span>
                    </div>
                    <h3 className="text-lg font-bold text-white">{formState.title || 'Untitled Entry'}</h3>
                    {formState.summary && <p className="text-xs text-slate-300 font-medium">{formState.summary}</p>}
                    {formState.content && <p className="text-xs text-slate-400 whitespace-pre-wrap">{formState.content}</p>}
                    {Object.keys(formState.metadata || {}).length > 0 && (
                      <div className="pt-3 border-t border-slate-800 grid gap-2 sm:grid-cols-2 text-xs">
                        {Object.entries(formState.metadata).map(([k, v]) =>
                          v && (!Array.isArray(v) || v.length > 0) ? (
                            <div key={k}>
                              <span className="text-[10px] uppercase text-slate-500">{k}:</span>{' '}
                              <span className="text-slate-200">{Array.isArray(v) ? v.join(', ') : String(v)}</span>
                            </div>
                          ) : null
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleSave} className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                          Portal Section
                        </label>
                        <select
                          value={formState.section}
                          onChange={(e) => handleSectionChange(e.target.value)}
                          disabled={Boolean(editingEntry && editingEntry.status === 'PUBLISHED')}
                          className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                        >
                          {PORTAL_SECTION_LIST.map((sec) => (
                            <option key={sec.key} value={sec.key}>
                              {sec.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                          Category
                        </label>
                        <select
                          value={formState.category}
                          onChange={(e) => setFormState({ ...formState, category: e.target.value })}
                          className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                        >
                          {activeConfig.categories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                        Title *
                      </label>
                      <input
                        type="text"
                        required
                        value={formState.title}
                        onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                        placeholder="Official verified title"
                        className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                      />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                          Department Scope
                        </label>
                        <input
                          type="text"
                          value={formState.department}
                          onChange={(e) => setFormState({ ...formState, department: e.target.value })}
                          placeholder="e.g. General, CSE, Examinations, Hostel"
                          className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                          Priority
                        </label>
                        <select
                          value={formState.priority}
                          onChange={(e) => setFormState({ ...formState, priority: e.target.value })}
                          className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                        >
                          <option value="normal">Normal</option>
                          <option value="important">Important</option>
                          <option value="urgent">Urgent</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                        Short Summary
                      </label>
                      <input
                        type="text"
                        value={formState.summary}
                        onChange={(e) => setFormState({ ...formState, summary: e.target.value })}
                        placeholder="Concise 1-2 line overview for students"
                        className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                        Detailed Information / Instructions
                      </label>
                      <textarea
                        rows="3"
                        value={formState.content}
                        onChange={(e) => setFormState({ ...formState, content: e.target.value })}
                        placeholder="Verified college details, rules, or notice body..."
                        className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                      />
                    </div>

                    {/* Section-Specific Structured Fields */}
                    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-brand-400">
                        {activeConfig.label} Structured Fields
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {activeConfig.fields.map((f) => {
                          const rawVal = Array.isArray(formState.metadata?.[f.key])
                            ? formState.metadata[f.key].join(', ')
                            : formState.metadata?.[f.key] || '';

                          return (
                            <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
                              <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
                                {f.label}
                              </label>
                              {f.type === 'textarea' ? (
                                <textarea
                                  rows="2"
                                  value={rawVal}
                                  onChange={(e) => handleMetaChange(f.key, e.target.value, f.type)}
                                  placeholder={f.placeholder || ''}
                                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none"
                                />
                              ) : (
                                <input
                                  type={f.type === 'date' ? 'date' : 'text'}
                                  value={rawVal}
                                  onChange={(e) => handleMetaChange(f.key, e.target.value, f.type)}
                                  placeholder={f.placeholder || ''}
                                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-slate-400 mb-1">
                        Related Internal Document (Staff Reference Only)
                      </label>
                      <select
                        value={formState.document}
                        onChange={(e) => setFormState({ ...formState, document: e.target.value })}
                        className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none"
                      >
                        <option value="">-- None --</option>
                        {documents.map((d) => (
                          <option key={d._id} value={d._id}>
                            {d.title} ({d.status})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="rounded-xl px-4 py-2 text-xs text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-500 disabled:opacity-50"
                      >
                        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        <span>
                          {editingEntry?.status === 'PUBLISHED'
                            ? 'Save Draft Revision'
                            : editingEntry
                            ? 'Save Changes'
                            : 'Save as Draft'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
