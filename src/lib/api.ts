import type {
  AdjustmentEffect,
  AdjustmentRecord,
  AdjustmentType,
  AuditLogRecord,
  ClientDetail,
  ClientDocumentStatus,
  ClientPaymentStatus,
  DashboardSummary,
  DocumentCategory,
  DocumentRecord,
  DocumentReviewStatus,
  EmployeeRecord,
  EmployeeWithStats,
  PaymentMethod,
  PaymentRecord,
  ReportsData,
  SystemStatus,
} from '../types/portal.ts';
import type { PaginatedClients } from '../../server/store.ts';

let inMemoryAccessToken: string | null = null;

export function setInMemoryToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getInMemoryToken(): string | null {
  return inMemoryAccessToken;
}

export class ApiError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`);
  }

  return data as T;
}

export const portalApi = {
  getHealth(): Promise<SystemStatus & { ok: boolean }> {
    return apiRequest('/api/health');
  },

  bootstrapAdmin(input: {
    employeeId: string;
    employeeName: string;
    email: string;
    password: string;
  }): Promise<{ user: EmployeeRecord; accessToken: string }> {
    return apiRequest('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(email: string, password: string): Promise<{ user: EmployeeRecord; accessToken: string }> {
    return apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  me(): Promise<{ user: EmployeeRecord }> {
    return apiRequest('/api/auth/me');
  },

  logout(): Promise<{ ok: boolean }> {
    return apiRequest('/api/auth/logout', { method: 'POST' });
  },

  forgotPassword(email: string): Promise<{ message: string; previewResetToken?: string }> {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(token: string, newPassword: string): Promise<{ ok: boolean }> {
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
  },

  getDashboard(): Promise<DashboardSummary> {
    return apiRequest('/api/dashboard');
  },

  listEmployees(): Promise<{ items: EmployeeWithStats[] }> {
    return apiRequest('/api/employees');
  },

  listEmployeeOptions(): Promise<{ items: EmployeeRecord[] }> {
    return apiRequest('/api/employees/options');
  },

  createEmployee(input: {
    employeeId: string;
    employeeName: string;
    email: string;
    password: string;
  }): Promise<{ employee: EmployeeRecord }> {
    return apiRequest('/api/employees', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateEmployee(
    uid: string,
    input: { employeeId?: string; employeeName?: string; active?: boolean }
  ): Promise<{ employee: EmployeeRecord }> {
    return apiRequest(`/api/employees/${encodeURIComponent(uid)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  resetEmployeePassword(uid: string, newPassword: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/employees/${encodeURIComponent(uid)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    });
  },

  listClients(params: {
    employeeUid?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
    paymentStatus?: ClientPaymentStatus | '';
    documentStatus?: ClientDocumentStatus | '';
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedClients> {
    const qs = new URLSearchParams();
    if (params.employeeUid) qs.set('employeeUid', params.employeeUid);
    if (params.fromDate) qs.set('fromDate', params.fromDate);
    if (params.toDate) qs.set('toDate', params.toDate);
    if (params.search) qs.set('search', params.search);
    if (params.paymentStatus) qs.set('paymentStatus', params.paymentStatus);
    if (params.documentStatus) qs.set('documentStatus', params.documentStatus);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    return apiRequest(`/api/clients?${qs.toString()}`);
  },

  getClient(clientId: string): Promise<{ client: ClientDetail }> {
    return apiRequest(`/api/clients/${encodeURIComponent(clientId)}`);
  },

  createClient(input: {
    fileDate: string;
    clientName: string;
    passportNumber: string;
    email?: string;
    phoneNumber: string;
    totalCollectionNpr: string;
    targetEmployeeUid?: string;
  }): Promise<{ client: ClientDetail }> {
    return apiRequest('/api/clients', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateClient(
    clientId: string,
    input: {
      fileDate?: string;
      clientName?: string;
      passportNumber?: string;
      email?: string;
      phoneNumber?: string;
      totalCollectionNpr?: string;
      targetEmployeeUid?: string;
    }
  ): Promise<{ client: ClientDetail }> {
    return apiRequest(`/api/clients/${encodeURIComponent(clientId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  listPayments(params: {
    employeeUid?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<{ items: PaymentRecord[] }> {
    const qs = new URLSearchParams();
    if (params.employeeUid) qs.set('employeeUid', params.employeeUid);
    if (params.search) qs.set('search', params.search);
    if (params.fromDate) qs.set('fromDate', params.fromDate);
    if (params.toDate) qs.set('toDate', params.toDate);
    return apiRequest(`/api/payments?${qs.toString()}`);
  },

  addPayment(
    clientId: string,
    input: {
      paymentDate: string;
      amountNpr: string;
      referenceCode: string;
      paymentMethod: PaymentMethod;
      remarks?: string;
    }
  ): Promise<{ payment: PaymentRecord }> {
    return apiRequest(`/api/clients/${encodeURIComponent(clientId)}/payments`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  addAdjustment(
    clientId: string,
    input: {
      type: AdjustmentType;
      effect: AdjustmentEffect;
      amountNpr: string;
      referenceCode: string;
      reason: string;
    }
  ): Promise<{ adjustment: AdjustmentRecord }> {
    return apiRequest(`/api/clients/${encodeURIComponent(clientId)}/adjustments`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async uploadDocument(
    clientId: string,
    category: DocumentCategory,
    file: File,
    onProgress: (percent: number) => void
  ): Promise<DocumentRecord> {
    return new Promise<DocumentRecord>((resolve, reject) => {
      const formData = new FormData();
      formData.append('category', category);
      formData.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/clients/${encodeURIComponent(clientId)}/documents`);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      if (inMemoryAccessToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${inMemoryAccessToken}`);
      }
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          onProgress(Math.min(96, Math.round((evt.loaded / evt.total) * 96)));
        }
      };
      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress(100);
            resolve(parsed.document as DocumentRecord);
          } else {
            reject(new ApiError(xhr.status, parsed.error || 'Document upload failed.'));
          }
        } catch {
          reject(new ApiError(xhr.status, 'Document upload failed.'));
        }
      };
      xhr.onerror = () => reject(new ApiError(0, 'Network error during upload.'));
      xhr.send(formData);
    });
  },

  async fetchPrivateDocumentBlobUrl(
    clientId: string,
    docId: string
  ): Promise<{ blobUrl: string; contentType: string }> {
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryAccessToken) {
      headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    const res = await fetch(
      `/api/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(docId)}/file`,
      { headers, credentials: 'include' }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new ApiError(res.status, errData?.error || 'Unable to load document preview.');
    }
    const blob = await res.blob();
    return {
      blobUrl: URL.createObjectURL(blob),
      contentType: res.headers.get('content-type') || blob.type,
    };
  },

  async downloadPrivateDocument(
    clientId: string,
    docId: string,
    filename: string
  ): Promise<void> {
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryAccessToken) {
      headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    const res = await fetch(
      `/api/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(docId)}/file?download=1`,
      { headers, credentials: 'include' }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new ApiError(res.status, errData?.error || 'Unable to download document.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  reviewDocument(
    clientId: string,
    docId: string,
    input: { reviewStatus: DocumentReviewStatus; reviewNote?: string }
  ): Promise<{ document: DocumentRecord }> {
    return apiRequest(
      `/api/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(docId)}/review`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },

  getReports(params: {
    employeeUid?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<ReportsData> {
    const qs = new URLSearchParams();
    if (params.employeeUid) qs.set('employeeUid', params.employeeUid);
    if (params.fromDate) qs.set('fromDate', params.fromDate);
    if (params.toDate) qs.set('toDate', params.toDate);
    return apiRequest(`/api/reports?${qs.toString()}`);
  },

  async downloadCsv(
    type: 'clients' | 'payments',
    params: Record<string, string | undefined>
  ): Promise<void> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v) qs.set(k, v);
    }
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryAccessToken) {
      headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    const res = await fetch(`/api/export/${type}.csv?${qs.toString()}`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiError(res.status, 'Failed to export CSV.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `worklink-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  listAuditLogs(params: {
    page?: number;
    pageSize?: number;
    action?: string;
  }): Promise<{ items: AuditLogRecord[]; total: number; page: number; totalPages: number }> {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.action) qs.set('action', params.action);
    return apiRequest(`/api/audit-logs?${qs.toString()}`);
  },
};
