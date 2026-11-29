import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

export const CSV_BOM = "﻿";

export type TCsvExportRow = {
  key: string;
  english: string;
  translation: string;
  context: string;
};

// UTF-8 with a BOM so Excel opens Cyrillic text correctly.
export const buildCsv = (rows: TCsvExportRow[]) =>
  CSV_BOM +
  stringify(rows, {
    header: true,
    columns: ["key", "english", "translation", "context"],
  });

export const stripBom = (text: string) =>
  text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

export type TCsvImportRow = {
  row: number;
  key: string;
  translation: string;
};

export class CsvFormatError extends Error {}

// Columns come from the header row (case-insensitive). `key` and
// `translation` are required. `row` is the spreadsheet line (header = 1).
export const parseTranslationCsv = (content: Buffer | string) => {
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
  if (first && (!("key" in first) || !("translation" in first)))
    throw new CsvFormatError(
      'The CSV needs the columns "key" and "translation" in its header row'
    );

  return records.map(
    (record, index): TCsvImportRow => ({
      row: index + 2,
      key: (record.key ?? "").trim(),
      translation: record.translation ?? "",
    })
  );
};
