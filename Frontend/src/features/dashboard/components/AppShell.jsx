import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { CreditCard, Globe, LayoutDashboard, LogOut, Menu, Shield, Sparkles, Users, X } from 'lucide-react';
import { useAuth } from '../../auth/context/useAuth';

export default function AppShell({ children }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
    } finally {
      setIsLoggingOut(false);
      navigate('/login', { replace: true });
    }
  }

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all ${
      isActive
        ? 'bg-gradient-to-r from-blue-500/15 via-purple-500/15 to-pink-500/15 text-blue-700 ring-1 ring-blue-200/80'
        : 'text-slate-600 hover:bg-blue-50/70 hover:text-slate-900'
    }`;

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-gradient-to-br from-white via-blue-50/40 to-purple-50/40 text-slate-900">
      <div className="pointer-events-none fixed -top-32 right-0 h-96 w-96 rounded-full bg-blue-400/10 blur-3xl" />
      <div className="pointer-events-none fixed top-1/2 -left-24 h-80 w-80 rounded-full bg-purple-400/10 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 right-1/4 h-80 w-80 rounded-full bg-pink-400/10 blur-3xl" />

      <header className="sticky top-0 z-30 border-b border-blue-100/80 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/dashboard" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-purple-600 to-pink-500 text-white shadow-sm">
                <Sparkles className="h-4 w-4" />
              </span>
              <span className="text-base font-bold tracking-tight text-slate-900">FlowPilot</span>
            </Link>

            <nav className="hidden items-center gap-1.5 md:flex">
              <NavLink to="/dashboard" className={navLinkClass}>
                <LayoutDashboard className="h-4 w-4" />
                <span>Overview</span>
              </NavLink>
              <NavLink to="/websites" className={navLinkClass}>
                <Globe className="h-4 w-4" />
                <span>Websites</span>
              </NavLink>
              <NavLink to="/billing" className={navLinkClass}>
                <CreditCard className="h-4 w-4" />
                <span>Billing & Plans</span>
              </NavLink>
              {user?.role === 'admin' ? (
                <NavLink to="/admin/users" className={navLinkClass}>
                  <Users className="h-4 w-4" />
                  <span>Admin Users</span>
                </NavLink>
              ) : null}
            </nav>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <div className="flex items-center gap-2 rounded-xl border border-blue-100 bg-white/80 px-3 py-1.5 text-xs">
              <span className="font-semibold text-slate-800">{user?.name}</span>
              <span className="rounded-full bg-blue-500/10 px-2 py-0.5 font-semibold text-blue-700 capitalize">
                {user?.currentPlan || 'free'}
              </span>
              {user?.role === 'admin' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2 py-0.5 font-semibold text-purple-700">
                  <Shield className="h-3 w-3" />
                  admin
                </span>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-pink-200/70 bg-pink-500/10 px-3.5 py-1.5 text-xs font-semibold text-pink-700 transition-colors hover:bg-pink-500/20 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex items-center justify-center rounded-xl border border-blue-100 bg-white/80 p-2 text-slate-700 md:hidden"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen ? (
          <div className="space-y-3 border-t border-blue-100 bg-white/95 px-4 py-4 md:hidden">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-800">{user?.email}</span>
              <span className="rounded-full bg-blue-500/10 px-2 py-0.5 font-semibold text-blue-700 capitalize">
                {user?.currentPlan || 'free'}
              </span>
              <span className="rounded-full bg-purple-500/10 px-2 py-0.5 font-semibold text-purple-700 capitalize">
                {user?.role}
              </span>
            </div>

            <nav className="flex flex-col gap-1.5">
              <NavLink
                to="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className={navLinkClass}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>Overview</span>
              </NavLink>
              <NavLink
                to="/websites"
                onClick={() => setMobileMenuOpen(false)}
                className={navLinkClass}
              >
                <Globe className="h-4 w-4" />
                <span>Websites</span>
              </NavLink>
              <NavLink
                to="/billing"
                onClick={() => setMobileMenuOpen(false)}
                className={navLinkClass}
              >
                <CreditCard className="h-4 w-4" />
                <span>Billing & Plans</span>
              </NavLink>
              {user?.role === 'admin' ? (
                <NavLink
                  to="/admin/users"
                  onClick={() => setMobileMenuOpen(false)}
                  className={navLinkClass}
                >
                  <Users className="h-4 w-4" />
                  <span>Admin Users</span>
                </NavLink>
              ) : null}
            </nav>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-pink-200/70 bg-pink-500/10 px-3 py-2 text-xs font-semibold text-pink-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        ) : null}
      </header>

      <main className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
