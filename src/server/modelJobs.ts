import { PENDING_ASSET, generatedAssetId } from "../shared/modelLibrary.js";
import { MakerError, checkModel, fetchModel } from "./modelMaker.js";
import type { StoredModel } from "./models.js";

/** How often a service is asked how a model is coming along. */
const POLL_MS = 5_000;
/** How long a model may take before it's given up. */
export const GIVE_UP_MS = 20 * 60 * 1000;
/** How many models one person may have being made at once, and start in a day: each is a file kept on the server. */
export const JOBS_AT_ONCE = 3;
export const JOBS_PER_DAY = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ModelJobDeps {
  /** The person's key for the service, or null if they've removed it. */
  key: (accountId: string) => string | null;
  /** The model as it is now, deleted or not; undefined once it's gone for good. */
  find: (canvasId: string, modelId: string) => StoredModel | undefined;
  /** Sends the model to its canvas, if it isn't deleted. */
  show: (model: StoredModel) => void;
  save: (model: StoredModel) => Promise<void>;
  /** Keeps a file (UploadStore), and answers its name. */
  keep: (data: Buffer) => Promise<string>;
  /** Called once a model is ready and saved, for History. */
  made: (model: StoredModel) => Promise<void>;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Follows the 3D models being made to order (modelMaker.ts). A model is on the canvas from the start, as
 * PENDING_ASSET with its `generation`; when its file is ready it's swapped in, and everyone on the
 * canvas sees it. Its task is saved with it (`job`), so the server picks it up again after a restart
 * (`resume()`). A model someone deletes meanwhile is still finished, so bringing it back shows it.
 */
export class ModelJobs {
  /** Models being followed, by id, with whose they are. */
  private readonly running = new Map<string, string>();
  private readonly started = new Map<string, number[]>();
  private readonly now: () => number;

  constructor(private readonly deps: ModelJobDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Why this person can't have another one made now, or null. Counts nothing. */
  refusal(accountId: string): string | null {
    const mine = [...this.running.values()].filter((id) => id === accountId).length;
    if (mine >= JOBS_AT_ONCE) return `You already have ${JOBS_AT_ONCE} 3D models being made. Ask again when one is ready.`;
    if (this.today(accountId).length >= JOBS_PER_DAY) return `You've had ${JOBS_PER_DAY} 3D models made in the last day, the most one person can.`;
    return null;
  }

  private today(accountId: string): number[] {
    const recent = (this.started.get(accountId) ?? []).filter((t) => this.now() - t < DAY_MS);
    if (recent.length) this.started.set(accountId, recent);
    else this.started.delete(accountId);
    return recent;
  }

  /**
   * Holds a place for one about to be asked for, so requests at the same moment can't pass the limits
   * together. `release()` gives it back if it couldn't be started.
   */
  reserve(accountId: string): { release: () => void } {
    const place = `reserved:${this.now()}:${Math.random()}`;
    const at = this.now();
    this.running.set(place, accountId);
    this.started.set(accountId, [...this.today(accountId), at]);
    return {
      release: () => {
        this.running.delete(place);
      },
    };
  }

  /** Follows a model that has a `job` until it's ready, fails or takes too long. Never rejects. */
  async follow(canvasId: string, modelId: string): Promise<void> {
    const job = this.deps.find(canvasId, modelId)?.job;
    if (!job || this.running.has(modelId)) return;
    this.running.set(modelId, job.accountId);
    try {
      const file = await this.wait(canvasId, modelId, job);
      const model = this.waiting(canvasId, modelId);
      if (!model || !file) return;
      model.assetId = generatedAssetId(file);
      model.generation = { ...model.generation!, status: "ready", progress: 100, error: null };
      model.job = null;
      await this.deps.save(model);
      this.deps.show(model);
      await this.deps.made(model);
    } catch (err) {
      if (!(err instanceof MakerError)) console.error("Making a 3D model failed:", err instanceof Error ? err.name : "unknown");
      const model = this.waiting(canvasId, modelId);
      if (!model) return;
      model.generation = { ...model.generation!, status: "failed", error: err instanceof MakerError ? err.message : "Something went wrong making this model." };
      model.job = null;
      await this.deps.save(model).catch(() => console.error("Couldn't save a 3D model that failed."));
      this.deps.show(model);
    } finally {
      this.running.delete(modelId);
    }
  }

  /** Goes on with the models that were being made when the server stopped. */
  resume(models: readonly StoredModel[]): void {
    for (const m of models) void this.follow(m.canvasId, m.id);
  }

  /** The model, while it's still the one waited for: not gone, nor swapped for a library model meanwhile. */
  private waiting(canvasId: string, modelId: string): StoredModel | undefined {
    const model = this.deps.find(canvasId, modelId);
    return model?.job && model.assetId === PENDING_ASSET && model.generation ? model : undefined;
  }

  /** Asks the service until the model is made, then keeps its file and answers its name; null if it's no longer wanted. */
  private async wait(canvasId: string, modelId: string, job: NonNullable<StoredModel["job"]>): Promise<string | null> {
    const pause = this.deps.wait ?? ((ms: number) => new Promise<void>((done) => void setTimeout(done, ms).unref()));
    const giveUp = Date.parse(job.startedAt) + GIVE_UP_MS;
    for (;;) {
      const model = this.waiting(canvasId, modelId);
      if (!model) return null;
      const key = this.deps.key(job.accountId);
      if (!key) throw new MakerError("The API key it was being made with was removed.");
      try {
        const got = await checkModel(key, job.taskId, this.deps.fetch);
        if (got.status === "failed") throw new MakerError(got.error);
        if (got.status === "ready") return await this.deps.keep(await fetchModel(got.url, this.deps.fetch));
        if (got.progress !== model.generation!.progress) {
          model.generation = { ...model.generation!, progress: got.progress };
          this.deps.show(model); // not saved: a restart asks again
        }
      } catch (err) {
        // A hiccup: it's paid for, so keep asking until it's taken too long.
        if (!(err instanceof MakerError && err.temporary)) throw err;
      }
      if (this.now() >= giveUp) throw new MakerError("It took too long, so the canvas stopped waiting for it.");
      await pause(POLL_MS);
    }
  }
}
