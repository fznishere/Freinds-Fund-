import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import logoUrl from '../assets/logo.png';
import { formatINR } from '../constants/config';
import { signedLedgerAmount } from '../lib/finance';
import type { LedgerTransaction, UserProfile } from '../types';

// pdfmake's bundled Roboto VFS contains the ₹ glyph, avoiding platform-dependent fonts.
(pdfMake as unknown as { vfs: Record<string, string> }).vfs = pdfFonts as unknown as Record<string, string>;

export interface LedgerPdfOptions {
  transactions: LedgerTransaction[];
  fromDate: string;
  toDate: string;
  member?: UserProfile;
  title?: string;
}

function dataUrlFromBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not prepare the logo for the PDF.'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the logo.'));
    reader.readAsDataURL(blob);
  });
}

async function buildDefinition(options: LedgerPdfOptions): Promise<TDocumentDefinitions> {
  const { transactions, fromDate, toDate, member, title } = options;
  const ordered = [...transactions].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const inRange = ordered.filter((row) => (!fromDate || row.date >= fromDate) && (!toDate || row.date <= toDate));
  const openingBalance = ordered.filter((row) => fromDate && row.date < fromDate)
    .reduce((sum, row) => sum + signedLedgerAmount(row.type, row.amount), 0);
  let running = openingBalance;
  let totalCredit = 0;
  let totalDebit = 0;
  const tableRows = inRange.map((row) => {
    const signed = signedLedgerAmount(row.type, row.amount);
    if (signed >= 0) totalCredit += signed;
    else totalDebit += Math.abs(signed);
    running += signed;
    return [
      row.date,
      row.type.replaceAll('_', ' ').toUpperCase(),
      row.note || row.reason || '—',
      signed > 0 ? formatINR(signed) : '—',
      signed < 0 ? formatINR(Math.abs(signed)) : '—',
      formatINR(running),
    ];
  });
  const closingBalance = openingBalance + totalCredit - totalDebit;
  const tableBody: TableCell[][] = [
    [
      { text: 'Date', style: 'tableHeader' }, { text: 'Type', style: 'tableHeader' },
      { text: 'Note', style: 'tableHeader' }, { text: 'Credit', style: 'tableHeader', alignment: 'right' },
      { text: 'Debit', style: 'tableHeader', alignment: 'right' }, { text: 'Running balance', style: 'tableHeader', alignment: 'right' },
    ],
    ...tableRows.map((row): TableCell[] => [
      row[0], row[1], row[2], { text: row[3], alignment: 'right' },
      { text: row[4], alignment: 'right' }, { text: row[5], alignment: 'right' },
    ]),
  ];
  let logo: string | undefined;
  try { logo = await dataUrlFromBlob(await fetch(logoUrl).then((response) => {
    if (!response.ok) throw new Error('Logo unavailable');
    return response.blob();
  })); } catch { /* The PDF remains usable if an asset cannot be fetched. */ }

  const dateRange = `${fromDate || 'Beginning'} to ${toDate || 'Today'}`;
  const docDefinition: TDocumentDefinitions = {
    pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [28, 28, 28, 32],
    defaultStyle: { font: 'Roboto', fontSize: 8, color: '#20252b' },
    content: [
      ...(logo ? [{ image: logo, width: 50, alignment: 'left' as const, margin: [0, 0, 0, 6] as [number, number, number, number] }] : []),
      { text: title || 'FRIENDS FUND · LEDGER', style: 'title' },
      { text: `Generated ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date())} · Period: ${dateRange}`, style: 'meta' },
      ...(member ? [{ text: `${member.fullName} · Member ID ${member.memberId}`, style: 'meta' }] : []),
      { text: 'This app does not process payments. Members pay the Admin directly (cash or UPI) and the app only records what the Admin confirms.', style: 'notice', margin: [0, 8, 0, 12] },
      ...(inRange.length ? [{
        table: {
          headerRows: 1,
          widths: [58, 70, '*', 78, 78, 82],
          body: tableBody,
        }, layout: {
          hLineColor: () => '#d8dde2', vLineColor: () => '#ffffff', hLineWidth: (i: number) => i === 1 ? 1 : 0.5,
          paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 5, paddingBottom: () => 5,
        },
      }] : [{ text: 'No transactions in this period', margin: [0, 12, 0, 12] as [number, number, number, number], color: '#6b7280' }]),
      { text: `Opening balance: ${formatINR(openingBalance)}     Total credit: ${formatINR(totalCredit)}     Total debit: ${formatINR(totalDebit)}     Closing balance: ${formatINR(closingBalance)}`, style: 'summary', margin: [0, 12, 0, 0] },
    ],
    styles: {
      title: { fontSize: 17, bold: true, color: '#111827', margin: [0, 0, 0, 3] },
      meta: { fontSize: 9, color: '#4b5563', margin: [0, 0, 0, 2] },
      notice: { fontSize: 8, color: '#6b7280', italics: true },
      tableHeader: { fontSize: 8, bold: true, color: '#374151', fillColor: '#eef1f4' },
      summary: { fontSize: 9, bold: true, color: '#111827' },
    },
    footer: () => ({ text: 'Powered by INS4N3 x 4 S A K E N', alignment: 'center', fontSize: 7, color: '#6b7280', margin: [0, 10, 0, 0] }),
  };
  return docDefinition;
}

function pdfBase64(definition: TDocumentDefinitions): Promise<string> {
  return new Promise((resolve, reject) => {
    try { pdfMake.createPdf(definition).getBase64((value: string) => resolve(value)); }
    catch (error) { reject(error); }
  });
}

function pdfBlob(definition: TDocumentDefinitions): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try { pdfMake.createPdf(definition).getBlob((value: Blob) => resolve(value)); }
    catch (error) { reject(error); }
  });
}

export async function downloadLedgerPdf(options: LedgerPdfOptions): Promise<void> {
  const definition = await buildDefinition(options);
  const memberPart = options.member ? `-${options.member.memberId}` : '-all-members';
  const filename = `friends-fund-ledger${memberPart}-${options.fromDate || 'all'}-${options.toDate || 'today'}.pdf`;
  if (Capacitor.isNativePlatform()) {
    const base64 = await pdfBase64(definition);
    const saved = await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache, recursive: true });
    await Share.share({ title: 'FRIENDS FUND ledger', text: 'This app does not process payments. It records only payments confirmed by the Admin.', url: saved.uri, dialogTitle: 'Save or share ledger PDF' });
    return;
  }
  const blob = await pdfBlob(definition);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
