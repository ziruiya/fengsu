import { readFile } from "node:fs/promises";
import { query, closePool } from "@/server/db";
import { loadUserById } from "@/server/users";
import {
  approveSubmission,
  getPublicCastPhotos,
  getPublicCastVideos,
  submitPhoto,
  submitVideo,
  type CastViewer,
} from "@/server/content/submissions";

async function userId(username: string): Promise<string> {
  const [row] = await query<{ id: string }>("SELECT id FROM users WHERE login_id = $1", [username]);
  if (!row) throw new Error(`user not found: ${username}`);
  return row.id;
}

const owner = (await loadUserById(await userId("cast.aoi"))) as CastViewer;
const manager = (await loadUserById(await userId("komaki.manager")))!;

const photo = await submitPhoto(owner, { bytes: await readFile("/tmp/seo-demo.jpg"), consent: true });
await approveSubmission(manager, photo.submissionId);
const video = await submitVideo(owner, { bytes: await readFile("/tmp/seo-demo.mp4"), consent: true });
await approveSubmission(manager, video.submissionId);

const videos = await getPublicCastVideos(owner.castId);
const photos = await getPublicCastPhotos(owner.castId);
console.log(JSON.stringify({ castId: owner.castId, videoSrc: videos[0]?.src, photoSrc: photos[0]?.src }, null, 2));
await closePool();
