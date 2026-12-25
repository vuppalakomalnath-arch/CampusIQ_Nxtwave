import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import ProtectedRoute from '../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../components/AppShell/AppShell';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import {
  MessageSquare,
  BookOpen,
  ArrowRight,
  Sparkles,
  Clock,
  FileText,
  Building2,
  GraduationCap,
  Megaphone,
  ClipboardCheck,
  Home,
  Bus,
  Library,
  FlaskConical,
  PhoneCall,
  AlertCircle,
  Loader2,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import { PORTAL_SECTION_CONFIG, PORTAL_SECTION_LIST } from '../utils/portalSectionsConfig';

export default function Dashboard() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { conversations, loadConversations, startNewChat } = useChatStore();

  const [portalData, setPortalData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSection, setSearchSection] = useState('All');
  const [searchResults, setSearchResults] = useState(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    loadConversations();
    const fetchSummary = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/portal/dashboard');
        setPortalData(res.data.data);
      } catch (err) {
        setError(err.response?.data?.message || 'Unable to load portal summary.');
      } finally {
        setLoading(false);
      }
    };
    fetchSummary();
  }, [loadConversations]);

  const handleStartChat = () => {
    startNewChat();
    router.push('/chat');
  };

  const handleGlobalSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim() && searchSection === 'All') {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.append('q', searchQuery.trim());
      if (searchSection !== 'All') params.append('section', searchSection);
      params.append('limit', '12');
      const res = await api.get(`/portal/search?${params.toString()}`);
      setSearchResults(res.data.data?.items || []);
    } catch (err) {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const portalShortcuts = [
    { label: 'College Overview', href: '/portal/overview', icon: Building2, desc: 'Vision, mission & campus profile' },
    { label: 'Departments', href: '/portal/departments', icon: GraduationCap, desc: 'Academic programs & labs' },
    { label: 'Circulars & Notices', href: '/portal/circulars', icon: Megaphone, desc: 'Official circulars & updates' },
    { label: 'Examinations', href: '/portal/examinations', icon: ClipboardCheck, desc: 'Schedules, results & rules' },
    { label: 'Hostel Info', href: '/portal/hostel', icon: Home, desc: 'Residence rules & facilities' },
    { label: 'Transportation', href: '/portal/transport', icon: Bus, desc: 'Bus routes, stops & timings' },
    { label: 'Library', href: '/portal/library', icon: Library, desc: 'Hours, rules & digital access' },
    { label: 'Labs & Facilities', href: '/portal/facilities', icon: FlaskConical, desc: 'Computing, sports & halls' },
    { label: 'Contacts & Services', href: '/portal/contacts', icon: PhoneCall, desc: 'Offices & student support' },
  ];

  const stats = portalData?.stats || {};
  const recentCirculars = portalData?.recentCirculars || [];
  const examNotifications = portalData?.examNotifications || [];
  const recentAnnouncements = portalData?.recentAnnouncements || [];
  const recentDocuments = portalData?.recentDocuments || [];
  const isStaff =
    user?.role === 'admin' ||
    (user?.role === 'faculty' && String(user?.department || '').trim().toLowerCase() === 'admissions');

  const quickStudentQuestions = [
    'What are the admission eligibility criteria and required documents?',
    'What is the minimum attendance required for semester examinations?',
    'What are the campus hostel rules and curfew timings?',
    'What bus routes and college transport timings are available?',
  ];

  return (
    <ProtectedRoute>
      <AppShell>
        <div className="space-y-8 max-w-6xl mx-auto">
          {/* Welcome Banner */}
          <div className="relative overflow-hidden rounded-3xl border border-brand-500/20 bg-gradient-to-br from-brand-950/80 via-slate-900/90 to-slate-950 p-6 md:p-8 backdrop-blur-xl shadow-2xl">
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-300 border border-brand-500/20 mb-3">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  <span>CampusIQ Student Information Portal</span>
                </div>
                <h1 className="text-2xl md:text-3xl font-extrabold font-display text-white">
                  Welcome back, {user?.name?.split(' ')[0] || 'Student'}!
                </h1>
                <p className="mt-2 text-xs md:text-sm text-slate-300 max-w-xl leading-relaxed">
                  Browse verified college circulars, examination notices, department guides, hostel & transport details,
                  or ask the AI assistant for accurate college information.
                </p>
              </div>

              <div className="flex flex-wrap shrink-0 gap-3">
                <button
                  type="button"
                  onClick={handleStartChat}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-brand-500/25 transition hover:from-brand-500 hover:to-cyan-400"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Ask AI Assistant</span>
                </button>
                <Link
                  href="/portal/circulars"
                  className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-800 transition"
                >
                  <Megaphone className="h-4 w-4 text-brand-400" />
                  <span>Latest Circulars</span>
                </Link>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center gap-2 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Global Verified College Search */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <form onSubmit={handleGlobalSearch} className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1 flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5">
                <Search className="h-4 w-4 text-brand-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search verified college info (e.g. bus route, CSE intake, admissions, hostel, contact)..."
                  className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
                />
                {(searchQuery || searchResults !== null) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchSection('All');
                      setSearchResults(null);
                    }}
                    className="text-slate-400 hover:text-white"
                    title="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <select
                value={searchSection}
                onChange={(e) => setSearchSection(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none"
              >
                <option value="All">All 9 Sections</option>
                {PORTAL_SECTION_LIST.map((sec) => (
                  <option key={sec.key} value={sec.key}>
                    {sec.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={searching}
                className="rounded-xl bg-brand-600 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-500 transition disabled:opacity-50"
              >
                {searching ? 'Searching...' : 'Search Info'}
              </button>
            </form>

            {searchResults !== null && (
              <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                <p className="text-[11px] font-semibold text-slate-400">
                  {searchResults.length} verified published result(s)
                </p>
                {searchResults.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 p-4 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
                    <span>No published portal entries matched your search yet.</span>
                    {searchQuery.trim() && (
                      <Link
                        href={`/chat?q=${encodeURIComponent(searchQuery.trim())}`}
                        className="text-brand-400 font-semibold hover:underline"
                      >
                        Ask CampusIQ AI instead →
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {searchResults.map((item) => (
                      <Link
                        key={item._id}
                        href={`/portal/${item.section}`}
                        className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 hover:bg-slate-800/80 transition block"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-300">
                            {PORTAL_SECTION_CONFIG[item.section]?.label || item.section}
                          </span>
                          <span className="text-[10px] text-slate-400">{item.department || 'General'}</span>
                        </div>
                        <p className="text-xs font-semibold text-white line-clamp-1">{item.title}</p>
                        <p className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">{item.summary || item.content}</p>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* College Information Overview Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {isStaff ? (
              <>
                <div className="glass-panel rounded-2xl p-5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Published Documents</span>
                  <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : stats.publishedDocumentCount || 0}</p>
                  <span className="text-[11px] text-emerald-400">Indexed & approved</span>
                </div>
                <div className="glass-panel rounded-2xl p-5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Knowledge Bases</span>
                  <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : stats.knowledgeBaseCount || 0}</p>
                  <span className="text-[11px] text-brand-400">Active collections</span>
                </div>
              </>
            ) : (
              <>
                <div className="glass-panel rounded-2xl p-5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Campus Sections</span>
                  <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : stats.portalSectionCount || 9}</p>
                  <span className="text-[11px] text-emerald-400">Student information hubs</span>
                </div>
                <div className="glass-panel rounded-2xl p-5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Exam Notifications</span>
                  <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : stats.examNotificationCount || 0}</p>
                  <span className="text-[11px] text-brand-400">Published updates</span>
                </div>
              </>
            )}
            <div className="glass-panel rounded-2xl p-5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Departments</span>
              <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : stats.departmentCount || 0}</p>
              <span className="text-[11px] text-purple-300">Covered scopes</span>
            </div>
            <div className="glass-panel rounded-2xl p-5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active Circulars</span>
              <p className="mt-2 text-2xl font-extrabold text-white">{loading ? '—' : stats.activeCircularCount || 0}</p>
              <span className="text-[11px] text-amber-400">Published announcements</span>
            </div>
          </div>

          {/* Quick Access to College Services */}
          <div>
            <h2 className="text-base font-bold font-display text-slate-200 mb-3 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-brand-400" />
              <span>Quick Access to College Services</span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {portalShortcuts.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-400 border border-brand-500/20">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-slate-100 group-hover:text-brand-300 transition truncate">
                          {item.label}
                        </h3>
                        <p className="text-[11px] text-slate-400 truncate">{item.desc}</p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-500 group-hover:text-brand-400 group-hover:translate-x-0.5 transition shrink-0" />
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Circulars, Announcements & Exam Notifications */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Recently Published Circulars */}
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-brand-400" />
                  <span>Recent Circulars</span>
                </h3>
                <Link href="/portal/circulars" className="text-xs text-brand-400 hover:underline">
                  View All
                </Link>
              </div>
              {loading ? (
                <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-brand-400" /></div>
              ) : recentCirculars.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center rounded-xl border border-dashed border-slate-800">
                  No circulars published yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recentCirculars.map((c) => (
                    <div key={c._id} className="rounded-xl bg-slate-900/70 p-3 border border-slate-800 text-xs">
                      <p className="font-semibold text-slate-200 line-clamp-1">{c.title}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">{c.summary || c.category}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Latest Announcements */}
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <span>Announcements</span>
                </h3>
                <Link href="/portal/overview" className="text-xs text-brand-400 hover:underline">
                  Overview
                </Link>
              </div>
              {loading ? (
                <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-brand-400" /></div>
              ) : recentAnnouncements.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center rounded-xl border border-dashed border-slate-800">
                  No overview announcements published yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recentAnnouncements.map((a) => (
                    <div key={a._id} className="rounded-xl bg-slate-900/70 p-3 border border-slate-800 text-xs">
                      <p className="font-semibold text-slate-200 line-clamp-1">{a.title}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{a.summary || a.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Important Examination Notifications */}
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-emerald-400" />
                  <span>Exam Notifications</span>
                </h3>
                <Link href="/portal/examinations" className="text-xs text-brand-400 hover:underline">
                  Exam Portal
                </Link>
              </div>
              {loading ? (
                <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-brand-400" /></div>
              ) : examNotifications.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center rounded-xl border border-dashed border-slate-800">
                  No active examination notices published yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {examNotifications.map((e) => (
                    <div key={e._id} className="rounded-xl bg-slate-900/70 p-3 border border-slate-800 text-xs">
                      <p className="font-semibold text-slate-200 line-clamp-1">{e.title}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">{e.summary || e.category}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* AI Topics / Staff Documents & Recent Conversations */}
          <div className="grid gap-6 lg:grid-cols-2">
            {isStaff ? (
              <div className="glass-panel rounded-2xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                    <FileText className="h-4 w-4 text-brand-400" />
                    <span>Published Official Documents</span>
                  </h3>
                  <Link href="/admin/documents" className="text-xs text-brand-400 hover:underline">
                    Manage All
                  </Link>
                </div>
                {recentDocuments.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                    No published documents available yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recentDocuments.map((doc) => (
                      <Link
                        key={doc._id}
                        href={`/documents/${doc._id}`}
                        className="flex items-center justify-between rounded-xl bg-slate-900/60 p-3 text-xs transition hover:bg-slate-800 border border-slate-800/80"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <FileText className="h-3.5 w-3.5 text-brand-400 shrink-0" />
                          <span className="truncate font-medium text-slate-200">{doc.title}</span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] text-brand-400 shrink-0 ml-2">
                          <span>{doc.department}</span>
                          <ExternalLink className="h-3 w-3" />
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="glass-panel rounded-2xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-brand-400" />
                    <span>Quick AI Campus Questions</span>
                  </h3>
                  <Link href="/chat" className="text-xs text-brand-400 hover:underline">
                    Ask Anything
                  </Link>
                </div>
                <div className="space-y-2">
                  {quickStudentQuestions.map((q) => (
                    <Link
                      key={q}
                      href={`/chat?q=${encodeURIComponent(q)}`}
                      className="flex items-center justify-between rounded-xl bg-slate-900/60 p-3 text-xs transition hover:bg-slate-800 border border-slate-800/80 group"
                    >
                      <span className="truncate font-medium text-slate-200 group-hover:text-brand-300">{q}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-500 group-hover:text-brand-400 shrink-0 ml-2" />
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <div className="glass-panel rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-slate-400" />
                  <span>Recent AI Conversations</span>
                </h3>
                <Link href="/chat" className="text-xs text-brand-400 hover:underline">
                  Open Chat
                </Link>
              </div>
              {conversations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                  No conversations yet. Start asking CampusIQ AI!
                </div>
              ) : (
                <div className="space-y-2">
                  {conversations.slice(0, 5).map((conv) => (
                    <Link
                      key={conv._id}
                      href={`/chat/${conv._id}`}
                      className="flex items-center justify-between rounded-xl bg-slate-900/60 p-3 text-xs transition hover:bg-slate-800 border border-slate-800/80"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <MessageSquare className="h-3.5 w-3.5 text-brand-400 shrink-0" />
                        <span className="truncate font-medium text-slate-200">{conv.title}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                        {new Date(conv.updatedAt).toLocaleDateString()}
                      </span>
                    </Link>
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
