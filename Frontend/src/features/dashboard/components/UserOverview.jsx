import { Link } from 'react-router-dom';
import { Globe, KeyRound, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { useAuth } from '../../auth/context/useAuth';
import AppShell from './AppShell';

export default function UserOverview() {
  const { user } = useAuth();

  return (
    <AppShell>
      <div className="space-y-6">
        <section className="rounded-2xl border border-white/80 bg-white/75 p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-700">
                <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                Account Active
              </span>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Welcome, {user?.name}
              </h1>
              <p className="mt-1 text-sm text-slate-600">{user?.email}</p>
            </div>

            {user?.role === 'admin' ? (
              <Link
                to="/admin/users"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 transition-opacity hover:opacity-95"
              >
                <Users className="h-4 w-4" />
                <span>Manage Users</span>
              </Link>
            ) : null}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-blue-100/80 bg-gradient-to-br from-white/90 to-blue-50/60 p-5 shadow-sm backdrop-blur-md">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-blue-500/10 p-2.5 text-blue-600">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Access Role</p>
                <p className="text-base font-bold text-slate-900 capitalize">{user?.role}</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-purple-100/80 bg-gradient-to-br from-white/90 to-purple-50/60 p-5 shadow-sm backdrop-blur-md">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-purple-500/10 p-2.5 text-purple-600">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Subscription Plan</p>
                <p className="text-base font-bold text-slate-900 capitalize">
                  {user?.currentPlan || 'free'}
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-600">
              Plan limits and schedule cadences are enforced server-side.{' '}
              <Link to="/billing" className="font-semibold text-purple-700 hover:underline">
                Manage plan
              </Link>
            </p>
          </div>

          <div className="rounded-2xl border border-pink-100/80 bg-gradient-to-br from-white/90 to-pink-50/60 p-5 shadow-sm backdrop-blur-md sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-pink-500/10 p-2.5 text-pink-600">
                <Globe className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Website Audits</p>
                <p className="text-base font-bold text-slate-900">Ready</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-600">
              Add real websites for scheduled crawls and review audit reports.{' '}
              <Link to="/websites" className="font-semibold text-pink-700 hover:underline">
                Open websites
              </Link>
            </p>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
