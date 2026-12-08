export type BductoImportFieldKey = 'plano' | 'desde' | 'hasta' | 'tagEnPlano' | 'quantity';

export interface BductoImportColumnSpec {
  readonly key: BductoImportFieldKey;
  /** Canonical Excel column title shared by PLANTILLA and RECHAZADOS. */
  readonly header: string;
  /** Folded header aliases accepted by parseBductoSheet (via foldHeaderCell). */
  readonly aliases: readonly string[];
  /** Whether the column is mandatory for a valid BDUCTOS input sheet. */
  readonly required: boolean;
  /** Default Excel column width. */
  readonly width: number;
  /** Example cell value for the downloadable template. */
  readonly sample: string | number;
  /** User-facing guide line for the template dialog. */
  readonly guide: string;
}

/**
 * Single Source of Truth (SSOT) for BDUCTOS input sheet columns.
 * Used by:
 *  - PLANTILLA download (headers, widths, sample row, guide)
 *  - RECHAZADOS report download (headers, cell order, widths)
 *  - parseBductoSheet header detection
 *  - UI hints/tooltips
 */
export const BDUCTO_IMPORT_COLUMNS: readonly BductoImportColumnSpec[] = [
  {
    key: 'plano',
    header: 'PLANO',
    aliases: ['PLANO'],
    required: true,
    width: 28,
    sample: 'P22-DA-3400-07-LY-014',
    guide: 'PLANO: Código del plano (ej. P22-DA-3400-07-LY-014).'
  },
  {
    key: 'desde',
    header: 'DESDE',
    aliases: ['DESDE'],
    required: false,
    width: 18,
    sample: '400-MH-011',
    guide: 'DESDE: Equipo o punto de origen del tramo (ej. 400-MH-011). Opcional.'
  },
  {
    key: 'hasta',
    header: 'HASTA',
    aliases: ['HASTA'],
    required: false,
    width: 18,
    sample: '400-PRL-005',
    guide: 'HASTA: Equipo o punto de llegada (ej. 400-PRL-005). Opcional.'
  },
  {
    key: 'tagEnPlano',
    header: 'TAG EN PLANO',
    aliases: ['TAG_EN_PLANO', 'TAG'],
    required: true,
    width: 32,
    sample: '1 VIA, 3", BD.C.1',
    guide: 'TAG EN PLANO: Forma 1 VIA, 3", BD.C.1 o 2 VIAS, 2", E.1.'
  },
  {
    key: 'quantity',
    header: 'LONGITUD TUBERÍA',
    aliases: ['LONGITUD_TUBERIA', 'QUANTITY', 'CANTIDAD', 'LONGITUD', 'LONGITUD_M'],
    required: true,
    width: 20,
    sample: 2.2,
    guide: 'LONGITUD TUBERÍA: Longitud del tramo en metros, mayor que 0 (ej. 2.2).'
  }
] as const;

export const BDUCTO_TEMPLATE_HEADERS: readonly string[] = BDUCTO_IMPORT_COLUMNS.map(col => col.header);
export const BDUCTO_TEMPLATE_WIDTHS: readonly number[] = BDUCTO_IMPORT_COLUMNS.map(col => col.width);
export const BDUCTO_TEMPLATE_SAMPLE_ROW: readonly (string | number)[] = BDUCTO_IMPORT_COLUMNS.map(col => col.sample);

export const BDUCTO_REJECTED_PREFIX_HEADER = 'FILA ARCHIVO ORIGEN';
export const BDUCTO_REJECTED_PREFIX_WIDTH = 22;
export const BDUCTO_REJECTED_SUFFIX_HEADER = 'MOTIVO DE RECHAZO';
export const BDUCTO_REJECTED_SUFFIX_WIDTH = 55;

export const BDUCTO_REJECTED_HEADERS: readonly string[] = [
  BDUCTO_REJECTED_PREFIX_HEADER,
  ...BDUCTO_TEMPLATE_HEADERS,
  BDUCTO_REJECTED_SUFFIX_HEADER
];

export const BDUCTO_REJECTED_WIDTHS: readonly number[] = [
  BDUCTO_REJECTED_PREFIX_WIDTH,
  ...BDUCTO_TEMPLATE_WIDTHS,
  BDUCTO_REJECTED_SUFFIX_WIDTH
];

export interface BductoRejectedRowLike {
  fila: number;
  plano: string;
  desde: string;
  hasta: string;
  tagEnPlano: string;
  quantity: string;
  motivo: string;
}

/** Projects rejected rows strictly in the canonical BDUCTO_IMPORT_COLUMNS order. */
export function buildBductoRejectedReportRows(rejectedRows: readonly BductoRejectedRowLike[]): (string | number)[][] {
  return rejectedRows.map(row => [
    row.fila,
    ...BDUCTO_IMPORT_COLUMNS.map(col => row[col.key] ?? ''),
    row.motivo
  ]);
}

/** Matches a folded header cell (from foldHeaderCell) to its canonical import column key. */
export function matchBductoImportColumn(foldedHeader: string): BductoImportFieldKey | null {
  for (const col of BDUCTO_IMPORT_COLUMNS) {
    if (col.aliases.includes(foldedHeader)) return col.key;
  }
  return null;
}

/** Formats canonical headers for human-readable hints: "PLANO, DESDE, HASTA, TAG EN PLANO y LONGITUD TUBERÍA". */
export function formatBductoImportColumnsList(): string {
  const headers = BDUCTO_TEMPLATE_HEADERS;
  if (headers.length <= 1) return headers[0] ?? '';
  return `${headers.slice(0, -1).join(', ')} y ${headers[headers.length - 1]}`;
}
