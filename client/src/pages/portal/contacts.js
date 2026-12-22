import { useEffect, useState, useCallback } from 'react';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { PhoneCall, Mail, MapPin, Building } from 'lucide-react';

export default function ContactsPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchContacts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/contacts', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load contacts directory.');
    } finally {
      setLoading(false);
    }
  }, [search, category]);

  useEffect(() => {
    fetchContacts();
  }, [fetchContacts]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  return (
    <PortalSectionLayout
      title="Contacts & Student Services"
      subtitle="Verified directory for college administration, departments, examination office, library, hostel, transport, and student support."
      icon={PhoneCall}
      aiPrompt="What are the official contact emails, phone numbers, and office locations for college services?"
      search={search}
      onSearchChange={setSearch}
      categories={[
        'All',
        'Administration',
        'Departments',
        'Examination Office',
        'Library',
        'Hostel Office',
        'Transport Office',
        'Student Support',
      ]}
      selectedCategory={category}
      onCategoryChange={setCategory}
      loading={loading}
      error={error}
      onRetry={fetchContacts}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="No Contacts Directory Published Yet"
      emptyDescription="Structured office contacts and student support helplines have not been published yet. Related college documents containing verified office contacts appear below when available."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((item) => {
          const meta = item.metadata || {};
          return (
            <div key={item._id} className="glass-panel rounded-2xl p-5 space-y-2.5">
              <span className="inline-block rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20">
                {item.category || 'Student Service'}
              </span>
              <h2 className="text-sm font-bold text-white">{item.title}</h2>
              {(item.summary || item.content) && (
                <p className="text-xs text-slate-400">{item.summary || item.content}</p>
              )}

              <div className="space-y-1.5 pt-2 border-t border-slate-800/80 text-xs text-slate-300">
                {meta.office && (
                  <div className="flex items-center gap-2">
                    <Building className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>{meta.office}</span>
                  </div>
                )}
                {meta.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-brand-400 shrink-0" />
                    <span className="truncate">{meta.email}</span>
                  </div>
                )}
                {meta.phone && (
                  <div className="flex items-center gap-2">
                    <PhoneCall className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span>{meta.phone}</span>
                  </div>
                )}
                {meta.location && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span>{meta.location}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </PortalSectionLayout>
  );
}
