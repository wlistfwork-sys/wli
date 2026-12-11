import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import { paisaToNprDecimal } from '../lib/money.ts';
import type { ClientDetail, EmployeeRecord } from '../types/portal.ts';

export function ClientFormModal({
  open,
  user,
  editingClient,
  onClose,
  onSaved,
  onToast,
}: {
  open: boolean;
  user: EmployeeRecord;
  editingClient: ClientDetail | null;
  onClose: () => void;
  onSaved: (client: ClientDetail) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [fileDate, setFileDate] = useState(today);
  const [clientName, setClientName] = useState('');
  const [passportNumber, setPassportNumber] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [totalCollectionNpr, setTotalCollectionNpr] = useState('');
  const [targetEmployeeUid, setTargetEmployeeUid] = useState('');
  const [employeeOptions, setEmployeeOptions] = useState<EmployeeRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingClient) {
      setFileDate(editingClient.fileDate);
      setClientName(editingClient.clientName);
      setPassportNumber(editingClient.passportNumber);
      setEmail(editingClient.email || '');
      setPhoneNumber(editingClient.phoneNumber);
      setTotalCollectionNpr(paisaToNprDecimal(editingClient.totalCollectionPaisa));
      setTargetEmployeeUid(editingClient.employeeUid);
    } else {
      setFileDate(today);
      setClientName('');
      setPassportNumber('');
      setEmail('');
      setPhoneNumber('');
      setTotalCollectionNpr('');
      setTargetEmployeeUid(user.authUid);
    }

    if (user.role === 'admin') {
      portalApi
        .listEmployeeOptions()
        .then((res) => setEmployeeOptions(res.items.filter((e) => e.active)))
        .catch(() => {});
    }
  }, [open, editingClient, user.role, user.authUid, today]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        fileDate,
        clientName: clientName.trim(),
        passportNumber: passportNumber.trim(),
        email: email.trim() || undefined,
        phoneNumber: phoneNumber.trim(),
        totalCollectionNpr: totalCollectionNpr.trim(),
        ...(user.role === 'admin' && targetEmployeeUid ? { targetEmployeeUid } : {}),
      };

      const res = editingClient
        ? await portalApi.updateClient(editingClient.id, {
            ...payload,
            email: email.trim(),
          })
        : await portalApi.createClient(payload);

      onToast(
        'success',
        editingClient ? 'Client collection record updated.' : 'Client collection record created.'
      );
      onSaved(res.client);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save client record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {editingClient ? 'Edit Client Collection Record' : 'Add Client Collection Record'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Paid and pending balances are computed from confirmed payment transactions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                File Date *
              </label>
              <input
                type="date"
                required
                value={fileDate}
                onChange={(e) => setFileDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Total Collection (NPR) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={totalCollectionNpr}
                onChange={(e) => setTotalCollectionNpr(e.target.value)}
                placeholder="150000.00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Client Full Name *
            </label>
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Client full name as on passport"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Passport Number *
              </label>
              <input
                type="text"
                required
                value={passportNumber}
                onChange={(e) => setPassportNumber(e.target.value.toUpperCase())}
                placeholder="PA1234567"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Phone Number *
              </label>
              <input
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+977 98XXXXXXXX"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email Address (Optional)
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@example.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          {user.role === 'admin' ? (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Assigned Employee Owner
              </label>
              <select
                value={targetEmployeeUid}
                onChange={(e) => setTargetEmployeeUid(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {employeeOptions.map((emp) => (
                  <option key={emp.authUid} value={emp.authUid}>
                    {emp.employeeId} — {emp.employeeName}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              Record Owner:{' '}
              <span className="font-mono font-medium text-slate-900">{user.employeeId}</span> ·{' '}
              <span className="font-medium text-slate-900">{user.employeeName}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
            >
              {saving ? 'Saving...' : editingClient ? 'Save Changes' : 'Create Client File'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
