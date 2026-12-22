import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { Home, ShieldCheck, PhoneCall, ExternalLink } from 'lucide-react';

export default function HostelPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchHostel = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/hostel', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load hostel information.');
    } finally {
      setLoading(false);
    }
  }, [search, category]);

  useEffect(() => {
    fetchHostel();
  }, [fetchHostel]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  return (
    <PortalSectionLayout
      title="Hostel Information"
      subtitle="Verified boys' and girls' hostel details, facilities, curfew & conduct rules, warden contacts, and hostel notices."
      icon={Home}
      aiPrompt="What are the hostel rules, curfew timings, mess hours, and facilities?"
      aiDepartment="Hostel & Student Affairs"
      search={search}
      onSearchChange={setSearch}
      categories={['All', 'Boys Hostel', 'Girls Hostel', 'Facilities', 'Rules & Guidelines', 'Contacts', 'Notices']}
      selectedCategory={category}
      onCategoryChange={setCategory}
      loading={loading}
      error={error}
      onRetry={fetchHostel}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="No Hostel Entries Published Yet"
      emptyDescription="Structured hostel allocations, rules, and warden contacts have not been published yet. Related Hostel documents (if indexed) are shown below, or you can ask the AI Assistant."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {entries.map((item) => {
          const meta = item.metadata || {};
          return (
            <div key={item._id} className="glass-panel rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-brand-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300 border border-brand-500/20">
                  {item.category || 'Hostel'}
                </span>
                {meta.block && (
                  <span className="text-[11px] text-slate-400">Block: {meta.block}</span>
                )}
              </div>

              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{item.title}</span>
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                {item.content || item.summary}
              </p>

              {meta.wardenContact && (
                <div className="pt-2 border-t border-slate-800/80 text-xs text-slate-400 flex items-center gap-2">
                  <PhoneCall className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>{meta.wardenContact}</span>
                </div>
              )}

              {item.document && (
                <Link
                  href={`/documents/${item.document._id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline"
                >
                  <span>View Hostel Document</span>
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
