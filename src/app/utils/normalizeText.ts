const PALOCHKA = "ӏ";
const PALOCHKA_LOOKALIKES = /[Il1ІіӀ]/g;

export const normalizeText = (input: string): string =>
  input
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(PALOCHKA_LOOKALIKES, PALOCHKA)
    .toLowerCase();
