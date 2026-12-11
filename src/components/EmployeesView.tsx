import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FolderOpen,
  KeyRound,
  Plus,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import { formatNpr } from '../lib/money.ts';
import type { EmployeeWithStats } from '../types/portal.ts';
import { ConfirmModal, EmptyState, TableSkeleton } from './UiPrimitives.tsx';

export function EmployeesView({
  currentAdminUid,
  onOpenEmployeeCollection,
  onToast,
}: {
  currentAdminUid: string;
  onOpenEmployeeCollection: (employeeUid: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [employees, setEmployees] = useState<EmployeeWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add modal
  const [showAdd, setShowAdd] = useState(false);
  const [newEmpId, setNewEmpId] = useState('');
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<EmployeeWithStats | null>(null);
  const [editEmpId, setEditEmpId] = useState('');
  const [editEmpName, setEditEmpName] = useState('');

  // Password reset modal
  const [resetTarget, setResetTarget] = useState<EmployeeWithStats | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  // Deactivate/Activate confirm
  const [toggleTarget, setToggleTarget] = useState<EmployeeWithStats | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await portalApi.listEmployees();
      setEmployees(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await portalApi.createEmployee({
        employeeId: newEmpId.trim(),
        employeeName: newEmpName.trim(),
        email: newEmail.trim(),
        password: newPassword,
      });
      onToast('success', 'Employee account provisioned successfully.');
      setShowAdd(false);
      setNewEmpId('');
      setNewEmpName('');
      setNewEmail('');
      setNewPassword('');
      await load();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to create employee.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await portalApi.updateEmployee(editing.authUid, {
        employeeId: editEmpId.trim(),
        employeeName: editEmpName.trim(),
      });
      onToast('success', 'Employee profile updated with audit trail.');
      setEditing(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to update employee.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget) return;
    setSaving(true);
    try {
      await portalApi.updateEmployee(toggleTarget.authUid, {
        active: !toggleTarget.active,
      });
      onToast(
        'success',
        toggleTarget.active
          ? `Account deactivated for ${toggleTarget.employeeName}.`
          : `Account reactivated for ${toggleTarget.employeeName}.`
      );
      setToggleTarget(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to update status.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSaving(true);
    try {
      await portalApi.resetEmployeePassword(resetTarget.authUid, resetPassword);
      onToast('success', `Password updated for ${resetTarget.employeeName}.`);
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to reset password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Employee Directory</h2>
          <p className="text-sm text-slate-500">
            Provision employee login accounts and manage Employee ID and Name records.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Employee
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}
        </div>
      ) : employees.length === 0 ? (
        <EmptyState
          title="No employees provisioned"
          description="Add your first employee with a unique Employee ID, Employee Name, and login credentials."
          actionLabel="Add Employee"
          onAction={() => setShowAdd(true)}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Employee ID</th>
                <th className="px-4 py-3">Employee Name</th>
                <th className="px-4 py-3">Account Status</th>
                <th className="px-4 py-3 text-right">Client Files</th>
                <th className="px-4 py-3 text-right">Total Collection</th>
                <th className="px-4 py-3 text-right">Total Paid</th>
                <th className="px-4 py-3 text-right">Total Pending</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <tr key={emp.authUid} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {emp.employeeId}
                    {emp.role === 'admin' && (
                      <span className="ml-2 text-[11px] font-sans font-medium text-blue-700">
                        Admin
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">{emp.employeeName}</td>
                  <td className="px-4 py-3">
                    {emp.active ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5 whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded-md px-2 py-0.5 whitespace-nowrap">
                        <UserX className="w-3.5 h-3.5" />
                        Deactivated
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {emp.clientCount}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                    {formatNpr(emp.totalCollectionPaisa)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                    {formatNpr(emp.totalPaidPaisa)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums whitespace-nowrap">
                    {formatNpr(emp.totalPendingPaisa)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        title="Open Collection List"
                        onClick={() => onOpenEmployeeCollection(emp.authUid)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Files
                      </button>
                      <button
                        type="button"
                        title="Edit Employee ID / Name"
                        onClick={() => {
                          setEditing(emp);
                          setEditEmpId(emp.employeeId);
                          setEditEmpName(emp.employeeName);
                        }}
                        className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Reset Login Password"
                        onClick={() => {
                          setResetTarget(emp);
                          setResetPassword('');
                        }}
                        className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      {emp.authUid !== currentAdminUid && (
                        <button
                          type="button"
                          title={emp.active ? 'Deactivate Account' : 'Reactivate Account'}
                          onClick={() => setToggleTarget(emp)}
                          className={`rounded-md border p-1.5 ${
                            emp.active
                              ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
                              : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {emp.active ? (
                            <UserX className="w-3.5 h-3.5" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Employee Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Provision Employee Account</h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee ID (unique)
                </label>
                <input
                  type="text"
                  required
                  value={newEmpId}
                  onChange={(e) => setNewEmpId(e.target.value)}
                  placeholder="EMP001"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee Name
                </label>
                <input
                  type="text"
                  required
                  value={newEmpName}
                  onChange={(e) => setNewEmpName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500 mb-2">
                  Login Credentials (Security Fields)
                </p>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Login Email
                    </label>
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="employee@worklink.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Initial Password (min. 8 chars, letters + numbers)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {saving ? 'Provisioning...' : 'Create Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Employee Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Edit Employee Profile</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee ID
                </label>
                <input
                  type="text"
                  required
                  value={editEmpId}
                  onChange={(e) => setEditEmpId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee Name
                </label>
                <input
                  type="text"
                  required
                  value={editEmpName}
                  onChange={(e) => setEditEmpName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Reset Employee Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Reset Password · {resetTarget.employeeId}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600">
                Set a new login password for <strong>{resetTarget.employeeName}</strong>.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Password (min. 8 chars, letters + numbers)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {saving ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.active
            ? `Deactivate ${toggleTarget.employeeName}?`
            : `Reactivate ${toggleTarget?.employeeName}?`
        }
        description={
          toggleTarget?.active
            ? 'Deactivated employees are immediately blocked from signing in or accessing records. Existing client files and payment history are preserved.'
            : 'Reactivating restores portal sign-in access for this employee.'
        }
        confirmLabel={toggleTarget?.active ? 'Deactivate Account' : 'Reactivate Account'}
        destructive={Boolean(toggleTarget?.active)}
        loading={saving}
        onConfirm={handleConfirmToggle}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
