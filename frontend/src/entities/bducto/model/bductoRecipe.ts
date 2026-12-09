export type BductoRecipeRole =
  | 'conduit'
  | 'joint_loss'
  | 'terminal'
  | 'union'
  | 'elevation'
  | 'adaptador'
  | 'curve'
  | 'cinta'
  | 'custom';

export interface BductoRecipeItem {
  id: string;
  role: BductoRecipeRole;
  /** Built-in items cannot be deleted (only enabled/disabled or customized). */
  builtIn: boolean;
  enabled: boolean;
  name: string;
  /** Description template; supports {diametro}. Blank on built-in uses the Material Catalog. */
  descripcion: string;
  /** Diameter/material label template; supports {diametro}. Blank on built-in uses the default. */
  diametro: string;
  und: string;
  /** Arithmetic expression for LONGITUD (m). */
  longitudFormula: string;
  /** Arithmetic expression for CANT X D. */
  cantFormula: string;
  comentario: string;
  orderIndex: number;
  updatedAt?: string;
}

export interface BductoFormulaVars {
  longitud: number;
  vias: number;
  tramos: number;
  uniones_embone: number;
  terminales: number;
  uniones: number;
  adaptadores: number;
}

export const BDUCTO_FORMULA_VARIABLES: readonly { name: keyof BductoFormulaVars; label: string }[] = [
  { name: 'longitud', label: 'Longitud del tramo (m)' },
  { name: 'vias', label: 'Cantidad de vías' },
  { name: 'tramos', label: 'Número de tubos (3.05 m)' },
  { name: 'uniones_embone', label: 'Uniones entre tubos (tramos - 1)' },
  { name: 'terminales', label: 'Terminales ingresados' },
  { name: 'uniones', label: 'Uniones ingresadas' },
  { name: 'adaptadores', label: 'Adaptadores ingresados' }
] as const;

export function defaultBductoRecipe(): BductoRecipeItem[] {
  return [
    {
      id: 'builtin.conduit',
      role: 'conduit',
      builtIn: true,
      enabled: true,
      name: 'Tubería (Conduit por tramos de 3.05 m)',
      descripcion: '',
      diametro: '{diametro}',
      und: 'm',
      longitudFormula: 'longitud',
      cantFormula: 'vias',
      comentario: '',
      orderIndex: 10
    },
    {
      id: 'builtin.joint_loss',
      role: 'joint_loss',
      builtIn: true,
      enabled: true,
      name: 'Pérdida por embone',
      descripcion: '',
      diametro: '{diametro}',
      und: 'm',
      longitudFormula: '1',
      cantFormula: 'uniones_embone * vias',
      comentario: '',
      orderIndex: 20
    },
    {
      id: 'builtin.terminal',
      role: 'terminal',
      builtIn: true,
      enabled: true,
      name: 'Terminal / Campana (End Bell)',
      descripcion: '',
      diametro: '',
      und: 'und',
      longitudFormula: '1',
      cantFormula: 'terminales',
      comentario: '',
      orderIndex: 30
    },
    {
      id: 'builtin.union',
      role: 'union',
      builtIn: true,
      enabled: true,
      name: 'Unión PVC',
      descripcion: '',
      diametro: '',
      und: 'und',
      longitudFormula: '1',
      cantFormula: 'uniones',
      comentario: '',
      orderIndex: 40
    },
    {
      id: 'builtin.elevation',
      role: 'elevation',
      builtIn: true,
      enabled: true,
      name: 'Verticales / Elevaciones',
      descripcion: '',
      diametro: '{diametro}',
      und: 'm',
      longitudFormula: '1',
      cantFormula: '1',
      comentario: 'VERTICAL',
      orderIndex: 50
    },
    {
      id: 'builtin.adaptador',
      role: 'adaptador',
      builtIn: true,
      enabled: true,
      name: 'Adaptador PVC (con curva 90°)',
      descripcion: '',
      diametro: '',
      und: 'und',
      longitudFormula: '1',
      cantFormula: 'adaptadores',
      comentario: '',
      orderIndex: 60
    },
    {
      id: 'builtin.curve',
      role: 'curve',
      builtIn: true,
      enabled: true,
      name: 'Curvas PVC',
      descripcion: '',
      diametro: '',
      und: 'm',
      longitudFormula: '1',
      cantFormula: '1',
      comentario: '',
      orderIndex: 70
    },
    {
      id: 'builtin.cinta',
      role: 'cinta',
      builtIn: true,
      enabled: true,
      name: 'Cinta de riesgo eléctrico (roja)',
      descripcion: '',
      diametro: '',
      und: 'm',
      longitudFormula: 'longitud',
      cantFormula: '1',
      comentario: '',
      orderIndex: 80
    }
  ];
}

export function renderBductoTemplate(template: string, diameter: string): string {
  return (template || '').replace(/\{diametro\}/gi, diameter).trim();
}

/**
 * Safe recursive-descent arithmetic evaluator for BDUCTOS BOM formulas.
 * Supports +, -, *, /, parentheses, 'x' as '*', and BductoFormulaVars.
 */
export function evaluateBductoFormula(formula: string, vars: BductoFormulaVars): number | null {
  if (!formula || typeof formula !== 'string') return null;
  const trimmed = formula.trim();
  if (!trimmed) return null;

  const direct = Number(trimmed.replace(',', '.'));
  if (!Number.isNaN(direct) && Number.isFinite(direct)) return direct;

  let expr = trimmed.toLowerCase().replace(/,/g, '.');
  // Replace longest variable names first so 'uniones_embone' matches before 'uniones'.
  const entries: Array<[string, number]> = [
    ['uniones_embone', vars.uniones_embone],
    ['adaptadores', vars.adaptadores],
    ['terminales', vars.terminales],
    ['longitud', vars.longitud],
    ['uniones', vars.uniones],
    ['tramos', vars.tramos],
    ['vias', vars.vias]
  ];
  for (const [key, val] of entries) {
    const safeVal = Number.isFinite(val) ? val : 0;
    expr = expr.replace(new RegExp(`\\b${key}\\b`, 'g'), String(safeVal));
  }
  expr = expr.replace(/\bx\b/g, '*').replace(/×/g, '*');

  if (!/^[0-9.\s+\-*/()]+$/.test(expr)) return null;

  try {
    return parseExpression(expr.replace(/\s+/g, ''));
  } catch {
    return null;
  }
}

function parseExpression(str: string): number {
  let pos = 0;

  function parseNumber(): number {
    let numStr = '';
    if (str[pos] === '+' || str[pos] === '-') numStr += str[pos++];
    while (pos < str.length && ((str[pos] >= '0' && str[pos] <= '9') || str[pos] === '.')) {
      numStr += str[pos++];
    }
    const val = parseFloat(numStr);
    if (Number.isNaN(val)) throw new Error('Invalid number');
    return val;
  }

  function parseFactor(): number {
    if (str[pos] === '(') {
      pos++;
      const val = parseAddSub();
      if (str[pos] !== ')') throw new Error('Unclosed parenthesis');
      pos++;
      return val;
    }
    return parseNumber();
  }

  function parseMulDiv(): number {
    let val = parseFactor();
    while (pos < str.length && (str[pos] === '*' || str[pos] === '/')) {
      const op = str[pos++];
      const next = parseFactor();
      if (op === '*') val *= next;
      else val = next === 0 ? 0 : val / next;
    }
    return val;
  }

  function parseAddSub(): number {
    let val = parseMulDiv();
    while (pos < str.length && (str[pos] === '+' || str[pos] === '-')) {
      const op = str[pos++];
      const next = parseMulDiv();
      if (op === '+') val += next;
      else val -= next;
    }
    return val;
  }

  const result = parseAddSub();
  if (pos !== str.length || !Number.isFinite(result)) throw new Error('Trailing tokens');
  return Math.round(result * 100) / 100;
}

// Active recipe registry (same pattern as catalog.ts so pure domain code reads synchronously).
let activeRecipe: BductoRecipeItem[] = defaultBductoRecipe();
const listeners = new Set<() => void>();

export function getBductoRecipe(): BductoRecipeItem[] {
  return activeRecipe;
}

export function setBductoRecipe(items: BductoRecipeItem[]): void {
  activeRecipe = [...items].sort((a, b) => a.orderIndex - b.orderIndex);
  listeners.forEach(fn => fn());
}

export function subscribeBductoRecipe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Merges stored recipe rows over built-in defaults while preserving custom items. */
export function mergeBductoRecipeWithDefaults(stored: BductoRecipeItem[]): BductoRecipeItem[] {
  const byId = new Map(stored.map(item => [item.id, item]));
  const builtIns = defaultBductoRecipe().map(def => {
    const saved = byId.get(def.id);
    if (!saved) return def;
    return {
      ...def,
      enabled: saved.enabled,
      name: saved.name || def.name,
      descripcion: saved.descripcion ?? def.descripcion,
      diametro: saved.diametro ?? def.diametro,
      und: saved.und || def.und,
      longitudFormula: saved.longitudFormula || def.longitudFormula,
      cantFormula: saved.cantFormula || def.cantFormula,
      comentario: saved.comentario ?? def.comentario,
      orderIndex: Number.isFinite(saved.orderIndex) ? saved.orderIndex : def.orderIndex,
      updatedAt: saved.updatedAt
    };
  });
  const builtInIds = new Set(builtIns.map(item => item.id));
  const customs = stored.filter(item => !item.builtIn && !builtInIds.has(item.id));
  return [...builtIns, ...customs].sort((a, b) => a.orderIndex - b.orderIndex);
}
