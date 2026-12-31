import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import * as websitesService from '../../../services/websites.service';
import AppShell from '../../dashboard/components/AppShell';

const SCHEDULE_LABELS = {
  daily: 'Daily',
  hourly: 'Hourly',
  '15m': 'Every 15 min',
};

export default function WebsitesListPage() {
  const [websites, setWebsites] = useState([]);
  const [planLimits, setPlanLimits] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState('daily');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const [pendingIds, setPendingIds] = useState(() => new Set());
  const [auditingIds, setAuditingIds] = useState(() => new Set());
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadWebsites() {
      try {
        const res = await websitesService.listWebsites({ signal: controller.signal });
        if (!controller.signal.aborted) {
          setWebsites(res.data?.websites || []);
          setPlanLimits(res.data?.planLimits || null);
          setError('');
        }
      } catch (err) {
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setError(err.message || 'Failed to load websites.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadWebsites();

    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const allowedSchedules = planLimits?.allowedSchedules || ['daily'];
  const activeCount = websites.filter((w) => w.isActive).length;
  const maxWebsites = planLimits?.maxWebsites;

  async function handleCreateWebsite(event) {
    event.preventDefault();
    setFormError('');
    setNotice('');

    if (!url.trim()) {
      setFormError('Please enter a live public website URL.');
      return;
    }

    const trimmedUrl = url.trim();
    const trimmedName = name.trim();
    const tempId = `temp-${Date.now()}`;
    const optimisticSite = {
      id: tempId,
      url: trimmedUrl,
      domain: trimmedUrl.replace(/^https?:\/\//i, '').split('/')[0],
      name: trimmedName || trimmedUrl.replace(/^https?:\/\//i, '').split('/')[0],
      schedule,
      isActive: true,
      pausedReason: null,
      lastRunStatus: 'pending',
      lastScore: null,
      lastRunAt: null,
      isOptimistic: true,
    };

    setIsCreating(true);
    setWebsites((prev) => [optimisticSite, ...prev]);

    try {
      const res = await websitesService.createWebsite({
        url: trimmedUrl,
        name: trimmedName,
        schedule,
      });
      const createdSite = res.data?.website;
      if (createdSite) {
        setWebsites((prev) =>
          prev.map((item) => (item.id === tempId ? createdSite : item))
        );
      } else {
        setWebsites((prev) => prev.filter((item) => item.id !== tempId));
      }
      setUrl('');
      setName('');
      setNotice('Website verified, saved, and initial background audit queued.');
    } catch (err) {
      setWebsites((prev) => prev.filter((item) => item.id !== tempId));
      setFormError(err.message || 'Unable to add website.');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleToggleActive(site) {
    const nextActive = !site.isActive;
    setFormError('');
    setNotice('');

    setPendingIds((prev) => {
      const next = new Set(prev);
      next.add(site.id);
      return next;
    });

    setWebsites((prev) =>
      prev.map((item) =>
        item.id === site.id
          ? { ...item, isActive: nextActive, pausedReason: nextActive ? null : 'user' }
          : item
      )
    );

    try {
      const res = await websitesService.updateWebsite(site.id, { isActive: nextActive });
      const updated = res.data?.website;
      if (updated) {
        setWebsites((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      }
    } catch (err) {
      setWebsites((prev) => prev.map((item) => (item.id === site.id ? site : item)));
      setFormError(err.message || 'Failed to update website status.');
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(site.id);
        return next;
      });
    }
  }

  async function handleScheduleChange(site, nextSchedule) {
    if (nextSchedule === site.schedule) {
      return;
    }

    setFormError('');
    setNotice('');

    setPendingIds((prev) => {
      const next = new Set(prev);
      next.add(site.id);
      return next;
    });

    setWebsites((prev) =>
      prev.map((item) => (item.id === site.id ? { ...item, schedule: nextSchedule } : item))
    );

    try {
      const res = await websitesService.updateWebsite(site.id, { schedule: nextSchedule });
      const updated = res.data?.website;
      if (updated) {
        setWebsites((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      }
      setNotice(`Schedule updated to ${SCHEDULE_LABELS[nextSchedule] || nextSchedule}.`);
    } catch (err) {
      setWebsites((prev) => prev.map((item) => (item.id === site.id ? site : item)));
      setFormError(err.message || 'Failed to update schedule.');
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(site.id);
        return next;
      });
    }
  }

  async function handleTriggerAudit(site) {
    setFormError('');
    setNotice('');
    setAuditingIds((prev) => {
      const next = new Set(prev);
      next.add(site.id);
      return next;
    });

    try {
      const res = await websitesService.triggerAudit(site.id);
      setWebsites((prev) =>
        prev.map((item) => (item.id === site.id ? { ...item, lastRunStatus: 'pending' } : item))
      );
      setNotice(res.message || 'Audit queued in background worker.');
    } catch (err) {
      setFormError(err.message || 'Unable to queue audit.');
    } finally {
      setAuditingIds((prev) => {
        const next = new Set(prev);
        next.delete(site.id);
        return next;
      });
    }
  }

  async function handleSaveName(site) {
    const nextName = editingName.trim() || site.domain;
    setEditingId('');
    if (nextName === site.name) {
      return;
    }

    setFormError('');
    setNotice('');
    setPendingIds((prev) => {
      const next = new Set(prev);
      next.add(site.id);
      return next;
    });

    setWebsites((prev) =>
      prev.map((item) => (item.id === site.id ? { ...item, name: nextName } : item))
    );

    try {
      const res = await websitesService.updateWebsite(site.id, { name: nextName });
      const updated = res.data?.website;
      if (updated) {
        setWebsites((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      }
      setNotice('Website label updated.');
    } catch (err) {
      setWebsites((prev) => prev.map((item) => (item.id === site.id ? site : item)));
      setFormError(err.message || 'Failed to update website label.');
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(site.id);
        return next;
      });
    }
  }

  async function handleDeleteWebsite(site) {
    setFormError('');
    setNotice('');
    setPendingIds((prev) => {
      const next = new Set(prev);
      next.add(site.id);
      return next;
    });

    try {
      await websitesService.deleteWebsite(site.id);
      setWebsites((prev) => prev.filter((item) => item.id !== site.id));
      setNotice(`Removed ${site.domain} and its audit history.`);
    } catch (err) {
      setFormError(err.message || 'Failed to remove website.');
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(site.id);
        return next;
      });
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <section className="rounded-2xl border border-white/80 bg-white/80 p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-700">
                <Globe className="h-3.5 w-3.5 text-purple-600" />
                <span>Monitored Websites</span>
              </div>
              <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900">
                Websites & Scheduled Audits
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Add live public websites to verify reachability and run automated background audits.
              </p>
            </div>

            {planLimits ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-blue-500/10 px-3 py-1 font-semibold text-blue-700">
                  Active: {activeCount} / {maxWebsites === null ? 'Unlimited' : maxWebsites}
                </span>
                <span className="rounded-full bg-purple-500/10 px-3 py-1 font-semibold text-purple-700 capitalize">
                  Plan: {planLimits.name}
                </span>
              </div>
            ) : null}
          </div>

          <form
            onSubmit={handleCreateWebsite}
            className="mt-6 grid gap-3 border-t border-blue-100/80 pt-5 sm:grid-cols-12"
          >
            <div className="sm:col-span-5">
              <label htmlFor="site-url" className="mb-1 block text-xs font-semibold text-slate-700">
                Website URL (live public site)
              </label>
              <input
                id="site-url"
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-xl border border-blue-100 bg-white/90 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="site-name" className="mb-1 block text-xs font-semibold text-slate-700">
                Label (optional)
              </label>
              <input
                id="site-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My SaaS Marketing"
                className="w-full rounded-xl border border-blue-100 bg-white/90 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="site-schedule"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Schedule
              </label>
              <select
                id="site-schedule"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                className="w-full rounded-xl border border-blue-100 bg-white/90 px-3 py-2 text-sm text-slate-700 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
              >
                {Object.entries(SCHEDULE_LABELS).map(([key, label]) => (
                  <option key={key} value={key} disabled={!allowedSchedules.includes(key)}>
                    {label}
                    {!allowedSchedules.includes(key) ? ' (Upgrade)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={isCreating}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:opacity-95 disabled:opacity-60"
              >
                {isCreating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>{isCreating ? 'Verifying...' : 'Add Site'}</span>
              </button>
            </div>
          </form>
        </section>

        {notice ? (
          <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/85 px-4 py-3 text-sm text-blue-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>{notice}</span>
          </div>
        ) : null}

        {formError ? (
          <div className="flex items-start gap-2 rounded-xl border border-pink-200 bg-pink-50/85 px-4 py-3 text-sm text-pink-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-pink-600" />
            <span>{formError}</span>
          </div>
        ) : null}

        <section className="overflow-hidden rounded-2xl border border-white/80 bg-white/80 shadow-lg shadow-blue-900/5 backdrop-blur-xl">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <span>Loading websites...</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-14 text-center">
              <AlertCircle className="h-7 w-7 text-pink-600" />
              <p className="text-sm font-medium text-slate-800">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setIsLoading(true);
                  setError('');
                  setReloadTick((t) => t + 1);
                }}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Try again
              </button>
            </div>
          ) : websites.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-16 text-center">
              <div className="rounded-2xl bg-blue-500/10 p-3 text-blue-600">
                <Globe className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-slate-800">No websites added yet</p>
              <p className="text-xs text-slate-500">
                Add a real public website URL above to queue your first automated audit.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-blue-50">
              {websites.map((site) => {
                const isPending = pendingIds.has(site.id);
                const isAuditing = auditingIds.has(site.id);

                return (
                  <div
                    key={site.id}
                    className="flex flex-col justify-between gap-4 p-5 transition-colors hover:bg-blue-50/25 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {editingId === site.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 focus:border-blue-400 focus:outline-none"
                              aria-label={`Edit label for ${site.domain}`}
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveName(site)}
                              className="rounded-lg bg-blue-600 p-1.5 text-white hover:bg-blue-700"
                              aria-label="Save label"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId('')}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50"
                              aria-label="Cancel edit"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            {site.isOptimistic ? (
                              <span className="text-base font-bold text-slate-700">
                                {site.name || site.domain}
                              </span>
                            ) : (
                              <Link
                                to={`/websites/${site.id}`}
                                className="text-base font-bold text-slate-900 hover:text-blue-600"
                              >
                                {site.name || site.domain}
                              </Link>
                            )}
                            {!site.isOptimistic ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => {
                                  setEditingId(site.id);
                                  setEditingName(site.name || site.domain);
                                }}
                                className="rounded-lg p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                                aria-label={`Edit ${site.domain}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </>
                        )}
                        {site.isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                            <PlayCircle className="h-3 w-3" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-pink-500/10 px-2.5 py-0.5 text-xs font-semibold text-pink-700">
                            <PauseCircle className="h-3 w-3" />
                            {site.pausedReason === 'plan_downgrade'
                              ? 'Paused (Downgrade)'
                              : 'Paused'}
                          </span>
                        )}
                        <span className="rounded-full bg-purple-500/10 px-2.5 py-0.5 text-xs font-semibold text-purple-700 capitalize">
                          Run: {site.lastRunStatus}
                        </span>
                        {typeof site.lastScore === 'number' ? (
                          <span className="rounded-full bg-blue-600/10 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                            Score: {site.lastScore}/100
                          </span>
                        ) : null}
                      </div>

                      <p className="truncate text-xs text-slate-500">{site.url}</p>

                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-blue-500" />
                          {site.lastRunAt
                            ? `Last audited ${new Date(site.lastRunAt).toLocaleString()}`
                            : 'Initial audit queued'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={site.schedule}
                        disabled={isPending || site.isOptimistic}
                        onChange={(e) => handleScheduleChange(site, e.target.value)}
                        aria-label={`Schedule for ${site.domain}`}
                        className="rounded-xl border border-blue-100 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-400 focus:outline-none disabled:opacity-50"
                      >
                        {Object.entries(SCHEDULE_LABELS).map(([key, label]) => (
                          <option key={key} value={key} disabled={!allowedSchedules.includes(key)}>
                            {label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isPending || isAuditing || !site.isActive || site.isOptimistic}
                        onClick={() => handleTriggerAudit(site)}
                        className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-500/20 disabled:opacity-50"
                      >
                        {isAuditing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>Run Audit</span>
                      </button>

                      <button
                        type="button"
                        disabled={isPending || site.isOptimistic}
                        onClick={() => handleToggleActive(site)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                          site.isActive
                            ? 'border-purple-200 bg-purple-500/10 text-purple-700 hover:bg-purple-500/20'
                            : 'border-blue-200 bg-blue-500/10 text-blue-700 hover:bg-blue-500/20'
                        }`}
                      >
                        {site.isActive ? 'Pause' : 'Enable'}
                      </button>

                      {!site.isOptimistic ? (
                        <Link
                          to={`/websites/${site.id}`}
                          className="inline-flex items-center gap-1 rounded-xl border border-purple-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 hover:bg-purple-50"
                        >
                          <span>Details</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      ) : null}

                      <button
                        type="button"
                        disabled={isPending || site.isOptimistic}
                        onClick={() => handleDeleteWebsite(site)}
                        className="rounded-xl border border-pink-200 bg-pink-500/10 p-1.5 text-pink-700 hover:bg-pink-500/20 disabled:opacity-50"
                        aria-label={`Delete ${site.domain}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
