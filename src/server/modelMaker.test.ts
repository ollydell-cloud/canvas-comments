import { describe, expect, it } from "vitest";
import { MakerError, checkMakerKey, checkModel, fetchModel, isMakerUrl, startModel } from "./modelMaker.js";
import { glbProblem } from "../shared/gltf.js";

/** A binary glTF file with this JSON. */
function glb(json: unknown): Buffer {
  const text = Buffer.from(JSON.stringify(json));
  const chunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const head = Buffer.alloc(20);
  head.write("glTF", 0, "latin1");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + chunk.length, 8);
  head.writeUInt32LE(chunk.length, 12);
  head.write("JSON", 16, "latin1");
  return Buffer.concat([head, chunk]);
}
const MODEL = glb({ meshes: [{}], buffers: [{ byteLength: 4 }], images: [{ bufferView: 0 }] });

/** Answers every request with `status` and `body`, and keeps what was asked. */
function fake(status: number, body: unknown) {
  const asked: { url: string; init: RequestInit | undefined }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    return Buffer.isBuffer(body) ? new Response(new Uint8Array(body), { status }) : Response.json(body, { status });
  }) as unknown as typeof fetch;
  return { asked, fetchFn };
}

describe("asking Tripo", () => {
  it("begins a model with the person's key, and answers its task", async () => {
    const { asked, fetchFn } = fake(200, { code: 0, data: { task_id: "t-1" } });
    expect(await startModel("tsk_1", "An elephant teapot", fetchFn)).toBe("t-1");
    expect(asked[0]!.url).toBe("https://openapi.tripo3d.ai/v3/generation/text-to-model");
    expect(asked[0]!.init!.headers).toMatchObject({ authorization: "Bearer tsk_1" });
    expect(JSON.parse(asked[0]!.init!.body as string)).toMatchObject({ prompt: "An elephant teapot", texture: true, pbr: true });
  });

  it("says in words what went wrong, never the key", async () => {
    const said = async (status: number, body: unknown) => {
      const err = await startModel("tsk_secret", "x", fake(status, body).fetchFn).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(MakerError);
      expect((err as Error).message).not.toContain("tsk_secret");
      return err as MakerError;
    };
    expect((await said(401, { code: 1001 })).message).toMatch(/refused the API key/);
    expect((await said(403, { code: 2010 })).message).toMatch(/out of credits/);
    expect((await said(400, { code: 2008 })).message).toMatch(/something else/);
    expect((await said(429, { code: 2000 })).temporary).toBe(true);
    expect((await said(500, "oops")).temporary).toBe(true);
    expect((await said(200, { code: 0, data: { task_id: "../x" } })).message).toMatch(/isn't answering properly/);
  });

  it("checks a key by reading the balance", async () => {
    const ok = fake(200, { code: 0, data: { balance: 10, frozen: 0 } });
    expect(await checkMakerKey("k", ok.fetchFn)).toBeNull();
    expect(ok.asked[0]!.url).toMatch(/\/account\/balance$/);
    expect(await checkMakerKey("k", fake(401, {}).fetchFn)).toMatch(/copied all of it/);
  });

  it("reads how a task is coming along", async () => {
    const at = (data: unknown) => checkModel("k", "t", fake(200, { code: 0, data }).fetchFn);
    expect(await at({ status: "queued", progress: 0 })).toEqual({ status: "working", progress: 0 });
    expect(await at({ status: "running", progress: 41.6 })).toEqual({ status: "working", progress: 42 });
    expect(await at({ status: "unknown" })).toEqual({ status: "working", progress: 0 });
    expect(await at({ status: "success", output: { model_url: "https://cdn.tripo3d.ai/a.glb" } })).toEqual({
      status: "ready",
      url: "https://cdn.tripo3d.ai/a.glb",
    });
    expect(await at({ status: "success", files_expired: true })).toMatchObject({ status: "failed" });
    for (const status of ["failed", "cancelled", "banned", "expired"]) expect(await at({ status })).toMatchObject({ status: "failed" });
  });
});

describe("the finished file", () => {
  it("comes only from the service's own addresses", async () => {
    expect(isMakerUrl("https://cdn.tripo3d.ai/output/a.glb?sig=1")).toBe(true);
    expect(isMakerUrl("https://tripo-data.rg1.data.tripo3d.com/a.glb")).toBe(true);
    for (const bad of [
      "http://cdn.tripo3d.ai/a",
      "https://tripo3d.ai.evil.test/a",
      "https://eviltripo3d.ai/a",
      "https://x@cdn.tripo3d.ai/a",
      "https://127.0.0.1/a",
      "x",
    ])
      expect(isMakerUrl(bad), bad).toBe(false);
    const { asked, fetchFn } = fake(200, MODEL);
    await expect(fetchModel("https://169.254.169.254/latest", fetchFn)).rejects.toThrow(/isn't its own/);
    expect(asked).toEqual([]);
  });

  it("is kept when it's a whole glTF file, and fetched without the key", async () => {
    const { asked, fetchFn } = fake(200, MODEL);
    expect((await fetchModel("https://cdn.tripo3d.ai/a.glb", fetchFn)).equals(MODEL)).toBe(true);
    expect(asked[0]!.init!.headers).toBeUndefined();
    await expect(fetchModel("https://cdn.tripo3d.ai/a.glb", fake(200, Buffer.from("<html>")).fetchFn)).rejects.toThrow(/can't show/);
    await expect(fetchModel("https://cdn.tripo3d.ai/a.glb", fake(503, {}).fetchFn)).rejects.toMatchObject({ temporary: true });
  });

  it("is refused when it's cut short, empty, or kept in pieces elsewhere, but not when it's compressed", () => {
    expect(glbProblem(MODEL)).toBeNull();
    expect(glbProblem(MODEL.subarray(0, -4))).toMatch(/incomplete/);
    expect(glbProblem(glb({}))).toMatch(/nothing/);
    expect(glbProblem(glb({ meshes: [{}], images: [{ uri: "https://evil.test/a.png" }] }))).toMatch(/elsewhere/);
    expect(glbProblem(glb({ meshes: [{}], extensionsRequired: ["KHR_draco_mesh_compression"] }))).toBeNull();
  });
});
