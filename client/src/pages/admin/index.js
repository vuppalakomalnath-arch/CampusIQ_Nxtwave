import { useEffect, useState } from 'react';
import Link from 'next/link';
import ProtectedRoute from '../../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../../components/AppShell/AppShell';
import api from '../../services/api';
import { PORTAL_SECTION_CONFIG } from '../../utils/portalSectionsConfig';
import {
  Shield,
  FileText,
  BookOpen,
  MessageSquare,
  Users,
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Upload,
  CheckCircle2,
  Clock,
  Archive,
  FolderKanban,
  CheckSquare,
  History,
  PlusCircle,
  Loader2,
  FileCheck2,
} from 'lucide-react';

export default function AdminDashboard() {
  const [cmsStats, setCmsStats] = useState(null);
  const [completeness, setCompleteness] = useState(null);
  const [ragMetrics, setRagMetrics] = useState(null);
  const [unanswered, setUnanswered] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      setError('');
      try {
        const [dashboardRes, completenessRes, overviewRes, unansweredRes] = await Promise.all([
          api.get('/admin/dashboard'),
          api.get('/admin/completeness'),
          api.get('/analytics/overview'),
          api.get('/analytics/unanswered?limit=5'),
        ]);
        setCmsStats(dashboardRes.data.data);
        setCompleteness(completenessRes.data.data);
        setRagMetrics(overviewRes.data.data);
        setUnanswered(unansweredRes.data.data || []);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load admin metrics.');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const docs = cmsStats?.documents || {};
  const portal = cmsStats?.portalEntries || {};
  const users = cmsStats?.users || {};
  const recentActivity = cmsStats?.recentActivity || [];
  const totalPendingReview = (docs.inReview || 0) + (portal.inReview || 0) + (portal.pendingRevisions || 0);

  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <AppShell>
        <div className="space-y-8 max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-6">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-400 border border-amber-500/20">
                  ADMINISTRATION & GOVERNANCE
                </span>
              </div>
              <h1 className="text-2xl font-bold font-display text-white mt-1">CampusIQ Admin Content Control</h1>
              <p className="text-xs text-slate-400">
                Manage college documents, structured portal sections, publishing approvals, user access, and RAG monitoring
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/admin/documents/upload"
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-brand-500/20 hover:from-brand-500 hover:to-cyan-400 transition"
              >
                <Upload className="h-4 w-4" />
                <span>Upload Document</span>
              </Link>
              <Link
                href="/admin/portal?new=1"
                className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition"
              >
                <PlusCircle className="h-4 w-4 text-brand-400" />
                <span>Create Portal Entry</span>
              </Link>
            </div>
          </div>

          {error && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Document Lifecycle Metrics */}
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Document Ingestion & Publishing</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <div className="glass-panel rounded-2xl p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Docs</span>
                <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : docs.total || 0}</p>
                <span className="text-[10px] text-slate-400">All uploaded files</span>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">Published</span>
                <p className="mt-2 text-2xl font-extrabold text-emerald-300">{loading ? '—' : docs.published || 0}</p>
                <span className="text-[10px] text-emerald-400/80">Live in student AI</span>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">Draft / Ready</span>
                <p className="mt-2 text-2xl font-extrabold text-cyan-300">{loading ? '—' : docs.draft || 0}</p>
                <span className="text-[10px] text-slate-400">Awaiting review</span>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-400">In Review</span>
                <p className="mt-2 text-2xl font-extrabold text-purple-300">{loading ? '—' : docs.inReview || 0}</p>
                <span className="text-[10px] text-slate-400">Approval queue</span>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Processing</span>
                <p className="mt-2 text-2xl font-extrabold text-amber-300">{loading ? '—' : docs.processing || 0}</p>
                <span className="text-[10px] text-slate-400">Parsing & embedding</span>
              </div>
              <div className="glass-panel rounded-2xl p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">Failed / Arch.</span>
                <p className="mt-2 text-2xl font-extrabold text-white">
                  {loading ? '—' : `${docs.failed || 0} / ${docs.archived || 0}`}
                </p>
                <span className="text-[10px] text-slate-400">Failed / Archived</span>
              </div>
            </div>
          </div>

          {/* Portal CMS, Users & RAG Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="glass-panel rounded-2xl p-5">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-semibold uppercase tracking-wider">Portal Entries</span>
                  <FolderKanban className="h-4 w-4 text-brand-400" />
                </div>
                <p className="mt-3 text-3xl font-extrabold text-white">{loading ? '—' : portal.total || 0}</p>
                <span className="mt-1 block text-[11px] text-emerald-400 font-medium">
                  {portal.published || 0} published • {portal.draft || 0} drafts • {completeness?.entries?.incomplete || 0} incomplete
                </span>
              </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Review Queue</span>
                <CheckSquare className="h-4 w-4 text-purple-400" />
              </div>
              <p className="mt-3 text-3xl font-extrabold text-white">{loading ? '—' : totalPendingReview}</p>
              <span className="mt-1 block text-[11px] text-purple-300 font-medium">
                {docs.inReview || 0} docs • {(portal.inReview || 0) + (portal.pendingRevisions || 0)} portal items
              </span>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Users & Roles</span>
                <Users className="h-4 w-4 text-cyan-400" />
              </div>
              <p className="mt-3 text-3xl font-extrabold text-white">{loading ? '—' : users.total || 0}</p>
              <span className="mt-1 block text-[11px] text-cyan-300 font-medium">
                {users.admins || 0} admin • {users.faculty || 0} faculty • {users.students || 0} students
              </span>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Student AI Queries</span>
                <MessageSquare className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-3 text-3xl font-extrabold text-white">
                {loading ? '—' : ragMetrics?.totals?.queries || 0}
              </p>
              <span className="mt-1 block text-[11px] text-amber-400 font-medium">
                Avg retrieval {ragMetrics?.latencies?.avgRetrievalMs || 0} ms
              </span>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="glass-panel rounded-2xl p-6">
            <h3 className="text-sm font-bold text-slate-200 mb-4 flex items-center gap-2">
              <Shield className="h-4 w-4 text-brand-400" />
              <span>Admin Quick Actions</span>
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { href: '/admin/documents/upload', title: 'Upload Document', desc: 'Ingest official PDF, DOCX, TXT, or MD into Supabase' },
                { href: '/admin/portal?new=1', title: 'Create Portal Entry', desc: 'Draft notices, exam dates, hostel, or bus schedules' },
                { href: '/admin/review', title: 'Review Pending Content', desc: `${totalPendingReview} item(s) waiting in approval queue` },
                { href: '/admin/documents', title: 'Manage Documents', desc: 'Preview, publish, reprocess, restore, or archive docs' },
                { href: '/admin/portal', title: 'Manage Portal Sections', desc: 'Edit and govern all 9 student portal sections' },
                { href: '/admin/users', title: 'Manage Users & Roles', desc: 'Provision faculty/admin accounts & manage access' },
              ].map((action) => (
                <Link
                  key={action.href}
                  href={action.href}
                  className="flex items-center justify-between rounded-xl bg-slate-900/60 p-3.5 text-xs text-slate-300 hover:bg-slate-800 border border-slate-800 transition"
                >
                  <div className="min-w-0 pr-2">
                    <h4 className="font-semibold text-white">{action.title}</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">{action.desc}</p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 text-slate-400 shrink-0" />
                </Link>
              ))}
            </div>
          </div>

          {/* Content Completeness & Verification Readiness */}
          {completeness && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span>9-Section Portal Content Readiness</span>
                  </h3>
                  <Link href="/admin/portal" className="text-xs text-brand-400 hover:underline">
                    Open CMS
                  </Link>
                </div>

                <div className="flex flex-wrap gap-2 text-[11px]">
                  <span className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 text-emerald-300">
                    Verified: {completeness.entries?.verified || 0}
                  </span>
                  <span className="rounded-lg bg-cyan-500/10 border border-cyan-500/20 px-2.5 py-1 text-cyan-300">
                    Drafts: {completeness.entries?.drafts || 0}
                  </span>
                  <span className="rounded-lg bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 text-amber-300">
                    Incomplete: {completeness.entries?.incomplete || 0}
                  </span>
                  <span className="rounded-lg bg-rose-500/10 border border-rose-500/20 px-2.5 py-1 text-rose-300">
                    Rejected: {completeness.entries?.rejected || 0}
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  {(completeness.sections || []).map((sec) => {
                    const label = PORTAL_SECTION_CONFIG[sec.section]?.label || sec.section;
                    const badgeStyle =
                      sec.readiness === 'VERIFIED_PUBLISHED'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : sec.readiness === 'AWAITING_VERIFICATION'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-slate-800 text-slate-400 border-slate-700';
                    const badgeText =
                      sec.readiness === 'VERIFIED_PUBLISHED'
                        ? 'Verified & Published'
                        : sec.readiness === 'AWAITING_VERIFICATION'
                        ? 'Awaiting Verification'
                        : 'Needs Official Info';

                    return (
                      <Link
                        key={sec.section}
                        href={`/admin/portal?section=${sec.section}`}
                        className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 hover:bg-slate-800/80 transition"
                      >
                        <p className="text-xs font-semibold text-white truncate">{label}</p>
                        <span className={`mt-1.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeStyle}`}>
                          {badgeText}
                        </span>
                        <p className="mt-1.5 text-[10px] text-slate-400">
                          {sec.verifiedPublishedCount} live • {sec.draftCount + sec.inReviewCount} pending
                        </p>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-cyan-400" />
                    <span>Official Document Inventory</span>
                  </h3>
                  <Link href="/admin/documents" className="text-xs text-brand-400 hover:underline">
                    Manage Documents
                  </Link>
                </div>

                {(completeness.documentInventory || []).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                    No official documents uploaded yet.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {completeness.documentInventory.map((doc) => (
                      <Link
                        key={doc._id}
                        href={`/admin/documents/${doc._id}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs hover:bg-slate-800 transition"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-100 truncate">{doc.title}</p>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {doc.chunkCount} chunks • {doc.extractedEntryCount} CMS drafts • Storage: {doc.storageMode}
                          </p>
                        </div>
                        <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-300 shrink-0">
                          {doc.status}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Dual Panel: Recent Publishing Activity & Unanswered Queries */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Recent Publishing Activity */}
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <History className="h-4 w-4 text-brand-400" />
                  <span>Recent Publishing & Governance Activity</span>
                </h3>
                <Link href="/admin/audit-logs" className="text-xs text-brand-400 hover:underline">
                  Full Audit Log
                </Link>
              </div>

              {loading ? (
                <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-brand-400" /></div>
              ) : recentActivity.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                  No governance activity recorded yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recentActivity.slice(0, 6).map((log) => (
                    <div
                      key={log._id}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-brand-500/15 px-1.5 py-0.5 text-[10px] font-bold text-brand-300">
                            {log.action}
                          </span>
                          <span className="text-[10px] text-slate-400">{log.entityType}</span>
                        </div>
                        <p className="font-semibold text-slate-200 truncate mt-1">{log.entityTitle || 'Untitled'}</p>
                        <span className="text-[10px] text-slate-500">
                          by {log.actor?.name || log.actorName || 'System'} • {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {log.toStatus && (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300 shrink-0">
                          {log.toStatus}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Knowledge Gaps */}
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  <span>Unanswered / Low-Confidence Student Questions</span>
                </h3>
                <Link href="/admin/analytics" className="text-xs text-brand-400 hover:underline">
                  Full Analytics
                </Link>
              </div>

              {unanswered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                  No unanswered queries recorded yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {unanswered.map((item) => (
                    <div
                      key={item._id}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs flex items-center justify-between"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="font-semibold text-slate-200 truncate">"{item.query}"</p>
                        <span className="text-[10px] text-slate-400">{item.department || 'General'}</span>
                      </div>
                      <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-400 border border-rose-500/20 shrink-0">
                        {item.confidenceCategory || 'Unavailable'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
