import * as XLSX from 'xlsx';
import {
  getBudgetAccountCompositeKey,
  stripBudgetCodePunctuation,
} from './formatters';

export type ImportBudgetType = 'DEFINITIF' | 'PERUBAHAN';
export type ImportTemplateStyle = 'COMBINED' | 'SEPARATED';

export interface ImportedBudgetRow {
  rowNumber: number;
  activityCode: string;
  activityName: string;
  subActivityCode: string;
  subActivityName: string;
  accountCode: string;
  accountName: string;
  expenseType: string;
  definitiveAmount: number;
  budgetType: ImportBudgetType;
  isValid: boolean;
  errors: string[];
  actionStatus?: string;
}

export interface ParsedBudgetImportResult {
  formatDetected: 'TEMPLATE_COMBINED' | 'TEMPLATE_FLAT' | 'HIERARCHICAL_SIPD';
  rows: ImportedBudgetRow[];
}

function getTemplateHeaders(
  budgetType: ImportBudgetType,
  style: ImportTemplateStyle = 'COMBINED',
): string[] {
  const amountHeader = budgetType === 'PERUBAHAN' ? 'Anggaran Perubahan' : 'Anggaran Definitif';
  if (style === 'COMBINED') {
    return ['No', 'Kegiatan', 'Sub Kegiatan', 'Rekening Belanja', amountHeader];
  }
  return [
    'No',
    'Kode Kegiatan',
    'Nama Kegiatan',
    'Kode Sub Kegiatan',
    'Nama Sub Kegiatan',
    'Kode Rekening',
    'Nama Rekening',
    amountHeader,
  ];
}

export function splitCodeAndName(raw: unknown): { code: string; name: string } {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return { code: '', name: '' };

  // 1. Format standar: "5.1.01.01.002.00001 - Belanja Tunjangan Keluarga PNS" atau "50301209 - Nama"
  const dashMatch = s.match(/^(?=[A-Za-z0-9.]*\d)([A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)\s*[-–—]\s*(.+)$/);
  if (dashMatch) {
    return { code: dashMatch[1].trim(), name: dashMatch[2].trim() };
  }

  // 2. Format kode bertitik diikuti spasi tanpa tanda hubung: "5.1.01.01.002.00001 Belanja Tunjangan Keluarga PNS"
  const spaceMatch = s.match(/^([0-9]+(?:\.[0-9]+)+)\s+(.+)$/);
  if (spaceMatch) {
    return { code: spaceMatch[1].trim(), name: spaceMatch[2].trim() };
  }

  // 3. Hanya berisi kode tanpa nama (akan ditandai error nama kosong saat validasi)
  const codeOnlyMatch = s.match(/^(?=[A-Za-z0-9.]*\d)([A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)\s*[-–—]?\s*$/);
  if (codeOnlyMatch) {
    return { code: codeOnlyMatch[1].trim(), name: '' };
  }

  // 4. Hanya berisi nama tanpa kode (akan ditandai error kode kosong saat validasi)
  return { code: '', name: s };
}

export function inferExpenseTypeFromCode(code: string): string {
  const clean = code.replace(/\s+/g, '');
  if (clean.startsWith('5.1.01') || clean.startsWith('5101')) return 'Belanja Pegawai';
  if (clean.startsWith('5.1.02') || clean.startsWith('5102')) return 'Belanja Barang dan Jasa';
  if (clean.startsWith('5.2') || clean.startsWith('52')) return 'Belanja Modal';
  return 'Belanja Barang dan Jasa';
}

export function parseIndonesianNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isNaN(val) || !Number.isFinite(val) ? NaN : Math.round(val);
  }
  let s = String(val ?? '').replace(/[Rp\s]/gi, '').trim();
  if (!s) return 0;
  // Format Indonesia: 2.795.693.600 atau 200.947.900,00 atau 48.021
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d+(,\d+)?$/.test(s)) {
    s = s.replace(',', '.');
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isNaN(n) || !Number.isFinite(n) ? NaN : Math.round(n);
}

export function downloadBudgetTemplateExcel(
  budgetType: ImportBudgetType = 'DEFINITIF',
  style: ImportTemplateStyle = 'COMBINED',
) {
  const wb = XLSX.utils.book_new();
  const wsData =
    style === 'COMBINED'
      ? [
          getTemplateHeaders(budgetType, 'COMBINED'),
          [
            1,
            '5.03.01.2.02 - Administrasi Keuangan Perangkat Daerah',
            '5.03.01.2.02.0001 - Penyediaan Gaji dan Tunjangan ASN',
            '5.1.01.01.002.00001 - Belanja Tunjangan Keluarga PNS',
            0,
          ],
        ]
      : [getTemplateHeaders(budgetType, 'SEPARATED'), [1, '', '', '', '', '', '', 0]];

  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!cols'] =
    style === 'COMBINED'
      ? [{ wch: 6 }, { wch: 52 }, { wch: 58 }, { wch: 56 }, { wch: 22 }]
      : [
          { wch: 6 },
          { wch: 18 },
          { wch: 42 },
          { wch: 20 },
          { wch: 48 },
          { wch: 22 },
          { wch: 48 },
          { wch: 22 },
        ];

  const sheetTitle = budgetType === 'PERUBAHAN' ? 'Template_Perubahan' : 'Template_Definitif';
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);

  const guideSheet = XLSX.utils.aoa_to_sheet([
    ['PANDUAN PENGISIAN TEMPLATE IMPORT ANGGARAN SIPANDA'],
    [''],
    ['1. Format Gabungan (Kode - Nama jadi 1 kolom):'],
    ['   - Kegiatan', 'Contoh: 5.03.01.2.02 - Administrasi Keuangan Perangkat Daerah'],
    ['   - Sub Kegiatan', 'Contoh: 5.03.01.2.02.0001 - Penyediaan Gaji dan Tunjangan ASN'],
    ['   - Rekening Belanja', 'Contoh: 5.1.01.01.002.00001 - Belanja Tunjangan Keluarga PNS'],
    ['   Sistem akan memisahkan Kode dan Nama secara otomatis pada tabel Preview.'],
    [''],
    ['2. Nominal Anggaran:'],
    ['   - Isi angka tanpa teks Rp (contoh: 236005700 atau 236.005.700).'],
    [''],
    ['3. Validasi & Perbaikan:'],
    ['   - Jika terdapat error saat preview, perbaiki langsung pada tabel preview hingga semua baris valid sebelum menyimpan.'],
  ]);
  guideSheet['!cols'] = [{ wch: 24 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, guideSheet, 'Panduan_Pengisian');

  const styleSuffix = style === 'COMBINED' ? 'Gabungan' : 'Terpisah';
  XLSX.writeFile(
    wb,
    `Template_Import_Anggaran_${budgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'}_${styleSuffix}_SIPANDA.xlsx`,
  );
}

export function downloadBudgetSampleExcel(
  budgetType: ImportBudgetType = 'DEFINITIF',
  style: ImportTemplateStyle = 'COMBINED',
) {
  const wb = XLSX.utils.book_new();
  const isPerubahan = budgetType === 'PERUBAHAN';

  const rawSamples = [
    {
      no: 1,
      actCode: '5.03.01.2.02',
      actName: 'Administrasi Keuangan Perangkat Daerah',
      subCode: '5.03.01.2.02.0001',
      subName: 'Penyediaan Gaji dan Tunjangan ASN',
      accCode: '5.1.01.01.002.00001',
      accName: 'Belanja Tunjangan Keluarga PNS',
      amount: isPerubahan ? 242500000 : 236005700,
    },
    {
      no: 2,
      actCode: '5.03.01.2.02',
      actName: 'Administrasi Keuangan Perangkat Daerah',
      subCode: '5.03.01.2.02.0001',
      subName: 'Penyediaan Gaji dan Tunjangan ASN',
      accCode: '5.1.01.01.002.00002',
      accName: 'Belanja Tunjangan Keluarga PPPK',
      amount: isPerubahan ? 61200000 : 58427900,
    },
    {
      no: 3,
      actCode: '5.03.01.2.02',
      actName: 'Administrasi Keuangan Perangkat Daerah',
      subCode: '5.03.01.2.02.0001',
      subName: 'Penyediaan Gaji dan Tunjangan ASN',
      accCode: '5.1.01.01.003.00001',
      accName: 'Belanja Tunjangan Jabatan PNS',
      amount: isPerubahan ? 120000000 : 117771200,
    },
    {
      no: 4,
      actCode: '5.03.01.2.09',
      actName: 'Pemeliharaan Barang Milik Daerah Penunjang Urusan Pemerintahan Daerah',
      subCode: '5.03.01.2.09.0002',
      subName:
        'Penyediaan Jasa Pemeliharaan, Biaya Pemeliharaan, Pajak dan Perizinan Kendaraan Dinas Operasional atau Lapangan',
      accCode: '5.1.02.01.001.00004',
      accName: 'Belanja Bahan-Bahan Bakar dan Pelumas',
      amount: isPerubahan ? 66795400 : 61338400,
    },
    {
      no: 5,
      actCode: '5.03.01.2.09',
      actName: 'Pemeliharaan Barang Milik Daerah Penunjang Urusan Pemerintahan Daerah',
      subCode: '5.03.01.2.09.0002',
      subName:
        'Penyediaan Jasa Pemeliharaan, Biaya Pemeliharaan, Pajak dan Perizinan Kendaraan Dinas Operasional atau Lapangan',
      accCode: '5.1.02.02.001.00067',
      accName: 'Belanja Pembayaran Pajak, Bea, dan Perizinan',
      amount: 11954034,
    },
  ];

  const sampleRows =
    style === 'COMBINED'
      ? [
          getTemplateHeaders(budgetType, 'COMBINED'),
          ...rawSamples.map((s) => [
            s.no,
            `${s.actCode} - ${s.actName}`,
            `${s.subCode} - ${s.subName}`,
            `${s.accCode} - ${s.accName}`,
            s.amount,
          ]),
        ]
      : [
          getTemplateHeaders(budgetType, 'SEPARATED'),
          ...rawSamples.map((s) => [
            s.no,
            s.actCode,
            s.actName,
            s.subCode,
            s.subName,
            s.accCode,
            s.accName,
            s.amount,
          ]),
        ];

  const ws = XLSX.utils.aoa_to_sheet(sampleRows);
  ws['!cols'] =
    style === 'COMBINED'
      ? [{ wch: 6 }, { wch: 52 }, { wch: 58 }, { wch: 56 }, { wch: 22 }]
      : [
          { wch: 6 },
          { wch: 18 },
          { wch: 42 },
          { wch: 20 },
          { wch: 48 },
          { wch: 22 },
          { wch: 48 },
          { wch: 22 },
        ];
  XLSX.utils.book_append_sheet(wb, ws, isPerubahan ? 'Contoh_Perubahan' : 'Contoh_Definitif');
  XLSX.writeFile(
    wb,
    `Contoh_Data_Anggaran_${isPerubahan ? 'Perubahan' : 'Definitif'}_${style === 'COMBINED' ? 'Gabungan' : 'Terpisah'}_BKPSDM.xlsx`,
  );
}

function validateAndCollect(
  rawEntries: {
    rowNumber: number;
    activityCode: string;
    activityName: string;
    subActivityCode: string;
    subActivityName: string;
    accountCode: string;
    accountName: string;
    amount: number;
  }[],
  existingAccountKeys: Set<string>,
  mode: 'ADD_ONLY' | 'UPSERT',
  budgetType: ImportBudgetType,
): ImportedBudgetRow[] {
  const seenInFile = new Set<string>();

  return rawEntries.map((item) => {
    const errors: string[] = [];
    const activityCode = item.activityCode.trim();
    const activityName = item.activityName.trim();
    const subActivityCode = item.subActivityCode.trim();
    const subActivityName = item.subActivityName.trim();
    const accountCode = item.accountCode.trim();
    const accountName = item.accountName.trim();

    if (!activityCode) errors.push('Kode Kegiatan kosong (format: Kode - Nama)');
    else if (activityCode.length > 64) errors.push('Kode Kegiatan maksimal 64 karakter');
    if (!activityName) errors.push('Nama Kegiatan kosong');
    else if (activityName.length > 400) errors.push('Nama Kegiatan maksimal 400 karakter');

    if (!subActivityCode) errors.push('Kode Sub Kegiatan kosong (format: Kode - Nama)');
    else if (subActivityCode.length > 64) errors.push('Kode Sub Kegiatan maksimal 64 karakter');
    if (!subActivityName) errors.push('Nama Sub Kegiatan kosong');
    else if (subActivityName.length > 500) errors.push('Nama Sub Kegiatan maksimal 500 karakter');

    if (!accountCode) errors.push('Kode Rekening kosong (format: Kode - Nama)');
    else if (accountCode.length > 64) errors.push('Kode Rekening maksimal 64 karakter');
    if (!accountName) errors.push('Nama Rekening kosong');
    else if (accountName.length > 400) errors.push('Nama Rekening maksimal 400 karakter');

    if (Number.isNaN(item.amount) || !Number.isFinite(item.amount) || item.amount < 0) {
      errors.push(
        `Nominal Anggaran ${budgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'} tidak valid`,
      );
    }

    const compositeKey = getBudgetAccountCompositeKey(subActivityCode, accountCode);
    const strippedSub = stripBudgetCodePunctuation(subActivityCode);
    const strippedAcc = stripBudgetCodePunctuation(accountCode);
    const strippedKey =
      strippedSub.length >= 5 && strippedAcc.length >= 5 ? `STRIP:${strippedSub}::${strippedAcc}` : '';

    if (subActivityCode && accountCode) {
      if (seenInFile.has(compositeKey) || (strippedKey && seenInFile.has(strippedKey))) {
        errors.push('Duplikat Kode Rekening pada Sub Kegiatan yang sama di file import');
      }
      seenInFile.add(compositeKey);
      if (strippedKey) seenInFile.add(strippedKey);

      const existsInDb =
        existingAccountKeys.has(compositeKey) ||
        (strippedKey ? existingAccountKeys.has(strippedKey) : false);
      if (mode === 'ADD_ONLY' && existsInDb) {
        errors.push(
          budgetType === 'PERUBAHAN'
            ? 'Kode Rekening sudah ada — pilih mode "Tambah & Perbarui Data Lama" untuk memperbarui Anggaran Perubahan'
            : 'Kode Rekening sudah ada pada Sub Kegiatan & Tahun Anggaran ini (pilih mode Pembaruan atau ubah kode)',
        );
      }
    }

    return {
      rowNumber: item.rowNumber,
      activityCode,
      activityName,
      subActivityCode,
      subActivityName,
      accountCode,
      accountName,
      expenseType: inferExpenseTypeFromCode(accountCode),
      definitiveAmount: Number.isNaN(item.amount) ? NaN : Math.round(item.amount),
      budgetType,
      isValid: errors.length === 0,
      errors,
    };
  });
}

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export async function parseBudgetExcel(
  file: File,
  existingAccountKeys: Set<string>,
  mode: 'ADD_ONLY' | 'UPSERT',
  budgetType: ImportBudgetType = 'DEFINITIF',
): Promise<ParsedBudgetImportResult> {
  const isCsv =
    file.name.toLowerCase().endsWith('.csv') ||
    file.type.includes('csv') ||
    file.type === 'text/plain';

  const wb = isCsv
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true });

  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  if (!firstSheet) {
    return { formatDetected: 'TEMPLATE_COMBINED', rows: [] };
  }

  const aoa = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  // 1. Detect Hierarchical Format (SIPD / Proyeksi Penyerapan Anggaran: NO | KEGIATAN | PAGU ANGGARAN)
  const hierarchicalHeaderIdx = aoa.findIndex((row) => {
    const cells = row.map(normalizeHeader);
    const hasKegiatan = cells.includes('KEGIATAN');
    const hasPagu = cells.some((c) => c.includes('PAGU ANGGARAN') || c === 'PAGU');
    const hasSubOrRek = cells.some(
      (c) =>
        c.includes('SUB KEGIATAN') ||
        c.includes('SUBKEGIATAN') ||
        c.includes('REKENING') ||
        c.includes('KODE KEGIATAN'),
    );
    return hasKegiatan && hasPagu && !hasSubOrRek;
  });

  if (hierarchicalHeaderIdx >= 0) {
    const headerCells = aoa[hierarchicalHeaderIdx].map(normalizeHeader);
    const noIdx = headerCells.indexOf('NO');
    const kegIdx = headerCells.indexOf('KEGIATAN');
    const paguIdx = headerCells.findIndex((c) => c.includes('PAGU ANGGARAN') || c === 'PAGU');

    let curActCode = '';
    let curActName = '';
    let curSubCode = '';
    let curSubName = '';
    const extracted: {
      rowNumber: number;
      activityCode: string;
      activityName: string;
      subActivityCode: string;
      subActivityName: string;
      accountCode: string;
      accountName: string;
      amount: number;
    }[] = [];

    for (let i = hierarchicalHeaderIdx + 1; i < aoa.length; i++) {
      const row = aoa[i];
      const noVal = noIdx >= 0 ? String(row[noIdx] ?? '').trim() : '';
      const text = String(row[kegIdx] ?? '').replace(/\s+/g, ' ').trim();
      const paguRaw = paguIdx >= 0 ? row[paguIdx] : 0;

      if (!text) continue;
      if (text.toUpperCase() === 'JUMLAH' || text.toUpperCase().startsWith('PERSENTASE')) {
        continue;
      }

      const match = text.match(/^([0-9]+(?:\.[0-9]+)+)\s*[-–—]\s*(.+)$/);
      if (!match) continue;

      const code = match[1].trim();
      const name = match[2].trim();
      const segs = code.split('.');

      if (segs.length <= 3) {
        // Program row (e.g. 5.03.01)
        continue;
      } else if (segs.length === 5 && !noVal) {
        // Kegiatan row (e.g. 5.03.01.2.02)
        curActCode = code;
        curActName = name;
      } else if (segs.length === 6 && !code.startsWith('5.1.') && !code.startsWith('5.2.')) {
        // Sub Kegiatan row (e.g. 5.03.01.2.02.0001)
        curSubCode = code;
        curSubName = name;
      } else if (segs.length >= 7) {
        // SKPD divider row
        continue;
      } else if (code.startsWith('5.1.') || code.startsWith('5.2.') || code.startsWith('5.')) {
        // Rekening Belanja row
        extracted.push({
          rowNumber: extracted.length + 1,
          activityCode: curActCode,
          activityName: curActName,
          subActivityCode: curSubCode,
          subActivityName: curSubName,
          accountCode: code,
          accountName: name,
          amount: parseIndonesianNumber(paguRaw),
        });
      }
    }

    return {
      formatDetected: 'HIERARCHICAL_SIPD',
      rows: validateAndCollect(extracted, existingAccountKeys, mode, budgetType),
    };
  }

  // 2. Detect Combined or Separated Template Header Row
  const flatHeaderIdx = aoa.findIndex((row) => {
    const cells = row.map(normalizeHeader);
    const hasAct = cells.some((c) => c === 'KEGIATAN' || c.includes('KEGIATAN'));
    const hasSubOrAcc = cells.some(
      (c) =>
        c.includes('SUB KEGIATAN') ||
        c.includes('SUBKEGIATAN') ||
        c.includes('REKENING'),
    );
    return hasAct && hasSubOrAcc;
  });

  const effectiveHeaderIdx = flatHeaderIdx >= 0 ? flatHeaderIdx : 0;
  const headerCells = (aoa[effectiveHeaderIdx] || []).map(normalizeHeader);

  const findCol = (candidates: string[], exactFirst = true): number => {
    if (exactFirst) {
      for (const cand of candidates) {
        const idx = headerCells.findIndex((h) => h === cand);
        if (idx >= 0) return idx;
      }
    }
    for (const cand of candidates) {
      const idx = headerCells.findIndex((h) => h.includes(cand));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const actCodeIdx = findCol(['KODE KEGIATAN', 'KODE_KEGIATAN']);
  const actNameIdx = findCol(['NAMA KEGIATAN', 'NAMA_KEGIATAN']);
  const actCombinedIdx = findCol([
    'KEGIATAN',
    'KODE & NAMA KEGIATAN',
    'KODE DAN NAMA KEGIATAN',
    'KEGIATAN (KODE - NAMA)',
  ]);

  const subCodeIdx = findCol(['KODE SUB KEGIATAN', 'KODE_SUB_KEGIATAN', 'KODE SUBKEGIATAN']);
  const subNameIdx = findCol(['NAMA SUB KEGIATAN', 'NAMA_SUB_KEGIATAN', 'NAMA SUBKEGIATAN']);
  const subCombinedIdx = findCol([
    'SUB KEGIATAN',
    'SUBKEGIATAN',
    'KODE & NAMA SUB KEGIATAN',
    'KODE DAN NAMA SUB KEGIATAN',
    'SUB KEGIATAN (KODE - NAMA)',
  ]);

  const accCodeIdx = findCol(['KODE REKENING', 'KODE_REKENING', 'KODE REKENING BELANJA']);
  const accNameIdx = findCol(['NAMA REKENING', 'NAMA_REKENING', 'NAMA REKENING BELANJA']);
  const accCombinedIdx = findCol([
    'REKENING BELANJA',
    'REKENING',
    'KODE & NAMA REKENING',
    'KODE DAN NAMA REKENING',
    'KODE REKENING & NAMA REKENING',
    'URAIAN REKENING',
  ]);

  const amountIdx = findCol([
    'ANGGARAN PERUBAHAN',
    'ANGGARAN_PERUBAHAN',
    'ANGGARAN DEFINITIF',
    'ANGGARAN_DEFINITIF',
    'PAGU ANGGARAN',
    'PAGU',
    'ANGGARAN',
    'JUMLAH',
    'NOMINAL',
  ]);

  const isCombinedFormat =
    (actCombinedIdx >= 0 && actCodeIdx < 0) ||
    (subCombinedIdx >= 0 && subCodeIdx < 0) ||
    (accCombinedIdx >= 0 && accCodeIdx < 0);

  const resolvePair = (
    row: unknown[],
    codeIdx: number,
    nameIdx: number,
    combinedIdx: number,
  ): { code: string; name: string } => {
    const rawCode = codeIdx >= 0 ? String(row[codeIdx] ?? '').replace(/\s+/g, ' ').trim() : '';
    const rawName = nameIdx >= 0 ? String(row[nameIdx] ?? '').replace(/\s+/g, ' ').trim() : '';
    const rawCombined =
      combinedIdx >= 0 ? String(row[combinedIdx] ?? '').replace(/\s+/g, ' ').trim() : '';

    if (codeIdx >= 0 && nameIdx >= 0) {
      if (rawCode && rawName) {
        return { code: rawCode, name: rawName };
      }
      if (rawCode && !rawName) {
        const split = splitCodeAndName(rawCode);
        return split.name ? split : { code: rawCode, name: '' };
      }
      if (!rawCode && rawName) {
        return splitCodeAndName(rawName);
      }
    }

    if (rawCombined) {
      return splitCodeAndName(rawCombined);
    }

    if (rawCode) {
      return splitCodeAndName(rawCode);
    }

    return { code: '', name: rawName };
  };

  const extractedRows: {
    rowNumber: number;
    activityCode: string;
    activityName: string;
    subActivityCode: string;
    subActivityName: string;
    accountCode: string;
    accountName: string;
    amount: number;
  }[] = [];

  for (let i = effectiveHeaderIdx + 1; i < aoa.length; i++) {
    const row = aoa[i];
    if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

    const act = resolvePair(row, actCodeIdx, actNameIdx, actCombinedIdx);
    const sub = resolvePair(row, subCodeIdx, subNameIdx, subCombinedIdx);
    const acc = resolvePair(row, accCodeIdx, accNameIdx, accCombinedIdx);
    const rawAmount = amountIdx >= 0 ? row[amountIdx] : '';

    const allTextEmpty =
      !act.code && !act.name && !sub.code && !sub.name && !acc.code && !acc.name;
    if (allTextEmpty && String(rawAmount ?? '').trim() === '') continue;

    // Lewati baris total/jumlah footer jika tidak memiliki kode
    const firstNonEmpty = [act.name, sub.name, acc.name]
      .find((t) => Boolean(t))
      ?.toUpperCase();
    if (
      !act.code &&
      !sub.code &&
      !acc.code &&
      (firstNonEmpty === 'TOTAL' || firstNonEmpty === 'JUMLAH')
    ) {
      continue;
    }

    extractedRows.push({
      rowNumber: extractedRows.length + 1,
      activityCode: act.code,
      activityName: act.name,
      subActivityCode: sub.code,
      subActivityName: sub.name,
      accountCode: acc.code,
      accountName: acc.name,
      amount:
        String(rawAmount ?? '').trim() === ''
          ? NaN
          : parseIndonesianNumber(rawAmount),
    });
  }

  return {
    formatDetected: isCombinedFormat ? 'TEMPLATE_COMBINED' : 'TEMPLATE_FLAT',
    rows: validateAndCollect(extractedRows, existingAccountKeys, mode, budgetType),
  };
}

export function revalidateImportedRows(
  rows: ImportedBudgetRow[],
  existingAccountKeys: Set<string>,
  mode: 'ADD_ONLY' | 'UPSERT',
  budgetType: ImportBudgetType,
): ImportedBudgetRow[] {
  return validateAndCollect(
    rows.map((r, idx) => ({
      rowNumber: r.rowNumber || idx + 1,
      activityCode: r.activityCode,
      activityName: r.activityName,
      subActivityCode: r.subActivityCode,
      subActivityName: r.subActivityName,
      accountCode: r.accountCode,
      accountName: r.accountName,
      amount: r.definitiveAmount,
    })),
    existingAccountKeys,
    mode,
    budgetType,
  );
}

export function downloadImportResultExcel(
  rows: ImportedBudgetRow[],
  budgetType: ImportBudgetType = 'DEFINITIF',
) {
  const wb = XLSX.utils.book_new();
  const data = [
    [
      ...getTemplateHeaders(budgetType, 'SEPARATED'),
      'Jenis Anggaran',
      'Status Validasi',
      'Keterangan / Hasil',
    ],
    ...rows.map((r) => [
      r.rowNumber,
      r.activityCode,
      r.activityName,
      r.subActivityCode,
      r.subActivityName,
      r.accountCode,
      r.accountName,
      Number.isNaN(r.definitiveAmount) ? 0 : r.definitiveAmount,
      budgetType === 'PERUBAHAN' ? 'ANGGARAN PERUBAHAN' : 'ANGGARAN DEFINITIF',
      r.isValid ? 'VALID' : 'TIDAK VALID',
      r.actionStatus || (r.errors.length ? r.errors.join('; ') : 'Siap disimpan'),
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Hasil_Import');
  XLSX.writeFile(
    wb,
    `Hasil_Import_Anggaran_${budgetType === 'PERUBAHAN' ? 'Perubahan' : 'Definitif'}_${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

export function exportSheetsToExcel(
  fileName: string,
  sheets: { name: string; rows: (string | number)[][] }[],
) {
  const wb = XLSX.utils.book_new();
  sheets.forEach((s) => {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  });
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function exportLraToExcel(
  fileName: string,
  report: {
    programs: {
      code: string;
      name: string;
      pagu: number;
      realisasi: number;
      sisa: number;
      pct: number;
      activities: {
        code: string;
        name: string;
        pagu: number;
        realisasi: number;
        sisa: number;
        pct: number;
        subActivities: {
          no: number;
          code: string;
          name: string;
          pagu: number;
          realisasi: number;
          sisa: number;
          pct: number;
          rekeningRows: {
            code: string;
            name: string;
            pagu: number;
            realisasi: number;
            sisa: number;
            pct: number;
          }[];
        }[];
      }[];
    }[];
    totalPagu: number;
    totalRealisasi: number;
    totalSisa: number;
    totalPct: number;
    skpdLine: string;
    skpdUpper: string;
    regencyUpper: string;
    periodRangeLabel: string;
  },
  mode: 'REKAP' | 'RINCIAN',
) {
  const rows: (string | number)[][] = [
    ['', 'REALISASI ANGGARAN', '', '', '', ''],
    ['', 'BERDASARKAN PROGRAM, KEGIATAN, SUB KEGIATAN', '', '', '', ''],
    ['', report.skpdUpper, '', '', '', ''],
    ['', report.regencyUpper, '', '', '', ''],
    ['', report.periodRangeLabel, '', '', '', ''],
    [''],
    ['NO', 'KEGIATAN', 'PAGU ANGGARAN', 'REALISASI', 'SISA PAGU', '%'],
  ];

  const fmtPct = (v: number) => `${v.toFixed(2).replace('.', ',')}%`;

  for (const prog of report.programs) {
    rows.push(['', `${prog.code} - ${prog.name}`, prog.pagu, prog.realisasi, prog.sisa, fmtPct(prog.pct)]);
    for (const act of prog.activities) {
      rows.push(['', `${act.code} - ${act.name}`, act.pagu, act.realisasi, act.sisa, fmtPct(act.pct)]);
      for (const sub of act.subActivities) {
        rows.push([sub.no, `${sub.code} - ${sub.name}`, sub.pagu, sub.realisasi, sub.sisa, fmtPct(sub.pct)]);
        if (mode === 'RINCIAN') {
          rows.push(['', report.skpdLine, '', '', '', '']);
          for (const rek of sub.rekeningRows) {
            rows.push(['', `${rek.code} - ${rek.name}`, rek.pagu, rek.realisasi, rek.sisa, fmtPct(rek.pct)]);
          }
        }
      }
    }
  }

  rows.push(['', 'JUMLAH', report.totalPagu, report.totalRealisasi, report.totalSisa, fmtPct(report.totalPct)]);
  rows.push(['', 'PERSENTASE REALISASI KEUANGAN', fmtPct(report.totalPct), '', '', '']);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 6 }, { wch: 76 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, ws, mode === 'REKAP' ? 'LRA_Sub_Kegiatan' : 'LRA_Rincian_Rekening');
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}
