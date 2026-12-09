import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { ModalShell } from '../../../shared/ui/ModalShell';
import { useRejectionRulesStore } from '../model/useRejectionRulesStore';
import {
  RejectionRule,
  RejectionRuleScope,
  REJECTION_RULE_SCOPES,
  scopeLabel
} from '../model/rejectionRules';
import { useUIStore } from '../../filter-takeoff/model/useUIStore';
import { siteConfirm } from '../../../shared/ui/askSite';

function ParamEditor({
  rule,
  onChange
}: {
  rule: RejectionRule;
  onChange: (params: Record<string, string | boolean | number>) => void;
}) {
  if (rule.paramDefs.length === 0) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
      {rule.paramDefs.map(def => {
        const value = rule.params[def.key];
        return (
          <label key={def.key} className="rr-field-label">
            <span className="rr-field-title">
              {def.label.toUpperCase()}:
              {def.hint && <span className="rr-field-hint" style={{ textTransform: 'none' }}> — {def.hint}</span>}
            </span>
            {def.type === 'boolean' ? (
              <div style={{ display: 'flex', gap: '6px', maxWidth: '180px' }}>
                <button
                  type="button"
                  onClick={() => onChange({ ...rule.params, [def.key]: true })}
                  className={`modal-choice${value === true ? ' is-active' : ''}`}
                  style={{ padding: '6px 10px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  SÍ
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ ...rule.params, [def.key]: false })}
                  className={`modal-choice${value !== true ? ' is-active' : ''}`}
                  style={{ padding: '6px 10px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  NO
                </button>
              </div>
            ) : def.type === 'number' ? (
              <input
                type="number"
                step="any"
                className="input"
                value={typeof value === 'number' ? value : Number(value) || 0}
                onChange={e => onChange({ ...rule.params, [def.key]: parseFloat(e.target.value) || 0 })}
                style={{ height: '34px', fontFamily: 'var(--mo)', fontSize: '12px', maxWidth: '180px' }}
              />
            ) : (
              <input
                type="text"
                className="input"
                value={typeof value === 'string' ? value : String(value ?? '')}
                onChange={e => onChange({ ...rule.params, [def.key]: e.target.value })}
                style={{ height: '34px', fontFamily: 'var(--mo)', fontSize: '12px' }}
                spellCheck={false}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}

export const RejectionRulesModal: React.FC = () => {
  const showModal = useRejectionRulesStore(state => state.showModal);
  const initialScope = useRejectionRulesStore(state => state.initialScope);
  const setShowModal = useRejectionRulesStore(state => state.setShowModal);
  const rules = useRejectionRulesStore(state => state.rules);
  const loaded = useRejectionRulesStore(state => state.loaded);
  const syncing = useRejectionRulesStore(state => state.syncing);
  const loadRules = useRejectionRulesStore(state => state.loadRules);
  const saveRule = useRejectionRulesStore(state => state.saveRule);
  const resetRule = useRejectionRulesStore(state => state.resetRule);
  const resetAll = useRejectionRulesStore(state => state.resetAll);
  const showToast = useUIStore(state => state.showToast);

  const [scopeFilter, setScopeFilter] = useState<'TODAS' | RejectionRuleScope>('TODAS');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, RejectionRule>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (showModal) {
      setScopeFilter(initialScope);
      setSearch('');
      setExpandedId(null);
      if (!loaded) void loadRules();
    } else {
      setDrafts({});
      setExpandedId(null);
    }
  }, [showModal, initialScope, loaded, loadRules]);

  // Keep hooks before early return (React error #310 otherwise).
  const scopeCounts = useMemo(() => {
    const counts: Record<string, number> = { TODAS: rules.length };
    for (const r of rules) {
      counts[r.scope] = (counts[r.scope] || 0) + 1;
    }
    return counts;
  }, [rules]);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return rules.filter(r => {
      if (scopeFilter !== 'TODAS' && r.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        r.name.toUpperCase().includes(q) ||
        r.id.toUpperCase().includes(q) ||
        r.message.toUpperCase().includes(q) ||
        (r.description || '').toUpperCase().includes(q)
      );
    });
  }, [rules, scopeFilter, search]);

  if (!showModal) return null;

  const effective = (rule: RejectionRule): RejectionRule => drafts[rule.id] || rule;
  const isDirty = (rule: RejectionRule): boolean => Boolean(drafts[rule.id]);

  const patchDraft = (rule: RejectionRule, patch: Partial<RejectionRule>) => {
    setDrafts(prev => ({
      ...prev,
      [rule.id]: { ...(prev[rule.id] || rule), ...patch }
    }));
  };

  const handleQuickToggle = async (rule: RejectionRule) => {
    const eff = effective(rule);
    const nextEnabled = !eff.enabled;
    if (isDirty(rule)) {
      patchDraft(rule, { enabled: nextEnabled });
      return;
    }
    setSavingId(rule.id);
    try {
      const ok = await saveRule({ ...rule, enabled: nextEnabled });
      showToast(
        ok
          ? `"${rule.name}" ${nextEnabled ? 'activada' : 'apagada'} (guardado en Supabase)`
          : `"${rule.name}" ${nextEnabled ? 'activada' : 'apagada'} localmente (sin sincronizar)`,
        ok ? 'success' : 'warn'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleSave = async (rule: RejectionRule) => {
    const target = effective(rule);
    setSavingId(rule.id);
    try {
      const ok = await saveRule(target);
      setDrafts(prev => {
        const next = { ...prev };
        delete next[rule.id];
        return next;
      });
      showToast(
        ok
          ? `Regla "${target.name}" guardada en Supabase`
          : `Regla "${target.name}" guardada localmente (no se pudo sincronizar con Supabase)`,
        ok ? 'success' : 'warn'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleDiscard = (rule: RejectionRule) => {
    setDrafts(prev => {
      const next = { ...prev };
      delete next[rule.id];
      return next;
    });
  };

  const handleResetOne = async (rule: RejectionRule) => {
    if (!(await siteConfirm(`¿Restaurar "${rule.name}" a sus valores por defecto?`))) return;
    setSavingId(rule.id);
    try {
      await resetRule(rule.id);
      handleDiscard(rule);
      showToast(`Regla "${rule.name}" restaurada`, 'info');
    } finally {
      setSavingId(null);
    }
  };

  const handleResetAll = async () => {
    if (!(await siteConfirm('¿Restaurar TODAS las reglas de rechazo a sus valores de fábrica?'))) return;
    setSavingId('__all__');
    try {
      await resetAll();
      setDrafts({});
      showToast('Todas las reglas restauradas a valores por defecto', 'info');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <ModalShell
      title="Reglas de Rechazo de Excel"
      subtitle="Validaciones activas al importar archivos y texto de MOTIVO DE RECHAZO"
      onClose={() => setShowModal(false)}
      maxWidth="900px"
    >
      <div className="modal-bd">
        {/* SCOPE SEGMENTED SELECTOR (harmonized with RuleTriggerModal) */}
        <div style={{ marginBottom: '12px' }}>
          <label
            style={{
              display: 'block',
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--tx-hd)',
              letterSpacing: '0.04em',
              marginBottom: '6px'
            }}
          >
            IMPORTACIÓN / ÁMBITO:
          </label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setScopeFilter('TODAS')}
              className={`modal-choice${scopeFilter === 'TODAS' ? ' is-active' : ''}`}
              style={{ padding: '7px 10px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
            >
              Todas ({scopeCounts.TODAS || 0})
            </button>
            {REJECTION_RULE_SCOPES.map(s => (
              <button
                key={s.value}
                type="button"
                onClick={() => setScopeFilter(s.value)}
                className={`modal-choice${scopeFilter === s.value ? ' is-active' : ''}`}
                style={{ padding: '7px 10px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                {s.label} ({scopeCounts[s.value] || 0})
              </button>
            ))}
          </div>
        </div>

        {/* SEARCH INPUT ROW */}
        <div style={{ marginBottom: '14px' }}>
          <label
            style={{
              display: 'block',
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--mu)',
              letterSpacing: '0.04em',
              marginBottom: '5px'
            }}
          >
            BUSCAR REGLA O MENSAJE:
          </label>
          <input
            type="text"
            className="input"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Ej. PLANO, TAG, longitud, bductos..."
            style={{ width: '100%', height: '34px', fontSize: '12.5px', boxSizing: 'border-box' }}
          />
        </div>

        {/* RULES TABLE (harmonized with RuleTriggerModal prompt-table) */}
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px'
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--tx-hd)',
                letterSpacing: '0.04em'
              }}
            >
              REGLAS DE VALIDACIÓN ({filtered.length} {filtered.length === 1 ? 'ÍTEM' : 'ÍTEMS'}):
            </div>
            <div style={{ fontSize: '11px', color: 'var(--mu)', fontFamily: 'var(--mo)' }}>
              {syncing ? 'Sincronizando con Supabase…' : 'Clic en Estado para activar/apagar · Guardado en Supabase'}
            </div>
          </div>

          <div
            style={{
              border: '1px solid var(--b1)',
              borderRadius: '6px',
              overflow: 'hidden',
              background: 'var(--s1)',
              maxHeight: '380px',
              overflowY: 'auto'
            }}
          >
            <table
              className="prompt-table"
              style={{ width: '100%', borderCollapse: 'collapse' }}
            >
              <thead>
                <tr>
                  <th style={{ width: '105px', textAlign: 'center' }}>ESTADO</th>
                  <th style={{ width: '235px' }}>REGLA</th>
                  <th>MOTIVO DE RECHAZO</th>
                  <th style={{ width: '88px', textAlign: 'center' }}>ACCIÓN</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--mu)', fontSize: '12px' }}>
                      Sin reglas para el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filtered.map(rule => {
                    const eff = effective(rule);
                    const dirty = isDirty(rule);
                    const expanded = expandedId === rule.id;
                    return (
                      <React.Fragment key={rule.id}>
                        <tr style={{ opacity: eff.enabled ? 1 : 0.65 }}>
                          <td style={{ padding: '7px 8px', textAlign: 'center', verticalAlign: 'middle' }}>
                            <button
                              type="button"
                              disabled={savingId === rule.id}
                              onClick={() => void handleQuickToggle(rule)}
                              title={eff.enabled ? 'Clic para apagar esta regla' : 'Clic para activar esta regla'}
                              style={{
                                width: '100%',
                                minWidth: '82px',
                                padding: '4px 6px',
                                fontSize: '11px',
                                fontFamily: 'var(--mo)',
                                fontWeight: 600,
                                textAlign: 'center',
                                cursor: 'pointer',
                                border: eff.enabled ? '1px solid #a7f3d0' : '1px solid var(--b1)',
                                borderRadius: '4px',
                                background: eff.enabled ? 'var(--excel-green-subtle)' : 'var(--s2)',
                                color: eff.enabled ? 'var(--excel-green)' : 'var(--mu)'
                              }}
                            >
                              {eff.enabled ? 'Activa' : 'Apagada'}
                            </button>
                          </td>
                          <td
                            style={{ padding: '7px 10px', verticalAlign: 'middle', cursor: 'pointer' }}
                            onClick={() => setExpandedId(expanded ? null : rule.id)}
                          >
                            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--tx-hd)', lineHeight: 1.3 }}>
                              {eff.name}
                              {dirty && (
                                <span style={{ marginLeft: '6px', fontSize: '10px', color: 'var(--am)', fontWeight: 700 }}>
                                  ● sin guardar
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '10.5px', color: 'var(--mu)', fontFamily: 'var(--mo)', marginTop: '2px' }}>
                              {scopeFilter === 'TODAS' ? `${scopeLabel(eff.scope)} · ` : ''}
                              {eff.id}
                              {eff.paramDefs.length > 0 ? ` · ${eff.paramDefs.length} parám.` : ''}
                            </div>
                          </td>
                          <td
                            style={{ padding: '7px 10px', verticalAlign: 'middle', cursor: 'pointer' }}
                            onClick={() => setExpandedId(expanded ? null : rule.id)}
                          >
                            <div style={{ fontSize: '11.5px', fontWeight: 500, color: 'var(--tx)', lineHeight: 1.35 }}>
                              {eff.message}
                            </div>
                            <div style={{ fontSize: '11px', color: 'var(--mu)', marginTop: '2px', lineHeight: 1.3 }}>
                              {eff.description}
                            </div>
                          </td>
                          <td style={{ padding: '7px 8px', textAlign: 'center', verticalAlign: 'middle' }}>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: '4px 10px', fontSize: '11.5px', width: '100%' }}
                              onClick={() => setExpandedId(expanded ? null : rule.id)}
                            >
                              {expanded ? 'Ocultar' : 'Editar'}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={4} style={{ padding: '12px 14px', background: 'var(--s2)' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <label className="rr-field-label">
                                  <span className="rr-field-title">MENSAJE DE RECHAZO (MOTIVO DE RECHAZO):</span>
                                  <textarea
                                    className="input"
                                    value={eff.message}
                                    onChange={e => patchDraft(rule, { message: e.target.value })}
                                    rows={2}
                                    style={{ fontSize: '12px', fontFamily: 'var(--mo)', resize: 'vertical' }}
                                    spellCheck={false}
                                  />
                                  {/{\w+}/.test(eff.message) && (
                                    <span style={{ fontSize: '10.5px', color: 'var(--mu)' }}>
                                      Variables disponibles: {'{tag}'}, {'{plano}'}, {'{rule}'}, {'{detalle}'}, {'{origen}'}, {'{prefixes}'}.
                                    </span>
                                  )}
                                </label>

                                <ParamEditor rule={eff} onChange={params => patchDraft(rule, { params })} />

                                <div className="rr-editor-actions">
                                  {dirty && (
                                    <button
                                      type="button"
                                      className="btn-ghost"
                                      style={{ padding: '5px 10px', fontSize: '11.5px' }}
                                      onClick={() => handleDiscard(rule)}
                                    >
                                      Descartar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn-ghost"
                                    style={{ padding: '5px 10px', fontSize: '11.5px' }}
                                    onClick={() => void handleResetOne(rule)}
                                    title="Volver a valores de fábrica"
                                  >
                                    Restaurar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-primary"
                                    disabled={!dirty || savingId === rule.id}
                                    onClick={() => void handleSave(rule)}
                                    style={{ padding: '5px 14px', fontSize: '11.5px', opacity: !dirty ? 0.5 : 1 }}
                                  >
                                    {savingId === rule.id ? 'Guardando…' : 'Guardar'}
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="modal-ft" style={{ justifyContent: 'space-between' }}>
        <button
          type="button"
          className="btn-ghost"
          disabled={savingId === '__all__'}
          onClick={() => void handleResetAll()}
          title="Restaurar todas las reglas a fábrica"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          <RotateCcw size={13} />
          <span>Restaurar todo</span>
        </button>
        <button type="button" className="btn-primary" onClick={() => setShowModal(false)}>
          Listo
        </button>
      </div>
    </ModalShell>
  );
};
