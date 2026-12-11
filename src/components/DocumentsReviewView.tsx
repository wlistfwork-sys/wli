import React, { useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import {
  DOCUMENT_SLOT_LABELS,
  type ClientDocumentStatus,
  type ClientSummary,
  type EmployeeRecord,
} from '../types/portal.ts';
import { DocumentStatusTag, EmptyState, TableSkeleton } from './UiPrimitives.tsx';

export function DocumentsReviewView({
  user,
  onOpenClient,
}: {
  user: EmployeeRecord;
  onOpenClient: (clientId: string) => void;
}) {
  const [filterMode, setFilterMode] = useState<'attention' | 'incomplete' | 'complete' | 'all'>(
    'attention'
  );
  const [employeeUid, setEmployeeUid] = useState('');
  const [employeeOptions, setEmployeeOptions] = useState<EmployeeRecord[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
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
    const docStatus: ClientDocumentStatus | '' =
      filterMode === 'incomplete'
        ? 'incomplete'
        : filterMode === 'complete'
          ? 'complete'
          : '';

    portalApi
      .listClients({
        employeeUid: user.role === 'admin' ? employeeUid : undefined,
        documentStatus: docStatus,
        page: 1,
        pageSize: 100,
      })
      .then((res) => {
        if (!active) return;
        const filtered =
          filterMode === 'attention'
            ? res.items.filter(
                (c) => c.documentStatus === 'incomplete' || c.needsReuploadCount > 0
              )
            : res.items;
        setClients(filtered);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load document queue.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user.role, employeeUid, filterMode]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {user.role === 'admin' ? 'Document Completeness & Review' : 'My Client Documents'}
          </h2>
          <p className="text-sm text-slate-500">
            {user.role === 'admin'
              ? 'Inspect missing required slots, preview private uploads, and mark documents Verified or Needs Re-upload.'
              : 'Track missing document slots or re-upload requests for your client files.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['attention', 'Needs Attention'],
                ['incomplete', 'Incomplete'],
                ['complete', 'Complete'],
                ['all', 'All Files'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterMode === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {user.role === 'admin' && (
            <select
              value={employeeUid}
              onChange={(e) => setEmployeeUid(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Employees</option>
              {employeeOptions.map((emp) => (
                <option key={emp.authUid} value={emp.authUid}>
                  {emp.employeeId} · {emp.employeeName}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error}
        </div>
      ) : clients.length === 0 ? (
        <EmptyState
          title="No files in this document view"
          description="Client files matching the selected document completeness filter will appear here."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">File Date</th>
                <th className="px-4 py-3">Client Name</th>
                {user.role === 'admin' && <th className="px-4 py-3">Employee</th>}
                <th className="px-4 py-3">Missing Required Slots</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {c.fileDate}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    <div>{c.clientName}</div>
                    <div className="text-xs font-mono text-slate-500">{c.maskedPassport}</div>
                  </td>
                  {user.role === 'admin' && (
                    <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                      <span className="font-mono font-semibold">{c.employeeId}</span> ·{' '}
                      {c.employeeName}
                    </td>
                  )}
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {c.missingSlots.length === 0
                      ? 'All 4 required slots uploaded'
                      : c.missingSlots.map((s) => DOCUMENT_SLOT_LABELS[s].title).join(', ')}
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
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {user.role === 'admin' ? 'Review Files' : 'Upload / View'}
                    </button>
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
