import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { GraduationCap, BookOpen, FlaskConical, PhoneCall, Bot, ExternalLink } from 'lucide-react';

export default function DepartmentsPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchSection = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/departments', {
        params: search ? { search } : {},
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load departments directory.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    fetchSection();
  }, [fetchSection]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];
  const deptKBs = (data?.knowledgeBases || []).filter(
    (kb) => kb.type === 'department' || (kb.department && !['All', 'General'].includes(kb.department))
  );

  const filteredKBs = deptKBs.filter((kb) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      kb.name?.toLowerCase().includes(q) ||
      kb.department?.toLowerCase().includes(q) ||
      kb.description?.toLowerCase().includes(q)
    );
  });

  const hasEntries = entries.length > 0 || filteredKBs.length > 0;

  return (
    <PortalSectionLayout
      title="Academic Departments"
      subtitle="Explore college departments, courses offered, laboratories, faculty details, and departmental announcements."
      icon={GraduationCap}
      aiPrompt="What academic departments and courses are covered in the college knowledge base?"
      search={search}
      onSearchChange={setSearch}
      loading={loading}
      error={error}
      onRetry={fetchSection}
      documents={documents}
      hasEntries={hasEntries}
      emptyTitle="No Department Profiles Published Yet"
      emptyDescription="Department overviews and faculty directories have not been published yet. Ask the AI Assistant or check back once department knowledge bases are indexed."
    >
      <div className="space-y-6">
        {entries.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            {entries.map((dept) => {
              const meta = dept.metadata || {};
              return (
                <div key={dept._id} className="glass-panel rounded-2xl p-6 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-400">
                        {dept.department || 'Academic Department'}
                      </span>
                      <h2 className="text-base font-bold text-white mt-0.5">{dept.title}</h2>
                    </div>
                    <Link
                      href={`/chat?q=${encodeURIComponent(`Tell me about ${dept.title} courses, labs, and contacts`)}&department=${encodeURIComponent(dept.department || 'All')}`}
                      className="rounded-lg bg-brand-500/10 border border-brand-500/20 px-2.5 py-1 text-[11px] font-semibold text-brand-300 hover:bg-brand-500/20 shrink-0 inline-flex items-center gap-1"
                    >
                      <Bot className="h-3 w-3" />
                      <span>Ask AI</span>
                    </Link>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{dept.content || dept.summary}</p>

                  {Array.isArray(meta.courses) && meta.courses.length > 0 && (
                    <div className="text-xs">
                      <span className="font-semibold text-slate-200">Courses Offered:</span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {meta.courses.map((c, idx) => (
                          <span key={idx} className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 border border-slate-800">
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {Array.isArray(meta.labs) && meta.labs.length > 0 && (
                    <div className="text-xs text-slate-300 flex items-start gap-2">
                      <FlaskConical className="h-3.5 w-3.5 text-cyan-400 mt-0.5 shrink-0" />
                      <span><strong>Labs:</strong> {meta.labs.join(', ')}</span>
                    </div>
                  )}

                  {meta.contact && (
                    <div className="text-xs text-slate-400 flex items-center gap-2 pt-2 border-t border-slate-800/80">
                      <PhoneCall className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span>{meta.contact}</span>
                    </div>
                  )}

                  {dept.document && (
                    <Link
                      href={`/documents/${dept.document._id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline"
                    >
                      <span>View Department Document</span>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {filteredKBs.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-brand-400" />
              <span>Department Knowledge Collections ({filteredKBs.length})</span>
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredKBs.map((kb) => (
                <div key={kb._id} className="glass-panel rounded-2xl p-5 flex flex-col justify-between gap-3">
                  <div>
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
                      {kb.department || 'Department'}
                    </span>
                    <h3 className="text-sm font-bold text-white mt-2">{kb.name}</h3>
                    <p className="mt-1 text-xs text-slate-400 line-clamp-2">{kb.description}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
                    <span className="text-slate-400">{kb.documentCount || 0} indexed docs</span>
                    <Link
                      href={`/chat?q=${encodeURIComponent(`Tell me about ${kb.name}`)}&department=${encodeURIComponent(kb.department || 'All')}`}
                      className="font-semibold text-brand-400 hover:text-brand-300 inline-flex items-center gap-1"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>Ask AI</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </PortalSectionLayout>
  );
}
