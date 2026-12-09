-- BDUCTOS BOM Recipe SSOT (Supabase)
-- Controls which material items are generated for every BDUCTOS tramo
-- (built-in items can be toggled/customized; custom items can be added with formulas).
-- Run this once in the Supabase SQL editor; the app seeds built-in defaults on first load.

CREATE TABLE IF NOT EXISTS public.bducto_bom_recipe (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL DEFAULT 'custom',
    built_in BOOLEAN NOT NULL DEFAULT FALSE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    name TEXT NOT NULL DEFAULT '',
    descripcion TEXT NOT NULL DEFAULT '',
    diametro TEXT NOT NULL DEFAULT '{diametro}',
    und TEXT NOT NULL DEFAULT 'und',
    longitud_formula TEXT NOT NULL DEFAULT '1',
    cant_formula TEXT NOT NULL DEFAULT '1',
    comentario TEXT NOT NULL DEFAULT '',
    order_index INTEGER NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bducto_bom_recipe_order ON public.bducto_bom_recipe(order_index);

ALTER TABLE public.bducto_bom_recipe ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public Read Bducto Recipe" ON public.bducto_bom_recipe;
CREATE POLICY "Public Read Bducto Recipe" ON public.bducto_bom_recipe FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public Write Bducto Recipe" ON public.bducto_bom_recipe;
CREATE POLICY "Public Write Bducto Recipe" ON public.bducto_bom_recipe FOR ALL USING (true) WITH CHECK (true);
