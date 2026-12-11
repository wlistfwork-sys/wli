import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import { formatNpr } from '../lib/money.ts';
import {
  DOCUMENT_SLOT_LABELS,
  type EmployeeRecord,
  type ReportsData,
} from '../types/portal.ts';
import { DocumentStatusTag, EmptyState, TableSkeleton } from './UiPrimitives.tsx';

export function ReportsView({
  onOpenClient,
  onToast,
}: {
  onOpenClient: (clientId: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [employeeUid, setEmployeeUid] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [employeeOptions, setEmployeeOptions] = useState<EmployeeRecord[]>([]);
  const [data, setData] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    portalApi
      .listEmployeeOptions()
      .then((res) => setEmployeeOptions(res.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    portalApi
      .getReports({
        employeeUid: employeeUid || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      })
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to generate reports.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [employeeUid, fromDate, toDate]);

  const handleExport = async (type: 'clients' | 'payments') => {
    try {
      await portalApi.downloadCsv(type, {
        employeeUid: employeeUid || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      onToast('success', `${type === 'clients' ? 'Clients' : 'Payments'} CSV exported.`);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Administrative Reports</h2>
          <p className="text-sm text-slate-500">
            Employee-wise totals, date-wise summaries, payment references, and document compliance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport('clients')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Clients CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExport('payments')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Payments CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 no-print">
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

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : error || !data ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error || 'Reports unavailable.'}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Print Header */}
          <div className="hidden print-only border-b border-slate-300 pb-4">
            <h1 className="text-xl font-bold text-slate-900">
              WORK LINK INTERNATIONAL PVT. LTD. — Collection &amp; Compliance Report
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Generated on {new Date().toISOString().slice(0, 10)}
            </p>
          </div>

          {/* 1. Employee-wise Summary */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              1. Employee-Wise Collection Summary
            </h3>
            {data.employeeSummaries.length === 0 ? (
              <EmptyState
                title="No employee data"
                description="Provision employees and client files to view employee-wise financial totals."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Employee ID</th>
                      <th className="px-4 py-3">Employee Name</th>
                      <th className="px-4 py-3 text-right">Files</th>
                      <th className="px-4 py-3 text-right">Total Collection</th>
                      <th className="px-4 py-3 text-right">Total Paid</th>
                      <th className="px-4 py-3 text-right">Total Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.employeeSummaries.map((e) => (
                      <tr key={e.authUid}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {e.employeeId}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{e.employeeName}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {e.clientCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatNpr(e.totalCollectionPaisa)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatNpr(e.totalPaidPaisa)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums whitespace-nowrap">
                          {formatNpr(e.totalPendingPaisa)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 2. Date-wise Summary */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              2. Date-Wise Collection Summary
            </h3>
            {data.dateSummaries.length === 0 ? (
              <EmptyState
                title="No date-wise records"
                description="Date summaries are grouped by client File Date."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-4 py-3">File Date</th>
                      <th className="px-4 py-3 text-right">Client Files</th>
                      <th className="px-4 py-3 text-right">Collection</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.dateSummaries.map((d) => (
                      <tr key={d.fileDate}>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700">
                          {d.fileDate}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {d.clientCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatNpr(d.totalCollectionPaisa)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatNpr(d.totalPaidPaisa)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums whitespace-nowrap">
                          {formatNpr(d.totalPendingPaisa)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 3. Payment History with Reference Code */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              3. Client Payment History with Reference Codes
            </h3>
            {data.paymentHistory.length === 0 ? (
              <EmptyState
                title="No payments in selected range"
                description="Payment transactions and reference codes will be listed here."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Payment Date</th>
                      <th className="px-4 py-3">Reference Code</th>
                      <th className="px-4 py-3">Client</th>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3 text-right">Amount (NPR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.paymentHistory.map((p) => (
                      <tr
                        key={p.id}
                        onClick={() => onOpenClient(p.clientId)}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {p.paymentDate}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-800">
                          {p.referenceCode}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{p.clientName}</td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {p.employeeId} · {p.employeeName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatNpr(p.amountPaisa)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 4. Missing / Incomplete Documents Report */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              4. Missing &amp; Incomplete Documents Report
            </h3>
            {data.incompleteDocuments.length === 0 ? (
              <EmptyState
                title="Zero incomplete document files"
                description="All matching client files currently have their required identity documents."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-4 py-3">File Date</th>
                      <th className="px-4 py-3">Client Name</th>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Missing Slots</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.incompleteDocuments.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => onOpenClient(c.id)}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {c.fileDate}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{c.clientName}</td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {c.employeeId} · {c.employeeName}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {c.missingSlots.length > 0
                            ? c.missingSlots.map((s) => DOCUMENT_SLOT_LABELS[s].title).join(', ')
                            : 'Re-upload requested'}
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
        </div>
      )}
    </div>
  );
}
