import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  calculateClientFinancials,
  evaluateDocumentCompleteness,
  maskPassport,
} from '../src/lib/money.ts';
import type {
  AdjustmentEffect,
  AdjustmentRecord,
  AdjustmentType,
  AuditLogRecord,
  ClientDetail,
  ClientDocumentStatus,
  ClientPaymentStatus,
  ClientSummary,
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
  UserRole,
} from '../src/types/portal.ts';
import {
  ALLOWED_MIME_TYPES,
  getExtensionForMime,
  getMaxUploadBytes,
  hashPassword,
  isStrongPassword,
  isValidDateYmd,
  isValidEmail,
  isValidEmployeeId,
  isValidPassport,
  isValidPhone,
  normalizeEmployeeId,
  normalizePassport,
  sanitizeDisplayName,
  signHmacToken,
  validateFileMagicBytes,
  verifyHmacToken,
  verifyPassword,
  type AllowedMimeType,
} from './security.ts';

export class HttpError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface ClientFilters {
  employeeUid?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
  paymentStatus?: ClientPaymentStatus | '';
  documentStatus?: ClientDocumentStatus | '';
  page?: number;
  pageSize?: number;
}

export interface PaginatedClients {
  items: ClientSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateClientInput {
  fileDate: string;
  clientName: string;
  passportNumber: string;
  email?: string;
  phoneNumber: string;
  totalCollectionPaisa: number;
  targetEmployeeUid?: string;
}

export interface UpdateClientInput {
  fileDate?: string;
  clientName?: string;
  passportNumber?: string;
  email?: string | null;
  phoneNumber?: string;
  totalCollectionPaisa?: number;
  targetEmployeeUid?: string;
}

export interface AddPaymentInput {
  paymentDate: string;
  amountPaisa: number;
  referenceCode: string;
  paymentMethod?: PaymentMethod;
  remarks?: string;
}

export interface AddAdjustmentInput {
  type: AdjustmentType;
  effect: AdjustmentEffect;
  amountPaisa: number;
  referenceCode: string;
  reason: string;
}

export interface DownloadedDocument {
  buffer: Buffer;
  contentType: AllowedMimeType;
  displayName: string;
}

const VALID_CATEGORIES = new Set<DocumentCategory>([
  'passport',
  'citizenship_front',
  'citizenship_back',
  'passport_size',
  'other',
]);

function assertValidCategory(cat: string): DocumentCategory {
  if (!VALID_CATEGORIES.has(cat as DocumentCategory)) {
    throw new HttpError(400, 'Invalid document category.');
  }
  return cat as DocumentCategory;
}

function validateClientFields(input: CreateClientInput): {
  fileDate: string;
  clientName: string;
  passportNumber: string;
  email: string | null;
  phoneNumber: string;
  totalCollectionPaisa: number;
} {
  const fileDate = (input.fileDate || '').trim();
  if (!isValidDateYmd(fileDate)) {
    throw new HttpError(400, 'Valid File Date (YYYY-MM-DD) is required.');
  }

  const clientName = (input.clientName || '').trim();
  if (clientName.length < 2 || clientName.length > 140) {
    throw new HttpError(400, 'Client Name must be between 2 and 140 characters.');
  }

  const passportNumber = normalizePassport(input.passportNumber || '');
  if (!isValidPassport(passportNumber)) {
    throw new HttpError(400, 'Passport Number must be 5 to 20 alphanumeric characters.');
  }

  const rawEmail = (input.email || '').trim();
  let email: string | null = null;
  if (rawEmail) {
    if (!isValidEmail(rawEmail)) {
      throw new HttpError(400, 'Please enter a valid client email address.');
    }
    email = rawEmail.toLowerCase();
  }

  const phoneNumber = (input.phoneNumber || '').trim();
  if (!isValidPhone(phoneNumber)) {
    throw new HttpError(400, 'Valid Phone Number is required (Nepal or international format).');
  }

  const totalCollectionPaisa = Math.trunc(Number(input.totalCollectionPaisa));
  if (!Number.isSafeInteger(totalCollectionPaisa) || totalCollectionPaisa < 0) {
    throw new HttpError(400, 'Total Collection Amount must be a non-negative NPR amount.');
  }

  return {
    fileDate,
    clientName,
    passportNumber,
    email,
    phoneNumber,
    totalCollectionPaisa,
  };
}

function buildClientSummary(
  row: {
    id: string;
    employeeUid: string;
    employeeId: string;
    employeeName: string;
    fileDate: string;
    clientName: string;
    passportNumber: string;
    email: string | null;
    phoneNumber: string;
    totalCollectionPaisa: number;
    createdByUid: string;
    createdAt: string;
    updatedAt: string;
  },
  payments: PaymentRecord[],
  adjustments: AdjustmentRecord[],
  documents: DocumentRecord[]
): ClientSummary {
  const financials = calculateClientFinancials(row.totalCollectionPaisa, payments, adjustments);
  const docStats = evaluateDocumentCompleteness(documents);
  return {
    id: row.id,
    employeeUid: row.employeeUid,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    fileDate: row.fileDate,
    clientName: row.clientName,
    maskedPassport: maskPassport(row.passportNumber),
    email: row.email,
    phoneNumber: row.phoneNumber,
    totalCollectionPaisa: row.totalCollectionPaisa,
    totalPaidPaisa: financials.totalPaidPaisa,
    pendingPaisa: financials.pendingPaisa,
    overpaidPaisa: financials.overpaidPaisa,
    paymentStatus: financials.paymentStatus,
    documentStatus: docStats.documentStatus,
    missingSlots: docStats.missingSlots,
    needsReuploadCount: docStats.needsReuploadCount,
    currency: 'NPR',
    createdByUid: row.createdByUid,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function filterClientSummaries(
  summaries: ClientSummary[],
  rawPassportsById: Map<string, string>,
  filters: ClientFilters
): PaginatedClients {
  let list = summaries;

  if (filters.fromDate) {
    list = list.filter((c) => c.fileDate >= filters.fromDate!);
  }
  if (filters.toDate) {
    list = list.filter((c) => c.fileDate <= filters.toDate!);
  }
  if (filters.paymentStatus) {
    list = list.filter((c) => c.paymentStatus === filters.paymentStatus);
  }
  if (filters.documentStatus) {
    list = list.filter((c) => c.documentStatus === filters.documentStatus);
  }
  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    const qNorm = normalizePassport(filters.search);
    list = list.filter((c) => {
      const passport = (rawPassportsById.get(c.id) || '').toUpperCase();
      return (
        c.clientName.toLowerCase().includes(q) ||
        c.employeeName.toLowerCase().includes(q) ||
        c.employeeId.toLowerCase().includes(q) ||
        c.phoneNumber.toLowerCase().includes(q) ||
        (qNorm.length >= 3 && passport.includes(qNorm))
      );
    });
  }

  list.sort((a, b) => {
    if (b.fileDate !== a.fileDate) return b.fileDate.localeCompare(a.fileDate);
    return b.createdAt.localeCompare(a.createdAt);
  });

  const pageSize = Math.min(100, Math.max(1, filters.pageSize || 15));
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, filters.page || 1));
  const start = (page - 1) * pageSize;
  const items = list.slice(start, start + pageSize);

  return { items, total, page, pageSize, totalPages };
}

interface SqlEmployeeRow {
  auth_uid: string;
  employee_id: string;
  employee_name: string;
  login_email: string;
  password_hash: string;
  role: UserRole;
  active: number;
  created_at: string;
  updated_at: string;
}

interface SqlClientRow {
  id: string;
  employee_uid: string;
  employee_id: string;
  file_date: string;
  client_name: string;
  passport_number: string;
  email: string | null;
  phone_number: string;
  total_collection_paisa: number;
  currency: 'NPR';
  document_status: ClientDocumentStatus;
  created_by_uid: string;
  created_at: string;
  updated_at: string;
}

interface SqlPaymentRow {
  id: string;
  client_id: string;
  employee_uid: string;
  amount_paisa: number;
  currency: 'NPR';
  payment_date: string;
  reference_code: string;
  payment_method: PaymentMethod;
  status: 'pending' | 'confirmed' | 'rejected';
  remarks: string;
  created_by_uid: string;
  created_at: string;
}

interface SqlAdjustmentRow {
  id: string;
  client_id: string;
  employee_uid: string;
  type: AdjustmentType;
  effect: AdjustmentEffect;
  amount_paisa: number;
  reference_code: string;
  reason: string;
  created_by_uid: string;
  approved_by_uid: string;
  created_at: string;
}

interface SqlDocumentRow {
  id: string;
  client_id: string;
  employee_uid: string;
  category: DocumentCategory;
  storage_path: string;
  display_name: string;
  content_type: AllowedMimeType;
  size_bytes: number;
  uploaded_by_uid: string;
  uploaded_at: string;
  review_status: DocumentReviewStatus;
  reviewed_by_uid: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  is_active: number;
}

function mapEmployee(r: SqlEmployeeRow): EmployeeRecord {
  return {
    authUid: r.auth_uid,
    employeeId: r.employee_id,
    employeeName: r.employee_name,
    loginEmail: r.login_email,
    role: r.role,
    active: r.active === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapPayment(r: SqlPaymentRow): PaymentRecord {
  return {
    id: r.id,
    clientId: r.client_id,
    employeeUid: r.employee_uid,
    amountPaisa: Number(r.amount_paisa),
    currency: 'NPR',
    paymentDate: r.payment_date,
    referenceCode: r.reference_code,
    paymentMethod: r.payment_method,
    status: r.status,
    remarks: r.remarks || '',
    createdByUid: r.created_by_uid,
    createdAt: r.created_at,
  };
}

function mapAdjustment(r: SqlAdjustmentRow): AdjustmentRecord {
  return {
    id: r.id,
    clientId: r.client_id,
    employeeUid: r.employee_uid,
    type: r.type,
    effect: r.effect,
    amountPaisa: Number(r.amount_paisa),
    referenceCode: r.reference_code,
    reason: r.reason,
    createdByUid: r.created_by_uid,
    approvedByUid: r.approved_by_uid,
    createdAt: r.created_at,
  };
}

function mapDocument(r: SqlDocumentRow): DocumentRecord {
  return {
    id: r.id,
    clientId: r.client_id,
    employeeUid: r.employee_uid,
    category: r.category,
    storagePath: r.storage_path,
    displayName: r.display_name,
    contentType: r.content_type,
    sizeBytes: Number(r.size_bytes),
    uploadedByUid: r.uploaded_by_uid,
    uploadedAt: r.uploaded_at,
    reviewStatus: r.review_status,
    reviewedByUid: r.reviewed_by_uid,
    reviewedAt: r.reviewed_at,
    reviewNote: r.review_note,
    isActive: r.is_active === 1,
  };
}

export class SqlitePortalStore {
  private readonly db: DatabaseSync;

  constructor(dbFilePath?: string) {
    const resolvedPath =
      dbFilePath ||
      process.env.DATABASE_PATH?.trim() ||
      (process.env.VERCEL
        ? '/tmp/worklink.db'
        : path.resolve(process.cwd(), '.data', 'worklink.db'));

    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }

    this.db = new DatabaseSync(resolvedPath, {
      enableForeignKeyConstraints: true,
      timeout: 5000,
    });

    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS employees (
        auth_uid TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL UNIQUE,
        employee_name TEXT NOT NULL,
        login_email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'employee')),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_employees_employee_id ON employees(employee_id);
      CREATE INDEX IF NOT EXISTS idx_employees_role_active ON employees(role, active);

      CREATE TABLE IF NOT EXISTS clients (
        id TEXT PRIMARY KEY,
        employee_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        employee_id TEXT NOT NULL,
        file_date TEXT NOT NULL,
        client_name TEXT NOT NULL,
        passport_number TEXT NOT NULL,
        email TEXT,
        phone_number TEXT NOT NULL,
        total_collection_paisa INTEGER NOT NULL CHECK (total_collection_paisa >= 0),
        currency TEXT NOT NULL DEFAULT 'NPR' CHECK (currency = 'NPR'),
        document_status TEXT NOT NULL DEFAULT 'incomplete' CHECK (document_status IN ('incomplete', 'complete')),
        created_by_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_clients_employee_uid ON clients(employee_uid);
      CREATE INDEX IF NOT EXISTS idx_clients_file_date ON clients(file_date DESC);

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
        employee_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        currency TEXT NOT NULL DEFAULT 'NPR' CHECK (currency = 'NPR'),
        payment_date TEXT NOT NULL,
        reference_code TEXT NOT NULL CHECK (length(trim(reference_code)) > 0),
        payment_method TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (payment_method IN ('cash', 'bank_transfer', 'other')),
        status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'rejected')),
        remarks TEXT NOT NULL DEFAULT '',
        created_by_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_payments_client_id ON payments(client_id);
      CREATE INDEX IF NOT EXISTS idx_payments_employee_uid ON payments(employee_uid);
      CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date DESC);
      CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments(reference_code);

      CREATE TABLE IF NOT EXISTS adjustments (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
        employee_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        type TEXT NOT NULL CHECK (type IN ('refund', 'correction')),
        effect TEXT NOT NULL CHECK (effect IN ('deduct', 'add')),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        reference_code TEXT NOT NULL CHECK (length(trim(reference_code)) > 0),
        reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
        created_by_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        approved_by_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_adjustments_client_id ON adjustments(client_id);

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
        employee_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        category TEXT NOT NULL CHECK (category IN ('passport', 'citizenship_front', 'citizenship_back', 'passport_size', 'other')),
        storage_path TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
        uploaded_by_uid TEXT NOT NULL REFERENCES employees(auth_uid),
        uploaded_at TEXT NOT NULL,
        review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'verified', 'needs_reupload')),
        reviewed_by_uid TEXT REFERENCES employees(auth_uid),
        reviewed_at TEXT,
        review_note TEXT,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_documents_client_cat ON documents(client_id, category, is_active);

      CREATE TABLE IF NOT EXISTS document_blobs (
        document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        content BLOB NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token_hash TEXT PRIMARY KEY,
        auth_uid TEXT NOT NULL REFERENCES employees(auth_uid) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_uid TEXT,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
    `);
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }

  async getSystemStatus(): Promise<SystemStatus> {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM employees WHERE role = 'admin'`)
      .get() as { cnt: number };
    return {
      storageBackend: 'sqlite',
      hasAdmin: Number(row.cnt) > 0,
      maxUploadMb: Math.round(getMaxUploadBytes() / (1024 * 1024)),
      runningOnVercel: Boolean(process.env.VERCEL),
    };
  }

  async writeAuditLog(entry: {
    actorUid: string | null;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_uid, actor_role, action, target_type, target_id, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        entry.actorUid,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        JSON.stringify(entry.metadata || {}),
        new Date().toISOString()
      );
  }

  async bootstrapFirstAdmin(input: {
    employeeId: string;
    employeeName: string;
    email: string;
    password: string;
  }): Promise<{ user: EmployeeRecord; accessToken: string }> {
    const employeeId = normalizeEmployeeId(input.employeeId || 'ADMIN01');
    if (!isValidEmployeeId(employeeId)) {
      throw new HttpError(400, 'Employee ID must be 2-24 alphanumeric characters.');
    }
    const employeeName = (input.employeeName || '').trim();
    if (employeeName.length < 2) {
      throw new HttpError(400, 'Administrator name is required.');
    }
    const email = (input.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      throw new HttpError(400, 'Valid email address is required.');
    }
    if (!isStrongPassword(input.password)) {
      throw new HttpError(
        400,
        'Password must be at least 8 characters and include letters and numbers.'
      );
    }

    const authUid = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    const created = this.runInTransaction(() => {
      const existing = this.db
        .prepare(`SELECT COUNT(*) AS cnt FROM employees WHERE role = 'admin'`)
        .get() as { cnt: number };
      if (Number(existing.cnt) > 0) {
        throw new HttpError(403, 'Administrator account already exists.');
      }

      this.db
        .prepare(
          `INSERT INTO employees (auth_uid, employee_id, employee_name, login_email, password_hash, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'admin', 1, ?, ?)`
        )
        .run(authUid, employeeId, employeeName, email, passwordHash, now, now);

      return this.db
        .prepare(`SELECT * FROM employees WHERE auth_uid = ?`)
        .get(authUid) as unknown as SqlEmployeeRow;
    });

    await this.writeAuditLog({
      actorUid: authUid,
      actorRole: 'admin',
      action: 'admin_bootstrapped',
      targetType: 'employee',
      targetId: authUid,
      metadata: { employeeId },
    });

    const accessToken = signHmacToken({ uid: authUid, role: 'admin' }, 60 * 60 * 12);
    return { user: mapEmployee(created), accessToken };
  }

  async authenticateUser(
    email: string,
    password: string
  ): Promise<{ user: EmployeeRecord; accessToken: string }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const found = this.db
      .prepare(`SELECT * FROM employees WHERE login_email = ?`)
      .get(cleanEmail) as unknown as SqlEmployeeRow | undefined;

    if (!found || !verifyPassword(password || '', found.password_hash)) {
      await this.writeAuditLog({
        actorUid: null,
        actorRole: 'anonymous',
        action: 'login_failed',
        targetType: 'auth',
        targetId: 'redacted',
      });
      throw new HttpError(401, 'Invalid email or password.');
    }

    if (found.active !== 1) {
      await this.writeAuditLog({
        actorUid: found.auth_uid,
        actorRole: found.role,
        action: 'login_blocked_inactive',
        targetType: 'employee',
        targetId: found.auth_uid,
      });
      throw new HttpError(
        403,
        'Your account is deactivated or unavailable. Contact an administrator.'
      );
    }

    await this.writeAuditLog({
      actorUid: found.auth_uid,
      actorRole: found.role,
      action: 'login_success',
      targetType: 'employee',
      targetId: found.auth_uid,
      metadata: { employeeId: found.employee_id },
    });

    const accessToken = signHmacToken({ uid: found.auth_uid, role: found.role }, 60 * 60 * 12);
    return { user: mapEmployee(found), accessToken };
  }

  async verifyAccessToken(token: string): Promise<EmployeeRecord | null> {
    const payload = verifyHmacToken<{ uid: string; role: UserRole; exp: number }>(token);
    if (!payload) return null;
    const emp = this.db
      .prepare(`SELECT * FROM employees WHERE auth_uid = ? AND active = 1`)
      .get(payload.uid) as unknown as SqlEmployeeRow | undefined;
    return emp ? mapEmployee(emp) : null;
  }

  async requestPasswordReset(
    email: string
  ): Promise<{ accepted: boolean; previewResetToken?: string }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const emp = this.db
      .prepare(`SELECT auth_uid, role FROM employees WHERE login_email = ? AND active = 1`)
      .get(cleanEmail) as { auth_uid: string; role: UserRole } | undefined;

    let previewResetToken: string | undefined;
    if (emp) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const nowMs = Date.now();
      this.runInTransaction(() => {
        this.db
          .prepare(`DELETE FROM password_reset_tokens WHERE expires_at <= ? OR auth_uid = ?`)
          .run(nowMs, emp.auth_uid);
        this.db
          .prepare(
            `INSERT INTO password_reset_tokens (token_hash, auth_uid, expires_at) VALUES (?, ?, ?)`
          )
          .run(tokenHash, emp.auth_uid, nowMs + 15 * 60 * 1000);
      });
      previewResetToken = rawToken;
    }

    await this.writeAuditLog({
      actorUid: emp?.auth_uid || null,
      actorRole: emp?.role || 'anonymous',
      action: 'password_reset_requested',
      targetType: 'auth',
      targetId: 'redacted',
    });

    return { accepted: true, previewResetToken };
  }

  async completePasswordReset(token: string, newPassword: string): Promise<void> {
    if (!isStrongPassword(newPassword)) {
      throw new HttpError(
        400,
        'Password must be at least 8 characters and include letters and numbers.'
      );
    }
    const tokenHash = crypto.createHash('sha256').update((token || '').trim()).digest('hex');
    const nowMs = Date.now();

    const updatedEmp = this.runInTransaction(() => {
      const entry = this.db
        .prepare(
          `SELECT token_hash, auth_uid FROM password_reset_tokens WHERE token_hash = ? AND expires_at > ?`
        )
        .get(tokenHash, nowMs) as { token_hash: string; auth_uid: string } | undefined;

      if (!entry) {
        throw new HttpError(400, 'Invalid or expired password reset token.');
      }

      const emp = this.db
        .prepare(`SELECT auth_uid, role, active FROM employees WHERE auth_uid = ?`)
        .get(entry.auth_uid) as { auth_uid: string; role: UserRole; active: number } | undefined;

      if (!emp || emp.active !== 1) {
        throw new HttpError(403, 'Account is unavailable.');
      }

      this.db
        .prepare(`UPDATE employees SET password_hash = ?, updated_at = ? WHERE auth_uid = ?`)
        .run(hashPassword(newPassword), new Date().toISOString(), emp.auth_uid);

      this.db.prepare(`DELETE FROM password_reset_tokens WHERE token_hash = ?`).run(tokenHash);
      return emp;
    });

    await this.writeAuditLog({
      actorUid: updatedEmp.auth_uid,
      actorRole: updatedEmp.role,
      action: 'password_reset_completed',
      targetType: 'employee',
      targetId: updatedEmp.auth_uid,
    });
  }

  async adminResetEmployeePassword(
    admin: EmployeeRecord,
    targetUid: string,
    newPassword: string
  ): Promise<void> {
    if (!isStrongPassword(newPassword)) {
      throw new HttpError(
        400,
        'Password must be at least 8 characters and include letters and numbers.'
      );
    }
    const res = this.db
      .prepare(`UPDATE employees SET password_hash = ?, updated_at = ? WHERE auth_uid = ?`)
      .run(hashPassword(newPassword), new Date().toISOString(), targetUid);

    if (res.changes === 0) {
      throw new HttpError(404, 'Employee not found.');
    }

    await this.writeAuditLog({
      actorUid: admin.authUid,
      actorRole: admin.role,
      action: 'employee_password_reset',
      targetType: 'employee',
      targetId: targetUid,
    });
  }

  async listActiveEmployeeOptions(_admin: EmployeeRecord): Promise<EmployeeRecord[]> {
    const rows = this.db
      .prepare(`SELECT * FROM employees ORDER BY employee_id ASC`)
      .all() as unknown as SqlEmployeeRow[];
    return rows.map(mapEmployee);
  }

  async listEmployeesWithStats(_admin: EmployeeRecord): Promise<EmployeeWithStats[]> {
    const empRows = this.db
      .prepare(`SELECT * FROM employees ORDER BY created_at DESC`)
      .all() as unknown as SqlEmployeeRow[];
    const clientRows = this.db
      .prepare(`SELECT id, employee_uid, total_collection_paisa FROM clients`)
      .all() as Array<{ id: string; employee_uid: string; total_collection_paisa: number }>;
    const payRows = this.db
      .prepare(`SELECT client_id, amount_paisa, status FROM payments`)
      .all() as Array<{
      client_id: string;
      amount_paisa: number;
      status: 'pending' | 'confirmed' | 'rejected';
    }>;
    const adjRows = this.db
      .prepare(`SELECT client_id, amount_paisa, effect FROM adjustments`)
      .all() as Array<{ client_id: string; amount_paisa: number; effect: AdjustmentEffect }>;

    const payByClient = new Map<string, Pick<PaymentRecord, 'amountPaisa' | 'status'>[]>();
    for (const p of payRows) {
      const arr = payByClient.get(p.client_id) || [];
      arr.push({ amountPaisa: Number(p.amount_paisa), status: p.status });
      payByClient.set(p.client_id, arr);
    }

    const adjByClient = new Map<string, Pick<AdjustmentRecord, 'amountPaisa' | 'effect'>[]>();
    for (const a of adjRows) {
      const arr = adjByClient.get(a.client_id) || [];
      arr.push({ amountPaisa: Number(a.amount_paisa), effect: a.effect });
      adjByClient.set(a.client_id, arr);
    }

    return empRows.map((row) => {
      const emp = mapEmployee(row);
      const empClients = clientRows.filter((c) => c.employee_uid === emp.authUid);
      let totalCollectionPaisa = 0;
      let totalPaidPaisa = 0;
      let totalPendingPaisa = 0;

      for (const c of empClients) {
        const col = Number(c.total_collection_paisa);
        const fin = calculateClientFinancials(
          col,
          payByClient.get(c.id) || [],
          adjByClient.get(c.id) || []
        );
        totalCollectionPaisa += col;
        totalPaidPaisa += fin.totalPaidPaisa;
        totalPendingPaisa += fin.pendingPaisa;
      }

      return {
        ...emp,
        clientCount: empClients.length,
        totalCollectionPaisa,
        totalPaidPaisa,
        totalPendingPaisa,
      };
    });
  }

  async createEmployee(
    admin: EmployeeRecord,
    input: { employeeId: string; employeeName: string; email: string; password: string }
  ): Promise<EmployeeRecord> {
    const employeeId = normalizeEmployeeId(input.employeeId || '');
    if (!isValidEmployeeId(employeeId)) {
      throw new HttpError(400, 'Employee ID must be 2-24 letters, numbers, dashes, or underscores.');
    }
    const employeeName = (input.employeeName || '').trim();
    if (employeeName.length < 2 || employeeName.length > 120) {
      throw new HttpError(400, 'Employee Name must be 2-120 characters.');
    }
    const email = (input.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      throw new HttpError(400, 'Valid login email is required.');
    }
    if (!isStrongPassword(input.password)) {
      throw new HttpError(
        400,
        'Password must be at least 8 characters and include letters and numbers.'
      );
    }

    const authUid = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    const created = this.runInTransaction(() => {
      const dupId = this.db
        .prepare(`SELECT auth_uid FROM employees WHERE employee_id = ?`)
        .get(employeeId);
      if (dupId) throw new HttpError(409, 'Employee ID already exists.');

      const dupEmail = this.db
        .prepare(`SELECT auth_uid FROM employees WHERE login_email = ?`)
        .get(email);
      if (dupEmail) throw new HttpError(409, 'Login email already exists.');

      this.db
        .prepare(
          `INSERT INTO employees (auth_uid, employee_id, employee_name, login_email, password_hash, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'employee', 1, ?, ?)`
        )
        .run(authUid, employeeId, employeeName, email, passwordHash, now, now);

      return this.db
        .prepare(`SELECT * FROM employees WHERE auth_uid = ?`)
        .get(authUid) as unknown as SqlEmployeeRow;
    });

    await this.writeAuditLog({
      actorUid: admin.authUid,
      actorRole: admin.role,
      action: 'employee_created',
      targetType: 'employee',
      targetId: authUid,
      metadata: { employeeId, employeeName },
    });

    return mapEmployee(created);
  }

  async updateEmployee(
    admin: EmployeeRecord,
    targetUid: string,
    input: { employeeId?: string; employeeName?: string; active?: boolean }
  ): Promise<EmployeeRecord> {
    const result = this.runInTransaction(() => {
      const existing = this.db
        .prepare(`SELECT * FROM employees WHERE auth_uid = ?`)
        .get(targetUid) as unknown as SqlEmployeeRow | undefined;

      if (!existing) throw new HttpError(404, 'Employee not found.');

      let nextId = existing.employee_id;
      if (input.employeeId !== undefined) {
        nextId = normalizeEmployeeId(input.employeeId);
        if (!isValidEmployeeId(nextId)) {
          throw new HttpError(400, 'Invalid Employee ID format.');
        }
        const dup = this.db
          .prepare(`SELECT auth_uid FROM employees WHERE employee_id = ? AND auth_uid != ?`)
          .get(nextId, targetUid);
        if (dup) throw new HttpError(409, 'Employee ID already exists.');
      }

      let nextName = existing.employee_name;
      if (input.employeeName !== undefined) {
        nextName = input.employeeName.trim();
        if (nextName.length < 2) throw new HttpError(400, 'Employee Name is required.');
      }

      let nextActive = existing.active;
      if (input.active !== undefined) {
        if (existing.role === 'admin' && input.active === false && existing.auth_uid === admin.authUid) {
          throw new HttpError(400, 'You cannot deactivate your own administrator account.');
        }
        nextActive = input.active ? 1 : 0;
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE employees SET employee_id = ?, employee_name = ?, active = ?, updated_at = ? WHERE auth_uid = ?`
        )
        .run(nextId, nextName, nextActive, now, targetUid);

      if (nextId !== existing.employee_id) {
        this.db
          .prepare(`UPDATE clients SET employee_id = ? WHERE employee_uid = ?`)
          .run(nextId, targetUid);
      }

      const updated = this.db
        .prepare(`SELECT * FROM employees WHERE auth_uid = ?`)
        .get(targetUid) as unknown as SqlEmployeeRow;

      return { previousEmployeeId: existing.employee_id, updated };
    });

    await this.writeAuditLog({
      actorUid: admin.authUid,
      actorRole: admin.role,
      action: 'employee_updated',
      targetType: 'employee',
      targetId: targetUid,
      metadata: {
        previousEmployeeId: result.previousEmployeeId,
        newEmployeeId: result.updated.employee_id,
        active: result.updated.active === 1,
      },
    });

    return mapEmployee(result.updated);
  }

  private hydrateAllSummaries(scopeEmployeeUid?: string): {
    summaries: ClientSummary[];
    rawPassports: Map<string, string>;
  } {
    const clientRows = (
      scopeEmployeeUid
        ? this.db
            .prepare(`SELECT * FROM clients WHERE employee_uid = ?`)
            .all(scopeEmployeeUid)
        : this.db.prepare(`SELECT * FROM clients`).all()
    ) as unknown as SqlClientRow[];

    const empRows = this.db
      .prepare(`SELECT auth_uid, employee_id, employee_name FROM employees`)
      .all() as Array<{ auth_uid: string; employee_id: string; employee_name: string }>;

    const payRows = (
      scopeEmployeeUid
        ? this.db
            .prepare(`SELECT * FROM payments WHERE employee_uid = ?`)
            .all(scopeEmployeeUid)
        : this.db.prepare(`SELECT * FROM payments`).all()
    ) as unknown as SqlPaymentRow[];

    const adjRows = (
      scopeEmployeeUid
        ? this.db
            .prepare(`SELECT * FROM adjustments WHERE employee_uid = ?`)
            .all(scopeEmployeeUid)
        : this.db.prepare(`SELECT * FROM adjustments`).all()
    ) as unknown as SqlAdjustmentRow[];

    const docRows = (
      scopeEmployeeUid
        ? this.db
            .prepare(`SELECT * FROM documents WHERE employee_uid = ? AND is_active = 1`)
            .all(scopeEmployeeUid)
        : this.db.prepare(`SELECT * FROM documents WHERE is_active = 1`).all()
    ) as unknown as SqlDocumentRow[];

    const empMap = new Map<string, { employeeId: string; employeeName: string }>();
    for (const e of empRows) {
      empMap.set(e.auth_uid, { employeeId: e.employee_id, employeeName: e.employee_name });
    }

    const payByClient = new Map<string, PaymentRecord[]>();
    for (const p of payRows) {
      const arr = payByClient.get(p.client_id) || [];
      arr.push(mapPayment(p));
      payByClient.set(p.client_id, arr);
    }

    const adjByClient = new Map<string, AdjustmentRecord[]>();
    for (const a of adjRows) {
      const arr = adjByClient.get(a.client_id) || [];
      arr.push(mapAdjustment(a));
      adjByClient.set(a.client_id, arr);
    }

    const docByClient = new Map<string, DocumentRecord[]>();
    for (const d of docRows) {
      const arr = docByClient.get(d.client_id) || [];
      arr.push(mapDocument(d));
      docByClient.set(d.client_id, arr);
    }

    const rawPassports = new Map<string, string>();
    const summaries: ClientSummary[] = [];

    for (const c of clientRows) {
      rawPassports.set(c.id, c.passport_number);
      const emp = empMap.get(c.employee_uid);
      summaries.push(
        buildClientSummary(
          {
            id: c.id,
            employeeUid: c.employee_uid,
            employeeId: emp?.employeeId || c.employee_id,
            employeeName: emp?.employeeName || 'Unknown',
            fileDate: c.file_date,
            clientName: c.client_name,
            passportNumber: c.passport_number,
            email: c.email,
            phoneNumber: c.phone_number,
            totalCollectionPaisa: Number(c.total_collection_paisa),
            createdByUid: c.created_by_uid,
            createdAt: c.created_at,
            updatedAt: c.updated_at,
          },
          payByClient.get(c.id) || [],
          adjByClient.get(c.id) || [],
          docByClient.get(c.id) || []
        )
      );
    }

    return { summaries, rawPassports };
  }

  async listClients(actor: EmployeeRecord, filters: ClientFilters): Promise<PaginatedClients> {
    const scopeUid =
      actor.role === 'admin' ? filters.employeeUid || undefined : actor.authUid;
    const { summaries, rawPassports } = this.hydrateAllSummaries(scopeUid);
    return filterClientSummaries(summaries, rawPassports, filters);
  }

  private verifyClientAccess(actor: EmployeeRecord, clientId: string): SqlClientRow {
    const client = this.db
      .prepare(`SELECT * FROM clients WHERE id = ?`)
      .get(clientId) as unknown as SqlClientRow | undefined;

    if (!client) throw new HttpError(404, 'Client record not found.');
    if (actor.role !== 'admin' && client.employee_uid !== actor.authUid) {
      throw new HttpError(403, 'Access denied to this client record.');
    }
    return client;
  }

  async getClientDetail(actor: EmployeeRecord, clientId: string): Promise<ClientDetail> {
    const c = this.verifyClientAccess(actor, clientId);
    const emp = this.db
      .prepare(`SELECT employee_id, employee_name FROM employees WHERE auth_uid = ?`)
      .get(c.employee_uid) as { employee_id: string; employee_name: string } | undefined;

    const payments = (
      this.db
        .prepare(
          `SELECT * FROM payments WHERE client_id = ? ORDER BY payment_date DESC, created_at DESC`
        )
        .all(c.id) as unknown as SqlPaymentRow[]
    ).map(mapPayment);

    const adjustments = (
      this.db
        .prepare(`SELECT * FROM adjustments WHERE client_id = ? ORDER BY created_at DESC`)
        .all(c.id) as unknown as SqlAdjustmentRow[]
    ).map(mapAdjustment);

    const documents = (
      this.db
        .prepare(
          `SELECT * FROM documents WHERE client_id = ? AND is_active = 1 ORDER BY uploaded_at DESC`
        )
        .all(c.id) as unknown as SqlDocumentRow[]
    ).map(mapDocument);

    const summary = buildClientSummary(
      {
        id: c.id,
        employeeUid: c.employee_uid,
        employeeId: emp?.employee_id || c.employee_id,
        employeeName: emp?.employee_name || 'Unknown',
        fileDate: c.file_date,
        clientName: c.client_name,
        passportNumber: c.passport_number,
        email: c.email,
        phoneNumber: c.phone_number,
        totalCollectionPaisa: Number(c.total_collection_paisa),
        createdByUid: c.created_by_uid,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      },
      payments,
      adjustments,
      documents
    );

    return {
      ...summary,
      passportNumber: c.passport_number,
      payments,
      adjustments,
      documents,
    };
  }

  async createClient(actor: EmployeeRecord, input: CreateClientInput): Promise<ClientDetail> {
    const validated = validateClientFields(input);

    let ownerUid = actor.authUid;
    let ownerEmployeeId = actor.employeeId;

    if (actor.role === 'admin' && input.targetEmployeeUid) {
      const targetEmp = this.db
        .prepare(`SELECT auth_uid, employee_id, active FROM employees WHERE auth_uid = ?`)
        .get(input.targetEmployeeUid) as
        | { auth_uid: string; employee_id: string; active: number }
        | undefined;
      if (!targetEmp || targetEmp.active !== 1) {
        throw new HttpError(400, 'Assigned employee account is invalid or inactive.');
      }
      ownerUid = targetEmp.auth_uid;
      ownerEmployeeId = targetEmp.employee_id;
    }

    const clientId = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO clients (
          id, employee_uid, employee_id, file_date, client_name, passport_number,
          email, phone_number, total_collection_paisa, currency, document_status,
          created_by_uid, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NPR', 'incomplete', ?, ?, ?)`
      )
      .run(
        clientId,
        ownerUid,
        ownerEmployeeId,
        validated.fileDate,
        validated.clientName,
        validated.passportNumber,
        validated.email,
        validated.phoneNumber,
        validated.totalCollectionPaisa,
        actor.authUid,
        now,
        now
      );

    await this.writeAuditLog({
      actorUid: actor.authUid,
      actorRole: actor.role,
      action: 'client_created',
      targetType: 'client',
      targetId: clientId,
      metadata: {
        employeeId: ownerEmployeeId,
        clientName: validated.clientName,
        maskedPassport: maskPassport(validated.passportNumber),
      },
    });

    return this.getClientDetail(actor, clientId);
  }

  async updateClient(
    actor: EmployeeRecord,
    clientId: string,
    input: UpdateClientInput
  ): Promise<ClientDetail> {
    const existing = this.verifyClientAccess(actor, clientId);

    const validated = validateClientFields({
      fileDate: input.fileDate ?? existing.file_date,
      clientName: input.clientName ?? existing.client_name,
      passportNumber: input.passportNumber ?? existing.passport_number,
      email: input.email === null ? '' : input.email ?? existing.email ?? '',
      phoneNumber: input.phoneNumber ?? existing.phone_number,
      totalCollectionPaisa:
        input.totalCollectionPaisa !== undefined
          ? input.totalCollectionPaisa
          : Number(existing.total_collection_paisa),
    });

    let nextEmployeeUid = existing.employee_uid;
    let nextEmployeeId = existing.employee_id;
    let reassigned = false;

    if (actor.role === 'admin' && input.targetEmployeeUid && input.targetEmployeeUid !== existing.employee_uid) {
      const targetEmp = this.db
        .prepare(`SELECT auth_uid, employee_id, active FROM employees WHERE auth_uid = ?`)
        .get(input.targetEmployeeUid) as
        | { auth_uid: string; employee_id: string; active: number }
        | undefined;
      if (!targetEmp || targetEmp.active !== 1) {
        throw new HttpError(400, 'Target employee account is invalid or inactive.');
      }
      nextEmployeeUid = targetEmp.auth_uid;
      nextEmployeeId = targetEmp.employee_id;
      reassigned = true;
    }

    const now = new Date().toISOString();
    this.runInTransaction(() => {
      this.db
        .prepare(
          `UPDATE clients
           SET employee_uid = ?, employee_id = ?, file_date = ?, client_name = ?,
               passport_number = ?, email = ?, phone_number = ?,
               total_collection_paisa = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextEmployeeUid,
          nextEmployeeId,
          validated.fileDate,
          validated.clientName,
          validated.passportNumber,
          validated.email,
          validated.phoneNumber,
          validated.totalCollectionPaisa,
          now,
          clientId
        );

      if (reassigned) {
        this.db
          .prepare(`UPDATE payments SET employee_uid = ? WHERE client_id = ?`)
          .run(nextEmployeeUid, clientId);
        this.db
          .prepare(`UPDATE adjustments SET employee_uid = ? WHERE client_id = ?`)
          .run(nextEmployeeUid, clientId);
        this.db
          .prepare(`UPDATE documents SET employee_uid = ? WHERE client_id = ?`)
          .run(nextEmployeeUid, clientId);
      }
    });

    await this.writeAuditLog({
      actorUid: actor.authUid,
      actorRole: actor.role,
      action: 'client_updated',
      targetType: 'client',
      targetId: clientId,
      metadata: { clientName: validated.clientName, reassigned },
    });

    return this.getClientDetail(actor, clientId);
  }

  async addPayment(
    actor: EmployeeRecord,
    clientId: string,
    input: AddPaymentInput
  ): Promise<PaymentRecord> {
    const paymentDate = (input.paymentDate || '').trim();
    if (!isValidDateYmd(paymentDate)) {
      throw new HttpError(400, 'Valid Payment Date (YYYY-MM-DD) is required.');
    }

    const amountPaisa = Math.trunc(Number(input.amountPaisa));
    if (!Number.isSafeInteger(amountPaisa) || amountPaisa <= 0) {
      throw new HttpError(400, 'Payment amount must be greater than NPR 0.00.');
    }

    const referenceCode = (input.referenceCode || '').trim();
    if (!referenceCode || referenceCode.length > 80) {
      throw new HttpError(400, 'Reference Code is required (max 80 characters).');
    }

    const paymentMethod: PaymentMethod =
      input.paymentMethod === 'cash' || input.paymentMethod === 'other'
        ? input.paymentMethod
        : 'bank_transfer';

    const remarks = (input.remarks || '').trim().slice(0, 300);

    const payment = this.runInTransaction(() => {
      const client = this.verifyClientAccess(actor, clientId);

      const payRows = (
        this.db
          .prepare(`SELECT amount_paisa, status FROM payments WHERE client_id = ?`)
          .all(clientId) as unknown as Array<{
          amount_paisa: number;
          status: 'pending' | 'confirmed' | 'rejected';
        }>
      ).map((p) => ({ amountPaisa: Number(p.amount_paisa), status: p.status }));

      const adjRows = (
        this.db
          .prepare(`SELECT amount_paisa, effect FROM adjustments WHERE client_id = ?`)
          .all(clientId) as unknown as Array<{ amount_paisa: number; effect: AdjustmentEffect }>
      ).map((a) => ({ amountPaisa: Number(a.amount_paisa), effect: a.effect }));

      const currentFin = calculateClientFinancials(
        Number(client.total_collection_paisa),
        payRows,
        adjRows
      );

      if (currentFin.totalPaidPaisa + amountPaisa > Number(client.total_collection_paisa)) {
        throw new HttpError(
          400,
          'Payment exceeds remaining pending balance. Contact an administrator if an adjustment is required.'
        );
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO payments (
            id, client_id, employee_uid, amount_paisa, currency, payment_date,
            reference_code, payment_method, status, remarks, created_by_uid, created_at
          ) VALUES (?, ?, ?, ?, 'NPR', ?, ?, ?, 'confirmed', ?, ?, ?)`
        )
        .run(
          id,
          clientId,
          client.employee_uid,
          amountPaisa,
          paymentDate,
          referenceCode,
          paymentMethod,
          remarks,
          actor.authUid,
          now
        );

      const inserted = this.db
        .prepare(`SELECT * FROM payments WHERE id = ?`)
        .get(id) as unknown as SqlPaymentRow;
      return mapPayment(inserted);
    });

    await this.writeAuditLog({
      actorUid: actor.authUid,
      actorRole: actor.role,
      action: 'payment_recorded',
      targetType: 'payment',
      targetId: payment.id,
      metadata: { clientId, amountPaisa, referenceCode, paymentMethod },
    });

    return payment;
  }

  async addAdjustment(
    admin: EmployeeRecord,
    clientId: string,
    input: AddAdjustmentInput
  ): Promise<AdjustmentRecord> {
    const client = this.verifyClientAccess(admin, clientId);

    const amountPaisa = Math.trunc(Number(input.amountPaisa));
    if (!Number.isSafeInteger(amountPaisa) || amountPaisa <= 0) {
      throw new HttpError(400, 'Adjustment amount must be greater than zero.');
    }
    const referenceCode = (input.referenceCode || '').trim();
    const reason = (input.reason || '').trim();
    if (!referenceCode || !reason) {
      throw new HttpError(400, 'Reference Code and Reason are required for adjustments/refunds.');
    }

    const type: AdjustmentType = input.type === 'refund' ? 'refund' : 'correction';
    const effect: AdjustmentEffect =
      type === 'refund' ? 'deduct' : input.effect === 'add' ? 'add' : 'deduct';

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO adjustments (
          id, client_id, employee_uid, type, effect, amount_paisa,
          reference_code, reason, created_by_uid, approved_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        clientId,
        client.employee_uid,
        type,
        effect,
        amountPaisa,
        referenceCode,
        reason.slice(0, 500),
        admin.authUid,
        admin.authUid,
        now
      );

    const row = this.db
      .prepare(`SELECT * FROM adjustments WHERE id = ?`)
      .get(id) as unknown as SqlAdjustmentRow;

    await this.writeAuditLog({
      actorUid: admin.authUid,
      actorRole: admin.role,
      action: 'adjustment_recorded',
      targetType: 'adjustment',
      targetId: id,
      metadata: { clientId, type, effect, amountPaisa, referenceCode },
    });

    return mapAdjustment(row);
  }

  async listAllPayments(
    actor: EmployeeRecord,
    filters: { employeeUid?: string; search?: string; fromDate?: string; toDate?: string }
  ): Promise<PaymentRecord[]> {
    const clauses: string[] = [];
    const params: Array<string> = [];

    if (actor.role !== 'admin') {
      clauses.push(`p.employee_uid = ?`);
      params.push(actor.authUid);
    } else if (filters.employeeUid) {
      clauses.push(`p.employee_uid = ?`);
      params.push(filters.employeeUid);
    }

    if (filters.fromDate) {
      clauses.push(`p.payment_date >= ?`);
      params.push(filters.fromDate);
    }
    if (filters.toDate) {
      clauses.push(`p.payment_date <= ?`);
      params.push(filters.toDate);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT p.*, c.client_name, e.employee_id, e.employee_name
         FROM payments p
         LEFT JOIN clients c ON c.id = p.client_id
         LEFT JOIN employees e ON e.auth_uid = p.employee_uid
         ${whereSql}
         ORDER BY p.payment_date DESC, p.created_at DESC`
      )
      .all(...params) as unknown as Array<
      SqlPaymentRow & { client_name: string | null; employee_id: string | null; employee_name: string | null }
    >;

    let items: PaymentRecord[] = rows.map((r) => ({
      ...mapPayment(r),
      clientName: r.client_name || 'Client',
      employeeId: r.employee_id || '',
      employeeName: r.employee_name || '',
    }));

    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      items = items.filter(
        (p) =>
          p.referenceCode.toLowerCase().includes(q) ||
          (p.clientName || '').toLowerCase().includes(q) ||
          (p.employeeName || '').toLowerCase().includes(q) ||
          (p.employeeId || '').toLowerCase().includes(q)
      );
    }

    return items;
  }

  async uploadDocumentDirect(
    actor: EmployeeRecord,
    clientId: string,
    categoryInput: DocumentCategory,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number }
  ): Promise<DocumentRecord> {
    const category = assertValidCategory(categoryInput);
    const maxBytes = getMaxUploadBytes();
    if (!file || !file.buffer || file.size <= 0 || file.size > maxBytes) {
      throw new HttpError(
        400,
        `File must be non-empty and at most ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }

    if (!ALLOWED_MIME_TYPES.includes(file.mimetype as AllowedMimeType)) {
      throw new HttpError(400, 'Unsupported file type. Allowed: JPEG, PNG, WebP, PDF.');
    }

    const magicCheck = validateFileMagicBytes(file.buffer, file.mimetype);
    if (!magicCheck.valid || !magicCheck.detectedMime) {
      throw new HttpError(400, 'File signature verification failed. Upload rejected.');
    }

    const ext = getExtensionForMime(magicCheck.detectedMime);
    const docId = crypto.randomUUID();
    const displayName = sanitizeDisplayName(file.originalname);
    const now = new Date().toISOString();

    const doc = this.runInTransaction(() => {
      const client = this.verifyClientAccess(actor, clientId);
      const storagePath = `employees/${client.employee_uid}/clients/${client.id}/${category}/${docId}.${ext}`;

      if (category !== 'other') {
        this.db
          .prepare(
            `UPDATE documents SET is_active = 0 WHERE client_id = ? AND category = ? AND is_active = 1`
          )
          .run(client.id, category);
      }

      this.db
        .prepare(
          `INSERT INTO documents (
            id, client_id, employee_uid, category, storage_path, display_name,
            content_type, size_bytes, uploaded_by_uid, uploaded_at,
            review_status, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1)`
        )
        .run(
          docId,
          client.id,
          client.employee_uid,
          category,
          storagePath,
          displayName,
          magicCheck.detectedMime,
          file.buffer.length,
          actor.authUid,
          now
        );

      this.db
        .prepare(`INSERT INTO document_blobs (document_id, content) VALUES (?, ?)`)
        .run(docId, new Uint8Array(file.buffer));

      const activeDocs = (
        this.db
          .prepare(`SELECT category, is_active, review_status FROM documents WHERE client_id = ? AND is_active = 1`)
          .all(client.id) as Array<{
          category: DocumentCategory;
          is_active: number;
          review_status: DocumentReviewStatus;
        }>
      ).map((d) => ({
        category: d.category,
        isActive: d.is_active === 1,
        reviewStatus: d.review_status,
      }));

      const completeness = evaluateDocumentCompleteness(activeDocs);
      this.db
        .prepare(`UPDATE clients SET document_status = ?, updated_at = ? WHERE id = ?`)
        .run(completeness.documentStatus, now, client.id);

      const inserted = this.db
        .prepare(`SELECT * FROM documents WHERE id = ?`)
        .get(docId) as unknown as SqlDocumentRow;
      return mapDocument(inserted);
    });

    await this.writeAuditLog({
      actorUid: actor.authUid,
      actorRole: actor.role,
      action: 'document_uploaded',
      targetType: 'document',
      targetId: doc.id,
      metadata: {
        clientId,
        category,
        contentType: doc.contentType,
        sizeBytes: doc.sizeBytes,
      },
    });

    return doc;
  }

  async getDocumentFile(
    actor: EmployeeRecord,
    clientId: string,
    docId: string,
    purpose: 'preview' | 'download'
  ): Promise<DownloadedDocument> {
    this.verifyClientAccess(actor, clientId);

    const row = this.db
      .prepare(
        `SELECT d.*, b.content
         FROM documents d
         INNER JOIN document_blobs b ON b.document_id = d.id
         WHERE d.id = ? AND d.client_id = ?`
      )
      .get(docId, clientId) as unknown as
      | (SqlDocumentRow & { content: Uint8Array })
      | undefined;

    if (!row) throw new HttpError(404, 'Document not found.');
    if (actor.role !== 'admin' && row.employee_uid !== actor.authUid) {
      throw new HttpError(403, 'Access denied to this document.');
    }

    await this.writeAuditLog({
      actorUid: actor.authUid,
      actorRole: actor.role,
      action: purpose === 'download' ? 'document_downloaded' : 'document_previewed',
      targetType: 'document',
      targetId: row.id,
      metadata: { clientId, category: row.category },
    });

    return {
      buffer: Buffer.from(row.content),
      contentType: row.content_type,
      displayName: row.display_name,
    };
  }

  async reviewDocument(
    admin: EmployeeRecord,
    clientId: string,
    docId: string,
    input: { reviewStatus: DocumentReviewStatus; reviewNote?: string }
  ): Promise<DocumentRecord> {
    if (
      input.reviewStatus !== 'verified' &&
      input.reviewStatus !== 'needs_reupload' &&
      input.reviewStatus !== 'pending'
    ) {
      throw new HttpError(400, 'Invalid review status.');
    }
    const reviewNote = (input.reviewNote || '').trim().slice(0, 400);
    if (input.reviewStatus === 'needs_reupload' && !reviewNote) {
      throw new HttpError(
        400,
        'Please provide a reason when marking a document as Needs Re-upload.'
      );
    }

    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE documents
         SET review_status = ?, reviewed_by_uid = ?, reviewed_at = ?, review_note = ?
         WHERE id = ? AND client_id = ?`
      )
      .run(input.reviewStatus, admin.authUid, now, reviewNote || null, docId, clientId);

    if (res.changes === 0) throw new HttpError(404, 'Document not found.');

    const updated = this.db
      .prepare(`SELECT * FROM documents WHERE id = ?`)
      .get(docId) as unknown as SqlDocumentRow;

    await this.writeAuditLog({
      actorUid: admin.authUid,
      actorRole: admin.role,
      action: 'document_reviewed',
      targetType: 'document',
      targetId: docId,
      metadata: { clientId, reviewStatus: input.reviewStatus },
    });

    return mapDocument(updated);
  }

  async getDashboard(actor: EmployeeRecord): Promise<DashboardSummary> {
    const scopeUid = actor.role === 'admin' ? undefined : actor.authUid;
    const { summaries } = this.hydrateAllSummaries(scopeUid);
    const recentPayments = await this.listAllPayments(actor, {});

    let totalCollectionPaisa = 0;
    let totalPaidPaisa = 0;
    let totalPendingPaisa = 0;
    let needsReuploadCount = 0;

    for (const c of summaries) {
      totalCollectionPaisa += c.totalCollectionPaisa;
      totalPaidPaisa += c.totalPaidPaisa;
      totalPendingPaisa += c.pendingPaisa;
      needsReuploadCount += c.needsReuploadCount;
    }

    const activeEmpCount =
      actor.role === 'admin'
        ? Number(
            (
              this.db
                .prepare(`SELECT COUNT(*) AS cnt FROM employees WHERE active = 1`)
                .get() as { cnt: number }
            ).cnt
          )
        : 1;

    const sortedClients = [...summaries].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const incompleteClients = sortedClients.filter(
      (c) => c.documentStatus === 'incomplete' || c.needsReuploadCount > 0
    );

    return {
      totalActiveEmployees: activeEmpCount,
      totalClients: summaries.length,
      totalCollectionPaisa,
      totalPaidPaisa,
      totalPendingPaisa,
      incompleteDocumentClientsCount: incompleteClients.length,
      needsReuploadCount,
      recentClients: sortedClients.slice(0, 6),
      recentPayments: recentPayments.slice(0, 6),
      incompleteClients: incompleteClients.slice(0, 8),
    };
  }

  async getReports(
    admin: EmployeeRecord,
    filters: { employeeUid?: string; fromDate?: string; toDate?: string }
  ): Promise<ReportsData> {
    const [empStats, paymentHistory] = await Promise.all([
      this.listEmployeesWithStats(admin),
      this.listAllPayments(admin, filters),
    ]);

    const { summaries } = this.hydrateAllSummaries(filters.employeeUid || undefined);
    let filteredClients = summaries;
    if (filters.fromDate) {
      filteredClients = filteredClients.filter((c) => c.fileDate >= filters.fromDate!);
    }
    if (filters.toDate) {
      filteredClients = filteredClients.filter((c) => c.fileDate <= filters.toDate!);
    }

    const byDate = new Map<
      string,
      {
        fileDate: string;
        clientCount: number;
        totalCollectionPaisa: number;
        totalPaidPaisa: number;
        totalPendingPaisa: number;
      }
    >();

    for (const c of filteredClients) {
      const existing = byDate.get(c.fileDate) || {
        fileDate: c.fileDate,
        clientCount: 0,
        totalCollectionPaisa: 0,
        totalPaidPaisa: 0,
        totalPendingPaisa: 0,
      };
      existing.clientCount += 1;
      existing.totalCollectionPaisa += c.totalCollectionPaisa;
      existing.totalPaidPaisa += c.totalPaidPaisa;
      existing.totalPendingPaisa += c.pendingPaisa;
      byDate.set(c.fileDate, existing);
    }

    return {
      employeeSummaries: filters.employeeUid
        ? empStats.filter((e) => e.authUid === filters.employeeUid)
        : empStats,
      dateSummaries: [...byDate.values()].sort((a, b) => b.fileDate.localeCompare(a.fileDate)),
      paymentHistory,
      incompleteDocuments: filteredClients.filter(
        (c) => c.documentStatus === 'incomplete' || c.needsReuploadCount > 0
      ),
    };
  }

  async listAuditLogs(
    _admin: EmployeeRecord,
    filters: { page?: number; pageSize?: number; action?: string }
  ): Promise<{ items: AuditLogRecord[]; total: number; page: number; totalPages: number }> {
    const pageSize = Math.min(100, Math.max(1, filters.pageSize || 25));
    const whereSql = filters.action ? `WHERE action = ?` : '';
    const countRow = (
      filters.action
        ? this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs ${whereSql}`)
            .get(filters.action)
        : this.db.prepare(`SELECT COUNT(*) AS cnt FROM audit_logs`).get()
    ) as { cnt: number };

    const total = Number(countRow.cnt);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(totalPages, Math.max(1, filters.page || 1));
    const offset = (page - 1) * pageSize;

    const rows = (
      filters.action
        ? this.db
            .prepare(
              `SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`
            )
            .all(filters.action, pageSize, offset)
        : this.db
            .prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?`)
            .all(pageSize, offset)
    ) as unknown as Array<{
      id: string;
      actor_uid: string | null;
      actor_role: string;
      action: string;
      target_type: string;
      target_id: string;
      metadata_json: string;
      created_at: string;
    }>;

    const items: AuditLogRecord[] = rows.map((r) => ({
      id: r.id,
      actorUid: r.actor_uid,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      metadata: JSON.parse(r.metadata_json || '{}') as Record<string, unknown>,
      createdAt: r.created_at,
    }));

    return { items, total, page, totalPages };
  }
}

let cachedStore: SqlitePortalStore | null = null;

export function getPortalStore(): SqlitePortalStore {
  if (!cachedStore) {
    cachedStore = new SqlitePortalStore();
  }
  return cachedStore;
}
