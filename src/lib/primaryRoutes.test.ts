import { describe, expect, it } from "vitest";
import { isPrimaryRoute } from "./primaryRoutes";

const BASE = "/wulonvocab";

describe("isPrimaryRoute", () => {
  it("识别六个一级界面（无部署前缀）", () => {
    for (const path of ["/", "/learn", "/books", "/import", "/skill", "/settings"]) {
      expect(isPrimaryRoute(path)).toBe(true);
    }
  });

  it("识别六个一级界面（带 /wulonvocab 前缀与尾斜杠）", () => {
    for (const path of [
      "/wulonvocab/",
      "/wulonvocab/learn/",
      "/wulonvocab/books/",
      "/wulonvocab/import/",
      "/wulonvocab/skill/",
      "/wulonvocab/settings/",
    ]) {
      expect(isPrimaryRoute(path, BASE)).toBe(true);
    }
  });

  it("排除二级页与工作区", () => {
    for (const path of [
      "/settings/identity",
      "/wulonvocab/settings/identity/",
      "/study",
      "/wulonvocab/study/",
      "/quiz-libraries",
      "/book/abc",
      "/wulonvocab/book/abc/",
    ]) {
      expect(isPrimaryRoute(path, BASE)).toBe(false);
    }
  });
});
