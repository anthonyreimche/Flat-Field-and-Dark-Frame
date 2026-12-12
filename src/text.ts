// Flat Field and Dark Frame, a Safelight extension (GPL-3.0-or-later).
// Text in the interface's language. The modules that word what the panel and
// the library show take Safelight's api.i18n.t; without it they word it in
// English, as Safelight shows a key no locale file has: its placeholders
// filled, and English's plural forms from locales/en.json.

import plurals from "../locales/en.json";

export type Translate = (key: string, values?: Readonly<Record<string, string | number>>) => string;

const FORMS: Readonly<Record<string, { one: string; other: string }>> = plurals;
const RULES = new Intl.PluralRules("en");

export const english: Translate = (key, values) => {
  const count = values?.count;
  const forms = Object.hasOwn(FORMS, key) ? FORMS[key] : undefined;
  const text = forms && typeof count === "number" ? (RULES.select(count) === "one" ? forms.one : forms.other) : key;
  return text.replace(/\{(\w+)\}/g, (token, name: string) => (values?.[name] === undefined ? token : String(values[name])));
};
