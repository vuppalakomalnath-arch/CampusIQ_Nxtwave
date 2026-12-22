import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { ClipboardCheck, Calendar, ExternalLink } from 'lucide-react';

export default function ExaminationsPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchExams = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/examinations', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(category !== 'All' ? { category } : {}),
        },
      });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load examination notifications.');
    } finally {
      setLoading(false);
    }
  }, [search, category]);

  useEffect(() => {
    fetchExams();
  }, [fetchExams]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  return (
    <PortalSectionLayout
      title="Examination Notifications"
      subtitle="Published examination announcements, timetables, hall-ticket updates, results notices, and academic exam regulations."
      icon={ClipboardCheck}
      aiPrompt="What are the examination rules, minimum attendance requirements, and grading norms?"
      aiDepartment="Examination Cell"
      search={search}
      onSearchChange={setSearch}
      categories={['All', 'Announcements', 'Timetables', 'Hall Tickets', 'Results', 'Instructions']}
      selectedCategory={category}
      onCategoryChange={setCategory}
      loading={loading}
      error={error}
      onRetry={fetchExams}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="No Examination Notifications Published Yet"
      emptyDescription="No timetables, hall-ticket alerts, or examination circulars are currently published here. Review the official Examination Cell documents below or ask the AI Assistant."
    >
      <div className="space-y-4">
        {entries.map((item) => (
          <div key={item._id} className="glass-panel rounded-2xl p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20">
                {item.category || 'Examination'}
              </span>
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
              <Link
                href={`/documents/${item.document._id}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline pt-1"
              >
                <span>Open Official Exam Circular</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
        ))}
      </div>
    </PortalSectionLayout>
  );
}
