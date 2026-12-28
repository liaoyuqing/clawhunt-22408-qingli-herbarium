export function pageCount(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

export function pageRangeLabel(page: number, total: number, pageSize: number): string {
  return `第 ${page + 1} / ${pageCount(total, pageSize)} 页 · 共 ${total} 条`;
}
