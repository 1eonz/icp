# shellcheck disable=SC2148
export TOTAL_MEMORY=536870912

# 定义 EXPORTED_FUNCTIONS 为多行形式
export EXPORTED_FUNCTIONS="[
    '_SetWasmLogFlag',
    '_SetPreferVideoFrameSize',
    '_StopRTPParse',
    '_EncodePcm',
    '_GetFirstRTPPacket',
    '_InitDecoder',
    '_PushAvcStream',
    '_InitEncoder',
    '_YUVToRTP',
    '_PushVideoRTPPacket',
    '_GetVideoStatistics',
    '_malloc',
    '_free'
]" \

echo "Running Emscripten..."

# 定义 emcc 的参数
EMCC_ARGS=(
    scaling_video.cpp
    web_player_wasm.cpp
    wasm_printf.cpp
    WasmEncoder.cpp
    ../WasmVideoPlayer/dist/lib/libavcodec.a 
    ../WasmVideoPlayer/dist/lib/libavutil.a 
    ../WasmVideoPlayer/dist/lib/libswscale.a 
    ../WasmVideoPlayer/dist/lib/libavformat.a 
    ../WasmVideoPlayer/dist/lib/libswresample.a 
    /workspace/x264/build/lib/libx264.a 
    /usr/local/emscripten/lib/libopencore-amrwb.a 
    /usr/local/emscripten/lib/libopencore-amrnb.a
    -O2 
    -I "dist/include" 
    -s WASM=1 
    -s ASSERTIONS=1 
    -sEXIT_RUNTIME 
    -s DISABLE_EXCEPTION_CATCHING=1 
    -s TOTAL_MEMORY=${TOTAL_MEMORY} 
    -s EXPORTED_FUNCTIONS="${EXPORTED_FUNCTIONS[*]}" 
    -s EXPORTED_RUNTIME_METHODS="['ccall', 'cwrap', 'addFunction', 'removeFunction', 'UTF8ToString', 'stringToUTF8', 'lengthBytesUTF8']" 
    -s RESERVED_FUNCTION_POINTERS=14 
    -s FORCE_FILESYSTEM=1 
    -s MODULARIZE=1 
    -s EXPORT_ES6=1 
    -s ENVIRONMENT='web' 
    -s PRINTF_LONG_DOUBLE=1 
    -s ALLOW_MEMORY_GROWTH=1 
    -std=c++11 
    -o ./wasmrelease/sdk.js
)

# 注意：生成的主线程胶水（手工拷到 jssdk_media_wasm-player/lib/wasm/sdk.js）在仓库里带一处补丁：
# isDataURI 需识别所有 data: 前缀，因为 vite-plugin-wasm 把 wasm 内联成 data:application/wasm;base64,，
# 与胶水内置的 data:application/octet-stream;base64, 前缀不同。识别不出时会走流式实例化，
# 浏览器会把整段 16MB 的 data URL 登记为 wasm 脚本 URL，调用栈里带 wasm 帧的日志会按每条约 32MB 占用内存。
# 重新生成胶水后必须保留该补丁。

# 运行 emcc
emcc "${EMCC_ARGS[@]}"

echo "Finished Build"
