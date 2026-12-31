import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  Shield,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import * as adminService from '../../../services/admin.service';
import { useAuth } from '../../auth/context/useAuth';
import AppShell from '../../dashboard/components/AppShell';

export default function AdminUsersPanel() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [pendingUserIds, setPendingUserIds] = useState(() => new Set());

  useEffect(() => {
    const controller = new AbortController();

    async function fetchUsers() {
      try {
        const response = await adminService.listUsers(
          {
            search: search.trim(),
            role: roleFilter,
            isDisabled: statusFilter,
            page,
            limit: 10,
          },
          { signal: controller.signal }
        );
        if (!controller.signal.aborted) {
          setUsers(response.data || []);
          setPagination(response.meta || { page: 1, limit: 10, total: 0, totalPages: 1 });
          setError('');
        }
      } catch (err) {
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setError(err.message || 'Failed to load users.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    fetchUsers();

    return () => {
      controller.abort();
    };
  }, [search, roleFilter, statusFilter, page]);

  async function handleToggleUserStatus(targetUser) {
    const nextDisabled = !targetUser.isDisabled;
    setActionError('');

    setPendingUserIds((prev) => {
      const next = new Set(prev);
      next.add(targetUser.id);
      return next;
    });

    setUsers((prev) =>
      prev.map((item) =>
        item.id === targetUser.id ? { ...item, isDisabled: nextDisabled } : item
      )
    );

    try {
      const response = await adminService.updateUserStatus(targetUser.id, nextDisabled);
      const updatedUser = response.data.user;
      setUsers((prev) =>
        prev.map((item) => (item.id === updatedUser.id ? updatedUser : item))
      );
    } catch (err) {
      setUsers((prev) =>
        prev.map((item) =>
          item.id === targetUser.id ? { ...item, isDisabled: targetUser.isDisabled } : item
        )
      );
      setActionError(err.message || 'Failed to update account status.');
    } finally {
      setPendingUserIds((prev) => {
        const next = new Set(prev);
        next.delete(targetUser.id);
        return next;
      });
    }
  }

  function handleSearchChange(value) {
    setSearch(value);
    setPage(1);
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/80 bg-white/75 p-6 shadow-lg shadow-blue-900/5 backdrop-blur-xl sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/10 px-3 py-1 text-xs font-semibold text-purple-700">
              <Shield className="h-3.5 w-3.5" />
              Admin Panel
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              User Accounts
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Review registered users and enable or disable account access immediately.
            </p>
          </div>
        </div>

        <div className="grid gap-3 rounded-2xl border border-white/80 bg-white/75 p-4 shadow-sm backdrop-blur-xl sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by name or email..."
              className="w-full rounded-xl border border-blue-100 bg-white/90 py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => {
              setIsLoading(true);
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-blue-100 bg-white/90 px-3 py-2 text-sm text-slate-700 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
          >
            <option value="">All roles</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setIsLoading(true);
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-blue-100 bg-white/90 px-3 py-2 text-sm text-slate-700 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="false">Active</option>
            <option value="true">Disabled</option>
          </select>
        </div>

        {actionError ? (
          <div className="flex items-center gap-2 rounded-xl border border-pink-200 bg-pink-50/85 px-4 py-3 text-sm text-pink-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-2xl border border-white/80 bg-white/80 shadow-lg shadow-blue-900/5 backdrop-blur-xl">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <span>Loading users...</span>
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
                  setPage(1);
                }}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Try again
              </button>
            </div>
          ) : users.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-16 text-center">
              <div className="rounded-2xl bg-blue-500/10 p-3 text-blue-600">
                <Users className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-slate-800">No users found</p>
              <p className="text-xs text-slate-500">
                Try clearing your search or changing the role/status filter.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-blue-100/80 bg-gradient-to-r from-blue-50/60 via-purple-50/40 to-pink-50/40 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3.5">User</th>
                      <th className="px-5 py-3.5">Role</th>
                      <th className="px-5 py-3.5">Plan</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5 text-right">Account Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50">
                    {users.map((item) => {
                      const isSelf = item.id === currentUser?.id;
                      const isPending = pendingUserIds.has(item.id);

                      return (
                        <tr key={item.id} className="transition-colors hover:bg-blue-50/30">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-slate-900">{item.name}</p>
                            <p className="text-xs text-slate-500">{item.email}</p>
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                                item.role === 'admin'
                                  ? 'bg-purple-500/10 text-purple-700'
                                  : 'bg-blue-500/10 text-blue-700'
                              }`}
                            >
                              {item.role}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 capitalize">
                              {item.currentPlan || 'free'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            {item.isDisabled ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-pink-500/10 px-2.5 py-0.5 text-xs font-semibold text-pink-700">
                                <UserX className="h-3 w-3" />
                                Disabled
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                                <CheckCircle2 className="h-3 w-3" />
                                Active
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {isSelf ? (
                              <span className="text-xs font-medium text-slate-400">
                                Current admin
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleToggleUserStatus(item)}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                  item.isDisabled
                                    ? 'border border-blue-200 bg-blue-500/10 text-blue-700 hover:bg-blue-500/20'
                                    : 'border border-pink-200 bg-pink-500/10 text-pink-700 hover:bg-pink-500/20'
                                }`}
                              >
                                {isPending ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : item.isDisabled ? (
                                  <UserCheck className="h-3.5 w-3.5" />
                                ) : (
                                  <UserX className="h-3.5 w-3.5" />
                                )}
                                <span>{item.isDisabled ? 'Enable' : 'Disable'}</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-blue-100/80 px-5 py-3 text-xs text-slate-600">
                <span>
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} users)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-blue-100 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-blue-50 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= pagination.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-blue-100 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-blue-50 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
