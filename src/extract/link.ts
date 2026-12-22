// Recognises a video link and turns it into one canonical form.
export interface VideoLink {
  platform: 'youtube' | 'tiktok';
  id: string;
  /** Goes into source.value of the recipe. */
  canonical: string;
  /** The address the page is read from. */
  target: string;
}

export class UnsupportedLinkError extends Error {}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const MAX_REDIRECTS = 5;

const isTikTok = (url: URL) => url.hostname === 'tiktok.com' || url.hostname.endsWith('.tiktok.com');

export async function resolveLink(input: string, signal?: AbortSignal): Promise<VideoLink> {
  const url = parse(input);
  if (YOUTUBE_HOSTS.has(url.hostname)) return youtube(url);
  if (isTikTok(url)) return tiktok(url, signal);
  throw new UnsupportedLinkError('Only YouTube and TikTok links are supported');
}

function parse(input: string): URL {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new UnsupportedLinkError('Not a link'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UnsupportedLinkError('Not a web link');
  return url;
}

function youtube(url: URL): VideoLink {
  const [first, second] = url.pathname.split('/').filter(Boolean);
  const isShort = first === 'shorts';
  const id = url.hostname === 'youtu.be' ? first
    : isShort || first === 'live' || first === 'embed' ? second
    : first === 'watch' ? url.searchParams.get('v') : null;
  if (!id || !/^[\w-]{11}$/.test(id)) throw new UnsupportedLinkError('This YouTube link is not a video');
  return {
    platform: 'youtube', id,
    canonical: `https://www.youtube.com/watch?v=${id}`,
    target: isShort ? `https://youtube.com/shorts/${id}` : `https://youtu.be/${id}`,
  };
}

// The page reader needs the full /@author/video/… address, so short links are followed here.
// Every hop must stay on tiktok.com: the link comes from outside and must not lead elsewhere.
async function tiktok(url: URL, signal?: AbortSignal): Promise<VideoLink> {
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const id = url.pathname.match(/^\/@[^/]*\/video\/(\d+)/)?.[1];
    if (id) {
      const address = `https://www.tiktok.com${url.pathname}`;
      return { platform: 'tiktok', id, canonical: address, target: address };
    }
    const response = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal });
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) break;
    url = new URL(location, url);
    if (!isTikTok(url)) break;
  }
  throw new UnsupportedLinkError('This TikTok link is not a video');
}
