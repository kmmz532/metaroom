import { WorldSnapshotStore } from 'metaroom/platform/world-snapshot-store.js';
import { decodeWorldSnapshot, encodeWorldSnapshot, MAX_SNAPSHOT_TEXT_LENGTH } from 'metaroom/world/world-snapshot.js';
import { createBaselineRuntime } from './device-state.js';

// Fixture-only UI. Runtime and storage modules remain independent of the DOM.
export class BaselineSnapshots {
  #app;
  #store = new WorldSnapshotStore({ dbName: 'metaroom-v2-baseline-snapshots' });
  #revision = null;
  #writable = false;
  #busy = false;

  constructor(app) { this.#app = app; }

  async load() {
    const runtime = createBaselineRuntime();
    const saved = await this.#store.load(runtime.id);
    if (!saved.ok) this.#app.showToast(`Snapshot load failed (${saved.code}). Saving is disabled.`);
    else if (saved.snapshot) {
      const restored = runtime.restoreSnapshot(saved.snapshot);
      if (!restored.ok) this.#app.showToast(`Snapshot restore failed (${restored.code}). Saving is disabled.`);
      else {
        this.#writable = true;
        this.#revision = saved.revision;
      }
    } else this.#writable = true;
    return runtime;
  }

  async #save(snapshot) {
    if (!this.#writable) {
      this.#app.showToast('Snapshot saving is unavailable.');
      return false;
    }
    const result = await this.#store.save(snapshot, { expectedRevision: this.#revision });
    if (!result.ok) {
      this.#app.showToast(`Snapshot save failed (${result.code}).`);
      return false;
    }
    this.#revision = result.revision;
    this.#app.showToast('Snapshot saved.');
    return true;
  }

  #export(runtime) {
    const result = encodeWorldSnapshot(runtime.createSnapshot());
    if (!result.ok) {
      this.#app.showToast(`Snapshot export failed (${result.code}).`);
      return;
    }
    const url = URL.createObjectURL(new Blob([result.text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${runtime.id}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async #import(file) {
    if (!this.#writable) {
      this.#app.showToast('Snapshot import is unavailable.');
      return;
    }
    // Reject large files before allocating their text.
    if (file.size > MAX_SNAPSHOT_TEXT_LENGTH * 4) {
      this.#app.showToast('Snapshot import failed (snapshot-too-large).');
      return;
    }
    const decoded = decodeWorldSnapshot(await file.text());
    const result = decoded.ok ? createBaselineRuntime().restoreSnapshot(decoded.snapshot) : decoded;
    if (!result.ok) {
      this.#app.showToast(`Snapshot import failed (${result.code}).`);
      return;
    }
    if (!globalThis.confirm('Replace the current World state and its saved snapshot, then reload? Unsaved changes will be lost.')) return;
    if (await this.#save(decoded.snapshot)) location.reload();
  }

  async #run(operation) {
    if (this.#busy) return;
    this.#busy = true;
    try { await operation(); }
    catch { this.#app.showToast('Snapshot operation failed.'); }
    finally { this.#busy = false; }
  }

  addControls(runtime) {
    const { frame } = this.#app;
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'baseline-snapshot-file';
    input.accept = '.json,application/json';
    input.hidden = true;
    document.body.append(input);
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) void this.#run(() => this.#import(file));
    });
    frame.addButton({ area: 'toolbarEnd', id: 'baseline-snapshot-save', label: 'Save', onClick: () => this.#run(() => this.#save(runtime.createSnapshot())) });
    frame.addButton({ area: 'toolbarEnd', id: 'baseline-snapshot-export', label: 'Export', onClick: () => this.#run(() => this.#export(runtime)) });
    frame.addButton({ area: 'toolbarEnd', id: 'baseline-snapshot-import', label: 'Import', onClick: () => { if (!this.#busy) input.click(); } });
  }
}
