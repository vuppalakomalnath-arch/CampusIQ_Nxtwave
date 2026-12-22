import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { Bus, MapPin, Clock, PhoneCall, ExternalLink } from 'lucide-react';

export default function TransportPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchTransport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/transport', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load transportation details.');
    } finally {
      setLoading(false);
    }
  }, [search, category]);

  useEffect(() => {
    fetchTransport();
  }, [fetchTransport]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  return (
    <PortalSectionLayout
      title="College Transportation"
      subtitle="Verified bus routes, pickup stops, departure & arrival timings, transport office contacts, and route notices."
      icon={Bus}
      aiPrompt="What college bus routes, pickup stops, and timings are available?"
      search={search}
      onSearchChange={setSearch}
      categories={['All', 'Bus Routes', 'Timings', 'Contacts', 'Notices']}
      selectedCategory={category}
      onCategoryChange={setCategory}
      loading={loading}
      error={error}
      onRetry={fetchTransport}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="No Bus Routes or Timings Published Yet"
      emptyDescription="College bus routes, stops, and timings have not been published by administrators yet. Only verified published routes are displayed here."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {entries.map((route) => {
          const meta = route.metadata || {};
          return (
            <div key={route._id} className="glass-panel rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-300 border border-cyan-500/20">
                  {route.category || 'Bus Route'}
                </span>
                {meta.routeNumber && (
                  <span className="rounded-lg bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-white">
                    Route {meta.routeNumber}
                  </span>
                )}
              </div>

              <h2 className="text-base font-bold text-white">{route.title}</h2>
              {(route.content || route.summary) && (
                <p className="text-xs text-slate-300 leading-relaxed">{route.content || route.summary}</p>
              )}

              {Array.isArray(meta.stops) && meta.stops.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-brand-400" />
                    <span>Stops & Timings</span>
                  </p>
                  <div className="divide-y divide-slate-800/80 rounded-xl bg-slate-900/60 border border-slate-800">
                    {meta.stops.map((stop, idx) => (
                      <div key={idx} className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="text-slate-200">{typeof stop === 'string' ? stop : stop.name}</span>
                        {stop?.timing && (
                          <span className="inline-flex items-center gap-1 text-brand-300 font-medium">
                            <Clock className="h-3 w-3" />
                            {stop.timing}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {meta.contact && (
                <div className="pt-2 border-t border-slate-800/80 text-xs text-slate-400 flex items-center gap-2">
                  <PhoneCall className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>{meta.contact}</span>
                </div>
              )}

              {route.document && (
                <Link
                  href={`/documents/${route.document._id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline"
                >
                  <span>View Route Schedule PDF</span>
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
