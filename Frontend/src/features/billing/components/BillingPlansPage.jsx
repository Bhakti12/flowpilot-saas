import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import * as billingService from '../../../services/billing.service';
import { useAuth } from '../../auth/context/useAuth';
import AppShell from '../../dashboard/components/AppShell';

const PLAN_RANK = { free: 0, pro: 1, business: 2 };

export default function BillingPlansPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { refreshUser } = useAuth();

  const [plans, setPlans] = useState([]);
  const [provider, setProvider] = useState('mock');
  const [billing, setBilling] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [pendingPlanKey, setPendingPlanKey] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  const [mockCheckout, setMockCheckout] = useState(null);
  const [isSimulatingMock, setIsSimulatingMock] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadBillingData() {
      try {
        const checkoutStatus = searchParams.get('checkout');
        const sessionId = searchParams.get('session_id');

        if (checkoutStatus === 'success' && sessionId) {
          try {
            await billingService.verifyCheckout(sessionId);
            await refreshUser();
            if (!controller.signal.aborted) {
              setActionNotice('Payment verified and subscription activated.');
              setSearchParams({}, { replace: true });
            }
          } catch (verifyErr) {
            if (!controller.signal.aborted) {
              setActionError(verifyErr.message || 'Unable to verify checkout session.');
            }
          }
        } else if (checkoutStatus === 'cancelled') {
          if (!controller.signal.aborted) {
            setActionError('Checkout was cancelled. Your current plan was not changed.');
            setSearchParams({}, { replace: true });
          }
        }

        const [plansRes, subRes] = await Promise.all([
          billingService.getPlans({ signal: controller.signal }),
          billingService.getSubscription({ signal: controller.signal }),
        ]);

        if (!controller.signal.aborted) {
          setPlans(plansRes.data?.plans || []);
          setProvider(subRes.data?.provider || plansRes.data?.provider || 'mock');
          setBilling(subRes.data || null);
          setError('');
        }
      } catch (err) {
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setError(err.message || 'Failed to load billing details.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadBillingData();

    return () => {
      controller.abort();
    };
  }, [reloadTick, refreshUser, searchParams, setSearchParams]);

  function triggerReload() {
    setReloadTick((tick) => tick + 1);
  }

  function formatTransitionNotice(transition, fallbackMessage) {
    if (!transition) {
      return fallbackMessage;
    }
    const notes = [];
    if (transition.pausedCount > 0) {
      notes.push(`${transition.pausedCount} excess website(s) paused due to plan limits`);
    }
    if (transition.reactivatedCount > 0) {
      notes.push(`${transition.reactivatedCount} previously paused website(s) reactivated`);
    }
    if (transition.clampedSchedulesCount > 0) {
      notes.push(`${transition.clampedSchedulesCount} website schedule(s) adjusted to plan limit`);
    }
    return notes.length > 0 ? `${fallbackMessage} (${notes.join('; ')}).` : fallbackMessage;
  }

  async function handleSelectPlan(targetPlan) {
    const currentPlan = billing?.subscription?.plan || 'free';
    const isCurrent = currentPlan === targetPlan.key && billing?.subscription?.status === 'active';
    if (isCurrent) {
      return;
    }

    setActionError('');
    setActionNotice('');
    setPendingPlanKey(targetPlan.key);

    try {
      const isUpgrade = (PLAN_RANK[targetPlan.key] ?? 0) > (PLAN_RANK[currentPlan] ?? 0);

      if (isUpgrade && targetPlan.key !== 'free') {
        const res = await billingService.createCheckout(targetPlan.key);
        const payload = res.data;

        if (payload.mode === 'stripe' && payload.checkoutUrl) {
          window.location.assign(payload.checkoutUrl);
          return;
        }

        setMockCheckout({
          sessionId: payload.sessionId,
          plan: payload.plan,
          amountUsd: payload.amountUsd,
          planName: targetPlan.name,
        });
        return;
      }

      const res = await billingService.changePlan(targetPlan.key);
      await refreshUser();
      setActionNotice(
        formatTransitionNotice(
          res.data?.transition,
          res.message || `Switched to ${targetPlan.name} plan.`
        )
      );
      triggerReload();
    } catch (err) {
      setActionError(err.message || 'Failed to update subscription plan.');
    } finally {
      setPendingPlanKey('');
    }
  }

  async function handleMockOutcome(eventType) {
    if (!mockCheckout) {
      return;
    }

    setIsSimulatingMock(true);
    setActionError('');
    setActionNotice('');

    try {
      const res = await billingService.simulateMockWebhook({
        sessionId: mockCheckout.sessionId,
        plan: mockCheckout.plan,
        eventType,
      });

      await refreshUser();

      if (eventType === 'payment_failed') {
        setActionError('Simulated payment failure recorded (subscription marked past_due).');
      } else {
        setActionNotice(
          formatTransitionNotice(
            res.data?.transition,
            `Test payment succeeded — ${mockCheckout.planName} plan is now active.`
          )
        );
      }

      setMockCheckout(null);
      triggerReload();
    } catch (err) {
      setActionError(err.message || 'Failed to process test payment.');
    } finally {
      setIsSimulatingMock(false);
    }
  }

  async function handleCancel(immediate) {
    setIsCancelling(true);
    setActionError('');
    setActionNotice('');

    try {
      const res = await billingService.cancelSubscription(immediate);
      await refreshUser();
      setActionNotice(
        formatTransitionNotice(res.data?.transition, res.message || 'Subscription updated.')
      );
      triggerReload();
    } catch (err) {
      setActionError(err.message || 'Failed to cancel subscription.');
    } finally {
      setIsCancelling(false);
    }
  }

  const subscription = billing?.subscription;
  const planLimits = billing?.planLimits;
  const usage = billing?.usage || { active: 0, pausedByDowngrade: 0, total: 0 };
  const recentEvents = billing?.recentEvents || [];
  const currentPlanKey = subscription?.status === 'cancelled' ? 'free' : subscription?.plan || 'free';

  return (
    <AppShell>
      <div className="space-y-6">
        <section className="rounded-2xl border border-white/80 bg-white/80 p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-700">
                <CreditCard className="h-3.5 w-3.5 text-purple-600" />
                <span>Subscription & Billing</span>
              </div>
              <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900">
                Plans & Usage
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Manage your subscription tier, schedule cadence limits, and AI audit access.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-purple-200/80 bg-purple-500/10 px-3 py-1 font-semibold text-purple-700 capitalize">
                Gateway: {provider === 'stripe' ? 'Stripe (Test Mode)' : 'Test Billing Provider'}
              </span>
              {subscription ? (
                <span
                  className={`rounded-full px-3 py-1 font-semibold capitalize ${
                    subscription.status === 'active'
                      ? 'bg-blue-500/10 text-blue-700'
                      : 'bg-pink-500/10 text-pink-700'
                  }`}
                >
                  Status: {subscription.status.replace('_', ' ')}
                </span>
              ) : null}
            </div>
          </div>

          {!isLoading && !error && planLimits ? (
            <div className="mt-6 grid gap-4 border-t border-blue-100/80 pt-5 sm:grid-cols-3">
              <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                <p className="text-xs font-medium text-slate-500">Current Plan</p>
                <p className="mt-1 text-lg font-bold text-slate-900">{planLimits.name}</p>
              </div>
              <div className="rounded-xl border border-purple-100 bg-purple-50/40 p-4">
                <p className="text-xs font-medium text-slate-500">Websites Used</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {usage.active} / {planLimits.maxWebsites === null ? 'Unlimited' : planLimits.maxWebsites}
                </p>
                {usage.pausedByDowngrade > 0 ? (
                  <p className="mt-0.5 text-xs text-pink-700">
                    {usage.pausedByDowngrade} paused by downgrade
                  </p>
                ) : null}
              </div>
              <div className="rounded-xl border border-pink-100 bg-pink-50/40 p-4">
                <p className="text-xs font-medium text-slate-500">Shortest Audit Schedule</p>
                <p className="mt-1 text-lg font-bold text-slate-900 capitalize">
                  {planLimits.shortestSchedule === '15m' ? 'Every 15 min' : planLimits.shortestSchedule}
                </p>
              </div>
            </div>
          ) : null}
        </section>

        {actionNotice ? (
          <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/85 px-4 py-3 text-sm text-blue-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>{actionNotice}</span>
          </div>
        ) : null}

        {actionError ? (
          <div className="flex items-start gap-2 rounded-xl border border-pink-200 bg-pink-50/85 px-4 py-3 text-sm text-pink-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-pink-600" />
            <span>{actionError}</span>
          </div>
        ) : null}

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/80 bg-white/80 py-16 text-sm text-slate-500 shadow-sm">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <span>Loading subscription plans...</span>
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
                triggerReload();
              }}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <section className="grid gap-5 lg:grid-cols-3">
              {plans.map((plan) => {
                const isCurrent = currentPlanKey === plan.key && subscription?.status !== 'cancelled';
                const isUpgrade = (PLAN_RANK[plan.key] ?? 0) > (PLAN_RANK[currentPlanKey] ?? 0);
                const isPending = pendingPlanKey === plan.key;

                const cardAccent =
                  plan.key === 'business'
                    ? 'border-purple-200/90 bg-gradient-to-br from-white/95 via-purple-50/40 to-pink-50/40'
                    : plan.key === 'pro'
                      ? 'border-blue-200/90 bg-gradient-to-br from-white/95 via-blue-50/50 to-purple-50/30'
                      : 'border-white/80 bg-white/80';

                return (
                  <div
                    key={plan.key}
                    className={`flex flex-col justify-between rounded-2xl border p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl ${cardAccent}`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-lg font-bold text-slate-900">{plan.name}</h2>
                        {isCurrent ? (
                          <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                            Current plan
                          </span>
                        ) : plan.key === 'business' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2.5 py-0.5 text-xs font-semibold text-purple-700">
                            <Zap className="h-3 w-3" />
                            Priority Queue
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-4 flex items-baseline gap-1">
                        <span className="text-3xl font-extrabold text-slate-900">
                          ${plan.priceMonthlyUsd}
                        </span>
                        <span className="text-xs font-medium text-slate-500">/ month</span>
                      </div>

                      <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                        {plan.features.map((feature) => (
                          <li key={feature} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={isCurrent || Boolean(pendingPlanKey)}
                      onClick={() => handleSelectPlan(plan)}
                      className={`mt-6 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all disabled:cursor-not-allowed ${
                        isCurrent
                          ? 'border border-blue-100 bg-blue-50/60 text-blue-700/70'
                          : isUpgrade
                            ? 'bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white shadow-md shadow-blue-500/20 hover:opacity-95 disabled:opacity-60'
                            : 'border border-pink-200 bg-pink-500/10 text-pink-700 hover:bg-pink-500/20 disabled:opacity-50'
                      }`}
                    >
                      {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      <span>
                        {isCurrent
                          ? 'Active Plan'
                          : isPending
                            ? 'Processing...'
                            : isUpgrade
                              ? `Upgrade to ${plan.name}`
                              : `Downgrade to ${plan.name}`}
                      </span>
                    </button>
                  </div>
                );
              })}
            </section>

            {currentPlanKey !== 'free' ? (
              <section className="flex flex-col justify-between gap-4 rounded-2xl border border-pink-100/90 bg-white/80 p-5 shadow-sm backdrop-blur-xl sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Cancel Subscription</h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {subscription?.cancelAtPeriodEnd
                      ? 'Scheduled to cancel at period end. You can still downgrade immediately to Free.'
                      : 'Cancel at billing period end or downgrade immediately to Free (excess websites are paused safely).'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!subscription?.cancelAtPeriodEnd ? (
                    <button
                      type="button"
                      disabled={isCancelling}
                      onClick={() => handleCancel(false)}
                      className="rounded-xl border border-purple-200 bg-purple-500/10 px-3.5 py-2 text-xs font-semibold text-purple-700 hover:bg-purple-500/20 disabled:opacity-50"
                    >
                      Cancel at Period End
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={isCancelling}
                    onClick={() => handleCancel(true)}
                    className="rounded-xl border border-pink-200 bg-pink-500/10 px-3.5 py-2 text-xs font-semibold text-pink-700 hover:bg-pink-500/20 disabled:opacity-50"
                  >
                    Downgrade to Free Now
                  </button>
                </div>
              </section>
            ) : null}

            <section className="overflow-hidden rounded-2xl border border-white/80 bg-white/80 shadow-lg shadow-blue-900/5 backdrop-blur-xl">
              <div className="border-b border-blue-100/80 px-5 py-4">
                <h2 className="text-sm font-bold text-slate-900">Recent Billing Events</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Synced idempotently from verified payment gateway events.
                </p>
              </div>

              {recentEvents.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
                  <Sparkles className="h-5 w-5 text-blue-500" />
                  <p className="text-sm font-medium text-slate-700">No billing events yet</p>
                  <p className="text-xs text-slate-500">
                    Upgrading or changing plans records verified webhook events here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-blue-50">
                  {recentEvents.map((evt) => (
                    <div
                      key={evt.eventId}
                      className="flex flex-col justify-between gap-2 px-5 py-3 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 font-semibold text-blue-700 capitalize">
                          {evt.eventType.replace('_', ' ')}
                        </span>
                        <span className="text-slate-500 capitalize">
                          {evt.provider === 'stripe' ? 'Stripe' : 'Test Gateway'}
                        </span>
                      </div>
                      <span className="text-slate-500">
                        {new Date(evt.processedAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {mockCheckout ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/90 bg-white/95 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2.5 py-0.5 text-xs font-semibold text-purple-700">
                  <CreditCard className="h-3 w-3" />
                  Test Mode Checkout
                </span>
                <h2 className="mt-2 text-lg font-bold text-slate-900">
                  Subscribe to {mockCheckout.planName}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Amount: ${mockCheckout.amountUsd}/month (test mode — no real charge).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMockCheckout(null)}
                disabled={isSimulatingMock}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close test checkout"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={isSimulatingMock}
                onClick={() => handleMockOutcome('payment_success')}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:opacity-95 disabled:opacity-60"
              >
                {isSimulatingMock ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>Pay ${mockCheckout.amountUsd} (Simulate Success)</span>
              </button>

              <button
                type="button"
                disabled={isSimulatingMock}
                onClick={() => handleMockOutcome('payment_failed')}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-pink-200 bg-pink-500/10 px-4 py-2 text-xs font-semibold text-pink-700 hover:bg-pink-500/20 disabled:opacity-60"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Simulate Payment Failed</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
