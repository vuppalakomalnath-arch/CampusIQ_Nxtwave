import Link from 'next/link';
import ProtectedRoute from '../ProtectedRoute/ProtectedRoute';
import AppShell from '../AppShell/AppShell';
import DocumentCard from './DocumentCard';
import { useAuthStore } from '../../store/authStore';
import {
  Bot,
  Search,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Info,
  FileText,
  ArrowRight,
} from 'lucide-react';

export default function PortalSectionLayout({
  title,
  subtitle,
  icon: Icon,
  aiPrompt,
  aiDepartment = 'All',
  search = '',
  onSearchChange = null,
  categories = [],
  selectedCategory = 'All',
  onCategoryChange = null,
  loading = false,
  error = '',
  onRetry = null,
  documents = [],
  emptyTitle = 'No Published Information Available Yet',
  emptyDescription = 'College administrators have not published entries for this section yet. Ask the CampusIQ AI Assistant for help.',
  children,
  hasEntries = false,
}) {
  const user = useAuthStore((s) => s.user);
  const isStaff = user?.role === 'admin' || user?.role === 'faculty';
  const chatHref = `/chat?q=${encodeURIComponent(aiPrompt || `Tell me about ${title}`)}&department=${encodeURIComponent(aiDepartment)}`;

  return (
    <ProtectedRoute>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          {/* Header Banner */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-6">
            <div className="flex items-start gap-4">
              {Icon && (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-400 border border-brand-500/25 shadow-lg shadow-brand-500/10">
                  <Icon className="h-6 w-6" />
                </div>
              )}
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20 mb-1.5">
                  <ShieldCheck className="h-3 w-3" />
                  <span>Verified Institutional Portal</span>
                </div>
                <h1 className="text-2xl md:text-3xl font-bold font-display text-white">{title}</h1>
                <p className="mt-1 text-xs md:text-sm text-slate-400 max-w-2xl">{subtitle}</p>
              </div>
            </div>

            <Link
              href={chatHref}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-brand-500/20 hover:from-brand-500 hover:to-cyan-400 transition"
            >
              <Bot className="h-4 w-4" />
              <span>Ask AI About This</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Search & Category Filter Bar */}
          {(onSearchChange || categories.length > 0) && (
            <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
              {onSearchChange && (
                <div className="flex flex-1 items-center gap-2 rounded-xl bg-slate-900/90 px-3.5 py-2 border border-slate-800 focus-within:border-brand-500">
                  <Search className="h-4 w-4 text-slate-500 shrink-0" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder={`Search ${title.toLowerCase()}...`}
                    aria-label={`Search ${title}`}
                    className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
                  />
                </div>
              )}

              {categories.length > 0 && onCategoryChange && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => onCategoryChange(cat)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        selectedCategory === cat
                          ? 'bg-brand-500/20 text-brand-300 border border-brand-500/40'
                          : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Error State */}
          {error && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center justify-between gap-4 text-xs text-rose-300">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="rounded-lg bg-rose-500/20 px-3 py-1.5 font-semibold hover:bg-rose-500/30 transition"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Loading State */}
          {loading ? (
            <div className="glass-panel rounded-2xl p-12 flex flex-col items-center justify-center text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin text-brand-400 mb-3" />
              <p className="text-xs font-medium">Loading verified college records...</p>
            </div>
          ) : (
            <>
              {/* Section-specific content */}
              {hasEntries ? (
                children
              ) : (
                <div className="glass-panel rounded-2xl p-8 text-center border border-dashed border-slate-700/80">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 text-amber-400 mb-3">
                    <Info className="h-6 w-6" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-200">{emptyTitle}</h2>
                  <p className="mt-1.5 text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                    {emptyDescription}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                    <Link
                      href={chatHref}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600/20 border border-brand-500/30 px-4 py-2 text-xs font-semibold text-brand-300 hover:bg-brand-600/30 transition"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>Ask AI Assistant</span>
                    </Link>
                    {isStaff && (
                      <Link
                        href="/knowledge-bases"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 border border-slate-800 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
                      >
                        <span>Browse Knowledge Bases</span>
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* Related Official Documents (Staff only) */}
              {isStaff && documents && documents.length > 0 && (
                <section className="space-y-4 pt-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold font-display text-slate-200 flex items-center gap-2">
                      <FileText className="h-4 w-4 text-brand-400" />
                      <span>Related Official Documents ({documents.length})</span>
                    </h2>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {documents.map((doc) => (
                      <DocumentCard key={doc._id} doc={doc} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
