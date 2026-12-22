import { describe, expect, it } from "vitest";
import { PENDING_ASSET } from "../shared/modelLibrary.js";
import { GIVE_UP_MS, JOBS_AT_ONCE, JOBS_PER_DAY, ModelJobs } from "./modelJobs.js";
import { type StoredModel, createModel } from "./models.js";

const HASH = "a".repeat(64);
const START = Date.parse("2026-12-01T00:00:00Z");
const GLB = (() => {
  const json = Buffer.from('{"meshes":[{}] }');
  const head = Buffer.alloc(20);
  head.write("glTF", 0, "latin1");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + json.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.write("JSON", 16, "latin1");
  return Buffer.concat([head, json]);
})();

/** Jobs on one model, with Tripo answering each of `answers` in turn (the last for good). */
function setup(answers: (Record<string, unknown> | number)[]) {
  const model: StoredModel = createModel("c1", "Ada", { x: 0, y: 0, assetId: PENDING_ASSET, name: "Elephant teapot" }, new Date(START));
  model.generation = { prompt: "An elephant teapot", status: "working", progress: 0, error: null };
  model.job = { taskId: "t1", accountId: "github:1", startedAt: model.createdAt };
  const seen = { shown: [] as string[], saved: 0, made: 0 };
  const state = { key: "tsk" as string | null, clock: START, model: model as StoredModel | undefined };
  const jobs = new ModelJobs({
    key: () => state.key,
    find: () => state.model,
    show: (m) => void seen.shown.push(`${m.generation!.status} ${m.generation!.progress}`),
    save: async () => void seen.saved++,
    keep: async () => `${HASH}.glb`,
    made: async () => void seen.made++,
    now: () => state.clock,
    wait: async (ms) => void (state.clock += ms),
    fetch: (async (url: string) => {
      if (!url.includes("/tasks/")) return new Response(new Uint8Array(GLB));
      const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
      return typeof answer === "number" ? Response.json({}, { status: answer }) : Response.json({ code: 0, data: answer });
    }) as unknown as typeof fetch,
  });
  return { jobs, model, seen, state };
}
const DONE = { status: "success", output: { model_url: "https://cdn.tripo3d.ai/a.glb" } };

describe("ModelJobs", () => {
  it("shows progress, waits out a hiccup, and puts the finished model in its place", async () => {
    const { jobs, model, seen } = setup([{ status: "queued" }, { status: "running", progress: 40 }, 503, DONE]);
    await jobs.follow("c1", model.id);
    expect(model.assetId).toBe(`generated-${HASH}`);
    expect(model.generation).toEqual({ prompt: "An elephant teapot", status: "ready", progress: 100, error: null });
    expect(model.job).toBeNull();
    expect(seen).toEqual({ shown: ["working 40", "ready 100"], saved: 1, made: 1 });
  });

  it("says why when it fails, when the key is gone, and when it takes too long", async () => {
    const failed = setup([{ status: "failed" }]);
    await failed.jobs.follow("c1", failed.model.id);
    expect(failed.model).toMatchObject({ assetId: PENDING_ASSET, job: null, generation: { status: "failed", error: expect.stringMatching(/another way/) } });

    const keyless = setup([{ status: "running" }]);
    keyless.state.key = null;
    await keyless.jobs.follow("c1", keyless.model.id);
    expect(keyless.model.generation!.error).toMatch(/key .* was removed/);

    const slow = setup([{ status: "running", progress: 99 }]);
    await slow.jobs.follow("c1", slow.model.id);
    expect(slow.model.generation!.error).toMatch(/too long/);
    expect(slow.state.clock - START).toBeGreaterThanOrEqual(GIVE_UP_MS);
  });

  it("goes on with unfinished models after a restart, and lets go of one that's gone for good", async () => {
    const { jobs, model } = setup([DONE]);
    jobs.resume([model]);
    await expect.poll(() => model.job).toBeNull();
    const gone = setup([DONE]);
    gone.state.model = undefined;
    await gone.jobs.follow("c1", gone.model.id);
    expect(gone.seen.saved).toBe(0);
  });

  it("limits how many a person has made at once and in a day", () => {
    const { jobs, state } = setup([DONE]);
    const places = Array.from({ length: JOBS_AT_ONCE }, () => jobs.reserve("a"));
    expect(jobs.refusal("a")).toMatch(/already/);
    expect(jobs.refusal("b")).toBeNull();
    for (const p of places) p.release();
    expect(jobs.refusal("a")).toBeNull();
    for (let i = JOBS_AT_ONCE; i < JOBS_PER_DAY; i++) jobs.reserve("a").release();
    expect(jobs.refusal("a")).toMatch(/last day/);
    state.clock += 25 * 60 * 60 * 1000;
    expect(jobs.refusal("a")).toBeNull();
  });
});
