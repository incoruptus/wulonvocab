import { describe, expect, it } from "vitest";
import { makeEntry } from "../presets";
import { quizSenseAnchorMatches, quizSenseAnchorOf, quizSenseId } from "./quizIdentity";

function entry(translation = "泄漏", definition = "to allow liquid or gas to escape accidentally") {
  return makeEntry({
    id: "identity-entry",
    headword: "  Leak ",
    values: {
      senses: [{
        id: "sense-1",
        pos: " v. ",
        translation,
        definition,
        examples: [],
        usage: "",
        patterns: [],
        synonyms: [],
        antonyms: [],
        collocations: [],
        notes: "",
      }],
    },
  });
}

describe("稳定义项身份", () => {
  it("词头大小写、词性标点与空白不影响身份", () => {
    const first = quizSenseAnchorOf(entry());
    expect(quizSenseId(first)).toBe(quizSenseId({
      word: "leak",
      pos: "v",
      translation: " 泄漏 ",
      definition: "to allow liquid or gas to escape accidentally",
    }));
    expect(quizSenseId(first)).toMatch(/^sense-v1-[a-f0-9]{16}$/);
  });

  it("同词不同义项不会得到同一身份", () => {
    const first = quizSenseAnchorOf(entry());
    const second = quizSenseAnchorOf(entry("漏洞", "an opening that lets something escape"));
    expect(quizSenseId(first)).not.toBe(quizSenseId(second));
    expect(quizSenseAnchorMatches(first, second)).toBe(false);
  });

  it("缺少一侧义项时只比较已有快照，不假装完整一致", () => {
    const first = quizSenseAnchorOf(entry());
    expect(quizSenseAnchorMatches(first, { word: "leak", pos: "v.", translation: "泄漏" })).toBe(true);
    expect(quizSenseAnchorMatches(first, { word: "leak", pos: "n.", translation: "泄漏" })).toBe(false);
  });
});
