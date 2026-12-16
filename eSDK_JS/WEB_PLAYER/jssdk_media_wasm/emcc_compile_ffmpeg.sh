#!/bin/bash

# 脚本名称：emcc_compile_ffmpeg.sh
# 用途：用于使用emcc编译ffmpeg

# 配置命令
emconfigure \
    ./configure \
    --cc="emcc" \
    --cxx="em++" \
    --ar="emar" \
    --ranlib="emranlib" \
    --prefix="$(pwd)/../WasmVideoPlayer/dist" \
    --enable-cross-compile \
    --enable-libopencore-amrnb \
    --enable-libopencore-amrwb \
    --target-os=none \
    --arch=x86_64 \
    --cpu=generic \
    --enable-gpl \
    --enable-version3 \
    --enable-swresample \
    --enable-avformat \
    --disable-programs \
    --disable-logging \
    --enable-decoder=hevc \
    --enable-decoder=h264 \
    --enable-encoder=h264 \
    --enable-decoder=aac \
    --enable-decoder=amrwb \
    --enable-decoder=amrnb \
    --enable-encoder=amrnb \
    --enable-encoder=amrwb \
    --disable-asm \
    --disable-doc \
    --disable-devices \
    --disable-network \
    --disable-hwaccels \
    --disable-parsers \
    --disable-bsfs \
    --disable-debug \
    --enable-protocol=file \
    --enable-demuxer=mov \
    --enable-demuxer=flv \
    --disable-indevs \
    --disable-outdevs \
    --extra-cflags="-I/usr/local/emscripten/include" \
    --extra-ldflags="-L/usr/local/emscripten/lib"

# 检查上一个命令是否成功执行
if [ $? -eq 0 ]; then
    echo "编译成功。"
else
    echo "编译过程中发生错误。"
fi