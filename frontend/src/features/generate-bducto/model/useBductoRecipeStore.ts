import { createStore } from '../../../shared/lib/store';
import { supabase } from '../../../shared/api/supabase';
import {
  BductoRecipeItem,
  BductoRecipeRole,
  defaultBductoRecipe,
  mergeBductoRecipeWithDefaults,
  setBductoRecipe
} from '../../../entities/bducto/model/bductoRecipe';

const CACHE_KEY = 'epc-bducto-recipe-cache';
const TABLE = 'bducto_bom_recipe';

export interface BductoRecipeState {
  items: BductoRecipeItem[];
  loaded: boolean;
  syncing: boolean;
}

export interface BductoRecipeActions {
  loadRecipe: () => Promise<void>;
  saveItem: (item: BductoRecipeItem) => Promise<boolean>;
  deleteCustomItem: (id: string) => Promise<boolean>;
  resetAll: () => Promise<boolean>;
}

export type BductoRecipeStore = BductoRecipeState & BductoRecipeActions;

function loadCache(): BductoRecipeItem[] | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as BductoRecipeItem[];
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCache(items: BductoRecipeItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CACHE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function rowToItem(row: any): BductoRecipeItem {
  return {
    id: String(row.id),
    role: (row.role as BductoRecipeRole) || 'custom',
    builtIn: Boolean(row.built_in),
    enabled: row.enabled !== false,
    name: String(row.name ?? ''),
    descripcion: String(row.descripcion ?? ''),
    diametro: String(row.diametro ?? ''),
    und: String(row.und ?? 'und'),
    longitudFormula: String(row.longitud_formula ?? '1'),
    cantFormula: String(row.cant_formula ?? '1'),
    comentario: String(row.comentario ?? ''),
    orderIndex: typeof row.order_index === 'number' ? row.order_index : 100,
    updatedAt: row.updated_at
  };
}

function itemToRow(item: BductoRecipeItem): Record<string, unknown> {
  return {
    id: item.id,
    role: item.role,
    built_in: item.builtIn,
    enabled: item.enabled,
    name: item.name,
    descripcion: item.descripcion,
    diametro: item.diametro,
    und: item.und,
    longitud_formula: item.longitudFormula,
    cant_formula: item.cantFormula,
    comentario: item.comentario,
    order_index: item.orderIndex,
    updated_at: new Date().toISOString()
  };
}

async function fetchRemote(): Promise<BductoRecipeItem[] | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.from(TABLE).select('*').order('order_index', { ascending: true });
    if (error) throw error;
    if (!data || data.length === 0) return null;
    return (data as any[]).map(rowToItem);
  } catch (err) {
    console.warn('Bducto recipe fetch notice:', err);
    return null;
  }
}

const initialItems = mergeBductoRecipeWithDefaults(loadCache() || []);
setBductoRecipe(initialItems);

export const useBductoRecipeStore = createStore<BductoRecipeStore>((set, get) => ({
  items: initialItems,
  loaded: false,
  syncing: false,

  loadRecipe: async () => {
    if (get().loaded) return;
    set({ syncing: true });
    try {
      const remote = await fetchRemote();
      if (remote && remote.length > 0) {
        const merged = mergeBductoRecipeWithDefaults(remote);
        setBductoRecipe(merged);
        saveCache(merged);
        set({ items: merged, loaded: true });
      } else {
        const merged = get().items.length > 0 ? get().items : defaultBductoRecipe();
        setBductoRecipe(merged);
        saveCache(merged);
        set({ items: merged, loaded: true });
        if (supabase) {
          try {
            await supabase.from(TABLE).upsert(merged.map(itemToRow), { onConflict: 'id' });
          } catch (err) {
            console.warn('Bducto recipe seed notice:', err);
          }
        }
      }
    } finally {
      set({ syncing: false });
    }
  },

  saveItem: async (item: BductoRecipeItem) => {
    const stamped = { ...item, updatedAt: new Date().toISOString() };
    const exists = get().items.some(existing => existing.id === item.id);
    const next = (exists
      ? get().items.map(existing => (existing.id === item.id ? stamped : existing))
      : [...get().items, stamped]
    ).sort((a, b) => a.orderIndex - b.orderIndex);

    setBductoRecipe(next);
    saveCache(next);
    set({ items: next });

    if (supabase) {
      try {
        const { error } = await supabase.from(TABLE).upsert(itemToRow(stamped), { onConflict: 'id' });
        if (error) throw error;
      } catch (err) {
        console.warn('Bducto recipe save notice (kept locally):', err);
        return false;
      }
    }
    return true;
  },

  deleteCustomItem: async (id: string) => {
    const target = get().items.find(item => item.id === id);
    if (!target || target.builtIn) return false;
    const next = get().items.filter(item => item.id !== id);
    setBductoRecipe(next);
    saveCache(next);
    set({ items: next });

    if (supabase) {
      try {
        const { error } = await supabase.from(TABLE).delete().eq('id', id);
        if (error) throw error;
      } catch (err) {
        console.warn('Bducto recipe delete notice (removed locally):', err);
        return false;
      }
    }
    return true;
  },

  resetAll: async () => {
    const defaults = defaultBductoRecipe();
    const customIds = get().items.filter(item => !item.builtIn).map(item => item.id);
    setBductoRecipe(defaults);
    saveCache(defaults);
    set({ items: defaults });

    if (supabase) {
      try {
        if (customIds.length > 0) {
          await supabase.from(TABLE).delete().in('id', customIds);
        }
        const { error } = await supabase.from(TABLE).upsert(defaults.map(itemToRow), { onConflict: 'id' });
        if (error) throw error;
      } catch (err) {
        console.warn('Bducto recipe reset notice (kept locally):', err);
        return false;
      }
    }
    return true;
  }
}));
