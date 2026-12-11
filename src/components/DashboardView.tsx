import React, { useEffect, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { portalApi } from '../lib/api.ts';
import { formatNpr } from '../lib/money.ts';
import type { DashboardSummary, EmployeeRecord } from '../types/portal.ts';
import { DocumentStatusTag, EmptyState, PaymentStatusTag, TableSkeleton } from './UiPrimitives.tsx';

export function DashboardView({
  user,
  onOpenClient,
  onNavigate,
  onNewClient,
}: {
  user: EmployeeRecord;
  onOpenClient: (clientId: string) => void;
  onNavigate: (tab: 'collection' | 'payments' | 'documents' | 'employees') => void;
  onNewClient: () => void;
}) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await portalApi.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <TableSkeleton rows={5} cols={5} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        {error || 'Dashboard unavailable.'}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Live KPI summary row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {user.role === 'admin' ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Active Employees</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
              {data.totalActiveEmployees}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="mt-2 text-xs font-medium text-blue-700 hover:text-blue-800"
            >
              Manage directory
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">My Employee Profile</p>
            <p className="mt-2 text-lg font-semibold text-slate-900 font-mono">
              {user.employeeId}
            </p>
            <p className="mt-1 text-xs text-slate-500 truncate">{user.employeeName}</p>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Client Files</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {data.totalClients}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            {data.incompleteDocumentClientsCount} incomplete docs
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Collection</p>
          <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
            {formatNpr(data.totalCollectionPaisa)}
          </p>
          <p className="mt-2 text-xs text-slate-500">Registered client fees</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Paid</p>
          <p className="mt-2 text-xl font-semibold text-emerald-700 tabular-nums">
            {formatNpr(data.totalPaidPaisa)}
          </p>
          <p className="mt-2 text-xs text-slate-500">Confirmed minus adjustments</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Pending</p>
          <p className="mt-2 text-xl font-semibold text-amber-700 tabular-nums">
            {formatNpr(data.totalPendingPaisa)}
          </p>
          <p className="mt-2 text-xs text-slate-500">Outstanding receivable</p>
        </div>
      </div>

      {/* Recent client submissions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent Client Submissions</h2>
            <p className="text-xs text-slate-500">
              Latest client files with server-computed balances and document completeness.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNewClient}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Client File
            </button>
            <button
              type="button"
              onClick={() => onNavigate('collection')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {data.recentClients.length === 0 ? (
          <EmptyState
            title="No client collection files yet"
            description="Create a client collection record to track fees, payment reference codes, and identity documents."
            actionLabel="Add First Client File"
            onAction={onNewClient}
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">File Date</th>
                  <th className="px-4 py-3">Client Name</th>
                  <th className="px-4 py-3">Passport</th>
                  {user.role === 'admin' && <th className="px-4 py-3">Employee</th>}
                  <th className="px-4 py-3 text-right">Collection</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Documents</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentClients.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onOpenClient(c.id)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {c.fileDate}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{c.clientName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {c.maskedPassport}
                    </td>
                    {user.role === 'admin' && (
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <span className="font-mono text-slate-500">{c.employeeId}</span> ·{' '}
                        {c.employeeName}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                      {formatNpr(c.totalCollectionPaisa)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                      {formatNpr(c.pendingPaisa)}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentStatusTag status={c.paymentStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <DocumentStatusTag
                        status={c.documentStatus}
                        needsReuploadCount={c.needsReuploadCount}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Two-column activity strip: Recent Payments + Missing/Incomplete Docs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Payment Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="text-xs font-medium text-blue-700 hover:text-blue-800"
            >
              All Payments
            </button>
          </div>
          {data.recentPayments.length === 0 ? (
            <EmptyState
              title="No payment transactions recorded"
              description="Payments recorded inside client files with a mandatory Reference Code appear here."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Client</th>
                    <th className="px-4 py-2.5">Reference Code</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentPayments.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onOpenClient(p.clientId)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {p.paymentDate}
                      </td>
                      <td className="px-4 py-2.5 text-slate-900 font-medium truncate max-w-[160px]">
                        {p.clientName}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-blue-800">
                        {p.referenceCode}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatNpr(p.amountPaisa)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Incomplete / Attention Documents
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-blue-700 hover:text-blue-800"
            >
              Document Queue
            </button>
          </div>
          {data.incompleteClients.length === 0 ? (
            <EmptyState
              title="All client files have complete documents"
              description="Files missing required passport, citizenship, or photo slots will be flagged here."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Client</th>
                    <th className="px-4 py-2.5">Missing / Attention</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.incompleteClients.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => onOpenClient(c.id)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900">{c.clientName}</div>
                        <div className="text-xs text-slate-500">
                          {c.employeeId} · {c.fileDate}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {c.missingSlots.length > 0
                          ? `${c.missingSlots.length} required slot(s) missing`
                          : 'Re-upload requested'}
                      </td>
                      <td className="px-4 py-2.5">
                        <DocumentStatusTag
                          status={c.documentStatus}
                          needsReuploadCount={c.needsReuploadCount}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
