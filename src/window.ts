export function visibleWindow<T>(
  items: readonly T[],
  selected: number,
  max: number,
): { items: T[]; offset: number } {
  if (items.length === 0) return { items: [], offset: 0 }
  if (max <= 0 || items.length <= max) return { items: [...items], offset: 0 }

  const clamped = Math.max(0, Math.min(selected, items.length - 1))
  const start = Math.max(0, Math.min(clamped - Math.floor(max / 2), items.length - max))
  return { items: items.slice(start, start + max), offset: start }
}
