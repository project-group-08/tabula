export function matchesEntityTag(
  ifNoneMatch: string | undefined,
  opaqueTag: string,
) {
  if (ifNoneMatch === undefined) {
    return false;
  }
  if (ifNoneMatch.trim() === "*") {
    return true;
  }
  for (const [, tag] of ifNoneMatch.matchAll(/(?:W\/)?"([^"]*)"/g)) {
    if (tag === opaqueTag) {
      return true;
    }
  }
  return false;
}
