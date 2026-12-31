import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileWarning,
  Gauge,
  Globe,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import * as websitesService from '../../../services/websites.service';
import AppShell from '../../dashboard/components/AppShell';

function severityStyle(severity) {
  if (severity === 'critical' || severity === 'high') {
    return 'bg-pink-500/10 text-pink-700 border-pink-200';
  }
  if (severity === 'medium') {
    return 'bg-purple-500/10 text-purple-700 border-purple-200';
  }
  return 'bg-blue-500/10 text-blue-700 border-blue-200';
}

export default function WebsiteDetailPage() {
  const { websiteId } = useParams();

  const [website, setWebsite] = useState(null);
  const [runs, setRuns] = useState([]);
  const [selectedRun, setSelectedRun] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingRun, setIsLoadingRun] = useState(false);
  const [isTriggering, setIsTriggering] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDetail() {
      try {
        const res = await websitesService.getWebsiteDetail(websiteId, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          const data = res.data || {};
          setWebsite(data.website || null);
          setRuns(data.runs || []);
          setSelectedRun((prev) => {
            if (prev && data.latestReport && prev._id === data.latestReport._id) {
              return data.latestReport;
            }
            return prev || data.latestReport || null;
          });
          setError('');
        }
      } catch (err) {
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setError(err.message || 'Failed to load website details.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadDetail();

    return () => {
      controller.abort();
    };
  }, [websiteId, refreshTick]);

  const hasActiveJob =
    runs.some((r) => r.status === 'queued' || r.status === 'running') ||
    selectedRun?.aiSuggestions?.status === 'pending';

  useEffect(() => {
    if (!hasActiveJob) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setRefreshTick((t) => t + 1);
    }, 4000);
    return () => clearTimeout(timer);
  }, [hasActiveJob, runs, selectedRun]);

  async function handleSelectRun(runSummary) {
    setActionError('');
    setIsLoadingRun(true);
    try {
      const res = await websitesService.getAuditRun(websiteId, runSummary._id);
      setSelectedRun(res.data?.run || null);
    } catch (err) {
      setActionError(err.message || 'Failed to load audit report.');
    } finally {
      setIsLoadingRun(false);
    }
  }

  async function handleGenerateAi() {
    if (!selectedRun) {
      return;
    }
    setActionError('');
    setNotice('');
    setIsGeneratingAi(true);
    try {
      const res = await websitesService.generateAiSuggestions(websiteId, selectedRun._id);
      if (res.data?.run) {
        setSelectedRun(res.data.run);
      }
      setNotice('AI optimization suggestions updated.');
    } catch (err) {
      setActionError(err.message || 'Failed to generate AI suggestions.');
    } finally {
      setIsGeneratingAi(false);
    }
  }

  async function handleTriggerAudit() {
    setActionError('');
    setNotice('');
    setIsTriggering(true);
    try {
      const res = await websitesService.triggerAudit(websiteId);
      setNotice(res.message || 'Audit run queued in background worker.');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setActionError(err.message || 'Failed to trigger audit.');
    } finally {
      setIsTriggering(false);
    }
  }

  const report = selectedRun?.report;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/websites"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-purple-600"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Websites</span>
          </Link>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/80 bg-white/80 py-16 text-sm text-slate-500 shadow-sm">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <span>Loading website audit report...</span>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/80 bg-white/80 px-4 py-14 text-center shadow-sm">
            <AlertCircle className="h-7 w-7 text-pink-600" />
            <p className="text-sm font-medium text-slate-800">{error}</p>
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setError('');
                setRefreshTick((t) => t + 1);
              }}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Try again
            </button>
          </div>
        ) : website ? (
          <>
            <section className="rounded-2xl border border-white/80 bg-white/80 p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl sm:p-8">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-700">
                    <Globe className="h-3.5 w-3.5 text-purple-600" />
                    <span>{website.domain}</span>
                  </div>
                  <h1 className="mt-2.5 truncate text-2xl font-bold tracking-tight text-slate-900">
                    {website.name || website.domain}
                  </h1>
                  <p className="mt-1 truncate text-xs text-slate-500">{website.url}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {typeof website.lastScore === 'number' ? (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2 text-center">
                      <p className="text-[11px] font-medium text-slate-500">Latest Score</p>
                      <p className="text-lg font-extrabold text-blue-700">
                        {website.lastScore}/100
                      </p>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    disabled={isTriggering || !website.isActive}
                    onClick={handleTriggerAudit}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:opacity-95 disabled:opacity-50"
                  >
                    {isTriggering ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    <span>{isTriggering ? 'Queuing...' : 'Run Audit Now'}</span>
                  </button>
                </div>
              </div>
            </section>

            {hasActiveJob ? (
              <div className="flex items-center gap-2 rounded-xl border border-purple-200 bg-purple-50/80 px-4 py-3 text-sm text-purple-800">
                <Loader2 className="h-4 w-4 animate-spin text-purple-600" />
                <span>
                  Background audit job is queued or running. Run history refreshes automatically...
                </span>
              </div>
            ) : null}

            {notice ? (
              <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/85 px-4 py-3 text-sm text-blue-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                <span>{notice}</span>
              </div>
            ) : null}

            {actionError ? (
              <div className="flex items-start gap-2 rounded-xl border border-pink-200 bg-pink-50/85 px-4 py-3 text-sm text-pink-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-pink-600" />
                <span>{actionError}</span>
              </div>
            ) : null}

            <div className="grid gap-6 lg:grid-cols-12">
              <section className="rounded-2xl border border-white/80 bg-white/80 p-5 shadow-lg shadow-blue-900/5 backdrop-blur-xl lg:col-span-4">
                <h2 className="text-sm font-bold text-slate-900">Run History</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Select a run to view its audit report.
                </p>

                {runs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    No audit runs recorded yet.
                  </div>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {runs.map((run) => {
                      const isSelected = selectedRun?._id === run._id;
                      return (
                        <button
                          key={run._id}
                          type="button"
                          onClick={() => handleSelectRun(run)}
                          className={`w-full rounded-xl border p-3 text-left transition-all ${
                            isSelected
                              ? 'border-blue-300 bg-blue-50/70 ring-2 ring-blue-500/15'
                              : 'border-blue-100/80 bg-white/80 hover:bg-blue-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                                run.status === 'completed'
                                  ? 'bg-blue-500/10 text-blue-700'
                                  : run.status === 'failed'
                                    ? 'bg-pink-500/10 text-pink-700'
                                    : 'bg-purple-500/10 text-purple-700'
                              }`}
                            >
                              {run.status === 'completed' ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : run.status === 'failed' ? (
                                <XCircle className="h-3 w-3" />
                              ) : (
                                <Clock className="h-3 w-3" />
                              )}
                              {run.status}
                            </span>

                            {typeof run.report?.overallScore === 'number' ? (
                              <span className="text-xs font-bold text-slate-900">
                                {run.report.overallScore}/100
                              </span>
                            ) : null}
                          </div>

                          <p className="mt-1.5 text-[11px] text-slate-500">
                            {new Date(run.createdAt).toLocaleString()}
                          </p>
                          {run.failureReason ? (
                            <p className="mt-1 text-[11px] text-pink-700">{run.failureReason}</p>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-6 lg:col-span-8">
                {isLoadingRun ? (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/80 bg-white/80 py-16 text-sm text-slate-500 shadow-sm">
                    <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                    <span>Loading audit report...</span>
                  </div>
                ) : !selectedRun ? (
                  <div className="rounded-2xl border border-white/80 bg-white/80 p-10 text-center text-sm text-slate-500 shadow-sm">
                    Select a completed audit run from Run History to inspect the report.
                  </div>
                ) : !report ? (
                  <div className="rounded-2xl border border-white/80 bg-white/80 p-8 text-center shadow-sm">
                    <p className="text-sm font-semibold text-slate-800 capitalize">
                      Run status: {selectedRun.status}
                    </p>
                    {selectedRun.failureReason ? (
                      <p className="mt-2 text-xs text-pink-700">{selectedRun.failureReason}</p>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">
                        Report will appear once the background audit finishes.
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="rounded-2xl border border-white/80 bg-white/80 p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                          <Gauge className="h-4 w-4 text-blue-600" />
                          <span>Audit Scores</span>
                        </h2>
                        <span className="rounded-full bg-blue-500/10 px-3 py-1 text-xs font-bold text-blue-700">
                          Overall: {report.overallScore}/100
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {Object.entries(report.categoryScores || {}).map(([key, score]) => (
                          <div
                            key={key}
                            className="rounded-xl border border-blue-100 bg-blue-50/40 p-3 text-center"
                          >
                            <p className="text-xs font-medium text-slate-500 capitalize">
                              {key.replace(/([A-Z])/g, ' $1')}
                            </p>
                            <p className="mt-1 text-xl font-extrabold text-slate-900">{score}</p>
                          </div>
                        ))}
                      </div>

                      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-blue-100/80 pt-4 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-slate-500">HTTPS:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.https ? 'Yes' : 'No'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">HTTP Status:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.statusCode || '-'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Response Time:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.responseTimeMs ?? '-'} ms
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Page Size:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.pageSizeBytes
                              ? `${(report.siteChecks.pageSizeBytes / 1024).toFixed(1)} KB`
                              : '-'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">robots.txt:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.robotsTxtFound ? 'Found' : 'Missing'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">sitemap.xml:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.sitemapXmlFound ? 'Found' : 'Missing'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Schema.org:</span>{' '}
                          <strong className="text-slate-900">
                            {report.siteChecks?.structuredDataFound ? 'Detected' : 'Missing'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Pages Crawled:</span>{' '}
                          <strong className="text-slate-900">
                            {report.pagesCrawled?.length || 0}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {report.coreWebVitals ? (
                      <div className="rounded-2xl border border-purple-100/80 bg-white/80 p-6 shadow-sm backdrop-blur-xl">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <ShieldCheck className="h-4 w-4 text-purple-600" />
                            <span>Core Web Vitals</span>
                          </h3>
                          <span className="rounded-full bg-purple-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-purple-700">
                            Source:{' '}
                            {report.coreWebVitals.source === 'pagespeed'
                              ? 'PageSpeed Insights API'
                              : 'Estimated (Mock)'}
                          </span>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                          <div className="rounded-xl bg-purple-50/50 p-3">
                            <p className="text-slate-500">LCP</p>
                            <p className="mt-0.5 font-bold text-slate-900">
                              {report.coreWebVitals.lcpMs} ms
                            </p>
                          </div>
                          <div className="rounded-xl bg-purple-50/50 p-3">
                            <p className="text-slate-500">FCP</p>
                            <p className="mt-0.5 font-bold text-slate-900">
                              {report.coreWebVitals.fcpMs} ms
                            </p>
                          </div>
                          <div className="rounded-xl bg-purple-50/50 p-3">
                            <p className="text-slate-500">CLS</p>
                            <p className="mt-0.5 font-bold text-slate-900">
                              {report.coreWebVitals.cls}
                            </p>
                          </div>
                          <div className="rounded-xl bg-purple-50/50 p-3">
                            <p className="text-slate-500">INP</p>
                            <p className="mt-0.5 font-bold text-slate-900">
                              {report.coreWebVitals.inpMs} ms
                            </p>
                          </div>
                          <div className="rounded-xl bg-purple-50/50 p-3">
                            <p className="text-slate-500">TTFB</p>
                            <p className="mt-0.5 font-bold text-slate-900">
                              {report.coreWebVitals.ttfbMs} ms
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    <div className="rounded-2xl border border-white/80 bg-white/80 p-6 shadow-sm backdrop-blur-xl">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <FileWarning className="h-4 w-4 text-pink-600" />
                        <span>Detected Issues ({report.issues?.length || 0})</span>
                      </h3>

                      {!report.issues || report.issues.length === 0 ? (
                        <p className="mt-3 text-xs text-slate-500">
                          No issues found on the crawled pages.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {report.issues.map((issue, idx) => (
                            <div
                              key={`${issue.code}-${idx}`}
                              className="flex flex-col justify-between gap-2 rounded-xl border border-blue-100/70 bg-white/90 p-3 text-xs sm:flex-row sm:items-center"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800">{issue.message}</p>
                                {issue.url ? (
                                  <p className="truncate text-[11px] text-slate-500">{issue.url}</p>
                                ) : null}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600 capitalize">
                                  {issue.category}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-semibold capitalize ${severityStyle(
                                    issue.severity
                                  )}`}
                                >
                                  {issue.severity}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-white/80 bg-white/80 shadow-sm backdrop-blur-xl">
                      <div className="border-b border-blue-100/80 px-5 py-4">
                        <h3 className="text-sm font-bold text-slate-900">
                          Crawled Pages ({report.pagesCrawled?.length || 0})
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] text-left text-xs">
                          <thead className="bg-blue-50/50 font-semibold text-slate-600">
                            <tr>
                              <th className="px-4 py-3">Page URL</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3">Time</th>
                              <th className="px-4 py-3">Title & Meta</th>
                              <th className="px-4 py-3">H1 / Alt</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-blue-50">
                            {(report.pagesCrawled || []).map((page) => (
                              <tr key={page.url}>
                                <td className="max-w-[200px] truncate px-4 py-3 font-medium text-slate-800">
                                  {page.url}
                                </td>
                                <td className="px-4 py-3">{page.statusCode}</td>
                                <td className="px-4 py-3">{page.responseTimeMs} ms</td>
                                <td className="max-w-[220px] truncate px-4 py-3 text-slate-600">
                                  {page.title || 'Missing title'}
                                </td>
                                <td className="px-4 py-3 text-slate-600">
                                  H1: {page.headings?.h1Count ?? 0} | No-Alt:{' '}
                                  {page.missingAltCount ?? 0}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-pink-100/80 bg-gradient-to-br from-white/95 via-purple-50/30 to-pink-50/30 p-6 shadow-sm backdrop-blur-xl">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <Sparkles className="h-4 w-4 text-purple-600" />
                            <span>AI Suggestions</span>
                          </h3>
                          {selectedRun.aiSuggestions?.model ? (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Model: {selectedRun.aiSuggestions.model}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-purple-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-purple-700 capitalize">
                            {selectedRun.aiSuggestions?.status || 'pending'}
                          </span>
                          {selectedRun.aiSuggestions?.status !== 'skipped' ? (
                            <button
                              type="button"
                              disabled={isGeneratingAi}
                              onClick={handleGenerateAi}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-500/10 px-3 py-1.5 text-xs font-semibold text-purple-700 hover:bg-purple-500/20 disabled:opacity-50"
                            >
                              {isGeneratingAi ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {isGeneratingAi ? 'Analyzing...' : 'Regenerate AI'}
                              </span>
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {selectedRun.aiSuggestions?.status === 'skipped' ? (
                        <div className="mt-3 flex flex-col justify-between gap-3 rounded-xl border border-blue-100 bg-white/80 p-4 text-xs sm:flex-row sm:items-center">
                          <p className="text-slate-600">
                            AI suggestions are only included on Pro and Business plans.
                          </p>
                          <Link
                            to="/billing"
                            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            Upgrade Plan
                          </Link>
                        </div>
                      ) : selectedRun.aiSuggestions?.status === 'pending' ? (
                        <div className="mt-3 flex items-center gap-2 text-xs text-purple-700">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>AI is analyzing your saved audit report...</span>
                        </div>
                      ) : (
                        <div className="mt-4 space-y-4">
                          {selectedRun.aiSuggestions?.summary ? (
                            <p className="rounded-xl border border-blue-100/80 bg-white/85 px-4 py-3 text-xs leading-relaxed text-slate-700">
                              {selectedRun.aiSuggestions.summary}
                            </p>
                          ) : null}

                          <div className="grid gap-3 sm:grid-cols-2">
                            {[
                              { key: 'seo', title: 'SEO', accent: 'border-blue-100 bg-blue-50/40' },
                              { key: 'speed', title: 'Speed', accent: 'border-purple-100 bg-purple-50/40' },
                              {
                                key: 'accessibility',
                                title: 'Accessibility',
                                accent: 'border-pink-100 bg-pink-50/40',
                              },
                              {
                                key: 'content',
                                title: 'Content',
                                accent: 'border-indigo-100 bg-indigo-50/40',
                              },
                            ].map((section) => {
                              const items =
                                selectedRun.aiSuggestions?.recommendations?.[section.key] || [];
                              return (
                                <div
                                  key={section.key}
                                  className={`rounded-xl border p-4 ${section.accent}`}
                                >
                                  <h4 className="text-xs font-bold tracking-wide text-slate-800 uppercase">
                                    {section.title}
                                  </h4>
                                  {items.length === 0 ? (
                                    <p className="mt-2 text-xs text-slate-500">
                                      No suggestions for this category.
                                    </p>
                                  ) : (
                                    <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
                                      {items.map((tip, idx) => (
                                        <li key={idx} className="flex items-start gap-1.5">
                                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                                          <span>{tip}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
