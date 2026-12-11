export type UserRole = 'admin' | 'employee';

export type DocumentCategory =
  | 'passport'
  | 'citizenship_front'
  | 'citizenship_back'
  | 'passport_size'
  | 'other';

export type DocumentReviewStatus = 'pending' | 'verified' | 'needs_reupload';

export type PaymentMethod = 'cash' | 'bank_transfer' | 'other';

export type PaymentStatus = 'pending' | 'confirmed' | 'rejected';

export type ClientPaymentStatus = 'unpaid' | 'partially_paid' | 'fully_paid';

export type ClientDocumentStatus = 'complete' | 'incomplete';

export type AdjustmentType = 'refund' | 'correction';
export type AdjustmentEffect = 'deduct' | 'add';

export interface EmployeeRecord {
  authUid: string;
  employeeId: string;
  employeeName: string;
  loginEmail: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeWithStats extends EmployeeRecord {
  clientCount: number;
  totalCollectionPaisa: number;
  totalPaidPaisa: number;
  totalPendingPaisa: number;
}

export interface ClientSummary {
  id: string;
  employeeUid: string;
  employeeId: string;
  employeeName: string;
  fileDate: string;
  clientName: string;
  maskedPassport: string;
  email: string | null;
  phoneNumber: string;
  totalCollectionPaisa: number;
  totalPaidPaisa: number;
  pendingPaisa: number;
  overpaidPaisa: number;
  paymentStatus: ClientPaymentStatus;
  documentStatus: ClientDocumentStatus;
  missingSlots: DocumentCategory[];
  needsReuploadCount: number;
  currency: 'NPR';
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientDetail extends ClientSummary {
  passportNumber: string;
  payments: PaymentRecord[];
  adjustments: AdjustmentRecord[];
  documents: DocumentRecord[];
}

export interface PaymentRecord {
  id: string;
  clientId: string;
  employeeUid: string;
  clientName?: string;
  employeeId?: string;
  employeeName?: string;
  amountPaisa: number;
  currency: 'NPR';
  paymentDate: string;
  referenceCode: string;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  remarks: string;
  createdByUid: string;
  createdAt: string;
}

export interface AdjustmentRecord {
  id: string;
  clientId: string;
  employeeUid: string;
  type: AdjustmentType;
  effect: AdjustmentEffect;
  amountPaisa: number;
  referenceCode: string;
  reason: string;
  createdByUid: string;
  approvedByUid: string;
  createdAt: string;
}

export interface DocumentRecord {
  id: string;
  clientId: string;
  employeeUid: string;
  category: DocumentCategory;
  storagePath: string;
  displayName: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  sizeBytes: number;
  uploadedByUid: string;
  uploadedAt: string;
  reviewStatus: DocumentReviewStatus;
  reviewedByUid: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  isActive: boolean;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardSummary {
  totalActiveEmployees: number;
  totalClients: number;
  totalCollectionPaisa: number;
  totalPaidPaisa: number;
  totalPendingPaisa: number;
  incompleteDocumentClientsCount: number;
  needsReuploadCount: number;
  recentClients: ClientSummary[];
  recentPayments: PaymentRecord[];
  incompleteClients: ClientSummary[];
}

export interface ReportsData {
  employeeSummaries: EmployeeWithStats[];
  dateSummaries: Array<{
    fileDate: string;
    clientCount: number;
    totalCollectionPaisa: number;
    totalPaidPaisa: number;
    totalPendingPaisa: number;
  }>;
  paymentHistory: PaymentRecord[];
  incompleteDocuments: ClientSummary[];
}

export interface SystemStatus {
  storageBackend: 'sqlite';
  hasAdmin: boolean;
  maxUploadMb: number;
  runningOnVercel: boolean;
}

export const REQUIRED_DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'passport',
  'citizenship_front',
  'citizenship_back',
  'passport_size',
];

export const DOCUMENT_SLOT_LABELS: Record<
  DocumentCategory,
  { title: string; required: boolean; description: string }
> = {
  passport: {
    title: 'Passport Photo / Information Page',
    required: true,
    description: 'Clear scan or photo of the passport bio-data page.',
  },
  citizenship_front: {
    title: 'Citizenship Front',
    required: true,
    description: 'Front side of national citizenship certificate.',
  },
  citizenship_back: {
    title: 'Citizenship Back',
    required: true,
    description: 'Back side of national citizenship certificate.',
  },
  passport_size: {
    title: 'Passport-size Photo',
    required: true,
    description: 'Recent studio passport-size photograph.',
  },
  other: {
    title: 'Other Documents',
    required: false,
    description: 'Optional supporting papers such as PPC, offer letters, or receipts (multiple files allowed).',
  },
};
