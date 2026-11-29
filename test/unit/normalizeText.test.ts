import { describe, expect, it } from "vitest";
import { normalizeText } from "../../src/app/utils/normalizeText";

describe("normalizeText", () => {
  it("trims, collapses whitespace and lowercases", () => {
    expect(normalizeText("  Ab   CD \n")).toBe("ab cd");
  });

  it("applies NFC", () => {
    expect(normalizeText("é")).toBe("é");
  });

  it.each(["I", "l", "1", "І", "і", "Ӏ"])(
    "maps palochka look-alike %s",
    char => {
      expect(normalizeText(`ка${char}`)).toBe("каӏ");
    }
  );

  it("does not map Latin small i", () => {
    expect(normalizeText("i")).toBe("i");
  });
});
