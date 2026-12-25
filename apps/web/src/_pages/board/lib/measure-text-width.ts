// Ширина, которую на деле занимает текст блока: до правого края самой длинной видимой
// строки, но не больше max. После переноса строки кончаются раньше ширины блока, и
// справа остаётся пустота шире отступа слева.
export function measureTextWidth(box: HTMLElement, max: number) {
  const left = box.getBoundingClientRect().left;
  const range = document.createRange();
  let right = left;
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    // Строки, которые срезал line-clamp, лежат ниже своего блока: их не считаем.
    const bottom =
      node.parentElement?.getBoundingClientRect().bottom ?? Infinity;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.top < bottom - 0.5) right = Math.max(right, rect.right);
    }
  }
  return Math.min(max, Math.ceil(right - left));
}

// В jsdom нет раскладки: там замерять нечего.
export function canMeasureText() {
  return typeof document.createRange().getClientRects === "function";
}
