import { NpdResetMode, Official, PaymentMethod, Transaction, TxKind } from '../types';

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatNumber(value: number): string {
  const rounded = Math.round(value || 0);
  const abs = Math.abs(rounded);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-${formatted}` : formatted;
}

export function formatRupiah(value: number, withPrefix = true): string {
  const str = formatNumber(value);
  return withPrefix ? `Rp ${str}` : str;
}

export function formatDateId(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parts[2].padStart(2, '0');
  const shortMonth = MONTH_SHORT_ID[monthIdx] || parts[1];
  return `${day} ${shortMonth} ${year}`;
}

export function formatDateLongId(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const longMonth = MONTH_NAMES_ID[monthIdx] || parts[1];
  return `${day} ${longMonth} ${year}`;
}

export function formatOfficialName(official?: Official | null): string {
  if (!official) return '-';
  const parts: string[] = [];
  if (official.frontTitle?.trim()) parts.push(official.frontTitle.trim());
  parts.push(official.fullName.trim());
  const base = parts.join(' ');
  return official.backTitle?.trim() ? `${base}, ${official.backTitle.trim()}` : base;
}

export function formatPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'LS_GAJI':
      return 'LS Gaji';
    case 'LS_BARANG_JASA':
      return 'LS Barang & Jasa';
    case 'UP':
      return 'UP';
    case 'GU':
      return 'GU';
    case 'TU':
      return 'TU';
    case 'NON_BELANJA':
      return 'Non Belanja';
    default:
      return method;
  }
}

export function formatTxKindLabel(kind: TxKind): string {
  switch (kind) {
    case 'NPD_PENERIMAAN':
      return 'Penerimaan NPD';
    case 'BELANJA':
      return 'Pengeluaran Belanja';
    case 'PENERIMAAN_LAIN':
      return 'Penerimaan Lainnya';
    case 'PENGELUARAN_LAIN':
      return 'Pengeluaran Lainnya';
    default:
      return kind;
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getCurrentMonthNumber(): number {
  return new Date().getMonth() + 1;
}

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function generateBkuNumber(
  pattern: string,
  seq: number,
  month: number,
  year: number,
  prefixCode: string,
): string {
  const safeSeq = Math.max(1, Math.round(Number(seq) || 1));
  const safeMonth = Math.min(12, Math.max(1, Math.round(Number(month) || 1)));
  const safeYear = Math.round(Number(year) || new Date().getFullYear());
  const seq3 = String(safeSeq).padStart(3, '0');
  const seq4 = String(safeSeq).padStart(4, '0');
  const seq5 = String(safeSeq).padStart(5, '0');
  const monthStr = String(safeMonth).padStart(2, '0');
  const romanMonth = ROMAN_MONTHS[safeMonth - 1] || monthStr;
  const yearStr = String(safeYear);
  const normalizedPattern = (pattern || '{seq}/{prefix}/BP-GU/{month}/{year}')
    .trim()
    .replace('/BP-GU/07/{month}', '/BP-GU/{month}') || '{seq}/{prefix}/BP-GU/{month}/{year}';
  return normalizedPattern
    .replace(/\{seq5\}/g, seq5)
    .replace(/\{seq4\}/g, seq4)
    .replace(/\{seq3\}/g, seq3)
    .replace(/\{seq\}/g, seq5)
    .replace(/\{prefix\}/g, (prefixCode || '4.05.1.1').trim() || '4.05.1.1')
    .replace(/\{roman_month\}/g, romanMonth)
    .replace(/\{month\}/g, monthStr)
    .replace(/\{year\}/g, yearStr);
}

export function computeNextBkuSequence(params: {
  transactions: Transaction[];
  fiscalYearId: string;
  month: number;
  pattern: string;
  resetMode?: NpdResetMode;
  startSeq?: number;
}): number {
  const { transactions, fiscalYearId, month, pattern, resetMode = 'YEARLY', startSeq = 1 } = params;
  const minSeq = Math.max(1, Math.round(Number(startSeq) || 1));
  const matchingBkus = transactions.filter((t) => {
    if (!t.bkuNumber || !t.bkuNumber.trim()) return false;
    if (fiscalYearId && t.fiscalYearId !== fiscalYearId) return false;
    if (resetMode === 'MONTHLY' && Number(t.month) !== Number(month)) return false;
    return true;
  });

  if (matchingBkus.length === 0) {
    return minSeq;
  }

  let maxFoundSeq = 0;
  try {
    const normalizedPattern = (pattern || '{seq}/{prefix}/BP-GU/{month}/{year}')
      .trim()
      .replace('/BP-GU/07/{month}', '/BP-GU/{month}') || '{seq}/{prefix}/BP-GU/{month}/{year}';
    const escaped = normalizedPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexStr = escaped
      .replace(/\\\{seq(?:3|4|5)?\\\}/g, '(\\d+)')
      .replace(/\\\{(?:prefix|roman_month|month|year)\\\}/g, '[^/\\s]+');
    const seqRegex = new RegExp(`^${regexStr}$`);
    matchingBkus.forEach((t) => {
      const val = (t.bkuNumber || '').trim();
      const m = val.match(seqRegex);
      if (m && m[1]) {
        const parsed = parseInt(m[1], 10);
        if (Number.isFinite(parsed) && parsed > maxFoundSeq) {
          maxFoundSeq = parsed;
        }
      } else {
        const firstPart = val.split('/')[0];
        if (/^\d+$/.test(firstPart)) {
          const parsed = parseInt(firstPart, 10);
          if (Number.isFinite(parsed) && parsed > maxFoundSeq) {
            maxFoundSeq = parsed;
          }
        }
      }
    });
  } catch {
    matchingBkus.forEach((t) => {
      const firstPart = (t.bkuNumber || '').trim().split('/')[0];
      if (/^\d+$/.test(firstPart)) {
        const parsed = parseInt(firstPart, 10);
        if (Number.isFinite(parsed) && parsed > maxFoundSeq) {
          maxFoundSeq = parsed;
        }
      }
    });
  }

  return Math.max(minSeq, maxFoundSeq + 1, matchingBkus.length + minSeq);
}

export function formatNpdMethodToken(method?: PaymentMethod): string {
  switch (method) {
    case 'LS_GAJI':
    case 'LS_BARANG_JASA':
      return 'LS';
    case 'UP':
      return 'UP';
    case 'TU':
      return 'TU';
    case 'GU':
    default:
      return 'GU';
  }
}

export function generateNpdNumber(
  pattern: string,
  seq: number,
  month: number,
  year: number,
  prefixCode: string,
  paymentMethod?: PaymentMethod,
): string {
  const safeSeq = Math.max(1, Math.round(Number(seq) || 1));
  const safeMonth = Math.min(12, Math.max(1, Math.round(Number(month) || 1)));
  const safeYear = Math.round(Number(year) || new Date().getFullYear());
  const seq3 = String(safeSeq).padStart(3, '0');
  const seq4 = String(safeSeq).padStart(4, '0');
  const seq5 = String(safeSeq).padStart(5, '0');
  const monthStr = String(safeMonth).padStart(2, '0');
  const romanMonth = ROMAN_MONTHS[safeMonth - 1] || monthStr;
  const methodToken = formatNpdMethodToken(paymentMethod);
  const resolvedPattern = (pattern || 'NPD/{month}/{year}/{seq}').trim() || 'NPD/{month}/{year}/{seq}';

  return resolvedPattern
    .replace(/\{seq5\}/g, seq5)
    .replace(/\{seq4\}/g, seq4)
    .replace(/\{seq3\}/g, seq3)
    .replace(/\{seq\}/g, seq3)
    .replace(/\{prefix\}/g, (prefixCode || '4.05.1.1').trim() || '4.05.1.1')
    .replace(/\{method\}/g, methodToken)
    .replace(/\{roman_month\}/g, romanMonth)
    .replace(/\{month\}/g, monthStr)
    .replace(/\{year\}/g, String(safeYear));
}

export function computeNextNpdSequence(params: {
  transactions: Transaction[];
  fiscalYearId: string;
  month: number;
  pattern: string;
  resetMode?: NpdResetMode;
  startSeq?: number;
}): number {
  const { transactions, fiscalYearId, month, pattern, resetMode = 'MONTHLY', startSeq = 1 } = params;
  const minSeq = Math.max(1, Math.round(Number(startSeq) || 1));
  const matchingNpds = transactions.filter((t) => {
    if (t.txKind !== 'NPD_PENERIMAAN') return false;
    if (fiscalYearId && t.fiscalYearId !== fiscalYearId) return false;
    if (resetMode === 'MONTHLY' && Number(t.month) !== Number(month)) return false;
    return true;
  });

  if (matchingNpds.length === 0) {
    return minSeq;
  }

  let maxFoundSeq = 0;
  try {
    const resolvedPattern = (pattern || 'NPD/{month}/{year}/{seq}').trim() || 'NPD/{month}/{year}/{seq}';
    const escaped = resolvedPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexStr = escaped
      .replace(/\\\{seq(?:3|4|5)?\\\}/g, '(\\d+)')
      .replace(/\\\{(?:prefix|method|roman_month|month|year)\\\}/g, '[^/\\s]+');
    const seqRegex = new RegExp(`^${regexStr}$`);
    matchingNpds.forEach((t) => {
      const m = (t.txNumber || '').trim().match(seqRegex);
      if (m && m[1]) {
        const parsed = parseInt(m[1], 10);
        if (Number.isFinite(parsed) && parsed > maxFoundSeq) {
          maxFoundSeq = parsed;
        }
      }
    });
  } catch {
    // Fallback to count-based sequence if regex construction fails
  }

  return Math.max(minSeq, maxFoundSeq + 1, matchingNpds.length + minSeq);
}

function terbilangSegment(n: number): string {
  const satuan = [
    '',
    'satu',
    'dua',
    'tiga',
    'empat',
    'lima',
    'enam',
    'tujuh',
    'delapan',
    'sembilan',
    'sepuluh',
    'sebelas',
  ];
  if (n < 12) return satuan[n];
  if (n < 20) return `${terbilangSegment(n - 10)} belas`;
  if (n < 100) return `${terbilangSegment(Math.floor(n / 10))} puluh ${terbilangSegment(n % 10)}`.trim();
  if (n < 200) return `seratus ${terbilangSegment(n - 100)}`.trim();
  if (n < 1000) return `${terbilangSegment(Math.floor(n / 100))} ratus ${terbilangSegment(n % 100)}`.trim();
  if (n < 2000) return `seribu ${terbilangSegment(n - 1000)}`.trim();
  if (n < 1000000) return `${terbilangSegment(Math.floor(n / 1000))} ribu ${terbilangSegment(n % 1000)}`.trim();
  if (n < 1000000000) return `${terbilangSegment(Math.floor(n / 1000000))} juta ${terbilangSegment(n % 1000000)}`.trim();
  if (n < 1000000000000) return `${terbilangSegment(Math.floor(n / 1000000000))} miliar ${terbilangSegment(n % 1000000000)}`.trim();
  return `${terbilangSegment(Math.floor(n / 1000000000000))} triliun ${terbilangSegment(n % 1000000000000)}`.trim();
}

export function terbilangRupiah(amount: number): string {
  const rounded = Math.round(Math.abs(amount || 0));
  if (rounded === 0) return '(nol rupiah)';
  const words = terbilangSegment(rounded).replace(/\s+/g, ' ').trim();
  return `(${words} rupiah)`;
}

export function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function encodeNpdLinkNotes(
  npdId: string,
  npdNumber: string,
  userNotes: string,
): string {
  const cleanUser = (userNotes || '').trim();
  if (!npdId) return cleanUser.slice(0, 500);
  const tag = `[NPD_ID:${npdId}|NO:${npdNumber || npdId}]`;
  return (cleanUser ? `${tag} ${cleanUser}` : tag).slice(0, 500);
}

export function parseNpdLinkNotes(notes?: string): {
  npdId: string;
  npdNumber: string;
  cleanNotes: string;
} {
  const raw = (notes || '').trim();
  const match = raw.match(/^\[NPD_ID:([^|\]]+)\|NO:([^\]]+)\]\s*(.*)$/);
  if (!match) {
    return { npdId: '', npdNumber: '', cleanNotes: raw };
  }
  return {
    npdId: match[1].trim(),
    npdNumber: match[2].trim(),
    cleanNotes: (match[3] || '').trim(),
  };
}

export interface NpdBudgetItemNote {
  budgetAccountId: string;
  amount: number;
}

export function encodeNpdItemsNotes(
  items: NpdBudgetItemNote[],
  userNotes = '',
): string {
  const validItems = items.filter((i) => i.budgetAccountId && Number(i.amount) > 0);
  const cleanUser = (userNotes || '').trim();
  if (validItems.length === 0) return cleanUser.slice(0, 500);
  const serialized = validItems
    .map((i) => `${i.budgetAccountId}=${Math.round(Number(i.amount))}`)
    .join(';');
  const tag = `[NPD_ITEMS:${serialized}]`;
  return (cleanUser ? `${tag} ${cleanUser}` : tag).slice(0, 500);
}

export function parseNpdItemsNotes(notes?: string): {
  items: NpdBudgetItemNote[];
  cleanNotes: string;
} {
  const raw = (notes || '').trim();
  const match = raw.match(/^\[NPD_ITEMS:([^\]]+)\]\s*(.*)$/);
  if (!match) {
    return { items: [], cleanNotes: raw };
  }
  const items: NpdBudgetItemNote[] = [];
  match[1].split(';').forEach((part) => {
    const [accId, amtStr] = part.split('=');
    const amount = Number(amtStr);
    if (accId && accId.trim() && Number.isFinite(amount) && amount > 0) {
      items.push({ budgetAccountId: accId.trim(), amount });
    }
  });
  return {
    items,
    cleanNotes: (match[2] || '').trim(),
  };
}

export function canonicalizeBudgetCode(code: string): string {
  const cleaned = (code || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, '')
    .replace(/\.+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .toUpperCase();
  if (!cleaned) return '';
  return cleaned
    .split('.')
    .map((seg) => (/^\d+$/.test(seg) ? String(parseInt(seg, 10)) : seg))
    .join('.');
}

export function stripBudgetCodePunctuation(code: string): string {
  return (code || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

export function canonicalizeBudgetName(name: string): string {
  return (name || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function budgetCodesMatch(a: string, b: string): boolean {
  const ca = canonicalizeBudgetCode(a);
  const cb = canonicalizeBudgetCode(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const sa = stripBudgetCodePunctuation(a);
  const sb = stripBudgetCodePunctuation(b);
  return sa.length >= 5 && sb.length >= 5 && sa === sb;
}

export function getBudgetAccountCompositeKey(subCode: string, accCode: string): string {
  return `${canonicalizeBudgetCode(subCode)}::${canonicalizeBudgetCode(accCode)}`;
}
