#!/usr/bin/env bash
# Regenerates the audio files in tests/fixtures. Needs ffmpeg. The results are committed, so running
# the tests does not need this script.
set -euo pipefail
cd "$(dirname "$0")/../tests/fixtures"
rm -f -- *.mp3 *.flac *.m4a *.ogg *.opus *.wav

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
tone() { echo "sine=frequency=$1:duration=3:sample_rate=22050"; }

ff -f lavfi -i "color=c=0xF2A65A:s=64x64:d=1" -frames:v 1 -q:v 4 "$work/cover.jpg"

tags=(-metadata title="Blue Hour" -metadata artist="The Testers" -metadata album="First Pressing")
mp3=(-c:a libmp3lame -b:a 32k -ac 1)
cover=(-i "$work/cover.jpg" -map 0:a -map 1:v -c:v copy -disposition:v attached_pic)

ff -f lavfi -i "$(tone 440)" "${cover[@]}" "${mp3[@]}" -id3v2_version 3 \
  -metadata title="Blue Hour" -metadata artist="AC/DC" -metadata album="First Pressing" id3v23-cover.mp3
ff -f lavfi -i "$(tone 450)" "${mp3[@]}" -id3v2_version 4 \
  -metadata title="夜の散歩" -metadata artist="Björk Guðmundsdóttir" -metadata album="第一集" id3v24-unicode.mp3
ff -f lavfi -i "$(tone 460)" "${mp3[@]}" -id3v2_version 0 -map_metadata -1 id3v1.mp3
# ffmpeg cannot write a file whose only tag is the 128-byte ID3v1 block, so it is added by hand.
printf 'TAG%-30s%-30s%-30s%-4s%-30s\xff' "Blue Hour" "The Testers" "First Pressing" "" "" >> id3v1.mp3
ff -f lavfi -i "$(tone 470)" "${mp3[@]}" -id3v2_version 0 -map_metadata -1 -write_xing 0 untagged.mp3
ff -f lavfi -i "$(tone 480)" "${cover[@]}" -c:a flac -ac 1 "${tags[@]}" vorbis-comment-cover.flac
ff -f lavfi -i "$(tone 490)" "${cover[@]}" -c:a aac -b:a 24k -ac 1 "${tags[@]}" itunes-cover.m4a
ff -f lavfi -i "$(tone 500)" -c:a libvorbis -q:a 0 -ac 1 "${tags[@]}" vorbis.ogg
ff -f lavfi -i "$(tone 510)" -c:a libopus -b:a 16k -ac 1 "${tags[@]}" opus.opus
ff -f lavfi -i "sine=frequency=520:duration=3:sample_rate=8000" -c:a pcm_u8 -ac 1 "${tags[@]}" riff-info.wav
ls -l
