const rules = new Intl.PluralRules("ru-RU");

type Forms = { one: string; few: string; many: string };

// Число со словом в нужной форме: 1 ответ, 3 ответа, 5 ответов.
function count(value: number, forms: Forms) {
  const rule = rules.select(value);
  const word =
    rule === "one" ? forms.one : rule === "few" ? forms.few : forms.many;
  return `${value} ${word}`;
}

export function replyCount(value: number) {
  return count(value, { one: "ответ", few: "ответа", many: "ответов" });
}

export function versionCount(value: number) {
  return count(value, { one: "версия", few: "версии", many: "версий" });
}

export function peopleCount(value: number) {
  return count(value, { one: "человек", few: "человека", many: "человек" });
}
