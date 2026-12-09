import {
  adaptadorDescription,
  adaptadorDiametro,
  CINTA_DESCRIPTION,
  CINTA_DIAMETRO,
  cintaDescription,
  conduitDescription,
  curveDescription,
  curveDiametro,
  curvesForDiameter,
  getCurveCatalog,
  getJointLossCatalog,
  isRightAngleCurve,
  terminalDescription,
  terminalDiametro,
  unionDescription,
  unionDiametro
} from './catalog';
import {
  BductoPrompt,
  BductoRow,
  BductoSource,
  ParsedBducto,
  STICK_LENGTH_M
} from './types';
import {
  BDUCTO_IMPORT_COLUMNS,
  BductoImportFieldKey,
  matchBductoImportColumn
} from './bductoSheetSchema';
import {
  BductoFormulaVars,
  evaluateBductoFormula,
  getBductoRecipe,
  renderBductoTemplate
} from './bductoRecipe';
import { foldHeaderCell } from '../../../shared/lib/readSheetMatrix';
import { rejectionRuleSnapshot } from '../../../features/rejection-rules/model/useRejectionRulesStore';

const STICK_CENTS = Math.round(STICK_LENGTH_M * 100);

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function toCents(value: number): number {
  return Math.round(value * 100);
}

export function getJointLossPerStick(diameter: string): number {
  const catalog = getJointLossCatalog();
  const clean = diameter.replace(/\s+/g, '');
  const found = catalog.find(item => item.diameter.replace(/\s+/g, '') === clean);
  if (found && Number.isFinite(found.lossM)) return found.lossM;
  if (clean.includes('6')) return 0.13;
  if (clean.includes('4')) return 0.09;
  if (clean.includes('3')) return 0.07;
  if (clean.includes('2')) return 0.05;
  return 0.05;
}

export function splitSticks(quantityM: number): number[] {
  const cents = toCents(quantityM);
  if (cents <= 0) return [];
  const full = Math.floor(cents / STICK_CENTS);
  const remainder = cents - full * STICK_CENTS;
  const pieces = Array.from({ length: full }, () => STICK_LENGTH_M);
  if (remainder > 0) pieces.push(remainder / 100);
  return pieces;
}

/** One union per via for each full 3.05 m stick. The short remainder adds none. */
export function unionsPerVia(quantityM: number): number {
  const cents = toCents(quantityM);
  if (cents <= 0) return 0;
  return Math.floor(cents / STICK_CENTS);
}

export function parsePlano(plano: string): { wbs: string; stem: string } | null {
  const parts = plano.trim().toUpperCase().split('-').filter(Boolean);
  if (parts.length < 6) return null;
  const wbs = parts[2];
  const discipline = parts[4];
  const seq = parts[5];
  if (!wbs || !discipline || !seq) return null;
  return { wbs, stem: `${wbs}${discipline}${seq}` };
}

/** Configurable plano-shape check shared by parse + sheet import (bductos.plano_shape). */
function planoMatchesRule(plano: string): boolean {
  const pattern = rejectionRuleSnapshot().paramText(
    'bductos.plano_shape',
    'planoPattern',
    '^P\\d+-[A-Z]+-\\d+-\\d+-[A-Z]+-\\d+$'
  );
  const value = plano.trim().toUpperCase();
  if (!pattern.trim()) return value.length > 0;
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return parsePlano(plano) !== null;
  }
}

function normalizeDiameter(raw: string): string {
  return raw.trim().replace(/[″”]/g, '"').replace(/\s+/g, ' ');
}

/** BD.A.1 keeps section A. E.1 keeps section E. */
function sectionFromBank(bankId: string): string | null {
  const banco = bankId.match(/^BD\.(.+)\.(\d+)$/);
  if (banco?.[1]) return banco[1];
  const plain = bankId.match(/^([A-Z]+)\.(\d+)$/);
  return plain?.[1] ?? null;
}

export function parseTagEnPlano(
  tagEnPlano: string
): { vias: number; diameter: string; bankId: string; section: string } | null {
  const match = tagEnPlano
    .trim()
    .match(/^(\d+)\s+VIAS?\s*,\s*(.+?)\s*,\s*([A-Z0-9]+(?:\.[A-Z0-9]+)*)\s*$/i);
  if (!match) return null;
  const vias = Number(match[1]);
  const diameter = normalizeDiameter(match[2]);
  const bankId = match[3].toUpperCase();
  const section = sectionFromBank(bankId);
  if (!Number.isFinite(vias) || vias <= 0 || !diameter || !section) return null;
  return { vias, diameter, bankId, section };
}

/** Swaps the inches in `12 VIAS, 6", BD.K.1` and keeps vías and banco. */
export function replaceTagDiameter(tagEnPlano: string, diameter: string): string | null {
  const parsed = parseTagEnPlano(tagEnPlano);
  const size = diameter.trim().replace(/[″”]/g, '"').replace(/\s+/g, ' ');
  if (!parsed || !size) return null;
  const viasLabel = parsed.vias === 1 ? 'VIA' : 'VIAS';
  return `${parsed.vias} ${viasLabel}, ${size}, ${parsed.bankId}`;
}

/** Builds a canonical `tagEnPlano` string from separate vias, diameter, and tag. */
export function buildTagEnPlano(vias: number | string, diameter: string, bankId: string): string {
  const num = typeof vias === 'number' ? vias : parseInt(String(vias).replace(/\D/g, '') || '1', 10);
  const viasNum = Number.isFinite(num) && num > 0 ? num : 1;
  const viasLabel = viasNum === 1 ? 'VIA' : 'VIAS';
  const cleanDiam = diameter.trim().replace(/[″”]/g, '"').replace(/\s+/g, ' ') || '3"';
  const cleanBank = bankId.trim().toUpperCase() || 'BD.A.1';
  return `${viasNum} ${viasLabel}, ${cleanDiam}, ${cleanBank}`;
}

export function parseBductoSource(source: Pick<BductoSource, 'plano' | 'tagEnPlano' | 'quantity'>): ParsedBducto | string {
  const rej = rejectionRuleSnapshot();
  const minLength = rej.paramNum('bductos.length_positive', 'minLength', 0);
  if (rej.isEnabled('bductos.length_positive')) {
    if (!Number.isFinite(source.quantity) || source.quantity <= minLength) {
      return rej.message('bductos.length_positive');
    }
  } else if (!Number.isFinite(source.quantity) || source.quantity < 0) {
    return 'La longitud debe ser un número válido.';
  }

  const trimmedPlano = source.plano.trim().toUpperCase();
  const parsedPlano = parsePlano(trimmedPlano);
  if (rej.isEnabled('bductos.plano_shape')) {
    if (!planoMatchesRule(trimmedPlano)) {
      return rej.message('bductos.plano_shape');
    }
  } else if (!trimmedPlano) {
    return 'Falta el código de plano.';
  }
  const plano = parsedPlano ?? {
    wbs: '',
    stem: trimmedPlano.replace(/[^A-Z0-9]/g, '')
  };

  const tag = parseTagEnPlano(source.tagEnPlano);
  if (!tag) {
    if (!rej.isEnabled('bductos.tag_shape')) {
      return 'El tag debe tener la forma 1 VIA, 2", BD.A.1 o 2 VIAS, 2", E.1.';
    }
    return rej.message('bductos.tag_shape');
  }
  return {
    ...tag,
    wbs: plano.wbs,
    stem: plano.stem,
    sticks: splitSticks(source.quantity),
    unionsPerVia: unionsPerVia(source.quantity)
  };
}

export interface ExpandSuccess {
  ok: true;
  parsed: ParsedBducto;
  rows: BductoRow[];
}

export interface ExpandFailure {
  ok: false;
  error: string;
}

function countedAccessory(
  partial: Omit<BductoRow, 'longitudM' | 'cantXd' | 'metrado' | 'und'>,
  count: number
): BductoRow {
  return {
    ...partial,
    longitudM: 1,
    cantXd: count,
    metrado: count,
    und: 'und'
  };
}

export function expandBducto(
  source: BductoSource,
  prompt: BductoPrompt,
  newId: () => string
): ExpandSuccess | ExpandFailure {
  const parsed = parseBductoSource(source);
  if (typeof parsed === 'string') return { ok: false, error: parsed };

  const lengthM =
    typeof prompt.quantity === 'number' && Number.isFinite(prompt.quantity)
      ? round2(prompt.quantity)
      : round2(source.quantity);
  if (lengthM <= 0) return { ok: false, error: 'La longitud debe ser mayor que 0.' };
  const sticks = splitSticks(lengthM);

  const desde = prompt.desde.trim().toUpperCase();
  const hasta = prompt.hasta.trim().toUpperCase();
  const plano = source.plano.trim().toUpperCase();
  let piece = 1;

  const shared = {
    sourceId: source.id,
    partidaSicme: '',
    partida: '',
    sector: '',
    wbs: parsed.wbs,
    plano,
    rev: (prompt.rev ?? source.rev ?? '0').trim().toUpperCase(),
    seccion: source.seccion != null ? source.seccion : parsed.section,
    desde,
    hasta,
    comentario: ''
  };

  const rows: BductoRow[] = [];

  const pushMeasured = (
    kind: BductoRow['kind'],
    descripcion: string,
    diametro: string,
    longitudM: number,
    cantXd: number,
    tagged: boolean
  ) => {
    rows.push({
      id: newId(),
      ...shared,
      tagUnico: tagged ? `${parsed.stem}.${parsed.bankId}.${piece}` : '',
      descripcion,
      diametro,
      longitudM,
      cantXd,
      metrado: round2(longitudM * cantXd),
      und: 'm',
      kind,
      comentario: kind === 'elevation' ? 'VERTICAL' : ''
    });
    if (tagged) piece += 1;
  };

  const numberOfUnions = Math.max(0, sticks.length - 1);
  const terminalCount = Math.round(prompt.terminalCount);
  const unionCount = Math.round(prompt.unionCount);
  const adaptadorCount = Math.round(prompt.adaptadorCount);
  const usesRightAngle = prompt.curves.some(choice => {
    if (Math.round(choice.quantity) <= 0) return false;
    const item = getCurveCatalog().find(curve => curve.id === choice.catalogId);
    return Boolean(item && item.diameter === parsed.diameter && isRightAngleCurve(item));
  });

  const formulaVars: BductoFormulaVars = {
    longitud: lengthM,
    vias: parsed.vias,
    tramos: sticks.length,
    uniones_embone: numberOfUnions,
    terminales: terminalCount,
    uniones: unionCount,
    adaptadores: adaptadorCount
  };

  for (const recipeItem of getBductoRecipe()) {
    if (!recipeItem.enabled) continue;
    const customDesc = recipeItem.descripcion.trim()
      ? renderBductoTemplate(recipeItem.descripcion, parsed.diameter)
      : '';
    const customDiam = recipeItem.diametro.trim()
      ? renderBductoTemplate(recipeItem.diametro, parsed.diameter)
      : '';

    if (recipeItem.role === 'conduit') {
      const desc = customDesc || conduitDescription(parsed.diameter);
      const diam = customDiam || parsed.diameter;
      for (const length of sticks) {
        pushMeasured('conduit', desc, diam, length, parsed.vias, true);
      }
      continue;
    }

    if (recipeItem.role === 'joint_loss') {
      if (numberOfUnions > 0) {
        const lossFactor = getJointLossPerStick(parsed.diameter);
        const totalJoints = evaluateBductoFormula(recipeItem.cantFormula, formulaVars) ?? numberOfUnions * parsed.vias;
        if (totalJoints > 0) {
          pushMeasured(
            'conduit',
            customDesc || conduitDescription(parsed.diameter),
            customDiam || parsed.diameter,
            lossFactor,
            totalJoints,
            true
          );
        }
      }
      continue;
    }

    if (recipeItem.role === 'terminal') {
      const count = Math.round(evaluateBductoFormula(recipeItem.cantFormula, formulaVars) ?? terminalCount);
      if (count > 0) {
        rows.push(
          countedAccessory(
            {
              id: newId(),
              ...shared,
              tagUnico: '',
              descripcion: customDesc || terminalDescription(parsed.diameter),
              diametro: customDiam || terminalDiametro(parsed.diameter),
              kind: 'terminal',
              comentario: recipeItem.comentario || ''
            },
            count
          )
        );
      }
      continue;
    }

    if (recipeItem.role === 'union') {
      const count = Math.round(evaluateBductoFormula(recipeItem.cantFormula, formulaVars) ?? unionCount);
      if (count > 0) {
        rows.push(
          countedAccessory(
            {
              id: newId(),
              ...shared,
              tagUnico: '',
              descripcion: customDesc || unionDescription(parsed.diameter),
              diametro: customDiam || unionDiametro(parsed.diameter),
              kind: 'union',
              comentario: recipeItem.comentario || ''
            },
            count
          )
        );
      }
      continue;
    }

    if (recipeItem.role === 'elevation') {
      const desc = customDesc || conduitDescription(parsed.diameter);
      const diam = customDiam || parsed.diameter;
      for (const line of prompt.elevations) {
        const length = round2(line.lengthM);
        const quantity = Math.round(line.quantity);
        if (length <= 0 || quantity <= 0) continue;
        pushMeasured('elevation', desc, diam, length, quantity, true);
      }
      continue;
    }

    if (recipeItem.role === 'adaptador') {
      const count = Math.round(evaluateBductoFormula(recipeItem.cantFormula, formulaVars) ?? adaptadorCount);
      if (usesRightAngle && count > 0) {
        rows.push(
          countedAccessory(
            {
              id: newId(),
              ...shared,
              tagUnico: '',
              descripcion: customDesc || adaptadorDescription(parsed.diameter),
              diametro: customDiam || adaptadorDiametro(parsed.diameter),
              kind: 'adaptador',
              comentario: recipeItem.comentario || ''
            },
            count
          )
        );
      }
      continue;
    }

    if (recipeItem.role === 'curve') {
      for (const choice of prompt.curves) {
        const quantity = Math.round(choice.quantity);
        const length = round2(choice.lengthM);
        if (quantity <= 0 || length <= 0) continue;
        const catalogItem = getCurveCatalog().find(item => item.id === choice.catalogId);
        if (!catalogItem || catalogItem.diameter !== parsed.diameter) continue;
        pushMeasured('curve', curveDescription(catalogItem), curveDiametro(catalogItem), length, quantity, true);
      }
      continue;
    }

    if (recipeItem.role === 'cinta') {
      const cintaLen = evaluateBductoFormula(recipeItem.longitudFormula, formulaVars) ?? lengthM;
      const cintaCant = evaluateBductoFormula(recipeItem.cantFormula, formulaVars) ?? 1;
      if (cintaLen > 0 && cintaCant > 0) {
        rows.push({
          id: newId(),
          ...shared,
          tagUnico: '',
          descripcion: customDesc || cintaDescription(),
          diametro: customDiam || CINTA_DIAMETRO,
          longitudM: round2(cintaLen),
          cantXd: round2(cintaCant),
          metrado: round2(cintaLen * cintaCant),
          und: recipeItem.und || 'm',
          kind: 'cinta',
          comentario: recipeItem.comentario || ''
        });
      }
      continue;
    }

    if (recipeItem.role === 'custom') {
      const desc = customDesc || recipeItem.name.trim();
      if (!desc) continue;
      const itemLen = evaluateBductoFormula(recipeItem.longitudFormula, formulaVars) ?? 0;
      const itemCant = evaluateBductoFormula(recipeItem.cantFormula, formulaVars) ?? 0;
      if (itemLen <= 0 || itemCant <= 0) continue;
      rows.push({
        id: newId(),
        ...shared,
        tagUnico: '',
        descripcion: desc,
        diametro: customDiam || parsed.diameter,
        longitudM: round2(itemLen),
        cantXd: round2(itemCant),
        metrado: round2(itemLen * itemCant),
        und: recipeItem.und || 'und',
        kind: 'custom',
        comentario: recipeItem.comentario || ''
      });
    }
  }

  // #region agent log
  fetch('http://127.0.0.1:7553/ingest/a68ab0cd-10e6-497e-8979-86720b62c569',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'b40dbc'},body:JSON.stringify({sessionId:'b40dbc',location:'expandBducto.ts:return',message:'row comments',data:{kinds:rows.map(row=>row.kind),comments:rows.map(row=>row.comentario),zeroElevations:prompt.elevations.filter(line=>line.lengthM<=0||line.quantity<=0).length},timestamp:Date.now(),hypothesisId:'B',runId:'post-fix'})}).catch(()=>{});
  // #endregion
  return { ok: true, parsed, rows };
}

export function parseSourceBlock(text: string): { rows: Array<Omit<BductoSource, 'id'>>; errors: string[] } {
  const rows: Array<Omit<BductoSource, 'id'>> = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/);

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const columns = splitColumns(line);
    if (columns.length < 3) {
      errors.push(`Línea ${index + 1}: se esperan plano, tag y longitud.`);
      return;
    }
    const [plano, tagEnPlano, qtyRaw] = columns;
    if (/^PLANO$/i.test(plano) && /TAG/i.test(tagEnPlano)) return;
    const quantity = Number(qtyRaw.replace(',', '.'));
    const candidate = { plano, tagEnPlano, quantity };
    const parsed = parseBductoSource(candidate);
    if (typeof parsed === 'string') {
      errors.push(`Línea ${index + 1}: ${parsed}`);
      return;
    }
    rows.push({
      plano: plano.trim().toUpperCase(),
      tagEnPlano: tagEnPlano.trim().toUpperCase().replace(/\s+/g, ' '),
      quantity: round2(quantity)
    });
  });

  return { rows, errors };
}

export interface BductoRejectedRow {
  fila: number;
  plano: string;
  tagEnPlano: string;
  quantity: string;
  desde: string;
  hasta: string;
  motivo: string;
}

export interface BductoSheetResult {
  rows: Array<Omit<BductoSource, 'id'>>;
  errors: string[];
  rejectedRows: BductoRejectedRow[];
}
/* Header folding is shared via foldHeaderCell (shared/lib/readSheetMatrix.ts). */


/**
 * Reads a sheet laid out as PLANO | DESDE | HASTA | TAG EN PLANO | LONGITUD TUBERÍA.
 * DESDE and HASTA are optional columns. The header row can sit below a title.
 */
export function parseBductoSheet(matrix: unknown[][]): BductoSheetResult {
  const rows: Array<Omit<BductoSource, 'id'>> = [];
  const errors: string[] = [];
  const rejectedRows: BductoRejectedRow[] = [];
  let headerIdx = -1;
  const cols: Record<BductoImportFieldKey | 'rev', number> = {
    plano: -1,
    desde: -1,
    hasta: -1,
    tagEnPlano: -1,
    quantity: -1,
    rev: -1
  };
  const requiredKeys = BDUCTO_IMPORT_COLUMNS.filter(col => col.required).map(col => col.key);

  for (let r = 0; r < Math.min(matrix.length, 20); r++) {
    const line = matrix[r] || [];
    const found: Record<BductoImportFieldKey | 'rev', number> = {
      plano: -1,
      desde: -1,
      hasta: -1,
      tagEnPlano: -1,
      quantity: -1,
      rev: -1
    };
    line.forEach((cell, index) => {
      const name = foldHeaderCell(cell);
      const matched = matchBductoImportColumn(name);
      if (matched) found[matched] = index;
      else if (name === 'REV' || name === 'REVISION') found.rev = index;
    });
    if (requiredKeys.every(key => found[key] >= 0)) {
      headerIdx = r;
      Object.assign(cols, found);
      break;
    }
  }

  if (headerIdx < 0) {
    const rej = rejectionRuleSnapshot();
    const requiredHeaders = BDUCTO_IMPORT_COLUMNS.filter(col => col.required).map(col => col.header);
    const fallbackRequired = `${requiredHeaders.slice(0, -1).join(', ')} y ${requiredHeaders[requiredHeaders.length - 1]}`;
    const msg = rej.isEnabled('bductos.header_columns')
      ? rej.message('bductos.header_columns')
      : `No encontré las columnas ${fallbackRequired}.`;
    return { rows, errors: [msg], rejectedRows };
  }

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const line = matrix[r] || [];
    const plano = String(line[cols.plano] ?? '').trim();
    const tagEnPlano = String(line[cols.tagEnPlano] ?? '').trim();
    const qtyRaw = line[cols.quantity];
    const desde = cols.desde >= 0 ? String(line[cols.desde] ?? '').trim() : '';
    const hasta = cols.hasta >= 0 ? String(line[cols.hasta] ?? '').trim() : '';
    const rev = cols.rev >= 0 ? String(line[cols.rev] ?? '').trim().toUpperCase() : '0';
    if (!plano && !tagEnPlano && (qtyRaw === '' || qtyRaw == null) && !desde && !hasta) continue;

    const quantity = typeof qtyRaw === 'number' ? qtyRaw : Number(String(qtyRaw ?? '').replace(',', '.'));
    const candidate = { plano, tagEnPlano, quantity };
    const parsed = parseBductoSource(candidate);
    if (typeof parsed === 'string') {
      errors.push(`Fila ${r + 1}: ${parsed}`);
      rejectedRows.push({
        fila: r + 1,
        plano,
        tagEnPlano,
        quantity: typeof qtyRaw === 'number' ? String(qtyRaw) : String(qtyRaw ?? ''),
        desde,
        hasta,
        motivo: parsed
      });
      continue;
    }
    rows.push({
      plano: plano.toUpperCase(),
      rev: rev || '0',
      tagEnPlano: tagEnPlano.toUpperCase().replace(/\s+/g, ' '),
      quantity: round2(quantity),
      desde: desde.toUpperCase(),
      hasta: hasta.toUpperCase()
    });
  }

  if (rows.length === 0 && errors.length === 0) {
    const rej = rejectionRuleSnapshot();
    errors.push(rej.isEnabled('bductos.empty_file') ? rej.message('bductos.empty_file') : 'El Excel no tiene tramos.');
  }
  return { rows, errors, rejectedRows };
}

/** Rebuilds the prompt from generated rows when the tramo was saved before prompts were stored. */
export function promptFromRows(source: BductoSource, rows: BductoRow[]): BductoPrompt | null {
  const own = rows.filter(row => row.sourceId === source.id);
  if (own.length === 0) return null;
  const parsed = parseBductoSource(source);
  if (typeof parsed === 'string') return null;

  const countOf = (kind: BductoRow['kind']) => own.find(row => row.kind === kind)?.cantXd ?? 0;
  const curves = curvesForDiameter(parsed.diameter).map(item => {
    const description = curveDescription(item);
    const row = own.find(candidate => candidate.kind === 'curve' && candidate.descripcion === description);
    return {
      catalogId: item.id,
      lengthM: row ? row.longitudM : item.lengthM,
      quantity: row ? row.cantXd : 0
    };
  });
  const elevations = own
    .filter(row => row.kind === 'elevation')
    .map(row => ({ lengthM: row.longitudM, quantity: row.cantXd }));
  const first = own[0];

  const cinta = own.find(row => row.kind === 'cinta');
  return {
    desde: source.desde || first.desde || '',
    hasta: source.hasta || first.hasta || '',
    quantity: cinta ? cinta.longitudM : source.quantity,
    terminalCount: countOf('terminal'),
    unionCount: countOf('union'),
    adaptadorCount: countOf('adaptador'),
    curves,
    elevations: elevations.length > 0 ? elevations : [{ lengthM: 0, quantity: 0 }]
  };
}

function splitColumns(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map(part => part.trim()).filter(Boolean);
  }
  if (line.includes(';')) {
    return line.split(';').map(part => part.trim()).filter(Boolean);
  }
  const parts = line.split(/\s+/);
  if (parts.length < 3) return parts;
  return [parts[0], parts.slice(1, -1).join(' '), parts[parts.length - 1]];
}
