import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { formatNpr, maskPassport, nprToPaisa } from '../src/lib/money.ts';
import type {
  ClientDocumentStatus,
  ClientPaymentStatus,
  DocumentCategory,
  DocumentReviewStatus,
  EmployeeRecord,
} from '../src/types/portal.ts';
import { csvEscape, getMaxUploadBytes } from './security.ts';
import { getPortalStore, HttpError } from './store.ts';

const SESSION_COOKIE = 'wli_session';

interface AuthenticatedRequest extends Request {
  actor?: EmployeeRecord;
}

function getCookieOptions(req: Request) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  };
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  return null;
}

function verifyCsrfIfCookieAuth(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const hasBearer =
    typeof req.headers.authorization === 'string' &&
    req.headers.authorization.startsWith('Bearer ');

  if (!hasBearer && req.cookies?.[SESSION_COOKIE]) {
    const xrw = req.headers['x-requested-with'];
    if (xrw !== 'XMLHttpRequest') {
      res.status(403).json({ error: 'Missing required request verification header.' });
      return;
    }

    const origin = req.headers.origin;
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        const expectedHost =
          (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
        if (expectedHost && originHost !== expectedHost) {
          res.status(403).json({ error: 'Cross-origin request rejected.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid origin header.' });
        return;
      }
    }
  }

  next();
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const store = getPortalStore();
    const actor = await store.verifyAccessToken(token);
    if (!actor) {
      res.status(401).json({ error: 'Session is invalid or expired.' });
      return;
    }
    req.actor = actor;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.actor || req.actor.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function parseAmountToPaisa(bodyVal: unknown, paisaVal: unknown): number {
  if (paisaVal !== undefined && paisaVal !== null && paisaVal !== '') {
    const num = Number(paisaVal);
    if (!Number.isSafeInteger(num)) {
      throw new HttpError(400, 'Invalid monetary amount.');
    }
    return num;
  }
  if (bodyVal !== undefined && bodyVal !== null && bodyVal !== '') {
    const parsed = nprToPaisa(String(bodyVal));
    if (parsed === null) {
      throw new HttpError(400, 'Invalid NPR amount format.');
    }
    return parsed;
  }
  throw new HttpError(400, 'Amount in NPR is required.');
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', verifyCsrfIfCookieAuth);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again shortly.' },
  });

  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many upload requests. Please wait a moment and try again.' },
  });

  const uploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: getMaxUploadBytes(),
      files: 1,
    },
  });

  // Health & System Status (safe non-sensitive metadata)
  app.get('/api/health', async (_req, res, next) => {
    try {
      const store = getPortalStore();
      const status = await store.getSystemStatus();
      res.json({ ok: true, ...status });
    } catch (err) {
      next(err);
    }
  });

  // First-Run Admin Bootstrap (only works when 0 admins exist)
  app.post('/api/auth/bootstrap-admin', authLimiter, async (req, res, next) => {
    try {
      const store = getPortalStore();
      const result = await store.bootstrapFirstAdmin({
        employeeId: String(req.body?.employeeId || ''),
        employeeName: String(req.body?.employeeName || ''),
        email: String(req.body?.email || ''),
        password: String(req.body?.password || ''),
      });
      res.cookie(SESSION_COOKIE, result.accessToken, getCookieOptions(req));
      res.status(201).json({ user: result.user, accessToken: result.accessToken });
    } catch (err) {
      next(err);
    }
  });

  // Login
  app.post('/api/auth/login', authLimiter, async (req, res, next) => {
    try {
      const store = getPortalStore();
      const { email, password } = req.body || {};
      if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
        throw new HttpError(400, 'Email and password are required.');
      }
      const result = await store.authenticateUser(email, password);
      res.cookie(SESSION_COOKIE, result.accessToken, getCookieOptions(req));
      res.json({ user: result.user, accessToken: result.accessToken });
    } catch (err) {
      next(err);
    }
  });

  // Session Check
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.actor });
  });

  // Logout
  app.post('/api/auth/logout', (req, res) => {
    const opts = getCookieOptions(req);
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
      path: '/',
    });
    res.json({ ok: true });
  });

  // Forgot Password / Reset
  app.post('/api/auth/forgot-password', authLimiter, async (req, res, next) => {
    try {
      const store = getPortalStore();
      const result = await store.requestPasswordReset(String(req.body?.email || ''));
      res.json({
        message: 'If an active account matches that email, password recovery instructions have been prepared.',
        ...(result.previewResetToken ? { previewResetToken: result.previewResetToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/reset-password', authLimiter, async (req, res, next) => {
    try {
      const store = getPortalStore();
      await store.completePasswordReset(
        String(req.body?.token || ''),
        String(req.body?.newPassword || '')
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Dashboard
  app.get('/api/dashboard', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const summary = await store.getDashboard(req.actor!);
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  // Employee Management (Admin Only)
  app.get('/api/employees', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const list = await store.listEmployeesWithStats(req.actor!);
      res.json({ items: list });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/employees/options', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const items = await store.listActiveEmployeeOptions(req.actor!);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/employees', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const created = await store.createEmployee(req.actor!, {
        employeeId: String(req.body?.employeeId || ''),
        employeeName: String(req.body?.employeeName || ''),
        email: String(req.body?.email || ''),
        password: String(req.body?.password || ''),
      });
      res.status(201).json({ employee: created });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/employees/:uid', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const updated = await store.updateEmployee(req.actor!, String(req.params.uid), {
        employeeId: req.body?.employeeId !== undefined ? String(req.body.employeeId) : undefined,
        employeeName: req.body?.employeeName !== undefined ? String(req.body.employeeName) : undefined,
        active: req.body?.active !== undefined ? Boolean(req.body.active) : undefined,
      });
      res.json({ employee: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/employees/:uid/reset-password', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      await store.adminResetEmployeePassword(
        req.actor!,
        String(req.params.uid),
        String(req.body?.newPassword || '')
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Clients (Employee-wise Collection List & Detail)
  app.get('/api/clients', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const data = await store.listClients(req.actor!, {
        employeeUid: typeof req.query.employeeUid === 'string' ? req.query.employeeUid : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        paymentStatus: (typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : '') as ClientPaymentStatus | '',
        documentStatus: (typeof req.query.documentStatus === 'string' ? req.query.documentStatus : '') as ClientDocumentStatus | '',
        page: req.query.page ? Number.parseInt(String(req.query.page), 10) : 1,
        pageSize: req.query.pageSize ? Number.parseInt(String(req.query.pageSize), 10) : 15,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/clients', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const totalCollectionPaisa = parseAmountToPaisa(
        req.body?.totalCollectionNpr,
        req.body?.totalCollectionPaisa
      );
      const client = await store.createClient(req.actor!, {
        fileDate: String(req.body?.fileDate || ''),
        clientName: String(req.body?.clientName || ''),
        passportNumber: String(req.body?.passportNumber || ''),
        email: req.body?.email ? String(req.body.email) : undefined,
        phoneNumber: String(req.body?.phoneNumber || ''),
        totalCollectionPaisa,
        targetEmployeeUid:
          req.actor!.role === 'admin' && req.body?.targetEmployeeUid
            ? String(req.body.targetEmployeeUid)
            : undefined,
      });
      res.status(201).json({ client });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/clients/:clientId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const client = await store.getClientDetail(req.actor!, String(req.params.clientId));
      res.json({ client });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/clients/:clientId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      let totalCollectionPaisa: number | undefined;
      if (
        req.body?.totalCollectionNpr !== undefined ||
        req.body?.totalCollectionPaisa !== undefined
      ) {
        totalCollectionPaisa = parseAmountToPaisa(
          req.body?.totalCollectionNpr,
          req.body?.totalCollectionPaisa
        );
      }

      const client = await store.updateClient(req.actor!, String(req.params.clientId), {
        fileDate: req.body?.fileDate !== undefined ? String(req.body.fileDate) : undefined,
        clientName: req.body?.clientName !== undefined ? String(req.body.clientName) : undefined,
        passportNumber:
          req.body?.passportNumber !== undefined ? String(req.body.passportNumber) : undefined,
        email: req.body?.email !== undefined ? String(req.body.email) : undefined,
        phoneNumber: req.body?.phoneNumber !== undefined ? String(req.body.phoneNumber) : undefined,
        totalCollectionPaisa,
        targetEmployeeUid:
          req.actor!.role === 'admin' && req.body?.targetEmployeeUid
            ? String(req.body.targetEmployeeUid)
            : undefined,
      });
      res.json({ client });
    } catch (err) {
      next(err);
    }
  });

  // Payments & Adjustments
  app.get('/api/payments', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const items = await store.listAllPayments(req.actor!, {
        employeeUid: typeof req.query.employeeUid === 'string' ? req.query.employeeUid : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/clients/:clientId/payments', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const amountPaisa = parseAmountToPaisa(req.body?.amountNpr, req.body?.amountPaisa);
      const payment = await store.addPayment(req.actor!, String(req.params.clientId), {
        paymentDate: String(req.body?.paymentDate || ''),
        amountPaisa,
        referenceCode: String(req.body?.referenceCode || ''),
        paymentMethod: req.body?.paymentMethod,
        remarks: req.body?.remarks ? String(req.body.remarks) : undefined,
      });
      res.status(201).json({ payment });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/clients/:clientId/adjustments',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const store = getPortalStore();
        const amountPaisa = parseAmountToPaisa(req.body?.amountNpr, req.body?.amountPaisa);
        const adjustment = await store.addAdjustment(
          req.actor!,
          String(req.params.clientId),
          {
            type: req.body?.type,
            effect: req.body?.effect,
            amountPaisa,
            referenceCode: String(req.body?.referenceCode || ''),
            reason: String(req.body?.reason || ''),
          }
        );
        res.status(201).json({ adjustment });
      } catch (err) {
        next(err);
      }
    }
  );

  // Private Document Upload (Direct Multipart into Node.js Internal SQLite Vault)
  app.post(
    '/api/clients/:clientId/documents',
    requireAuth,
    uploadLimiter,
    uploadMiddleware.single('file'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const store = getPortalStore();
        if (!req.file) {
          throw new HttpError(400, 'Please select a document file to upload.');
        }
        const doc = await store.uploadDocumentDirect(
          req.actor!,
          String(req.params.clientId),
          String(req.body?.category || '') as DocumentCategory,
          req.file
        );
        res.status(201).json({ document: doc });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/clients/:clientId/documents/:docId/file',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const store = getPortalStore();
        const purpose = req.query.download === '1' ? 'download' : 'preview';
        const fileData = await store.getDocumentFile(
          req.actor!,
          String(req.params.clientId),
          String(req.params.docId),
          purpose
        );
        res.setHeader('Content-Type', fileData.contentType);
        res.setHeader('Content-Length', String(fileData.buffer.length));
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const disp = purpose === 'download' ? 'attachment' : 'inline';
        const safeName = fileData.displayName.replace(/["\r\n]/g, '');
        res.setHeader('Content-Disposition', `${disp}; filename="${safeName}"`);
        res.send(fileData.buffer);
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/clients/:clientId/documents/:docId/review',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const store = getPortalStore();
        const doc = await store.reviewDocument(
          req.actor!,
          String(req.params.clientId),
          String(req.params.docId),
          {
            reviewStatus: String(req.body?.reviewStatus || '') as DocumentReviewStatus,
            reviewNote: req.body?.reviewNote ? String(req.body.reviewNote) : undefined,
          }
        );
        res.json({ document: doc });
      } catch (err) {
        next(err);
      }
    }
  );

  // Admin Reports & Role-Scoped CSV Exports
  app.get('/api/reports', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const data = await store.getReports(req.actor!, {
        employeeUid: typeof req.query.employeeUid === 'string' ? req.query.employeeUid : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/export/clients.csv', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const data = await store.listClients(req.actor!, {
        employeeUid: typeof req.query.employeeUid === 'string' ? req.query.employeeUid : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        paymentStatus: (typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : '') as ClientPaymentStatus | '',
        documentStatus: (typeof req.query.documentStatus === 'string' ? req.query.documentStatus : '') as ClientDocumentStatus | '',
        page: 1,
        pageSize: 5000,
      });

      const header = [
        'File Date',
        'Employee ID',
        'Employee Name',
        'Client Name',
        'Passport (Masked)',
        'Phone Number',
        'Total Collection (NPR)',
        'Total Paid (NPR)',
        'Pending (NPR)',
        'Payment Status',
        'Document Status',
      ].map(csvEscape).join(',');

      const rows = data.items.map((c) =>
        [
          c.fileDate,
          c.employeeId,
          c.employeeName,
          c.clientName,
          c.maskedPassport || maskPassport(''),
          c.phoneNumber,
          formatNpr(c.totalCollectionPaisa),
          formatNpr(c.totalPaidPaisa),
          formatNpr(c.pendingPaisa),
          c.paymentStatus,
          c.documentStatus,
        ]
          .map(csvEscape)
          .join(',')
      );

      await store.writeAuditLog({
        actorUid: req.actor!.authUid,
        actorRole: req.actor!.role,
        action: 'export_clients_csv',
        targetType: 'export',
        targetId: 'clients.csv',
        metadata: { rowCount: data.items.length },
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="worklink-clients-collection.csv"');
      res.send([header, ...rows].join('\r\n'));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/export/payments.csv', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const items = await store.listAllPayments(req.actor!, {
        employeeUid: typeof req.query.employeeUid === 'string' ? req.query.employeeUid : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });

      const header = [
        'Payment Date',
        'Reference Code',
        'Client Name',
        'Employee ID',
        'Employee Name',
        'Method',
        'Amount (NPR)',
        'Status',
        'Remarks',
      ].map(csvEscape).join(',');

      const rows = items.map((p) =>
        [
          p.paymentDate,
          p.referenceCode,
          p.clientName || '',
          p.employeeId || '',
          p.employeeName || '',
          p.paymentMethod,
          formatNpr(p.amountPaisa),
          p.status,
          p.remarks,
        ]
          .map(csvEscape)
          .join(',')
      );

      await store.writeAuditLog({
        actorUid: req.actor!.authUid,
        actorRole: req.actor!.role,
        action: 'export_payments_csv',
        targetType: 'export',
        targetId: 'payments.csv',
        metadata: { rowCount: items.length },
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="worklink-payment-history.csv"');
      res.send([header, ...rows].join('\r\n'));
    } catch (err) {
      next(err);
    }
  });

  // Audit Logs (Admin Only)
  app.get('/api/audit-logs', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = getPortalStore();
      const data = await store.listAuditLogs(req.actor!, {
        page: req.query.page ? Number.parseInt(String(req.query.page), 10) : 1,
        pageSize: req.query.pageSize ? Number.parseInt(String(req.query.pageSize), 10) : 25,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized Safe Error Handler (never expose stack traces)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          error: `File exceeds the maximum allowed size (${Math.round(
            getMaxUploadBytes() / (1024 * 1024)
          )} MB).`,
        });
        return;
      }
      res.status(400).json({ error: 'Invalid file upload payload.' });
      return;
    }
    console.error('Unhandled API error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  return app;
}
