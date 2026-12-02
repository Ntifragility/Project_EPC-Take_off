import { expandBducto } from '../src/entities/bducto/model/expandBducto';
import { setCurveCatalog } from '../src/entities/bducto/model/catalog';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

const storageMap = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  get length() { return storageMap.size; },
  clear: () => storageMap.clear(),
  getItem: (key: string) => storageMap.get(key) ?? null,
  key: (index: number) => Array.from(storageMap.keys())[index] ?? null,
  removeItem: (key: string) => { storageMap.delete(key); },
  setItem: (key: string, value: string) => { storageMap.set(key, value); }
};

setCurveCatalog([
  { id: 'c90-r30-d6', angle: '90°', radius: '30"', diameter: '6"', lengthM: 1.12 },
  { id: 'c90-r15-d3', angle: '90°', radius: '15"', diameter: '3"', lengthM: 0.65 }
]);

const sampleExpand = expandBducto(
  { id: 'legacy-1', plano: 'P22-DA-3300-07-LY-028', tagEnPlano: '12 VIAS, 6", BD.K.1', quantity: 6.1 },
  { desde: 'A', hasta: 'B', terminalCount: 0, unionCount: 12, adaptadorCount: 0, curves: [], elevations: [{ lengthM: 0, quantity: 0 }] },
  () => 'sample-row'
);
assert(sampleExpand.ok, 'sample expand succeeds');
if (!sampleExpand.ok) throw new Error('unreachable');
const sampleRow = sampleExpand.rows[0];

// Seed legacy storage with 1 committed source (has row) and 2 orphan sources (no rows).
const legacyCommitted = { id: 'legacy-1', plano: 'P22-DA-3300-07-LY-028', rev: '0', tagEnPlano: '12 VIAS, 6", BD.K.1', quantity: 6.1, desde: 'A', hasta: 'B' };
const legacyOrphan1 = { id: 'orphan-1', plano: 'P22-DA-3300-07-LY-028', rev: '0', tagEnPlano: '8 VIAS, 4", BD.I.1', quantity: 3.2, desde: 'B', hasta: 'C' };
const legacyOrphan2 = { id: 'orphan-2', plano: 'P22-DA-3300-07-LY-028', rev: '0', tagEnPlano: '4 VIAS, 3", BD.J.1', quantity: 4.0, desde: 'C', hasta: 'D' };
storageMap.set('epc-bductos-v1', JSON.stringify({
  sources: [legacyCommitted, legacyOrphan1, legacyOrphan2],
  rows: [{ ...sampleRow, id: 'legacy-row-1', sourceId: 'legacy-1' }]
}));

const { useBductoStore } = await import('../src/features/generate-bducto/model/useBductoStore');

// 1. Legacy orphan pruning on load: only committed source survives.
assert(useBductoStore.getState().sources.length === 1 && useBductoStore.getState().sources[0].id === 'legacy-1', 'legacy orphans pruned on load');
assert(useBductoStore.getState().stagedSources.length === 0, 'stagedSources starts empty');
const persistedAfterLoad = JSON.parse(storageMap.get('epc-bductos-v1') || '{}');
assert(persistedAfterLoad.sources.length === 1, 'pruned state saved to localStorage');

// Reset cleanly for upload lifecycle tests.
useBductoStore.getState().clearSources();
assert(useBductoStore.getState().sources.length === 0 && useBductoStore.getState().rows.length === 0, 'clearSources empties store');

const excelBatch = [
  { desde: 'MH-1', hasta: 'MH-2', plano: 'P22-DA-3300-07-LY-028', rev: '0', tagEnPlano: '12 VIAS, 6", BD.K.1', quantity: 6.1 },
  { desde: 'MH-2', hasta: 'MH-3', plano: 'P22-DA-3300-07-LY-028', rev: '0', tagEnPlano: '8 VIAS, 4", BD.I.1', quantity: 3.2 }
];

// 2. Upload stages in memory only — does NOT persist to localStorage.
const firstImport = useBductoStore.getState().importExcel(excelBatch);
assert(firstImport.added === 2 && firstImport.skipped === 0, 'first import stages both tramos');
assert(useBductoStore.getState().stagedSources.length === 2, 'stagedSources holds 2 tramos');
assert(useBductoStore.getState().sources.length === 0, 'committed sources still empty');
const persistedAfterImport = JSON.parse(storageMap.get('epc-bductos-v1') || '{}');
assert(persistedAfterImport.sources.length === 0, 'importExcel must not persist uncommitted sources');

// 3. Simulated tab close (clearStagedSources) + re-upload same Excel works cleanly.
useBductoStore.getState().clearStagedSources();
assert(useBductoStore.getState().stagedSources.length === 0 && useBductoStore.getState().wizardIds.length === 0, 'clearStagedSources clears queue');
const reImport = useBductoStore.getState().importExcel(excelBatch);
assert(reImport.added === 2 && reImport.skipped === 0, 're-upload after abandoned session succeeds');

// 4. Commit tramo 1, abandon tramo 2, re-upload same Excel -> skips tramo 1, stages tramo 2.
const firstStagedId = useBductoStore.getState().wizardIds[0];
const firstPrompt = { desde: 'MH-1', hasta: 'MH-2', rev: '0', terminalCount: 0, unionCount: 12, adaptadorCount: 0, curves: [], elevations: [{ lengthM: 0, quantity: 0 }] };
useBductoStore.getState().commitTramo(firstStagedId, firstPrompt, [{ ...sampleRow, id: 'r-commit-1', sourceId: firstStagedId }]);
assert(useBductoStore.getState().sources.length === 1 && useBductoStore.getState().sources[0].id === firstStagedId, 'tramo 1 promoted to committed sources');
assert(useBductoStore.getState().stagedSources.length === 1, 'tramo 2 remains staged');
assert(useBductoStore.getState().wizardIndex === 1, 'wizard advances to tramo 2');
const persistedAfterCommit1 = JSON.parse(storageMap.get('epc-bductos-v1') || '{}');
assert(persistedAfterCommit1.sources.length === 1 && persistedAfterCommit1.rows.length === 1, 'committed tramo 1 persisted');

// 5. Step back in wizard to already-committed tramo 1 and re-commit (update in place, no duplicate).
useBductoStore.getState().moveWizard(0);
assert(useBductoStore.getState().wizardIndex === 0, 'wizard stepped back to index 0');
useBductoStore.getState().commitTramo(firstStagedId, { ...firstPrompt, desde: 'MH-1A' }, [{ ...sampleRow, id: 'r-commit-1b', sourceId: firstStagedId, desde: 'MH-1A' }]);
assert(useBductoStore.getState().sources.length === 1 && useBductoStore.getState().sources[0].desde === 'MH-1A', 're-committing updates tramo 1 without duplicating');
assert(useBductoStore.getState().wizardIndex === 1, 'wizard advances back to tramo 2');

// Simulate closing tab before confirming tramo 2, then re-uploading the exact same Excel.
useBductoStore.getState().clearStagedSources();
const partialReImport = useBductoStore.getState().importExcel(excelBatch);
assert(partialReImport.added === 1 && partialReImport.skipped === 1, 're-upload skips committed tramo 1 and stages unfinished tramo 2');
assert(useBductoStore.getState().stagedSources.length === 1 && useBductoStore.getState().stagedSources[0].tagEnPlano === '8 VIAS, 4", BD.I.1', 'only tramo 2 staged');

// 6. Same-session re-upload with edited length refreshes uncommitted staged tramo instead of blocking.
useBductoStore.getState().setWizard([]);
const refreshedImport = useBductoStore.getState().importExcel([
  { ...excelBatch[1], quantity: 9.5 }
]);
assert(refreshedImport.added === 1 && refreshedImport.skipped === 0, 'same-session re-upload refreshes staged tramo');
assert(useBductoStore.getState().stagedSources.length === 1 && useBductoStore.getState().stagedSources[0].quantity === 9.5, 'staged tramo updated to new quantity');

// 7. Commit tramo 2 -> full file now committed -> re-uploading same file skips all.
const secondStagedId = useBductoStore.getState().wizardIds[0];
useBductoStore.getState().commitTramo(secondStagedId, { ...firstPrompt, desde: 'MH-2', hasta: 'MH-3' }, [{ ...sampleRow, id: 'r-commit-2', sourceId: secondStagedId }]);
assert(useBductoStore.getState().sources.length === 2 && useBductoStore.getState().stagedSources.length === 0, 'both tramos committed, staged empty');
const duplicateImport = useBductoStore.getState().importExcel(excelBatch);
assert(duplicateImport.added === 0 && duplicateImport.skipped === 2, 'fully committed file is rejected as already loaded');

console.log('bducto commit-on-confirm staging checks ok (7/7 scenarios passed)');
