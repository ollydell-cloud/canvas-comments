import { describe, expect, it, vi } from "vitest";
import { IpLocator, isPrivateAddress, locatedFrom } from "./locate.js";

const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const london = { ip: "81.2.69.160", city: "London", country_code: "GB", latitude: 51.5085, longitude: -0.1257 };

describe("IP location", () => {
  it("knows private and local addresses, which no service can place", () => {
    for (const ip of [
      "127.0.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.1.1",
      "100.64.0.1",
      "fd12::1",
      "fe80::1",
      "unknown",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["81.2.69.160", "172.32.0.1", "8.8.8.8", "::ffff:81.2.69.160", "2a00:1450:4009:81a::200e"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("reads ipapi.co's answer, and nothing when it has none", () => {
    expect(locatedFrom(london)).toEqual({ lat: 51.5085, lon: -0.1257, city: "London", country: "GB" });
    expect(locatedFrom({ error: true, reason: "Reserved IP Address" })).toBeNull();
    expect(locatedFrom({ latitude: "51", longitude: 0 })).toBeNull();
    expect(locatedFrom({ latitude: 95, longitude: 0 })).toBeNull();
    expect(locatedFrom(null)).toBeNull();
    expect(locatedFrom({ latitude: 1, longitude: 2 })).toEqual({ lat: 1, lon: 2, city: null, country: null });
  });

  it("asks once per address, keeps the answer a day, and a failure ten minutes", async () => {
    let now = 0;
    const fetch = vi.fn((url: string) => (url.includes("8.8.8.8") ? answer({}, 429) : answer(london)));
    const locator = new IpLocator({ fetch: fetch as unknown as typeof globalThis.fetch, now: () => now });
    const [a, b] = await Promise.all([locator.locate("81.2.69.160"), locator.locate("81.2.69.160")]);
    expect(a).toEqual(b);
    expect(a?.city).toBe("London");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe("https://ipapi.co/81.2.69.160/json/");
    now = 23 * 60 * 60_000;
    await locator.locate("81.2.69.160");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await locator.locate("8.8.8.8")).toBeNull();
    now += 5 * 60_000;
    await locator.locate("8.8.8.8");
    expect(fetch).toHaveBeenCalledTimes(2);
    now += 6 * 60_000;
    await locator.locate("8.8.8.8");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("doesn't look up a private address, unless told to use the server's own instead", async () => {
    const fetch = vi.fn(() => answer(london));
    const asked = fetch as unknown as typeof globalThis.fetch;
    expect(await new IpLocator({ fetch: asked }).locate("127.0.0.1")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect((await new IpLocator({ fetch: asked, privateAsServer: true }).locate("::1"))?.city).toBe("London");
    expect(fetch).toHaveBeenCalledWith("https://ipapi.co/json/", expect.anything());
  });

  it("sends the key when there is one", async () => {
    const fetch = vi.fn(() => answer(london));
    await new IpLocator({ fetch: fetch as unknown as typeof globalThis.fetch, apiKey: "k&1" }).locate("81.2.69.160");
    expect(fetch).toHaveBeenCalledWith("https://ipapi.co/81.2.69.160/json/?key=k%261", expect.anything());
  });

  it("gives null when the service can't be reached", async () => {
    const log = vi.fn();
    const locator = new IpLocator({ fetch: () => Promise.reject(new Error("offline")), log });
    expect(await locator.locate("81.2.69.160")).toBeNull();
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("81.2.69.160"); // addresses aren't logged
  });
});
