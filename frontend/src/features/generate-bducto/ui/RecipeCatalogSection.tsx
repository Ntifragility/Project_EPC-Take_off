import React, { useEffect, useState } from 'react';
import {
  BDUCTO_FORMULA_VARIABLES,
  BductoFormulaVars,
  BductoRecipeItem,
  evaluateBductoFormula,
  renderBductoTemplate
} from '../../../entities/bducto/model/bductoRecipe';
import { useBductoRecipeStore } from '../model/useBductoRecipeStore';
import { useUIStore } from '../../filter-takeoff/model/useUIStore';
import { siteConfirm } from '../../../shared/ui/askSite';
import { uid } from '../../../shared/lib/uid';
import './bductos.css';

const SAMPLE_VARS: BductoFormulaVars = {
  longitud: 19.3,
  vias: 12,
  tramos: 7,
  uniones_embone: 6,
  terminales: 24,
  uniones: 12,
  adaptadores: 12
};
const SAMPLE_DIAMETER = '6"';

function formulaEditable(item: BductoRecipeItem): { longitud: boolean; cant: boolean } {
  if (item.role === 'custom' || item.role === 'cinta') return { longitud: true, cant: true };
  if (item.role === 'terminal' || item.role === 'union' || item.role === 'adaptador' || item.role === 'joint_loss') {
    return { longitud: false, cant: true };
  }
  return { longitud: false, cant: false };
}

function previewText(item: BductoRecipeItem): string {
  const editable = formulaEditable(item);
  if (!editable.longitud && !editable.cant) return 'Calculado automáticamente por el motor de tramos';
  const len = editable.longitud ? evaluateBductoFormula(item.longitudFormula, SAMPLE_VARS) : 1;
  const cant = editable.cant ? evaluateBductoFormula(item.cantFormula, SAMPLE_VARS) : 1;
  if (len === null || cant === null) return '⚠ Fórmula inválida';
  const metrado = Math.round(len * cant * 100) / 100;
  return `Ej. (12 vías, 6", 19.3 m): Long ${len} × Cant ${cant} = ${metrado} ${item.und || 'und'}`;
}

export const RecipeCatalogSection: React.FC = () => {
  const items = useBductoRecipeStore(state => state.items);
  const loaded = useBductoRecipeStore(state => state.loaded);
  const syncing = useBductoRecipeStore(state => state.syncing);
  const loadRecipe = useBductoRecipeStore(state => state.loadRecipe);
  const saveItem = useBductoRecipeStore(state => state.saveItem);
  const deleteCustomItem = useBductoRecipeStore(state => state.deleteCustomItem);
  const resetAll = useBductoRecipeStore(state => state.resetAll);
  const showToast = useUIStore(state => state.showToast);

  const [editing, setEditing] = useState<BductoRecipeItem | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) void loadRecipe();
  }, [loaded, loadRecipe]);

  const handleToggle = async (item: BductoRecipeItem) => {
    setSavingId(item.id);
    const ok = await saveItem({ ...item, enabled: !item.enabled });
    setSavingId(null);
    showToast(
      ok
        ? `${item.name} ${!item.enabled ? 'activado' : 'desactivado'} (guardado en Supabase)`
        : `${item.name} actualizado localmente (sin conexión a Supabase)`,
      ok ? 'success' : 'warn'
    );
  };

  const handleNewCustom = () => {
    const maxOrder = items.reduce((max, item) => Math.max(max, item.orderIndex), 80);
    setEditing({
      id: `custom.${uid()}`,
      role: 'custom',
      builtIn: false,
      enabled: true,
      name: '',
      descripcion: '',
      diametro: '{diametro}',
      und: 'und',
      longitudFormula: '1',
      cantFormula: 'vias',
      comentario: '',
      orderIndex: maxOrder + 10
    });
  };

  const handleSaveDraft = async () => {
    if (!editing) return;
    const cleanName = editing.name.trim() || editing.descripcion.trim();
    if (!cleanName) {
      showToast('Escribe un nombre o descripción para el ítem', 'warn');
      return;
    }
    const editable = formulaEditable(editing);
    if (editable.longitud && evaluateBductoFormula(editing.longitudFormula, SAMPLE_VARS) === null) {
      showToast('La fórmula de Longitud tiene un error de sintaxis', 'warn');
      return;
    }
    if (editable.cant && evaluateBductoFormula(editing.cantFormula, SAMPLE_VARS) === null) {
      showToast('La fórmula de Cantidad tiene un error de sintaxis', 'warn');
      return;
    }

    setSavingId(editing.id);
    const payload: BductoRecipeItem = {
      ...editing,
      name: cleanName,
      descripcion: editing.descripcion.trim().toUpperCase(),
      diametro: editing.diametro.trim().toUpperCase(),
      und: editing.und.trim() || 'und',
      comentario: editing.comentario.trim().toUpperCase()
    };
    const ok = await saveItem(payload);
    setSavingId(null);
    setEditing(null);
    showToast(
      ok ? 'Receta guardada en Supabase (aplica a próximos tramos)' : 'Receta guardada localmente (sin sincronizar con Supabase)',
      ok ? 'success' : 'warn'
    );
  };

  const handleDelete = async (item: BductoRecipeItem) => {
    if (item.builtIn) return;
    if (!(await siteConfirm(`¿Eliminar el ítem personalizado "${item.name}" de la receta de BDUCTOS?`))) return;
    setSavingId(item.id);
    const ok = await deleteCustomItem(item.id);
    setSavingId(null);
    if (editing?.id === item.id) setEditing(null);
    showToast(ok ? 'Ítem eliminado de la receta' : 'Ítem eliminado localmente', ok ? 'success' : 'warn');
  };

  const handleResetAll = async () => {
    if (!(await siteConfirm('¿Restaurar la receta de BDUCTOS a sus valores de fábrica? Se eliminarán los ítems personalizados.'))) return;
    setSavingId('__all__');
    const ok = await resetAll();
    setSavingId(null);
    setEditing(null);
    showToast(ok ? 'Receta restaurada a valores de fábrica' : 'Receta restaurada localmente', ok ? 'success' : 'warn');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px 14px' }}>
      <div className="rr-banner">
        <div>
          <div>
            <strong>Receta de ítems generados por tramo (BOM):</strong> activa o desactiva ítems como{' '}
            <code>CINTA ROJA</code>, <code>UNION</code>, etc., edita sus fórmulas o agrega nuevos materiales automáticos.
            {syncing && ' Sincronizando…'}
          </div>
          <div style={{ marginTop: '4px', color: 'var(--mu)', fontSize: '11px' }}>
            Variables disponibles:{' '}
            {BDUCTO_FORMULA_VARIABLES.map((v, i) => (
              <React.Fragment key={v.name}>
                {i > 0 && ', '}
                <code title={v.label}>{v.name}</code>
              </React.Fragment>
            ))}
            {' · '}Placeholder en texto: <code>{'{diametro}'}</code>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" style={{ fontSize: '12px', padding: '6px 12px' }} onClick={handleNewCustom}>
          + Agregar ítem personalizado
        </button>
        <button
          type="button"
          className="btn-ghost"
          style={{ fontSize: '11.5px' }}
          disabled={savingId === '__all__'}
          onClick={() => void handleResetAll()}
        >
          Restaurar fábrica
        </button>
      </div>

      {editing && (
        <div
          style={{
            border: '1px solid var(--accent)',
            borderRadius: '8px',
            background: 'var(--s1)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}
        >
          <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--tx-hd)' }}>
            {editing.builtIn ? `Editar ítem del sistema: ${editing.name}` : 'Ítem personalizado de BDUCTOS'}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: '8px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Nombre</span>
              <input
                type="text"
                className="input"
                value={editing.name}
                onChange={e => setEditing({ ...editing, name: e.target.value })}
                placeholder="Ej. Separador PVC"
                style={{ fontSize: '12px' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Orden</span>
              <input
                type="number"
                className="input"
                value={editing.orderIndex}
                onChange={e => setEditing({ ...editing, orderIndex: parseInt(e.target.value, 10) || 0 })}
                style={{ fontSize: '12px', fontFamily: 'var(--mo)' }}
              />
            </label>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>
              Descripción en Metrado {editing.builtIn && <span style={{ fontWeight: 400, color: 'var(--mu)' }}>(vacío = usar Catálogo de Materiales)</span>}
            </span>
            <input
              type="text"
              className="input"
              value={editing.descripcion}
              onChange={e => setEditing({ ...editing, descripcion: e.target.value })}
              placeholder='Ej. SEPARADOR PVC D={diametro}'
              style={{ fontSize: '12px', fontFamily: 'var(--mo)' }}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px 1fr', gap: '8px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Diámetro / Material</span>
              <input
                type="text"
                className="input"
                value={editing.diametro}
                onChange={e => setEditing({ ...editing, diametro: e.target.value })}
                placeholder="{diametro}"
                style={{ fontSize: '12px', fontFamily: 'var(--mo)' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Unidad</span>
              <input
                type="text"
                className="input"
                value={editing.und}
                onChange={e => setEditing({ ...editing, und: e.target.value })}
                placeholder="und"
                style={{ fontSize: '12px', fontFamily: 'var(--mo)' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Comentario</span>
              <input
                type="text"
                className="input"
                value={editing.comentario}
                onChange={e => setEditing({ ...editing, comentario: e.target.value })}
                placeholder="Opcional"
                style={{ fontSize: '12px' }}
              />
            </label>
          </div>

          {(formulaEditable(editing).longitud || formulaEditable(editing).cant) && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              {formulaEditable(editing).longitud && (
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Fórmula Longitud</span>
                  <input
                    type="text"
                    className="input"
                    value={editing.longitudFormula}
                    onChange={e => setEditing({ ...editing, longitudFormula: e.target.value })}
                    placeholder="1 o longitud"
                    style={{ fontSize: '12px', fontFamily: 'var(--mo)' }}
                    spellCheck={false}
                  />
                </label>
              )}
              {formulaEditable(editing).cant && (
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-hd)' }}>Fórmula Cantidad (CANT X D)</span>
                  <input
                    type="text"
                    className="input"
                    value={editing.cantFormula}
                    onChange={e => setEditing({ ...editing, cantFormula: e.target.value })}
                    placeholder="vias o longitud * 0.5"
                    style={{ fontSize: '12px', fontFamily: 'var(--mo)' }}
                    spellCheck={false}
                  />
                </label>
              )}
            </div>
          )}

          <div style={{ fontSize: '11px', color: 'var(--mu)', fontFamily: 'var(--mo)' }}>
            {editing.descripcion.trim() && (
              <div>Vista previa desc.: {renderBductoTemplate(editing.descripcion, SAMPLE_DIAMETER)}</div>
            )}
            <div>{previewText(editing)}</div>
          </div>

          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={savingId === editing.id}
              onClick={() => void handleSaveDraft()}
            >
              {savingId === editing.id ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {items.map(item => (
          <div
            key={item.id}
            className={`rr-row${!item.enabled ? ' is-disabled' : ''}`}
          >
            <div className="rr-row-summary">
              <button
                type="button"
                role="switch"
                aria-checked={item.enabled}
                disabled={savingId === item.id}
                onClick={() => void handleToggle(item)}
                className={`rr-switch${item.enabled ? ' is-on' : ''}`}
              >
                <span className="rr-switch-track">
                  <span className="rr-switch-thumb" />
                </span>
                <span>{item.enabled ? 'Activo' : 'Apagado'}</span>
              </button>

              <div className="rr-row-main" onClick={() => setEditing({ ...item })}>
                <div className="rr-row-title-line">
                  <span className="rr-row-title">{item.name}</span>
                  <span className={`rr-badge${item.builtIn ? '' : ' is-accent'}`}>
                    {item.builtIn ? 'Sistema' : 'Personalizado'}
                  </span>
                  <span className="rr-code-id">#{item.orderIndex}</span>
                </div>
                {item.descripcion && (
                  <div style={{ fontSize: '11.5px', color: 'var(--tx)', fontFamily: 'var(--mo)', marginTop: '2px' }}>
                    {item.descripcion} ({item.und})
                  </div>
                )}
                <div className="rr-row-desc">{previewText(item)}</div>
              </div>

              <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                  onClick={() => setEditing({ ...item })}
                >
                  Editar
                </button>
                {!item.builtIn && (
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '11px', padding: '4px 8px', color: 'var(--rd)' }}
                    disabled={savingId === item.id}
                    onClick={() => void handleDelete(item)}
                  >
                    Eliminar
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
