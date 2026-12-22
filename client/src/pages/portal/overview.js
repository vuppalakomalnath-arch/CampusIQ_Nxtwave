import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import PortalSectionLayout from '../../components/Portal/PortalSectionLayout';
import api from '../../services/api';
import { Building2, Award, Compass, PhoneCall, FlaskConical, ExternalLink } from 'lucide-react';

export default function CollegeOverviewPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchSection = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/portal/sections/overview');
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load college overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSection();
  }, [fetchSection]);

  const entries = data?.entries || [];
  const documents = data?.documents || [];

  const getByCategory = (cat) =>
    entries.filter((e) => (e.category || '').toLowerCase() === cat.toLowerCase());

  const introEntries = [...getByCategory('Introduction'), ...getByCategory('General')];
  const visionEntries = getByCategory('Vision & Mission');
  const accreditationEntries = getByCategory('Accreditation');
  const otherEntries = entries.filter(
    (e) =>
      !['introduction', 'general', 'vision & mission', 'accreditation'].includes(
        (e.category || '').toLowerCase()
      )
  );

  return (
    <PortalSectionLayout
      title="College Overview"
      subtitle="Verified institutional profile, general information, vision & mission, accreditations, campus facilities, and official contacts."
      icon={Building2}
      aiPrompt="Give me an overview of the college, admissions, and campus policies."
      loading={loading}
      error={error}
      onRetry={fetchSection}
      documents={documents}
      hasEntries={entries.length > 0}
      emptyTitle="College Overview Not Published Yet"
      emptyDescription="Structured college overview, vision/mission, and accreditation details have not been published by college administrators yet. Related verified documents (if available) appear below."
    >
      <div className="space-y-6">
        {(introEntries.length > 0 || otherEntries.length > 0) && (
          <div className="grid gap-4 md:grid-cols-2">
            {[...introEntries, ...otherEntries].map((item) => (
              <div key={item._id} className="glass-panel rounded-2xl p-6 space-y-2.5">
                <span className="inline-block rounded-full bg-brand-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300 border border-brand-500/20">
                  {item.category || 'General Information'}
                </span>
                <h2 className="text-base font-bold text-white">{item.title}</h2>
                <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                  {item.content || item.summary}
                </p>
                {item.document && (
                  <Link
                    href={`/documents/${item.document._id}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-400 hover:underline pt-1"
                  >
                    <span>Open Attached Document</span>
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}

        {visionEntries.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            {visionEntries.map((item) => (
              <div key={item._id} className="glass-panel rounded-2xl p-6 space-y-2">
                <h3 className="text-sm font-bold text-cyan-300 flex items-center gap-2">
                  <Compass className="h-4 w-4" />
                  <span>{item.title}</span>
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                  {item.content || item.summary}
                </p>
              </div>
            ))}
          </div>
        )}

        {accreditationEntries.length > 0 && (
          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-emerald-400 flex items-center gap-2">
              <Award className="h-4 w-4" />
              <span>Verified Accreditations & Approvals</span>
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {accreditationEntries.map((item) => (
                <div key={item._id} className="rounded-xl bg-slate-900/70 p-4 border border-slate-800">
                  <h4 className="text-xs font-bold text-slate-100">{item.title}</h4>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.content || item.summary}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/portal/facilities" className="glass-panel glass-panel-hover rounded-2xl p-5 flex items-center gap-3">
            <FlaskConical className="h-5 w-5 text-brand-400" />
            <div>
              <h3 className="text-xs font-bold text-white">Explore Campus Facilities & Labs</h3>
              <p className="text-[11px] text-slate-400">Laboratories, computing centers, sports & seminar halls</p>
            </div>
          </Link>
          <Link href="/portal/contacts" className="glass-panel glass-panel-hover rounded-2xl p-5 flex items-center gap-3">
            <PhoneCall className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-xs font-bold text-white">Important College Contacts</h3>
              <p className="text-[11px] text-slate-400">Administration, departments & student support desks</p>
            </div>
          </Link>
        </div>
      </div>
    </PortalSectionLayout>
  );
}
