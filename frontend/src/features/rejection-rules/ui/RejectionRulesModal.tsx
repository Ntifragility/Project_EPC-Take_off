import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Info, RotateCcw, Search } from 'lucide-react';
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
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
      {rule.paramDefs.map(def => {
        const value = rule.params[def.key];
        return (
          <label key={def.key} className="rr-field-label">
            <span className="rr-field-title">
              {def.label}
              {def.hint && <span className="rr-field-hint"> — {def.hint}</span>}
            </span>
            {def.type === 'boolean' ? (
              <button
                type="button"
                role="switch"
                aria-checked={value === true}
                onClick={() => onChange({ ...rule.params, [def.key]: !(value === true) })}
                className={`rr-switch${value === true ? ' is-on' : ''}`}
                style={{ width: 'fit-content' }}
              >
                <span className="rr-switch-track">
                  <span className="rr-switch-thumb" />
                </span>
                <span>{value === true ? 'SÍ' : 'NO'}</span>
              </button>
            ) : def.type === 'number' ? (
              <input
                type="number"
                step="any"
                className="input"
                value={typeof value === 'number' ? value : Number(value) || 0}
                onChange={e => onChange({ ...rule.params, [def.key]: parseFloat(e.target.value) || 0 })}
                style={{ fontFamily: 'var(--mo)', fontSize: '12px', maxWidth: '180px' }}
              />
            ) : (
              <input
                type="text"
                className="input"
                value={typeof value === 'string' ? value : String(value ?? '')}
                onChange={e => onChange({ ...rule.params, [def.key]: e.target.value })}
                style={{ fontFamily: 'var(--mo)', fontSize: '12px' }}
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
      subtitle="Activa, desactiva o personaliza qué filas se rechazan al importar y su MOTIVO DE RECHAZO"
      onClose={() => setShowModal(false)}
      maxWidth="880px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div className="rr-banner">
          <Info size={15} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--excel-green)' }} />
          <div>
            Usa el interruptor para activar o apagar una validación al instante. Haz clic en una regla para editar su{' '}
            <strong>MOTIVO DE RECHAZO</strong> y sus <strong>parámetros</strong>. Los cambios se guardan en Supabase y aplican al próximo archivo que importes.
            {syncing && ' Sincronizando…'}
          </div>
        </div>

        <div className="rr-scope-tabs" role="tablist" aria-label="Filtrar por importación">
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === 'TODAS'}
            className={`rr-scope-tab${scopeFilter === 'TODAS' ? ' is-active' : ''}`}
            onClick={() => setScopeFilter('TODAS')}
          >
            <span>Todas</span>
            <span className="rr-scope-count">({scopeCounts.TODAS || 0})</span>
          </button>
          {REJECTION_RULE_SCOPES.map(s => (
            <button
              key={s.value}
              type="button"
              role="tab"
              aria-selected={scopeFilter === s.value}
              className={`rr-scope-tab${scopeFilter === s.value ? ' is-active' : ''}`}
              onClick={() => setScopeFilter(s.value)}
            >
              <span>{s.label}</span>
              <span className="rr-scope-count">({scopeCounts[s.value] || 0})</span>
            </button>
          ))}
        </div>

        <div className="rr-toolbar">
          <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: '9px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--mu)',
                pointerEvents: 'none'
              }}
            />
            <input
              type="text"
              className="input"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar regla, código o mensaje…"
              style={{ fontSize: '12px', width: '100%', paddingLeft: '28px', boxSizing: 'border-box' }}
            />
          </div>
          <button
            type="button"
            className="btn-ghost"
            disabled={savingId === '__all__'}
            onClick={() => void handleResetAll()}
            title="Restaurar todas las reglas a fábrica"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', padding: '6px 10px' }}
          >
            <RotateCcw size={12} />
            <span>Restaurar todo</span>
          </button>
        </div>

        <div className="rr-list">
          {filtered.length === 0 && (
            <div style={{ textAlign: 'center', padding: '24px', color: 'var(--mu)', fontSize: '12px' }}>
              Sin reglas para este filtro.
            </div>
          )}
          {filtered.map(rule => {
            const eff = effective(rule);
            const dirty = isDirty(rule);
            const expanded = expandedId === rule.id;
            return (
              <div
                key={rule.id}
                className={`rr-row${expanded ? ' is-expanded' : ''}${dirty ? ' is-dirty' : ''}${!eff.enabled ? ' is-disabled' : ''}`}
              >
                <div className="rr-row-summary">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={eff.enabled}
                    disabled={savingId === rule.id}
                    onClick={() => void handleQuickToggle(rule)}
                    className={`rr-switch${eff.enabled ? ' is-on' : ''}`}
                    title={eff.enabled ? 'Clic para desactivar esta validación' : 'Clic para activar esta validación'}
                  >
                    <span className="rr-switch-track">
                      <span className="rr-switch-thumb" />
                    </span>
                    <span>{eff.enabled ? 'Activa' : 'Apagada'}</span>
                  </button>

                  <div
                    className="rr-row-main"
                    onClick={() => setExpandedId(expanded ? null : rule.id)}
                  >
                    <div className="rr-row-title-line">
                      <span className="rr-row-title">{eff.name}</span>
                      {scopeFilter === 'TODAS' && (
                        <span className="rr-badge">{scopeLabel(eff.scope)}</span>
                      )}
                      {eff.paramDefs.length > 0 && (
                        <span className="rr-badge is-accent">
                          {eff.paramDefs.length} parám.
                        </span>
                      )}
                      <span className="rr-code-id">{eff.id}</span>
                      {dirty && <span className="rr-badge is-warn">Sin guardar</span>}
                    </div>
                    <div className="rr-row-desc">{eff.description}</div>
                  </div>

                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setExpandedId(expanded ? null : rule.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 9px',
                      fontSize: '11.5px',
                      flexShrink: 0
                    }}
                  >
                    <span>{expanded ? 'Ocultar' : 'Editar'}</span>
                    {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                </div>

                {expanded && (
                  <div className="rr-editor">
                    <label className="rr-field-label">
                      <span className="rr-field-title">Mensaje de rechazo (MOTIVO DE RECHAZO)</span>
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
                )}
              </div>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
};
