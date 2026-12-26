import { extensionOf } from './fileName';

const AUDIO = new Set(['mp3', 'flac', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus']);

/** Files that sit next to music. Listing one of them as a folder would cost a query for nothing. */
const OTHER_FILES = new Set([
  ...['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'pdf', 'txt', 'md', 'nfo', 'log', 'cue', 'lrc'],
  ...['m3u', 'm3u8', 'pls', 'wpl', 'xspf', 'ini', 'db', 'url', 'html', 'xml', 'json', 'sfv', 'md5'],
  ...['mp4', 'mkv', 'webm', 'avi', 'mov', 'wmv', 'zip', 'rar', '7z', 'apk', 'tmp', 'part'],
  ...['wma', 'ape', 'wv', 'mid', 'midi', 'amr', 'dsf', 'dff', 'aif', 'aiff'],
]);

export function isAudioFile(fileName: string): boolean {
  return !fileName.startsWith('.') && AUDIO.has(extensionOf(fileName));
}

/** A folder picked on Android is listed by name only, so this is a guess that a listing confirms. */
export function mayBeFolder(name: string): boolean {
  return !name.startsWith('.') && !AUDIO.has(extensionOf(name)) && !OTHER_FILES.has(extensionOf(name));
}
