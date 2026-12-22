import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { Megaphone, Calendar, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-react';

export default function CircularsPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchCirculars = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/circulars', {
        params: {
          page,
          limit: 10,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load circulars and announcements.');
    } finally {
      setLoading(false);
    }
  }, [page, search, category]);

  useEffect(() => {
    fetchCirculars();
  }, [fetchCirculars]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1 };

  return (
    <PortalSectionLayout
      title="Circulars & Announcements"
      subtitle="Searchable official college circulars, administrative announcements, and verified institutional notices."
      icon={Megaphone}
      aiPrompt="What are the latest official college circulars and announcements?"
      search={search}
      onSearchChange={(val) => {
        setPage(1);
        setSearch(val);
      }}
      categories={['All', 'Academic', 'Administrative', 'Scholarships', 'Events', 'General']}
      selectedCategory={category}
      onCategoryChange={(cat) => {
        setPage(1);
        setCategory(cat);
      }}
      loading={loading}
      error={error}
      onRetry={fetchCirculars}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="No Published Circulars Match Your Filter"
      emptyDescription="There are currently no published circulars matching your search criteria. Check the verified official documents below or ask the AI Assistant."
    >
      <div className="space-y-4">
        {entries.map((item) => (
          <article key={item._id} className="glass-panel rounded-2xl p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300 border border-brand-500/30">
                  {item.category || 'Circular'}
                </span>
                {item.priority === 'urgent' && (
                  <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-300 border border-rose-500/30">
                    URGENT
                  </span>
                )}
                {item.priority === 'important' && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-500/30">
                    IMPORTANT
                  </span>
                )}
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  PUBLISHED
                </span>
              </div>

              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Calendar className="h-3 w-3" />
                {new Date(item.publishedAt || item.updatedAt).toLocaleDateString()}
              </span>
            </div>

            <h2 className="text-base font-bold text-white">{item.title}</h2>
            <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
              {item.content || item.summary}
            </p>

            {item.document && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
                <span className="text-slate-400">Attachment: {item.document.originalFilename}</span>
                <Link
                  href={`/documents/${item.document._id}`}
                  className="inline-flex items-center gap-1 font-semibold text-brand-400 hover:underline"
                >
                  <span>Open PDF / Document</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            )}
          </article>
        ))}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 disabled:opacity-40 hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 disabled:opacity-40 hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </PortalSectionLayout>
  );
}
