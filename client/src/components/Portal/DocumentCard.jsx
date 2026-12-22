import Link from 'next/link';
import { FileText, ExternalLink, Layers, Calendar } from 'lucide-react';

export default function DocumentCard({ doc }) {
  if (!doc) return null;

  const pageCount = doc.extractedTextMetadata?.pageCount || 1;
  const updatedLabel = doc.updatedAt ? new Date(doc.updatedAt).toLocaleDateString() : '';

  return (
    <div className="glass-panel glass-panel-hover rounded-2xl p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="flex items-start justify-between gap-2 mb-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-400 border border-brand-500/20">
            <FileText className="h-4 w-4" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 justify-end">
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold text-slate-300 border border-slate-700">
              {doc.department || 'General'}
            </span>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20">
              v{doc.currentVersion || 1}
            </span>
          </div>
        </div>

        <h3 className="text-sm font-bold text-slate-100 line-clamp-2">{doc.title}</h3>
        <p className="mt-1.5 text-xs text-slate-400 line-clamp-3 leading-relaxed">
          {doc.summary || 'Official verified institutional document indexed in CampusIQ.'}
        </p>
      </div>

      <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <Layers className="h-3 w-3 text-slate-500" />
            {pageCount} {pageCount === 1 ? 'page' : 'pages'}
          </span>
          {updatedLabel && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3 text-slate-500" />
              {updatedLabel}
            </span>
          )}
        </div>

        <Link
          href={`/documents/${doc._id}`}
          className="inline-flex items-center gap-1 font-semibold text-brand-400 hover:text-brand-300 transition"
        >
          <span>View</span>
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}
