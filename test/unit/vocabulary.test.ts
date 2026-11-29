import { WordStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { CsvFormatError } from "../../src/app/utils/translationCsv";
import { buildWordCsv, parseWordCsv } from "../../src/app/utils/wordCsv";
import {
  decideSyncChange,
  nextWordState,
} from "../../src/app/utils/wordStatus";

describe("nextWordState", () => {
  it("KNOW moves to KNOWN", () => {
    expect(nextWordState(WordStatus.TO_LEARN, "KNOW")).toEqual({
      status: WordStatus.KNOWN,
      moveToEnd: false,
    });
  });

  it("DONT_KNOW returns known words to box 1 and sends them to the end", () => {
    expect(nextWordState(WordStatus.KNOWN, "DONT_KNOW")).toEqual({
      status: WordStatus.TO_LEARN,
      moveToEnd: true,
    });
    expect(nextWordState(WordStatus.TO_LEARN, "DONT_KNOW")).toEqual({
      status: WordStatus.TO_LEARN,
      moveToEnd: true,
    });
  });

  it("DELETE is permanent and DELETED accepts no action", () => {
    expect(nextWordState(WordStatus.KNOWN, "DELETE")?.status).toBe(
      WordStatus.DELETED
    );
    for (const action of ["KNOW", "DONT_KNOW", "DELETE"] as const)
      expect(nextWordState(WordStatus.DELETED, action)).toBeNull();
  });
});

describe("decideSyncChange", () => {
  const row = (status: WordStatus, updatedAt: string) => ({
    status,
    updatedAt: new Date(updatedAt),
  });

  it("keeps deleted rows and rows newer than the client change", () => {
    const change = {
      status: WordStatus.KNOWN,
      clientUpdatedAt: new Date("2026-01-02"),
    };
    expect(
      decideSyncChange(row(WordStatus.DELETED, "2026-01-01"), change).apply
    ).toBe(false);
    expect(
      decideSyncChange(row(WordStatus.TO_LEARN, "2026-01-03"), change).apply
    ).toBe(false);
  });

  it("applies older rows and appends words moved to TO_LEARN", () => {
    expect(
      decideSyncChange(row(WordStatus.TO_LEARN, "2026-01-01"), {
        status: WordStatus.KNOWN,
        clientUpdatedAt: new Date("2026-01-02"),
      })
    ).toEqual({ apply: true, status: WordStatus.KNOWN, moveToEnd: false });
    expect(
      decideSyncChange(row(WordStatus.KNOWN, "2026-01-01"), {
        status: WordStatus.TO_LEARN,
        clientUpdatedAt: new Date("2026-01-02"),
      })
    ).toEqual({ apply: true, status: WordStatus.TO_LEARN, moveToEnd: true });
  });
});

describe("word CSV", () => {
  it("parses rows, translations and keeps palochka text", () => {
    const csv =
      "﻿word,translation_en,translation_de,level_index,chapter_index,lesson_index,audio_url\n" +
      "баркалла,thank you,danke,0,1,2,https://x/a.mp3\n" +
      "хӏу,what,,1,,,\n";
    const { rows, errors } = parseWordCsv(csv);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      row: 2,
      word: "баркалла",
      translations: { de: "danke" },
      levelIndex: 0,
      chapterIndex: 1,
      lessonIndex: 2,
    });
    expect(rows[1]).toMatchObject({
      word: "хӏу",
      translations: {},
      chapterIndex: null,
      lessonIndex: null,
    });
  });

  it("reports row errors without dropping the other rows", () => {
    const csv =
      "word,translation_en,level_index,chapter_index,lesson_index\n" +
      ",x,0,,\n" +
      "a,x,abc,,\n" +
      "b,x,0,1,\n" +
      "c,x,0,,\n";
    const { rows, errors } = parseWordCsv(csv);
    expect(rows.map(r => r.word)).toEqual(["c"]);
    expect(errors.map(e => e.row)).toEqual([2, 3, 4]);
  });

  it("requires the mandatory columns", () => {
    expect(() => parseWordCsv("word,level_index\na,1\n")).toThrow(
      CsvFormatError
    );
  });

  it("exports with a BOM and one column per language", () => {
    const csv = buildWordCsv(
      [
        {
          word: "баркалла",
          translationEn: "thank you",
          translations: { de: "danke" },
          levelIndex: 0,
          chapterIndex: null,
          lessonIndex: null,
          audioUrl: "",
        },
      ],
      ["de", "ru"]
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.split("\n")[0]).toBe(
      "﻿word,translation_en,translation_de,translation_ru,level_index,chapter_index,lesson_index,audio_url"
    );
    expect(csv.split("\n")[1]).toBe("баркалла,thank you,danke,,0,,,");
  });
});
