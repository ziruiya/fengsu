/** 金额显示：12000 → "12,000円" */
export function yen(n: number): string {
  return `${n.toLocaleString("ja-JP")}円`;
}
