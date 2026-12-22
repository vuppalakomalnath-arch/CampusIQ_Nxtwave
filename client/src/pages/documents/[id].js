import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import ProtectedRoute from '../../components/ProtectedRoute/ProtectedRoute';
import AppShell from '../../components/AppShell/AppShell';
import api from '../../services/api';
import {
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  HelpCircle,
  Bot,
} from 'lucide-react';

export default function OfficialDocumentViewerPage() {
  const router = useRouter();
  const { id, page } = router.query;

  const [doc, setDoc] = useState(null);
  const [blobUrl, setBlobUrl] = useState('');
  const [textPreview, setTextPreview] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    let objectUrlToRevoke = '';

    const loadDocument = async () => {
      setLoading(true);
      setError('');
      setBlobUrl('');
      setTextPreview('');

      try {
        const metaRes = await api.get(`/portal/documents/${id}`);
        const docMeta = metaRes.data.data;
        setDoc(docMeta);

        const fileRes = await api.get(`/documents/${id}/file`, { responseType: 'blob' });
        const mime = docMeta.mimeType || fileRes.data?.type || 'application/octet-stream';

        if (mime.startsWith('text/') || docMeta.originalFilename?.endsWith('.txt') || docMeta.originalFilename?.endsWith('.md')) {
          const text = await fileRes.data.text();
          setTextPreview(text);
        }

        const url = window.URL.createObjectURL(new Blob([fileRes.data], { type: mime }));
        objectUrlToRevoke = url;
        setBlobUrl(url);
      } catch (err) {
        let message = err.response?.data?.message;
        if (!message && err.response?.data instanceof Blob) {
          try {
            const parsed = JSON.parse(await err.response.data.text());
            message = parsed?.message;
          } catch {
            // ignore non-JSON blob error body
          }
        }
        setError(
          message ||
            'You are not authorized to view this document or it is not currently published.'
        );
      } finally {
        setLoading(false);
      }
    };

    loadDocument();

    return () => {
      if (objectUrlToRevoke) {
        window.URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [id]);

  const handleDownload = async () => {
    if (!id || !doc) return;
    try {
      const res = await api.get(`/documents/${id}/file?download=1`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', doc.originalFilename || `${doc.title || 'document'}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError('Failed to download file.');
    }
  };

  const targetPage = parseInt(page, 10) > 0 ? parseInt(page, 10) : 1;
  const isPdf = doc?.mimeType === 'application/pdf' || doc?.originalFilename?.toLowerCase().endsWith('.pdf');
  const iframeSrc = blobUrl ? (isPdf ? `${blobUrl}#page=${targetPage}` : blobUrl) : '';

  return (
    <ProtectedRoute allowedRoles={['admin', 'faculty']}>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => router.back()}
                className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-slate-400 hover:text-white transition"
                aria-label="Go back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20">
                    <ShieldCheck className="h-3 w-3" />
                    <span>Authorized Document Viewer</span>
                  </span>
                  {doc && (
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
                      {doc.department || 'General'} • v{doc.currentVersion || 1}
                    </span>
                  )}
                  {page && (
                    <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-brand-300">
                      Cited Page {targetPage}
                    </span>
                  )}
                </div>
                <h1 className="text-xl font-bold font-display text-white mt-1">
                  {doc?.title || 'Official College Document'}
                </h1>
              </div>
            </div>

            {doc && (
              <div className="flex items-center gap-2.5">
                <Link
                  href={`/chat?q=${encodeURIComponent(`Summarize key points from ${doc.title}`)}&department=${encodeURIComponent(doc.department || 'All')}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3.5 py-2 text-xs font-semibold text-brand-300 hover:bg-brand-500/20 transition"
                >
                  <Bot className="h-3.5 w-3.5" />
                  <span>Ask AI</span>
                </Link>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white hover:from-brand-500 hover:to-cyan-400 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="glass-panel rounded-2xl p-12 flex flex-col items-center justify-center text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin text-brand-400 mb-3" />
              <p className="text-xs font-medium">Loading authenticated document stream...</p>
            </div>
          ) : error ? (
            <div className="glass-panel rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center space-y-3">
              <AlertCircle className="h-8 w-8 text-rose-400 mx-auto" />
              <h2 className="text-sm font-bold text-rose-200">Unable to Open Document</h2>
              <p className="text-xs text-rose-300 max-w-md mx-auto">{error}</p>
              <Link
                href="/portal/circulars"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 border border-slate-700 hover:bg-slate-800"
              >
                Browse Published Circulars
              </Link>
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              {/* Primary Document Preview */}
              <div className="lg:col-span-2 glass-panel rounded-2xl overflow-hidden border border-slate-800 min-h-[540px] flex flex-col">
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900/80 text-xs text-slate-300">
                  <div className="flex items-center gap-2 truncate">
                    <FileText className="h-4 w-4 text-brand-400 shrink-0" />
                    <span className="truncate font-medium">{doc?.originalFilename}</span>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {doc?.extractedTextMetadata?.pageCount || 1} page(s)
                  </span>
                </div>

                {textPreview ? (
                  <pre className="p-5 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed font-sans overflow-y-auto max-h-[640px]">
                    {textPreview}
                  </pre>
                ) : isPdf && iframeSrc ? (
                  <iframe
                    src={iframeSrc}
                    title={doc?.title || 'PDF Preview'}
                    className="w-full flex-1 min-h-[620px] bg-slate-950"
                  />
                ) : (
                  <div className="p-10 text-center text-xs text-slate-400 flex-1 flex flex-col items-center justify-center">
                    <FileText className="h-10 w-10 text-slate-600 mb-3" />
                    <p>Inline preview is not supported for this file type ({doc?.mimeType}).</p>
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download File</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Metadata, Summary & FAQs */}
              <aside className="space-y-4">
                {doc?.summary && (
                  <div className="glass-panel rounded-2xl p-5">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5 mb-2">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Executive Summary</span>
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed">{doc.summary}</p>
                  </div>
                )}

                {doc?.faqList && doc.faqList.length > 0 && (
                  <div className="glass-panel rounded-2xl p-5 space-y-3">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-brand-400 flex items-center gap-1.5">
                      <HelpCircle className="h-3.5 w-3.5" />
                      <span>Key Q&A</span>
                    </h2>
                    {doc.faqList.map((faq, idx) => (
                      <div key={idx} className="rounded-xl bg-slate-900/70 p-3 border border-slate-800 text-xs">
                        <p className="font-semibold text-slate-200">{faq.question}</p>
                        <p className="mt-1 text-slate-400 leading-relaxed">{faq.answer}</p>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            </div>
          )}
        </div>
      </AppShell>
    </ProtectedRoute>
  );
}
