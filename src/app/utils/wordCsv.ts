import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { CSV_BOM, CsvFormatError, stripBom } from "./translationCsv";

const TRANSLATION_PREFIX = "translation_";

export type TWordCsvRow = {
  // spreadsheet line (header = 1)
  row: number;
  word: string;
  translationEn: string;
  // base-language code -> text (non-empty cells only)
  translations: Record<string, string>;
  levelIndex: number;
  chapterIndex: number | null;
  lessonIndex: number | null;
  audioUrl: string;
};

export type TWordCsvError = { row: number; message: string };

const toIndex = (raw: string | undefined) => {
  const value = (raw ?? "").trim();
  if (value === "") return null;
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
};

// Header: `word`, `translation_en`, `level_index` are required; optional
// `translation_<code>`, `chapter_index`, `lesson_index`, `audio_url`.
// Rows with a problem are returned in `errors`; the others are still parsed.
export const parseWordCsv = (content: Buffer | string) => {
  const text = stripBom(
    typeof content === "string" ? content : content.toString("utf8")
  );

  let records: Record<string, string>[];
  try {
    records = parse(text, {
      columns: (header: string[]) => header.map(h => h.trim().toLowerCase()),
      skip_empty_lines: true,
      relax_column_count: true,
      bom: true,
    });
  } catch (error) {
    throw new CsvFormatError(
      `Invalid CSV: ${error instanceof Error ? error.message : "parse error"}`
    );
  }

  const first = records[0];
  if (
    first &&
    !["word", "translation_en", "level_index"].every(c => c in first)
  )
    throw new CsvFormatError(
      'The CSV needs the columns "word", "translation_en" and "level_index" in its header row'
    );

  const rows: TWordCsvRow[] = [];
  const errors: TWordCsvError[] = [];

  records.forEach((record, i) => {
    const row = i + 2;
    const word = (record.word ?? "").trim();
    if (!word) {
      errors.push({ row, message: "word is empty" });
      return;
    }

    const levelIndex = toIndex(record.level_index);
    if (levelIndex === null || Number.isNaN(levelIndex)) {
      errors.push({ row, message: "level_index must be a whole number" });
      return;
    }

    const chapterIndex = toIndex(record.chapter_index);
    const lessonIndex = toIndex(record.lesson_index);
    if (Number.isNaN(chapterIndex) || Number.isNaN(lessonIndex)) {
      errors.push({
        row,
        message: "chapter_index and lesson_index must be whole numbers",
      });
      return;
    }
    if ((chapterIndex === null) !== (lessonIndex === null)) {
      errors.push({
        row,
        message: "chapter_index and lesson_index must be given together",
      });
      return;
    }

    const translations: Record<string, string> = {};
    for (const [column, value] of Object.entries(record)) {
      if (!column.startsWith(TRANSLATION_PREFIX)) continue;
      const code = column.slice(TRANSLATION_PREFIX.length);
      if (code && code !== "en" && (value ?? "").trim() !== "")
        translations[code] = value.trim();
    }

    rows.push({
      row,
      word,
      translationEn: (record.translation_en ?? "").trim(),
      translations,
      levelIndex,
      chapterIndex,
      lessonIndex,
      audioUrl: (record.audio_url ?? "").trim(),
    });
  });

  return { rows, errors };
};

export type TWordCsvExportRow = {
  word: string;
  translationEn: string;
  translations: Record<string, string>;
  levelIndex: number;
  chapterIndex: number | null;
  lessonIndex: number | null;
  audioUrl: string;
};

export const buildWordCsv = (
  rows: TWordCsvExportRow[],
  languageCodes: string[]
) =>
  CSV_BOM +
  stringify(
    rows.map(r => [
      r.word,
      r.translationEn,
      ...languageCodes.map(code => r.translations[code] ?? ""),
      r.levelIndex,
      r.chapterIndex ?? "",
      r.lessonIndex ?? "",
      r.audioUrl,
    ]),
    {
      header: true,
      columns: [
        "word",
        "translation_en",
        ...languageCodes.map(code => `${TRANSLATION_PREFIX}${code}`),
        "level_index",
        "chapter_index",
        "lesson_index",
        "audio_url",
      ],
    }
  );
