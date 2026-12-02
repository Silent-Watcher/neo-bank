#!/bin/sh
set -eu

FFMPEG_VERSION=9.1
FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
SOURCE_DIR="/tmp/ffmpeg-${FFMPEG_VERSION}"
ARCHIVE="/tmp/ffmpeg-${FFMPEG_VERSION}.tar.xz"

curl --fail --location --silent --show-error \
  "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz" \
  --output "$ARCHIVE"
echo "${FFMPEG_SHA256}  ${ARCHIVE}" | sha256sum --check --status
tar -xJf "$ARCHIVE" -C /tmp
cd "$SOURCE_DIR"
./configure \
  --prefix=/usr/local \
  --disable-everything \
  --enable-ffprobe \
  --enable-demuxer=matroska,mov \
  --enable-decoder=vp8,h264,opus,aac \
  --enable-parser=h264,aac \
  --enable-protocol=file \
  --disable-network \
  --disable-autodetect \
  --disable-doc \
  --disable-ffmpeg \
  --disable-ffplay \
  --disable-encoders \
  --disable-muxers \
  --disable-x86asm \
  --disable-debug
make -j2 ffprobe
install -Dm755 ffprobe /usr/local/bin/ffprobe
strip /usr/local/bin/ffprobe
