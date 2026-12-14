/**
 * A versioned scene document: the thing a human and an agent edit together.
 *
 * - every successful change bumps `rev`;
 * - a transaction can name the revision it was planned against (`baseRevision`): if the document moved on (the user edited meanwhile), it is
 *   rejected as a conflict instead of silently overwriting;
 * - `atomic` transactions apply completely or not at all (all-or-nothing rollback);
 * - each applied transaction is one undo step; undo/redo walk the history.
 */
import { applyScenePatch, type PatchReport } from "./patch.js";
import { normalizeScene3D, type Scene3DSpec } from "./spec.js";

export interface TransactionOptions {
  /** The revision the patches were planned against. A mismatch is a conflict. */
  baseRevision?: number;
  /** Stable ID for a committed batch. Reusing it with different patches is a conflict. */
  opId?: string;
  /** All patches must succeed, or nothing changes. */
  atomic?: boolean;
  /** Host constraints run on a copy before commit. Each returned reason vetoes the batch. */
  validate?: (candidate: Scene3DSpec) => readonly string[];
  /** A short label for the history ("agent: hollow the shaft"). */
  label?: string;
}

export interface TransactionResult {
  ok: boolean;
  /** `conflict`: the document changed since baseRevision. `failed`: an atomic transaction had a failing patch. `noop`: nothing applied. */
  status: "committed" | "conflict" | "failed" | "noop";
  rev: number;
  report: PatchReport[];
  spec: Scene3DSpec | null;
}

interface Snapshot { rev: number; spec: Scene3DSpec | null; label: string }

export class SceneDocument {
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private _spec: Scene3DSpec | null;
  private _rev = 0;
  private readonly receipts = new Map<string, { payload: string; result: TransactionResult }>();

  constructor(initial: unknown, private readonly limit = 50) {
    this._spec = structuredClone(normalizeScene3D(initial));
  }

  get rev(): number { return this._rev; }
  get spec(): Scene3DSpec | null { return structuredClone(this._spec); }
  get history(): Array<{ rev: number; label: string }> { return this.past.map((s) => ({ rev: s.rev, label: s.label })); }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  apply(patches: unknown, options: TransactionOptions = {}): TransactionResult {
    let payload = "";
    if (options.opId) {
      try { payload = JSON.stringify(patches); } catch { return { ok: false, status: "failed", rev: this._rev, spec: this.spec, report: [] }; }
      const receipt = this.receipts.get(options.opId);
      if (receipt) {
        if (receipt.payload === payload) return structuredClone(receipt.result);
        return { ok: false, status: "conflict", rev: this._rev, spec: this.spec, report: [{ index: 0, op: "-", ok: false, message: "opId already belongs to another batch" }] };
      }
    }
    if (options.baseRevision !== undefined && options.baseRevision !== this._rev) {
      return { ok: false, status: "conflict", rev: this._rev, report: [{ index: 0, op: "-", ok: false, message: `the scene is at revision ${this._rev}, not ${options.baseRevision}: re-read it and plan again` }], spec: this.spec };
    }
    const result = applyScenePatch(this._spec, patches);
    const failed = result.report.some((r) => !r.ok);
    if (options.atomic && failed) return { ok: false, status: "failed", rev: this._rev, report: result.report, spec: this.spec };
    if (!result.changed) return { ok: false, status: "noop", rev: this._rev, report: result.report, spec: this.spec };
    if (options.validate && !result.spec) return {
      ok: false, status:"failed", rev:this._rev, spec:this.spec,
      report:[{index:0,op:"validate",ok:false,message:"Cannot validate an empty scene"}],
    };
    if (options.validate && result.spec) {
      let reasons: readonly string[];
      try { reasons = options.validate(structuredClone(result.spec)); }
      catch (error) { reasons = [error instanceof Error ? error.message : "Validation failed"]; }
      if (reasons.length) return {
        ok: false, status: "failed", rev: this._rev, spec: this.spec,
        report: reasons.map((message, index) => ({ index, op: "validate", ok: false, message })),
      };
    }
    this.past.push({ rev: this._rev, spec: this.spec, label: options.label ?? "edit" });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this._spec = structuredClone(result.spec);
    this._rev++;
    const receipt: TransactionResult = { ok: !failed, status: "committed", rev: this._rev, report: result.report, spec: this.spec };
    if (options.opId) {
      if (this.receipts.size >= 256) this.receipts.delete(this.receipts.keys().next().value!);
      this.receipts.set(options.opId, { payload, result: structuredClone(receipt) });
    }
    return receipt;
  }

  undo(): TransactionResult {
    const prev = this.past.pop();
    if (!prev) return { ok: false, status: "noop", rev: this._rev, report: [], spec: this.spec };
    this.future.push({ rev: this._rev, spec: this.spec, label: "redo" });
    this._spec = prev.spec;
    this._rev++;
    return { ok: true, status: "committed", rev: this._rev, report: [{ index: 0, op: "undo", ok: true, message: `undid "${prev.label}"` }], spec: this.spec };
  }

  redo(): TransactionResult {
    const next = this.future.pop();
    if (!next) return { ok: false, status: "noop", rev: this._rev, report: [], spec: this.spec };
    this.past.push({ rev: this._rev, spec: this.spec, label: "edit" });
    this._spec = next.spec;
    this._rev++;
    return { ok: true, status: "committed", rev: this._rev, report: [{ index: 0, op: "redo", ok: true, message: "redid" }], spec: this.spec };
  }
}
