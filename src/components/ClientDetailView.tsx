import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Plus,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, portalApi } from '../lib/api.ts';
import { formatNpr } from '../lib/money.ts';
import {
  DOCUMENT_SLOT_LABELS,
  type AdjustmentEffect,
  type AdjustmentType,
  type ClientDetail,
  type DocumentCategory,
  type DocumentRecord,
  type DocumentReviewStatus,
  type EmployeeRecord,
  type PaymentMethod,
} from '../types/portal.ts';
import {
  DocumentStatusTag,
  PaymentStatusTag,
  ReviewStatusTag,
} from './UiPrimitives.tsx';

const ALL_CATEGORIES: DocumentCategory[] = [
  'passport',
  'citizenship_front',
  'citizenship_back',
  'passport_size',
  'other',
];

export function ClientDetailView({
  clientId,
  user,
  onBack,
  onEditClient,
  onToast,
}: {
  clientId: string;
  user: EmployeeRecord;
  onBack: () => void;
  onEditClient: (client: ClientDetail) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealPassport, setRevealPassport] = useState(false);

  // Payment form
  const today = new Date().toISOString().slice(0, 10);
  const [paymentDate, setPaymentDate] = useState(today);
  const [amountNpr, setAmountNpr] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [remarks, setRemarks] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);

  // Admin Adjustment modal
  const [showAdjModal, setShowAdjModal] = useState(false);
  const [adjType, setAdjType] = useState<AdjustmentType>('refund');
  const [adjEffect, setAdjEffect] = useState<AdjustmentEffect>('deduct');
  const [adjAmountNpr, setAdjAmountNpr] = useState('');
  const [adjRefCode, setAdjRefCode] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [submittingAdj, setSubmittingAdj] = useState(false);

  // Upload progress per slot
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});

  // Private Preview Modal
  const [previewDoc, setPreviewDoc] = useState<{
    doc: DocumentRecord;
    blobUrl: string;
    contentType: string;
  } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

  // Admin Review Modal
  const [reviewDocTarget, setReviewDocTarget] = useState<DocumentRecord | null>(null);
  const [reviewStatus, setReviewStatus] = useState<DocumentReviewStatus>('verified');
  const [reviewNote, setReviewNote] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadClient = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await portalApi.getClient(clientId);
      setClient(res.client);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load client file.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadClient();
  }, [clientId]);

  useEffect(() => {
    return () => {
      if (previewDoc?.blobUrl) {
        URL.revokeObjectURL(previewDoc.blobUrl);
      }
    };
  }, [previewDoc]);

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingPayment(true);
    try {
      await portalApi.addPayment(clientId, {
        paymentDate,
        amountNpr: amountNpr.trim(),
        referenceCode: referenceCode.trim(),
        paymentMethod,
        remarks: remarks.trim() || undefined,
      });
      onToast('success', 'Payment recorded with Reference Code.');
      setAmountNpr('');
      setReferenceCode('');
      setRemarks('');
      await loadClient();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to record payment.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAdj(true);
    try {
      await portalApi.addAdjustment(clientId, {
        type: adjType,
        effect: adjType === 'refund' ? 'deduct' : adjEffect,
        amountNpr: adjAmountNpr.trim(),
        referenceCode: adjRefCode.trim(),
        reason: adjReason.trim(),
      });
      onToast('success', 'Administrator adjustment recorded.');
      setShowAdjModal(false);
      setAdjAmountNpr('');
      setAdjRefCode('');
      setAdjReason('');
      await loadClient();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to record adjustment.');
    } finally {
      setSubmittingAdj(false);
    }
  };

  const handleFileUpload = async (
    category: DocumentCategory,
    fileList: FileList | null
  ) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    for (const file of files) {
      setUploadProgress((prev) => ({ ...prev, [category]: 5 }));
      try {
        await portalApi.uploadDocument(clientId, category, file, (pct) => {
          setUploadProgress((prev) => ({ ...prev, [category]: pct }));
        });
        onToast('success', `${file.name} uploaded securely.`);
        await loadClient();
      } catch (err) {
        onToast('error', err instanceof ApiError ? err.message : 'Document upload failed.');
      } finally {
        setUploadProgress((prev) => {
          const next = { ...prev };
          delete next[category];
          return next;
        });
      }
    }
  };

  const handleOpenPreview = async (doc: DocumentRecord) => {
    setLoadingPreviewId(doc.id);
    try {
      if (previewDoc?.blobUrl) {
        URL.revokeObjectURL(previewDoc.blobUrl);
      }
      const res = await portalApi.fetchPrivateDocumentBlobUrl(clientId, doc.id);
      setPreviewDoc({ doc, blobUrl: res.blobUrl, contentType: res.contentType });
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Unable to preview document.');
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    try {
      await portalApi.downloadPrivateDocument(clientId, doc.id, doc.displayName);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Unable to download document.');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewDocTarget) return;
    setSubmittingReview(true);
    try {
      await portalApi.reviewDocument(clientId, reviewDocTarget.id, {
        reviewStatus,
        reviewNote: reviewNote.trim() || undefined,
      });
      onToast('success', 'Document review status updated.');
      setReviewDocTarget(null);
      setReviewNote('');
      await loadClient();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Failed to update review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-40 rounded-lg bg-slate-200 animate-pulse" />
        <div className="h-44 rounded-xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !client) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Collection List
        </button>
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          {error || 'Client record unavailable.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header & Profile Summary */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Collection List
          </button>

          <button
            type="button"
            onClick={() => onEditClient(client)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Edit3 className="w-4 h-4" />
            Edit Client Info
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono">File Date: {client.fileDate}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Owner: <span className="font-mono font-medium text-slate-800">{client.employeeId}</span> · {client.employeeName}
                </span>
              </div>
              <h2 className="mt-1.5 text-2xl font-semibold text-slate-900">{client.clientName}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-slate-600">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500">Passport:</span>
                  <span className="font-mono font-medium text-slate-900">
                    {revealPassport ? client.passportNumber : client.maskedPassport}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRevealPassport((v) => !v)}
                    aria-label={revealPassport ? 'Mask passport' : 'Reveal passport'}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    {revealPassport ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{client.phoneNumber}</span>
                {client.email && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{client.email}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PaymentStatusTag status={client.paymentStatus} />
              <DocumentStatusTag
                status={client.documentStatus}
                needsReuploadCount={client.needsReuploadCount}
              />
            </div>
          </div>

          {/* 4-column financial summary */}
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Total Collection</p>
              <p className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">
                {formatNpr(client.totalCollectionPaisa)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Total Paid (Net)</p>
              <p className="mt-1 text-lg font-semibold font-mono text-emerald-700 tabular-nums">
                {formatNpr(client.totalPaidPaisa)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Pending Balance</p>
              <p className="mt-1 text-lg font-semibold font-mono text-amber-700 tabular-nums">
                {formatNpr(client.pendingPaisa)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Confirmed Transactions</p>
              <p className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">
                {client.payments.length}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Records Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Payment Records &amp; Reference Codes
            </h3>
            <p className="text-xs text-slate-500">
              Every payment requires a Reference Code. Payments are append-only for employees.
            </p>
          </div>
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setShowAdjModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Admin Refund / Adjustment
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Add Payment Form */}
          <form
            onSubmit={handleAddPayment}
            className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 space-y-3.5 self-start"
          >
            <h4 className="text-sm font-semibold text-slate-900">Record New Payment</h4>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Payment Date *
              </label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Amount (NPR) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amountNpr}
                onChange={(e) => setAmountNpr(e.target.value)}
                placeholder="50000.00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reference Code *
              </label>
              <input
                type="text"
                required
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                placeholder="BANK-REF-2026-001"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Remarks (Optional)
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Installment note"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submittingPayment || client.pendingPaisa === 0}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300"
            >
              <Plus className="w-4 h-4" />
              {submittingPayment
                ? 'Saving...'
                : client.pendingPaisa === 0
                  ? 'Fully Paid'
                  : 'Add Payment'}
            </button>
          </form>

          {/* Payment History Table */}
          <div className="lg:col-span-8 space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Reference Code</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Remarks</th>
                    <th className="px-4 py-3 text-right">Amount (NPR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {client.payments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        No payment transactions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    client.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {p.paymentDate}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-800">
                          {p.referenceCode}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 capitalize">
                          {p.paymentMethod.replace('_', ' ')}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {p.remarks || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatNpr(p.amountPaisa)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {client.adjustments.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-amber-200 bg-amber-50/40">
                <div className="border-b border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-900">
                  Administrator Refunds &amp; Adjustments
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-amber-200 text-amber-900">
                    <tr>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Type</th>
                      <th className="px-4 py-2">Reference Code</th>
                      <th className="px-4 py-2">Reason</th>
                      <th className="px-4 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100">
                    {client.adjustments.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2 font-mono text-slate-700">
                          {a.createdAt.slice(0, 10)}
                        </td>
                        <td className="px-4 py-2 capitalize font-medium text-slate-800">
                          {a.type} ({a.effect === 'deduct' ? '-' : '+'})
                        </td>
                        <td className="px-4 py-2 font-mono text-slate-900">{a.referenceCode}</td>
                        <td className="px-4 py-2 text-slate-700">{a.reason}</td>
                        <td className="px-4 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {a.effect === 'deduct' ? '-' : '+'}
                          {formatNpr(a.amountPaisa)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Private Document Uploads & Review Section */}
      <section className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Private Client Documents
          </h3>
          <p className="text-xs text-slate-500">
            Accepted formats: JPEG, PNG, WebP, PDF (max 10 MB per file). Files are stored privately
            and verified server-side.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ALL_CATEGORIES.map((category) => {
            const slotMeta = DOCUMENT_SLOT_LABELS[category];
            const slotDocs = client.documents.filter((d) => d.category === category);
            const pct = uploadProgress[category];

            return (
              <div
                key={category}
                className={`rounded-xl border border-slate-200 bg-white p-5 space-y-3 ${
                  category === 'other' ? 'md:col-span-2' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold text-slate-900">{slotMeta.title}</h4>
                      <span className="text-xs text-slate-500">
                        · {slotMeta.required ? 'Required' : 'Optional (Multiple)'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{slotMeta.description}</p>
                  </div>

                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    {slotDocs.length > 0 && category !== 'other' ? 'Replace' : 'Upload'}
                    <input
                      type="file"
                      className="sr-only"
                      multiple={category === 'other'}
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => {
                        void handleFileUpload(category, e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {pct !== undefined && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-500">Uploading and verifying signature ({pct}%)...</p>
                  </div>
                )}

                {slotDocs.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
                    {slotMeta.required
                      ? 'Missing required document. Upload JPEG, PNG, WebP, or PDF.'
                      : 'No additional documents uploaded.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {slotDocs.map((doc) => (
                      <div key={doc.id} className="p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-900 truncate">
                                {doc.displayName}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono">
                                {(doc.sizeBytes / 1024).toFixed(1)} KB · {doc.uploadedAt.slice(0, 10)}
                              </p>
                            </div>
                          </div>
                          <ReviewStatusTag status={doc.reviewStatus} />
                        </div>

                        {doc.reviewNote && (
                          <p className="text-xs text-slate-600 bg-slate-50 rounded px-2.5 py-1.5 border border-slate-200">
                            Review note: {doc.reviewNote}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={loadingPreviewId === doc.id}
                            onClick={() => void handleOpenPreview(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {loadingPreviewId === doc.id ? 'Loading...' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownload(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download
                          </button>
                          {user.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewDocTarget(doc);
                                setReviewStatus(
                                  doc.reviewStatus === 'verified' ? 'needs_reupload' : 'verified'
                                );
                                setReviewNote(doc.reviewNote || '');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Review
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Private Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  {previewDoc.doc.displayName}
                </h4>
                <p className="text-xs text-slate-500">
                  Private authenticated preview · {DOCUMENT_SLOT_LABELS[previewDoc.doc.category].title}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownload(previewDoc.doc)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewDoc.blobUrl);
                    setPreviewDoc(null);
                  }}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[420px]">
              {previewDoc.contentType === 'application/pdf' ? (
                <iframe
                  title={previewDoc.doc.displayName}
                  src={previewDoc.blobUrl}
                  className="w-full h-[70vh] rounded border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.blobUrl}
                  alt={previewDoc.doc.displayName}
                  referrerPolicy="no-referrer"
                  className="max-h-[72vh] max-w-full object-contain rounded border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Admin Review Modal */}
      {reviewDocTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Review Document</h3>
              <button
                type="button"
                onClick={() => setReviewDocTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReview} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600">
                File: <span className="font-medium text-slate-900">{reviewDocTarget.displayName}</span>
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Review Decision
                </label>
                <select
                  value={reviewStatus}
                  onChange={(e) => setReviewStatus(e.target.value as DocumentReviewStatus)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="verified">Verified</option>
                  <option value="needs_reupload">Needs Re-upload</option>
                  <option value="pending">Pending Review</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Review Note {reviewStatus === 'needs_reupload' ? '(Required)' : '(Optional)'}
                </label>
                <textarea
                  rows={3}
                  required={reviewStatus === 'needs_reupload'}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Explain if blurry, cropped, or expired..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewDocTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {submittingReview ? 'Saving...' : 'Save Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Adjustment / Refund Modal */}
      {showAdjModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Record Refund or Adjustment
              </h3>
              <button
                type="button"
                onClick={() => setShowAdjModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddAdjustment} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={adjType}
                    onChange={(e) => {
                      const val = e.target.value as AdjustmentType;
                      setAdjType(val);
                      if (val === 'refund') setAdjEffect('deduct');
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="refund">Refund (Deduct)</option>
                    <option value="correction">Correction</option>
                  </select>
                </div>
                {adjType === 'correction' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Effect on Paid
                    </label>
                    <select
                      value={adjEffect}
                      onChange={(e) => setAdjEffect(e.target.value as AdjustmentEffect)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="deduct">Deduct from Paid</option>
                      <option value="add">Add to Paid</option>
                    </select>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Amount (NPR) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={adjAmountNpr}
                  onChange={(e) => setAdjAmountNpr(e.target.value)}
                  placeholder="10000.00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reference Code *
                </label>
                <input
                  type="text"
                  required
                  value={adjRefCode}
                  onChange={(e) => setAdjRefCode(e.target.value)}
                  placeholder="REFUND-2026-001"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Required Reason *
                </label>
                <textarea
                  rows={3}
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Explain the reason for this refund or balance correction..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdjModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAdj}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {submittingAdj ? 'Recording...' : 'Approve & Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
