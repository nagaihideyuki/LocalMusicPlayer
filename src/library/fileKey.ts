/**
 * Android names the same file differently depending on who is asked: a folder pick gives
 * `content://…/document/primary%3AMusic%2Fa.mp3`, the media library `/storage/emulated/0/Music/a.mp3`.
 * These helpers map both to one key, so that a song found twice stays one song.
 */

const MAIN_STORAGE = '/storage/emulated/0/';

function parseDocumentUri(uri: string): { authority: string; documentId: string } | null {
  // The address of a picked folder ends with a slash.
  const match = /^content:\/\/([^/]+)\/(?:tree\/([^/]+))?(?:\/?document\/([^/]+))?\/?$/.exec(uri);
  const id = match?.[3] ?? match?.[2];
  return match && id ? { authority: match[1]!, documentId: decodeURIComponent(id) } : null;
}

function pathOfDocument(authority: string, documentId: string): string | null {
  const [root = '', ...rest] = documentId.split(':');
  const path = rest.join(':');
  if (authority === 'com.android.externalstorage.documents') {
    if (root === 'primary') return MAIN_STORAGE + path;
    if (root === 'home') return `${MAIN_STORAGE}Documents/${path}`;
    return `/storage/${root}/${path}`;
  }
  // The Downloads app passes real paths through under this prefix.
  if (root === 'raw' && path.startsWith('/')) return path;
  return null;
}

export type FileLocation = { key: string; name: string; folder: string };

/** Location of a shared storage path. */
export function locateFile(path: string): FileLocation {
  // Each Android user sees the shared storage under a number of their own.
  const key = path.replace(/^\/storage\/emulated\/\d+\//, MAIN_STORAGE);
  const slash = key.lastIndexOf('/');
  const folder = key
    .slice(0, Math.max(slash, 0))
    .replace(/^\/storage\/emulated\/0\/?/, '')
    .replace(/^\/storage\/[^/]+/, 'SD card');
  return { key, name: key.slice(slash + 1), folder: folder || 'Internal storage' };
}

/** Location of a file or folder that was picked with the Android file picker. */
export function locateDocument(uri: string): FileLocation {
  const document = parseDocumentUri(uri);
  if (!document) return { key: uri, name: uri, folder: '' };
  const path = pathOfDocument(document.authority, document.documentId);
  if (path) return locateFile(path.replace(/\/+$/, ''));

  // Some other storage app. Its ids are opaque, but the last part is usually a name.
  const parts = document.documentId.split(/[/:]/).filter(Boolean);
  return {
    key: `${document.authority}/${document.documentId}`,
    name: parts.at(-1) ?? document.documentId,
    folder: parts.slice(0, -1).join('/'),
  };
}
