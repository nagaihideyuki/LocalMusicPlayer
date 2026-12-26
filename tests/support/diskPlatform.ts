import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Source } from '@/db/sources';
import type { FoundFile, SongFile } from '@/db/tracks';
import { coverName, type AudioFile } from '@/library/audioFile';
import { isAudioFile } from '@/library/audioFormats';
import type { LibraryPlatform } from '@/library/LibraryController';

export const FIXTURES = path.join(__dirname, '..', 'fixtures');

export function openDiskFile(file: string): AudioFile {
  const descriptor = fs.openSync(file, 'r');
  const { size } = fs.fstatSync(descriptor);
  return {
    size,
    read: async (position, length) => {
      const buffer = new Uint8Array(length);
      return buffer.subarray(0, fs.readSync(descriptor, buffer, 0, length, position));
    },
    close: () => fs.closeSync(descriptor),
  };
}

/** Imports from folders on this computer. A source's `uri` is the path of its folder. */
export class DiskPlatform implements LibraryPlatform {
  readonly root = fs.mkdtempSync(path.join(os.tmpdir(), 'crate-'));
  readonly covers = new Map<string, Uint8Array>();
  openFiles = 0;
  /** Runs after each reported batch, to change something in the middle of a scan. */
  afterBatch: (() => void) | null = null;

  folder(name: string): string {
    const folder = path.join(this.root, name);
    fs.mkdirSync(folder, { recursive: true });
    return folder;
  }

  /** Copies a fixture into a folder of the fake device. */
  put(fixture: string, target: string): string {
    const file = path.join(this.root, target);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(path.join(FIXTURES, fixture), file);
    return file;
  }

  cleanUp() {
    fs.rmSync(this.root, { recursive: true, force: true });
  }

  async listFiles(source: Source, report: (files: FoundFile[]) => void, signal: AbortSignal) {
    const walk = async (folder: string) => {
      const entries = fs.readdirSync(folder, { withFileTypes: true });
      if (signal.aborted) return;
      report(
        entries
          .filter((entry) => entry.isFile() && isAudioFile(entry.name))
          .map((entry) => {
            const file = path.join(folder, entry.name);
            return {
              key: file,
              uri: file,
              name: entry.name,
              folder: path.relative(this.root, folder),
              modifiedAt: Math.round(fs.statSync(file).mtimeMs),
            };
          })
      );
      this.afterBatch?.();
      await null;
      for (const entry of entries) if (entry.isDirectory()) await walk(path.join(folder, entry.name));
    };
    await walk(source.uri);
  }

  openFile(uri: string): AudioFile {
    const file = openDiskFile(path.resolve(this.root, uri));
    this.openFiles++;
    return {
      ...file,
      close: () => {
        this.openFiles--;
        file.close();
      },
    };
  }

  async readLyricsFile({ uri }: SongFile) {
    const file = path.resolve(this.root, uri).replace(/\.\w+$/, '.lrc');
    return fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : null;
  }

  private copies = 0;

  async takeFile(uri: string) {
    const target = `songs/${++this.copies}${path.extname(uri)}`;
    this.folder('songs');
    fs.copyFileSync(uri, path.join(this.root, target));
    return { path: target, fileName: path.basename(uri) };
  }

  discardFile(target: string) {
    fs.rmSync(path.join(this.root, target));
  }

  /** Files that cannot be deleted, as on a write-protected card. */
  readonly protectedFiles = new Set<string>();

  async deleteFiles(uris: string[]) {
    return uris.map((uri) => {
      if (this.protectedFiles.has(uri)) return false;
      fs.rmSync(path.resolve(this.root, uri), { force: true });
      return true;
    });
  }

  deleteUnusedCovers(inUse: readonly string[]) {
    for (const name of this.covers.keys()) if (!inUse.includes(name)) this.covers.delete(name);
  }

  async saveCover(image: Uint8Array) {
    const name = `covers/${coverName(image)}`;
    this.covers.set(name, image);
    return name;
  }
}
