import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  calculateClientFinancials,
  formatNpr,
  maskPassport,
  nprToPaisa,
} from '../src/lib/money.ts';
import {
  csvEscape,
  validateFileMagicBytes,
} from '../server/security.ts';
import { HttpError, SqlitePortalStore } from '../server/store.ts';

test('Integer paisa monetary arithmetic prevents floating-point drift', () => {
  const p1 = nprToPaisa('100000.10');
  const p2 = nprToPaisa('0.20');
  assert.equal(p1, 10000010);
  assert.equal(p2, 20);

  const fin = calculateClientFinancials(
    p1! + p2!,
    [
      { amountPaisa: nprToPaisa('50000.15')!, status: 'confirmed' },
      { amountPaisa: nprToPaisa('50000.15')!, status: 'confirmed' },
    ],
    []
  );

  assert.equal(fin.totalPaidPaisa, 10000030);
  assert.equal(fin.pendingPaisa, 0);
  assert.equal(fin.paymentStatus, 'fully_paid');
  assert.equal(formatNpr(fin.totalPaidPaisa), 'NPR 100,000.30');
});

test('Passport masking and CSV formula neutralization', () => {
  assert.equal(maskPassport('PA1234567'), '•••••4567');
  assert.equal(csvEscape('=CMD()'), `"'=CMD()"`);
  assert.equal(csvEscape('+SUM(A1:A2)'), `"'+SUM(A1:A2)"`);
});

test('Magic-byte validation rejects spoofed files and accepts valid PNG/PDF', () => {
  const fakePdf = Buffer.from('NOT_A_REAL_PDF_FILE_CONTENT_12345');
  assert.equal(validateFileMagicBytes(fakePdf, 'application/pdf').valid, false);

  const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj');
  assert.equal(validateFileMagicBytes(validPdf, 'application/pdf').valid, true);

  const validPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  assert.equal(validateFileMagicBytes(validPng, 'image/png').valid, true);
  assert.equal(validateFileMagicBytes(validPng, 'image/jpeg').valid, false);
});

test('RBAC, employee ownership isolation, IDOR protection, payments, and documents', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wli-portal-test-'));
  const store = new SqlitePortalStore(path.join(tempDir, 'test.db'));
  try {

    // 1. Bootstrap first admin (only allowed once)
    const { user: admin } = await store.bootstrapFirstAdmin({
      employeeId: 'ADMIN01',
      employeeName: 'Primary Admin',
      email: 'admin@worklink.test',
      password: 'Password123',
    });
    assert.equal(admin.role, 'admin');

    await assert.rejects(
      () =>
        store.bootstrapFirstAdmin({
          employeeId: 'ADMIN02',
          employeeName: 'Rogue Admin',
          email: 'rogue@worklink.test',
          password: 'Password123',
        }),
      (err: unknown) => err instanceof HttpError && err.statusCode === 403
    );

    // 2. Provision Employee A and Employee B
    const empA = await store.createEmployee(admin, {
      employeeId: 'EMP001',
      employeeName: 'Aarav Sharma',
      email: 'aarav@worklink.test',
      password: 'Password123',
    });
    const empB = await store.createEmployee(admin, {
      employeeId: 'EMP002',
      employeeName: 'Sita Thapa',
      email: 'sita@worklink.test',
      password: 'Password123',
    });

    // 3. Employee A creates client; server enforces EMP001 ownership even if targetEmployeeUid is passed
    const clientA = await store.createClient(empA, {
      fileDate: '2026-12-01',
      clientName: 'Ramesh Adhikari',
      passportNumber: 'NP9988776',
      phoneNumber: '+9779800000001',
      totalCollectionPaisa: nprToPaisa('150000')!,
      targetEmployeeUid: empB.authUid, // ignored for non-admin
    });
    assert.equal(clientA.employeeUid, empA.authUid);
    assert.equal(clientA.employeeId, 'EMP001');

    // 4. IDOR Check: Employee B cannot read, list, update, or pay Employee A's client
    const listB = await store.listClients(empB, {});
    assert.equal(listB.total, 0);

    await assert.rejects(
      () => store.getClientDetail(empB, clientA.id),
      (err: unknown) => err instanceof HttpError && err.statusCode === 403
    );

    await assert.rejects(
      () =>
        store.addPayment(empB, clientA.id, {
          paymentDate: '2026-12-02',
          amountPaisa: 100000,
          referenceCode: 'STEAL-1',
        }),
      (err: unknown) => err instanceof HttpError && err.statusCode === 403
    );

    // 5. Payment Reference Code required & overpayment blocked
    await assert.rejects(
      () =>
        store.addPayment(empA, clientA.id, {
          paymentDate: '2026-12-02',
          amountPaisa: 5000000,
          referenceCode: '   ',
        }),
      (err: unknown) => err instanceof HttpError && err.statusCode === 400
    );

    await store.addPayment(empA, clientA.id, {
      paymentDate: '2026-12-02',
      amountPaisa: nprToPaisa('50000')!,
      referenceCode: 'NABIL-REF-1001',
      paymentMethod: 'bank_transfer',
    });

    await assert.rejects(
      () =>
        store.addPayment(empA, clientA.id, {
          paymentDate: '2026-12-03',
          amountPaisa: nprToPaisa('120000')!, // exceeds 100,000 pending
          referenceCode: 'NABIL-REF-1002',
        }),
      (err: unknown) => err instanceof HttpError && err.statusCode === 400
    );

    // 6. Admin records refund adjustment
    await store.addAdjustment(admin, clientA.id, {
      type: 'refund',
      effect: 'deduct',
      amountPaisa: nprToPaisa('10000')!,
      referenceCode: 'REFUND-01',
      reason: 'Partial fee refund approved',
    });

    const updatedClient = await store.getClientDetail(empA, clientA.id);
    assert.equal(updatedClient.totalPaidPaisa, nprToPaisa('40000'));
    assert.equal(updatedClient.pendingPaisa, nprToPaisa('110000'));
    assert.equal(updatedClient.paymentStatus, 'partially_paid');

    // 7. Private document upload & cross-employee isolation
    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj');
    const doc = await store.uploadDocumentDirect(empA, clientA.id, 'passport', {
      buffer: validPdf,
      originalname: '../evil/passport.pdf',
      mimetype: 'application/pdf',
      size: validPdf.length,
    });
    assert.equal(doc.displayName, 'passport.pdf');

    await assert.rejects(
      () => store.getDocumentFile(empB, clientA.id, doc.id, 'download'),
      (err: unknown) => err instanceof HttpError && err.statusCode === 403
    );

    const downloaded = await store.getDocumentFile(admin, clientA.id, doc.id, 'download');
    assert.equal(downloaded.buffer.equals(validPdf), true);

    // 8. Deactivating employee immediately blocks authentication
    await store.updateEmployee(admin, empA.authUid, { active: false });
    await assert.rejects(
      () => store.authenticateUser('aarav@worklink.test', 'Password123'),
      (err: unknown) => err instanceof HttpError && err.statusCode === 403
    );
  } finally {
    store.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
