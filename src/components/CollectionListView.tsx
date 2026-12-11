import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Plus,
  Search,
} from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import { formatNpr } from '../lib/money.ts';
import type {
  ClientDocumentStatus,
  ClientPaymentStatus,
  ClientSummary,
  EmployeeRecord,
} from '../types/portal.ts';
import {
  DocumentStatusTag,
  EmptyState,
  PaymentStatusTag,
  TableSkeleton,
} from './UiPrimitives.tsx';

export function CollectionListView({
  user,
  initialEmployeeUid = '',
  refreshTrigger,
  onOpenClient,
  onNewClient,
  onToast,
}: {
  user: EmployeeRecord;
  initialEmployeeUid?: string;
  refreshTrigger: number;
  onOpenClient: (clientId: string) => void;
  onNewClient: () => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [employeeUid, setEmployeeUid] = useState(initialEmployeeUid);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<ClientPaymentStatus | ''>('');
  const [documentStatus, setDocumentStatus] = useState<ClientDocumentStatus | ''>('');
  const [page, setPage] = useState(1);

  const [employeeOptions, setEmployeeOptions] = useState<EmployeeRecord[]>([]);
  const [items, setItems] = useState<ClientSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEmployeeUid(initialEmployeeUid);
    setPage(1);
  }, [initialEmployeeUid]);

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
      .listClients({
        employeeUid: user.role === 'admin' ? employeeUid : undefined,
        fromDate,
        toDate,
        search,
        paymentStatus,
        documentStatus,
        page,
        pageSize: 12,
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load collection list.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    user.role,
    employeeUid,
    fromDate,
    toDate,
    search,
    paymentStatus,
    documentStatus,
    page,
    refreshTrigger,
  ]);

  const handleExportCsv = async () => {
    try {
      await portalApi.downloadCsv('clients', {
        employeeUid: user.role === 'admin' ? employeeUid : undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        search: search || undefined,
        paymentStatus: paymentStatus || undefined,
        documentStatus: documentStatus || undefined,
      });
      onToast('success', 'Collection CSV exported.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Export failed.');
    }
  };

  const resetFilters = () => {
    setEmployeeUid('');
    setFromDate('');
    setToDate('');
    setSearch('');
    setPaymentStatus('');
    setDocumentStatus('');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {user.role === 'admin' ? 'Employee-Wise Collection List' : 'My Client Collection List'}
          </h2>
          <p className="text-sm text-slate-500">
            {user.role === 'admin'
              ? 'Filter client collection records by employee, date range, payment status, or document status.'
              : `Showing client files submitted under ${user.employeeId} · ${user.employeeName}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onNewClient}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Client File
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search client name, passport, phone..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          {user.role === 'admin' && (
            <select
              value={employeeUid}
              onChange={(e) => {
                setEmployeeUid(e.target.value);
                setPage(1);
              }}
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

          <select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value as ClientPaymentStatus | '');
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Payment Statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="fully_paid">Fully Paid</option>
          </select>

          <select
            value={documentStatus}
            onChange={(e) => {
              setDocumentStatus(e.target.value as ClientDocumentStatus | '');
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          >
            <option value="">All Document Statuses</option>
            <option value="complete">Complete</option>
            <option value="incomplete">Incomplete</option>
          </select>

          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="From Date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono focus:border-blue-600 focus:outline-none"
            />
            <input
              type="date"
              aria-label="To Date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {(employeeUid || fromDate || toDate || search || paymentStatus || documentStatus) && (
          <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
            <span>{total} matching record(s)</span>
            <button
              type="button"
              onClick={resetFilters}
              className="text-blue-700 hover:text-blue-800 font-medium"
            >
              Clear all filters
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No matching client records"
          description="Try adjusting your search or filter criteria, or add a new client collection file."
          actionLabel="Add Client File"
          onAction={onNewClient}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">File Date</th>
                  <th className="px-4 py-3">Client Name</th>
                  <th className="px-4 py-3">Passport</th>
                  {user.role === 'admin' && <th className="px-4 py-3">Employee</th>}
                  <th className="px-4 py-3 text-right">Total Collection</th>
                  <th className="px-4 py-3 text-right">Paid Amount</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Documents</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {c.fileDate}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div>{c.clientName}</div>
                      <div className="text-xs text-slate-500 font-mono">{c.phoneNumber}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {c.maskedPassport}
                    </td>
                    {user.role === 'admin' && (
                      <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                        <span className="font-mono font-semibold text-slate-900">
                          {c.employeeId}
                        </span>{' '}
                        · {c.employeeName}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                      {formatNpr(c.totalCollectionPaisa)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatNpr(c.totalPaidPaisa)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums whitespace-nowrap">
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
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenClient(c.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Page {page} of {totalPages} · {total} total file(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
