import { describe, expect, it } from "vitest";
import { parseRange } from "./range.js";

describe("parseRange", () => {
  it("sends the whole file without a header", () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange("", 100)).toBeNull();
  });

  it("reads a range from a start to an end, both included", () => {
    expect(parseRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
  });

  it("reads an open range as to the end of the file", () => {
    expect(parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=50-", 100)).toEqual({ start: 50, end: 99 });
  });

  it("reads a suffix as the last bytes, or the whole file when it's longer", () => {
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
  });

  it("stops an end past the file at its last byte", () => {
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
  });

  it("refuses a range that starts past the end", () => {
    expect(parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=200-300", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 100)).toBe("unsatisfiable");
  });

  it("ignores what it doesn't handle, sending the whole file", () => {
    expect(parseRange("bytes=0-1,5-6", 100)).toBeNull(); // several ranges
    expect(parseRange("items=0-1", 100)).toBeNull(); // another unit
    expect(parseRange("bytes=-", 100)).toBeNull();
    expect(parseRange("bytes=20-10", 100)).toBeNull(); // backwards
    expect(parseRange("bytes=a-b", 100)).toBeNull();
  });
});
