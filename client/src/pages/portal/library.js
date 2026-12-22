import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { Library, Clock, BookOpen, ExternalLink } from 'lucide-react';

export default function LibraryPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLibrary = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/library', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load library information.');
    } finally {
      setLoading(false);
    }
  }, [search, category]);

  useEffect(() => {
    fetchLibrary();
  }, [fetchLibrary]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  return (
    <PortalSectionLayout
      title="Central Library"
      subtitle="Library overview, operating hours, borrowing rules, digital resources, and student library services."
      icon={Library}
      aiPrompt="What are the college library operating hours, borrowing rules, and facilities?"
      search={search}
      onSearchChange={setSearch}
      categories={['All', 'Overview', 'Operating Hours', 'Facilities', 'Rules', 'Services']}
      selectedCategory={category}
      onCategoryChange={setCategory}
      loading={loading}
      error={error}
      onRetry={fetchLibrary}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="Library Information Not Published Yet"
      emptyDescription="Library hours, borrowing policies, and digital service guides have not been published yet. Check back once administrators publish library records."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {entries.map((item) => {
          const meta = item.metadata || {};
          return (
            <div key={item._id} className="glass-panel rounded-2xl p-6 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-brand-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300 border border-brand-500/20">
                  {item.category || 'Library'}
                </span>
                {meta.hours && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                    <Clock className="h-3 w-3" />
                    {meta.hours}
                  </span>
                )}
              </div>

              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-brand-400 shrink-0" />
                <span>{item.title}</span>
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                {item.content || item.summary}
              </p>

              {item.document && (
                <Link
                  href={`/documents/${item.document._id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline pt-1"
                >
                  <span>View Library Document</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </PortalSectionLayout>
  );
}
