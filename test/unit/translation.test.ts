import { describe, expect, it } from "vitest";
import {
  buildCsv,
  CsvFormatError,
  parseTranslationCsv,
} from "../../src/app/utils/translationCsv";
import {
  formatKey,
  isItemTranslated,
  parseKey,
  toProgress,
} from "../../src/app/utils/translationKey";

describe("translation keys", () => {
  it("round-trips a key", () => {
    const key = formatKey("UI_STRING", "home.continue", "value");
    expect(key).toBe("UI_STRING:home.continue:value");
    expect(parseKey(key)).toEqual({
      entityType: "UI_STRING",
      id: "home.continue",
      field: "value",
    });
  });

  it("rejects malformed keys", () => {
    expect(parseKey("nope")).toBeNull();
    expect(parseKey("CHAPTER:abc")).toBeNull();
    expect(parseKey("LEVEL:abc:name")).toBeNull();
    expect(parseKey("CHAPTER::name")).toBeNull();
    expect(parseKey("CHAPTER:a:b:c")).toBeNull();
  });
});

describe("completeness", () => {
  it("counts English-base items by their English source", () => {
    expect(isItemTranslated("en", "Hello", undefined)).toBe(true);
    expect(isItemTranslated("en", "  ", "x")).toBe(false);
  });

  it("needs a non-empty translation for other base languages", () => {
    expect(isItemTranslated("de", "Hello", undefined)).toBe(false);
    expect(isItemTranslated("de", "Hello", "  ")).toBe(false);
    expect(isItemTranslated("de", "Hello", "Hallo")).toBe(true);
  });

  it("floors the percentage and is 100 when empty", () => {
    expect(toProgress(1, 3)).toEqual({ translated: 1, total: 3, percent: 33 });
    expect(toProgress(299, 300).percent).toBe(99);
    expect(toProgress(0, 0).percent).toBe(100);
  });
});

describe("translation CSV", () => {
  it("writes a BOM and survives a round trip with Cyrillic and commas", () => {
    const rows = [
      {
        key: "CHAPTER:1:name",
        english: 'Hello, "world"',
        translation: "Нохчийн, Ӏаьрбийн",
        context: "A0 › Chapter 1: Hello",
      },
    ];
    const csv = buildCsv(rows);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("key,english,translation,context");

    const parsed = parseTranslationCsv(Buffer.from(csv, "utf8"));
    expect(parsed).toEqual([
      { row: 2, key: "CHAPTER:1:name", translation: "Нохчийн, Ӏаьрбийн" },
    ]);
  });

  it("requires the key and translation columns", () => {
    expect(() => parseTranslationCsv("a,b\n1,2\n")).toThrow(CsvFormatError);
  });
});
