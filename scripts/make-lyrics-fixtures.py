#!/usr/bin/env python3
"""Regenerates the songs with lyrics in tests/fixtures-lyrics.

Needs ffmpeg and mutagen (pip install mutagen). The results are committed, so running the tests does not
need this script. The tags are written by mutagen and not by the project, so that the tests do not only
prove that the app understands itself.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from mutagen.apev2 import APEv2
from mutagen.flac import FLAC
from mutagen.id3 import ID3, SYLT, TIT2, TPE1, TXXX, USLT
from mutagen.mp4 import MP4
from mutagen.oggvorbis import OggVorbis

LATIN, UTF16, UTF16BE, UTF8 = range(4)
MPEG_FRAMES, MILLISECONDS = 1, 2
OUT = Path(__file__).parent.parent / 'tests' / 'fixtures-lyrics'

LRC = """[ti:Blue Hour]
[ar:The Testers]
[offset:+500]
[00:01.00]First line
[00:02.50][00:07.25]Chorus
[00:05.123]Last verse
"""
ASIAN = '[00:01.00]夜の街を歩く\r\n[00:03.50]你好，世界\r\n[00:06.00]안녕하세요'
PLAIN = 'No times in here\nonly words\n\n[Chorus]\nSing it again\n'


def tone(target, *codec):
    source = 'sine=frequency=440:duration=1:sample_rate=22050'
    quiet = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y']
    subprocess.run([*quiet, '-f', 'lavfi', '-i', source, '-ac', '1', *codec, str(target)], check=True)


def main():
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir()
    with tempfile.TemporaryDirectory() as work:
        bare = Path(work) / 'bare.mp3'
        tone(bare, '-c:a', 'libmp3lame', '-b:a', '32k', '-map_metadata', '-1', '-id3v2_version', '0')

        def mp3(name, *frames, version=4):
            path = OUT / f'{name}.mp3'
            shutil.copy(bare, path)
            tags = ID3()
            for frame in (TIT2(encoding=UTF16, text='Blue Hour'), TPE1(encoding=UTF16, text='The Testers'), *frames):
                tags.add(frame)
            tags.save(path, v2_version=version)
            return path

        def uslt(encoding, text, **more):
            return USLT(encoding=encoding, lang='eng', desc=more.get('desc', ''), text=text)

        def sylt(encoding, text, unit=MILLISECONDS, content=1, desc=''):
            return SYLT(encoding=encoding, lang='eng', format=unit, type=content, desc=desc, text=text)

        mp3('uslt-lrc', uslt(UTF8, LRC))
        mp3('uslt-lrc-utf16', uslt(UTF16, ASIAN), version=3)
        mp3('uslt-lrc-utf16be', uslt(UTF16BE, ASIAN))
        # Many programs write UTF-8 but declare Latin-1, or mean the Windows variant of it.
        mp3('uslt-lrc-mislabelled', uslt(LATIN, ASIAN.encode().decode('latin-1')), version=3)
        mp3('uslt-lrc-windows', uslt(LATIN, '[00:01.00]Déjà vu\n[00:02.00]Don\x92t'), version=3)
        mp3('uslt-plain', uslt(UTF16, PLAIN), version=3)
        mp3('sylt', sylt(UTF8, [('First line', 1000), ('Second line', 2500), ('Third line', 4750)]))
        mp3('sylt-utf16', sylt(UTF16, [('夜の街', 1000), ('你好', 2500), ('안녕', 4750)]), version=3)
        syllables = [('Strang', 1000), ('ers', 1300), (' in', 1600), (' the', 1800), (' night', 2000)]
        syllables += [('\nEx', 4000), ('chang', 4200), ('ing', 4400), (' glances', 4700)]
        mp3('sylt-syllables', sylt(UTF8, syllables))
        mp3('sylt-mpeg-frames', sylt(UTF8, [('Frame 100', 100), ('Frame 1000', 1000)], unit=MPEG_FRAMES))
        # Chords and plain words lose against lyrics with times.
        chords = sylt(UTF8, [('Am', 0), ('F', 900), ('C', 1800), ('G', 2700)], content=5, desc='chords')
        words = sylt(UTF8, [('With times', 1000), ('and in order', 2000)])
        mp3('sylt-chords-and-uslt', chords, uslt(UTF8, PLAIN), words)
        mp3('chords-only', chords)
        mp3('txxx', TXXX(encoding=UTF8, desc='SYNCEDLYRICS', text=ASIAN), TXXX(encoding=UTF8, desc='MOOD', text='[00:01.00]No\n[00:02.00]lyrics'))
        mp3('none')

        ape = OUT / 'apev2.mp3'
        shutil.copy(bare, ape)
        tags = APEv2()
        tags['Title'], tags['Lyrics'] = 'Blue Hour', ASIAN
        tags.save(ape)

    m4a, flac, ogg = OUT / 'itunes.m4a', OUT / 'vorbis-comment.flac', OUT / 'vorbis.ogg'
    tone(m4a, '-c:a', 'aac', '-b:a', '24k')
    tone(flac, '-c:a', 'flac')
    tone(ogg, '-c:a', 'libvorbis', '-q:a', '0')
    for file, key, value in (MP4(m4a), '\xa9lyr', ASIAN), (FLAC(flac), 'LYRICS', ASIAN), (OggVorbis(ogg), 'SYNCEDLYRICS', ASIAN):
        file[key] = value
        file.save()

    for path in sorted(OUT.iterdir()):
        print(path.stat().st_size, path.name)


main()
