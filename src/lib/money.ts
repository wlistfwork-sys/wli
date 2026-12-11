import type {
  AdjustmentRecord,
  ClientDocumentStatus,
  ClientPaymentStatus,
  DocumentCategory,
  DocumentRecord,
  PaymentRecord,
} from '../types/portal.ts';
import { REQUIRED_DOCUMENT_CATEGORIES } from '../types/portal.ts';

/**
 * Parses an NPR amount string or number into integer paisa (100 paisa = 1 NPR).
 * Never uses floating-point arithmetic for monetary accumulation.
 */
export function nprToPaisa(value: string | number): number | null {
  const raw = typeof value === 'number' ? String(value) : value.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return null;
  }
  const [wholePart, fracPart = ''] = raw.split('.');
  const whole = Number.parseInt(wholePart, 10);
  if (!Number.isSafeInteger(whole) || whole < 0) {
    return null;
  }
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const paisa = whole * 100 + Number.parseInt(paddedFrac, 10);
  if (!Number.isSafeInteger(paisa) || paisa < 0) {
    return null;
  }
  return paisa;
}

/**
 * Converts integer paisa to plain NPR decimal string (e.g. "125000.50").
 */
export function paisaToNprDecimal(paisa: number): string {
  const safe = Math.trunc(paisa);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Formats integer paisa cleanly as "NPR 125,000.00" using integer math only.
 */
export function formatNpr(paisa: number): string {
  const safe = Math.trunc(paisa);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const formattedWhole = whole.toLocaleString('en-US');
  return `${sign}NPR ${formattedWhole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Masks sensitive passport numbers for list screens and audit logs.
 */
export function maskPassport(passportNumber: string): string {
  const cleaned = passportNumber.trim();
  if (!cleaned) return '••••';
  if (cleaned.length <= 4) {
    return '•'.repeat(cleaned.length);
  }
  const visibleTail = cleaned.slice(-4);
  return `${'•'.repeat(Math.max(4, cleaned.length - 4))}${visibleTail}`;
}

/**
 * Computes authoritative financial summary from confirmed payments and approved adjustments
 * using integer paisa arithmetic only.
 */
export function calculateClientFinancials(
  totalCollectionPaisa: number,
  payments: Pick<PaymentRecord, 'amountPaisa' | 'status'>[],
  adjustments: Pick<AdjustmentRecord, 'amountPaisa' | 'effect'>[] = []
): {
  totalPaidPaisa: number;
  pendingPaisa: number;
  overpaidPaisa: number;
  paymentStatus: ClientPaymentStatus;
} {
  let confirmedPaymentsPaisa = 0;
  for (const p of payments) {
    if (p.status === 'confirmed') {
      confirmedPaymentsPaisa += Math.trunc(p.amountPaisa);
    }
  }

  let adjustmentDeltaPaisa = 0;
  for (const adj of adjustments) {
    const amt = Math.trunc(adj.amountPaisa);
    if (adj.effect === 'add') {
      adjustmentDeltaPaisa += amt;
    } else {
      adjustmentDeltaPaisa -= amt;
    }
  }

  const netPaidPaisa = Math.max(0, confirmedPaymentsPaisa + adjustmentDeltaPaisa);
  const collection = Math.max(0, Math.trunc(totalCollectionPaisa));
  const pendingPaisa = Math.max(0, collection - netPaidPaisa);
  const overpaidPaisa = Math.max(0, netPaidPaisa - collection);

  let paymentStatus: ClientPaymentStatus = 'unpaid';
  if (collection === 0) {
    paymentStatus = 'fully_paid';
  } else if (netPaidPaisa === 0) {
    paymentStatus = 'unpaid';
  } else if (netPaidPaisa < collection) {
    paymentStatus = 'partially_paid';
  } else {
    paymentStatus = 'fully_paid';
  }

  return {
    totalPaidPaisa: netPaidPaisa,
    pendingPaisa,
    overpaidPaisa,
    paymentStatus,
  };
}

/**
 * Evaluates document slot completeness and review attention counts.
 */
export function evaluateDocumentCompleteness(
  documents: Pick<DocumentRecord, 'category' | 'isActive' | 'reviewStatus'>[]
): {
  documentStatus: ClientDocumentStatus;
  missingSlots: DocumentCategory[];
  needsReuploadCount: number;
} {
  const activeDocs = documents.filter((d) => d.isActive);
  const presentCategories = new Set(activeDocs.map((d) => d.category));
  const missingSlots = REQUIRED_DOCUMENT_CATEGORIES.filter((cat) => !presentCategories.has(cat));
  const needsReuploadCount = activeDocs.filter((d) => d.reviewStatus === 'needs_reupload').length;

  return {
    documentStatus: missingSlots.length === 0 ? 'complete' : 'incomplete',
    missingSlots,
    needsReuploadCount,
  };
}
