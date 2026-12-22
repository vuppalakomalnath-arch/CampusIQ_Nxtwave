import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { FlaskConical, MapPin, Clock, ExternalLink } from 'lucide-react';

export default function FacilitiesPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchFacilities = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/facilities', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load laboratories and campus facilities.');
    } finally {
      setLoading(false);
    }
  }, [search, category]);

  useEffect(() => {
    fetchFacilities();
  }, [fetchFacilities]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  return (
    <PortalSectionLayout
      title="Laboratories & Campus Facilities"
      subtitle="Directory of academic laboratories, computer centers, sports complexes, seminar halls, and student amenities."
      icon={FlaskConical}
      aiPrompt="What laboratories, computing facilities, sports, and campus amenities are available?"
      search={search}
      onSearchChange={setSearch}
      categories={['All', 'Laboratories', 'Computer Facilities', 'Sports', 'Seminar Halls', 'Other']}
      selectedCategory={category}
      onCategoryChange={setCategory}
      loading={loading}
      error={error}
      onRetry={fetchFacilities}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="No Campus Facilities Published Yet"
      emptyDescription="Laboratory schedules, computing facilities, sports, and seminar hall directories have not been published yet. Related indexed documents appear below when available."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {entries.map((item) => {
          const meta = item.metadata || {};
          return (
            <div key={item._id} className="glass-panel rounded-2xl p-6 space-y-2.5">
              <span className="inline-block rounded-full bg-brand-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300 border border-brand-500/20">
                {item.category || 'Facility'}
              </span>
              <h2 className="text-base font-bold text-white">{item.title}</h2>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                {item.content || item.summary}
              </p>

              <div className="pt-2 border-t border-slate-800/80 flex flex-wrap gap-4 text-[11px] text-slate-400">
                {meta.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-brand-400" />
                    {meta.location}
                  </span>
                )}
                {meta.timings && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 text-emerald-400" />
                    {meta.timings}
                  </span>
                )}
              </div>

              {item.document && (
                <Link
                  href={`/documents/${item.document._id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline pt-1"
                >
                  <span>View Facility Guidelines</span>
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
