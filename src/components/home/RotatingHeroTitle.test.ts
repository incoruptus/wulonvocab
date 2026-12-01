import { describe, expect, it } from "vitest";
import { nextFrame } from "./RotatingHeroTitle";

const VERBS = ["学", "记", "背", "印"];
const FIRST = ["优雅", "高效", "轻便"];
const SECOND = ["可靠", "自主", "清晰"];

describe("RotatingHeroTitle 轮换", () => {
  it("连续轮换五十轮，动词按序、形容词随机且避开上一轮", () => {
    let frame = { verb: "学", first: "优雅", second: "可靠" };
    for (let i = 0; i < 50; i += 1) {
      const prev = frame;
      frame = nextFrame(prev);
      expect(VERBS).toContain(frame.verb);
      expect(FIRST).toContain(frame.first);
      expect(SECOND).toContain(frame.second);
      expect(frame.verb).toBe(VERBS[(VERBS.indexOf(prev.verb) + 1) % VERBS.length]);
      expect(frame.first).not.toBe(prev.first);
      expect(frame.second).not.toBe(prev.second);
    }
  });

  it("形容词会重新搭配，不会永远锁死在同一种组合", () => {
    let frame = { verb: "学", first: "优雅", second: "可靠" };
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      frame = nextFrame(frame);
      seen.add(`${frame.first}而${frame.second}`);
    }
    expect(seen.size).toBeGreaterThan(2);
  });
});
