/**
 * IndexNow（SEO A20）：Bing / Yandex（＝実質 Yahoo! JAPAN 対策）へ更新 URL を即時通知する。
 * key は public/<key>.txt に置き、検索エンジンが所有権を確認する（key 自体は秘密ではない）。
 * 通知は公開運用（SITE_INDEXABLE=true）のときだけ送る。失敗しても主流程を止めない。
 */
export const INDEXNOW_KEY = "d4bb8f5cdd1ffea2c3304181d39cf709";
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

export type IndexNowPayload = {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};

/** IndexNow API のリクエストボディを組み立てる（純関数・単体テスト対象） */
export function buildIndexNowPayload(base: URL, paths: string[]): IndexNowPayload | null {
  const urlList = [...new Set(paths.map((p) => new URL(p, base).toString()))].filter(
    (u) => new URL(u).host === base.host,
  );
  if (urlList.length === 0) return null;
  return {
    host: base.host,
    key: INDEXNOW_KEY,
    keyLocation: new URL(`/${INDEXNOW_KEY}.txt`, base).toString(),
    urlList,
  };
}
