import React, { useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import { formatNpr } from '../lib/money.ts';
import type { EmployeeRecord, PaymentRecord } from '../types/portal.ts';
import { EmptyState, TableSkeleton } from './UiPrimitives.tsx';

export function PaymentsLedgerView({
  user,
  onOpenClient,
  onToast,
}: {
  user: EmployeeRecord;
  onOpenClient: (clientId: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [employeeUid, setEmployeeUid] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [employeeOptions, setEmployeeOptions] = useState<EmployeeRecord[]>([]);
  const [items, setItems] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user.role === 'admin') {
      portalApi
        .listEmployeeOptions()
        .then((res) => setEmployeeOptions(res.items))
        .catch(() => {});
    }
  }, [user.role]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    portalApi
      .listPayments({
        employeeUid: user.role === 'admin' ? employeeUid : undefined,
        search,
        fromDate,
        toDate,
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load payment records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.role, employeeUid, search, fromDate, toDate]);

  const totalPaisa = items
    .filter((p) => p.status === 'confirmed')
    .reduce((acc, p) => acc + p.amountPaisa, 0);

  const handleExport = async () => {
    try {
      await portalApi.downloadCsv('payments', {
        employeeUid: user.role === 'admin' ? employeeUid : undefined,
        search: search || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      onToast('success', 'Payment history CSV exported.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Payment Records Ledger</h2>
          <p className="text-sm text-slate-500">
            Search confirmed payment transactions by Reference Code, client name, or date range.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-xs text-slate-500">Filtered Total</p>
            <p className="text-sm font-semibold font-mono text-emerald-700 tabular-nums">
              {formatNpr(totalPaisa)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Reference Code or Client..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          {user.role === 'admin' && (
            <select
              value={employeeUid}
              onChange={(e) => setEmployeeUid(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Employees</option>
              {employeeOptions.map((emp) => (
                <option key={emp.authUid} value={emp.authUid}>
                  {emp.employeeId} · {emp.employeeName}
                </option>
              ))}
            </select>
          )}

          <input
            type="date"
            aria-label="From Date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
          />
          <input
            type="date"
            aria-label="To Date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No payment records found"
          description="Open a client collection file to record a payment with its Reference Code."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Payment Date</th>
                <th className="px-4 py-3">Reference Code</th>
                <th className="px-4 py-3">Client Name</th>
                {user.role === 'admin' && <th className="px-4 py-3">Employee</th>}
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Remarks</th>
                <th className="px-4 py-3 text-right">Amount (NPR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => onOpenClient(p.clientId)}
                  className="hover:bg-slate-50 cursor-pointer"
                >
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {p.paymentDate}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-800">
                    {p.referenceCode}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">{p.clientName}</td>
                  {user.role === 'admin' && (
                    <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                      <span className="font-mono font-semibold">{p.employeeId}</span> ·{' '}
                      {p.employeeName}
                    </td>
                  )}
                  <td className="px-4 py-3 text-xs text-slate-600 capitalize">
                    {p.paymentMethod.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{p.remarks || '—'}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                    {formatNpr(p.amountPaisa)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
