"""在本机从已核验的源文件、库和工具包复编免插件单线程 Worker 或页端实验的 JS 与 WASM。

仅供离线验证。依赖 Python 3.12、Windows x64 及已放入项目缓存的工具压缩包。
入口不调旧脚本、不联网、不更新 vendor、运行锁或正式产物。编译输出须再经 TS 侧核验才能加入测试响应。
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
from zipfile import ZipFile

PROJECT = Path(__file__).resolve().parents[1]
SOURCE = PROJECT.parent / 'eSDK_JS/WEB_PLAYER/jssdk_media_wasm'
CACHE = PROJECT / '.cache'
BUNDLE = CACHE / 'emscripten-3.1.70/wasm-binaries.zip'
BUNDLE_HASH = 'f0118d71fd67583ddcfd39af2ed8bec3d18152fb6aadee085ebec5bcaf4ac4f5'
LIB_HASH = '1075e7cae92ea141e451100307e5914b23f3c77341b990a42fcf1d25ec3c4a3f'
# 只读取这四个编译单元和三个本地头。保留原始编码与换行，不能把其它同名目录或旧的测试入口带入实验。
UNITS = ['scaling_video.cpp', 'web_player_wasm.cpp', 'wasm_printf.cpp', 'WasmEncoder.cpp']
INPUTS = {
    'scaling_video.cpp': '0b361e47b6d279293acd1788037b47a93c7f23a45bc920941845bde91335c74c',
    'web_player_wasm.cpp': '4563e82065553333991d6d3666a3416c7ac8f36b830c36c9f76d18c3053d2ce5',
    'wasm_printf.cpp': '98ba868c6dde825f452049b511fb11bb0f335ba3679fefe60f71653bd275a434',
    'WasmEncoder.cpp': '9b07a278261bb9b3ca4ff50e5507a7fb6f9b6759f2467c2a35d574facd352aa0',
    'global.h': '168d881eedba0972cfa6c1c9cccca87d52a74f13719321c4390b86b810988e38',
    'scaling_video.h': '0d275d5b8bad4f6f10295917db9664b5679c0ac16f143a69aee31023f92f5757',
    'wasm_printf.h': '966bcd9ef01633290444fa8fe6934177b98e3a438691f439ce0f034c3e2bfb4b',
}
# 顺序对应只读 build.sh 的链接参数，库路径改用同目录 lib.zip 的固定相对布局。
LIBRARIES = [
    '../libraries/ffmpegwasm/lib/lib' + name + '.a'
    for name in ['avcodec', 'avutil', 'swscale', 'avformat', 'swresample']
] + [
    '../libraries/x264/lib/libx264.a',
    '../libraries/opencore-amr/lib/libopencore-amrwb.a',
    '../libraries/opencore-amr/lib/libopencore-amrnb.a',
]
EXPORTS = [
    '_SetWasmLogFlag', '_SetPreferVideoFrameSize', '_StopRTPParse', '_EncodePcm', '_GetFirstRTPPacket',
    '_InitDecoder', '_PushAvcStream', '_InitEncoder', '_YUVToRTP', '_PushVideoRTPPacket', '_GetVideoStatistics',
    '_malloc', '_free',
]
METHODS = ['ccall', 'cwrap', 'addFunction', 'removeFunction', 'UTF8ToString', 'stringToUTF8', 'lengthBytesUTF8']


def digest(path: Path) -> str:
    """按原始字节流计算 SHA-256。工具包较大，不能先复制到 Python 的完整内存缓冲。"""
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def unpack(archive: Path, expected: str, destination: Path) -> None:
    """先校验整包，再逐文件排除越界、链接和重复覆盖。仅能写入本次新建的临时目录。"""
    with archive.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError(f'归档摘要与核验记录不符 {archive.name}')
        stream.seek(0)
        with ZipFile(stream) as source:
            for item in source.infolist():
                if item.is_dir():
                    continue
                path = (destination / item.filename).resolve()
                if (not path.is_relative_to(destination) or ':' in item.filename
                        or stat.S_ISLNK(item.external_attr >> 16)):
                    raise ValueError('归档包含未允许的路径')
                path.parent.mkdir(parents=True, exist_ok=True)
                with source.open(item) as data, path.open('xb') as target:
                    shutil.copyfileobj(data, target)


def configure(root: Path, node: str) -> dict[str, str]:
    """隔离 emcc 的可执行文件、缓存与临时目录。显式固定日期和并行度，以便比较两次编译的结果。"""
    config = root / 'local-config'
    config.write_text(
        "import os\n"
        "ROOT_DIR=os.path.join(os.path.dirname(os.environ['EM_CONFIG']),'install')\n"
        "EMSCRIPTEN_ROOT=os.path.join(ROOT_DIR,'emscripten')\n"
        "LLVM_ROOT=os.path.join(ROOT_DIR,'bin')\n"
        "BINARYEN_ROOT=ROOT_DIR\n"
        f"NODE_JS={node!r}\n"
        "JS_ENGINES=[NODE_JS]\n",
        encoding='utf-8',
    )
    # 不继承用户正在使用的 SDK 路径、额外链接参数与预加载脚本。仅此编译子进程使用这些设置。
    env = {key: os.environ[key] for key in ('PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'USERPROFILE')
           if key in os.environ}
    env.update(EM_CONFIG=str(config), EMCC_CORES='1', BINARYEN_CORES='1', SOURCE_DATE_EPOCH='1735689600',
               TZ='UTC', PYTHONUTF8='1', PYTHONDONTWRITEBYTECODE='1', TEMP=str(root), TMP=str(root))
    return env


def arguments(initial_mib: int) -> list[str]:
    """仅初始线性内存使用不同值。保留增长、旧回调签名、单线程与从模块相对路径取 WASM 的方式。"""
    return UNITS + LIBRARIES + [
        '-O2', '-I', '../libraries/ffmpegwasm/include', '-sWASM=1', '-sASSERTIONS=1',
        '-sEXIT_RUNTIME', '-sDISABLE_EXCEPTION_CATCHING=1', f'-sTOTAL_MEMORY={initial_mib * 1024 * 1024}',
        '-sEXPORTED_FUNCTIONS=' + json.dumps(EXPORTS), '-sEXPORTED_RUNTIME_METHODS=' + json.dumps(METHODS),
        '-sRESERVED_FUNCTION_POINTERS=14', '-sFORCE_FILESYSTEM=1', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
        '-sENVIRONMENT=web', '-sPRINTF_LONG_DOUBLE=1', '-sALLOW_MEMORY_GROWTH=1', '-std=c++11', '-o', 'sdk.js',
    ]


def adapt_rtp(source: Path) -> None:
    """只在已核验的临时编译副本替换旧包队列，原音频、视频统计、编解码和导出入口均保留。"""
    target = source / 'web_player_wasm.cpp'
    data = target.read_bytes().replace(b'\r\n', b'\n')

    def replace(start: bytes, end: bytes, replacement: bytes) -> None:
        """起止定位均须唯一。保持原文件字节编码，避免把非 UTF-8 的历史注释重新编码。"""
        nonlocal data
        if data.count(start) != 1 or data.count(end) != 1:
            raise ValueError(f'无法唯一定位原队列 {start!r}')
        left = data.index(start)
        right = data.index(end, left + len(start))
        data = data[:left] + replacement + data[right:]

    replace(b'map<int, deque<buffer_data *> *> rtpmap;', b'map<int, MYIOContext *>',
            b'#include "rtp-frame.h"\n')
    replace(b'delete rtpitem->second;', b'rtpmap.erase(rtpitem);', b'')
    replace(b'void parse_rtp_packet(', b'vector<vector<uint8_t>> extractNALUs(', b'')
    replace(b'int last_ts;', b'void PushVideoRTPPacket(', b'')
    replace(b'buffer_data *p_buf = new buffer_data();', b'\n\t}\n}\n\nextern "C"\n{\n\tint GetFirstRTPPacket',
            b'rtpmap[cid].push(data, length, rtp_header->payload, rtp_timestamp);')
    target.write_bytes(data)
    shutil.copyfile(PROJECT / 'src/sdk/wasm/rtp-frame.h', source / 'rtp-frame.h')


def adapt_camera(source: Path) -> None:
    """仅改临时 C++ 副本。原音视频参数、分包、序号、时标和回调形参都由 .090 本体提供。"""
    target = source / 'WasmEncoder.cpp'
    data = target.read_bytes().replace(b'\r\n', b'\n')

    def replace(before: bytes, after: bytes, count: int = 1) -> None:
        """只认可核验过的定义和调用数。新的函数必须逐个核对其返回值和引用存活范围。"""
        nonlocal data
        if data.count(before) != count:
            raise ValueError(f'上行编码装配位置不唯一 {before!r}')
        data = data.replace(before, after)

    replace(b'WasmEncoder ENCODER;', b'#include "camera-encoder.h"')
    replace(b'int InitEncoder(EncoderCallback callback,', b'int prepareEncoder(WasmEncoder &ENCODER, EncoderCallback callback,')
    # 原申请失败分支已返回 -1，视频帧结构体和音频编解码器缺失时也应在解引用前按相同方式退出。
    frame = b'ENCODER.VideoFrame = av_frame_alloc();'
    replace(frame, frame + b'\n\t\tif (!ENCODER.VideoFrame) return -1;')
    amr = b'ENCODER.AudioCtx = avcodec_alloc_context3(ENCODER.AudioCodec);'
    replace(amr, b'if (!ENCODER.AudioCodec) return -1;\n\t\t' + amr)

    # 局部引用让 stop 在 JS 首包回调中重入时仍可安全返回旧栈，剩余的分片由 send 识别失效状态。
    # 不使用跨模块句柄。没有当前编码器时三条 void 路径直接返回，其余按原失败值 -1 返回。
    methods = [
        b'void YUVToRTP(uint8_t *arr, int length, int ssrc)',
        b'void input_yuv_buffer(uint8_t *arr, int width, int height)',
        b'int H264ToRTP(AVPacket *packet, int32_t ssrc)',
        b'int encode_pcm(const uint8_t* input_pcm, int pcm_size, int32_t ssrc, int dsttype)',
        b'void EncodePcmToAmr(unsigned char *input_pcm, int size, int ssrc)',
        b'int WebH264ToRTP(AVPacket *packet, int32_t ssrc, bool is_last_nal)',
    ]
    for method in methods:
        index = data.index(method)
        opening = data[index:data.index(b'{', index) + 1]
        result = b'' if method.startswith(b'void ') else b' -1'
        replace(opening, opening + b'\n  auto camera = currentCamera;\n  if (!camera) return' +
                result + b';\n  auto &ENCODER = camera->state;')
    replace(b'ENCODER.Callback(', b'camera->send(', 19)
    target.write_bytes(data)
    shutil.copyfile(PROJECT / 'src/sdk/wasm/camera-encoder.h', source / 'camera-encoder.h')


def adapt_page_decoder(source: Path) -> None:
    """仅为独立页端复编实验管理解码器寿命。保留原音频、分片、时钟和解码函数，不引入 Worker 的队列版本。"""
    target = source / 'web_player_wasm.cpp'
    data = target.read_bytes().replace(b'\r\n', b'\n')

    def replace(before: bytes, after: bytes, count: int = 1) -> None:
        """逐处核对原片段出现次数，避免未来备份新增入口后只接管一部分资源。"""
        nonlocal data
        if data.count(before) != count:
            raise ValueError(f'页端解码装配位置不符 {before!r}')
        data = data.replace(before, after)

    # 原函数为 void。保留成功调用顺序，未完整分配时退出本次初始化，局部引用析构收回部分资源。
    replace(b'WasmDecoder DECODER;', b'#include "page-decoder.h"')
    start = b'DECODER.DecodingMode = mode;'
    replace(start, b'auto next = std::make_shared<PageDecoder>();\n\t\tauto &DECODER = next->state;\n\t\t' + start)
    for field in [b'VideoCodec', b'HevcCodec', b'AudioCodec', b'AudioCodecPCMU', b'AudioCodecPCMA',
                  b'VideoCtx', b'HevcCtx', b'AudioCtx', b'AudioCtxPCMU', b'AudioCtxPCMA',
                  b'VideoFrame', b'AudioFrame', b'AVPkt']:
        key = b'DECODER.' + field
        offset = data.index(key + b' = av')
        allocation = data[offset:data.index(b';', offset) + 1]
        replace(allocation, allocation + b'\n\t\tif (!' + key + b') return;')
    end = b'DECODER.IsFirstIFrame = false;'
    replace(end, end + b'\n\t\tRetirePageDecoder();\n\t\tcurrentPageDecoder = std::move(next);')

    # 回调中可以立即关闭、重开、再次送包。每层 Push 使用自己的同步借用，不能在回调返回后改写新帧。
    left, rest = data.split(b'void decoder_audio_to_pcma(')
    if rest.count(b'DECODER.') != 32:
        raise ValueError('页端解码读取位置已变化')
    data = left + b'void decoder_audio_to_pcma(' + rest.replace(b'DECODER.', b'readingPageDecoder->state.')
    entry = b'void PushVideoRTPPacket(int cid, char *data, int length)\n\t{'
    replace(entry, entry + b'\n\t\tPageDecodeCall call;\n\t\tif (!call.owner) return;')
    for method, count in [(b'AudioCallback', 1), (b'VideoCallback', 1), (b'RtpDemuxCallback', 4)]:
        call = b'readingPageDecoder->state.' + method + b'('
        replace(call, b'if (readingPageDecoder->active) ' + call, count)

    # 按原 cid 删除和恢复，不把停止其中一条路等同整份模块退出。队列保留到当次 push 返回。
    replace(b'map<int, deque<buffer_data *> *> rtpmap;', b'map<int, std::shared_ptr<PageRtpQueue>> rtpmap;')
    replace(b'delete rtpitem->second;', b'rtpitem->second->active = false;')
    replace(b'deque<buffer_data *> *rtp_packetlist = new deque<buffer_data *>();',
            b'auto queue = std::make_shared<PageRtpQueue>();\n\t\t\tauto rtp_packetlist = &queue->packets;')
    replace(b'rtpmap.insert(make_pair(cid, rtp_packetlist));', b'rtpmap.insert(make_pair(cid, queue));')
    replace(b'auto rtp_packetlist = item->second;', b'auto queue = item->second;\n\t\t\tauto rtp_packetlist = &queue->packets;', 2)
    replace(b'delete[] out;', b'delete[] out;\n\t\t\t\tif (!queue->active) { delete p_buf; return; }')
    # 原组帧函数正常会删掉已消耗的包。边消费边出队，提前返回也不会留下已被释放的旧指针。
    replace(b'for (buffer_data *buff : packlist)\n\t{', b'while (!packlist.empty())\n\t{')
    origin = b'auto origin = buff->buf + sizeof(RTP_FIXED_HEADER);'
    replace(origin, b'auto buff = packlist.front();\n\t\tpacklist.pop_front();\n\t\t' + origin)
    target.write_bytes(data)
    shutil.copyfile(PROJECT / 'src/sdk/wasm/page-decoder.h', source / 'page-decoder.h')


def compile_camera(source: Path, compiler: list[str], env: dict[str, str], output: Path,
                   page: bool, compact: bool = False) -> None:
    """仅构建指定的页端对照。上行组逐步替换编码器，完整页端组在相同编码器上继续处理解码生命周期。"""
    if page:
        adapt_camera(source)
        adapt_page_decoder(source)
    # 小内存组与完整页端组的 C++ 实现相同，只缩小初始值。独立名称避免混入 512 MiB 的整对缓存。
    groups = ['measured', 'page'] if page else ['before', 'after', 'camera']
    if compact:
        if not page:
            raise ValueError('64 MiB 页端对照只能使用完整编解码组合')
        groups = ['measured64', 'page64']
    for name in groups:
        if name == 'after':
            adapt_camera(source)
        exports = list(EXPORTS)
        if name != 'before':
            exports.append('_RetireCameraEncoder')
        if page:
            exports.append('_RetirePageDecoder')
        args = arguments(64 if compact else 512)
        if name not in ('camera', 'page', 'page64'):
            exports.append('_CameraAllocatedBytes')
            shutil.copyfile(PROJECT / 'src/sdk/wasm/camera-heap.h', source / 'camera-heap.cpp')
            args.insert(0, 'camera-heap.cpp')
        position = next(index for index, arg in enumerate(args) if arg.startswith('-sEXPORTED_FUNCTIONS='))
        args[position] = '-sEXPORTED_FUNCTIONS=' + json.dumps(exports)
        subprocess.run(compiler + args, cwd=source, env=env, check=True)
        group = output / name
        group.mkdir()
        for filename in ['sdk.js', 'sdk.wasm']:
            (source / filename).rename(group / filename)
            print(f'{name} {filename} {digest(group / filename)}', flush=True)


def build(root: Path, node: str, rtp: bool, camera: bool, page: bool, compact: bool = False) -> None:
    """从相同路径依次编译，只有完整成对的结果才能进入隔离缓存。失败时不碰先前已核验的输出。"""
    source = root / 'source'
    source.mkdir()
    for name, expected in INPUTS.items():
        target = source / name
        shutil.copyfile(SOURCE / name, target)
        if digest(target) != expected:
            raise ValueError(f'编译输入已变化，需先复核 {name}')
    if rtp:
        adapt_rtp(source)
    unpack(BUNDLE, BUNDLE_HASH, root)
    unpack(SOURCE / 'lib.zip', LIB_HASH, root / 'libraries')
    env = configure(root, node)
    compiler = [sys.executable, str(root / 'install/emscripten/emcc.py')]
    subprocess.run(compiler + ['--version'], cwd=root, env=env, check=True)
    output = root / 'pair'
    output.mkdir()
    if camera or page:
        compile_camera(source, compiler, env, output, page, compact)
        check = [node, str(PROJECT / 'build/camera-pair.ts')]
        destination = CACHE / 'camera-encoder-v1'
        if page:
            check.append('--page-codec-64' if compact else '--page-codec')
            destination = CACHE / ('page-codec-64-v1' if compact else 'page-codec-v1')
        subprocess.run(check + ['--staging', str(output)], cwd=PROJECT, check=True)
        if destination.exists():
            subprocess.run(check, cwd=PROJECT, check=True)
        else:
            output.rename(destination)
        return
    for size in ([64] if rtp else [512, 64]):
        print(f'开始离线复编 {size} MiB 组', flush=True)
        subprocess.run(compiler + arguments(size), cwd=source, env=env, check=True)
        group = output / ('rtp' if rtp else str(size))
        group.mkdir()
        for name in ['sdk.js', 'sdk.wasm']:
            # 同一工作目录复用相对文件名，上一组移入对应目录，不允许编译失败时复用旧文件。
            (source / name).rename(group / name)
            print(f'{size} MiB {name} {digest(group / name)}', flush=True)
    check = [node, str(PROJECT / 'build/wasm-pair.ts')] + (['--rtp'] if rtp else [])
    subprocess.run(check + ['--staging', str(output)], cwd=PROJECT, check=True)
    destination = CACHE / ('wasm-rtp-23bf8c10' if rtp else 'wasm-pair')
    if destination.exists():
        # 复编也要核验旧输出，不能静默覆盖供另一项实验读取的同名文件。
        subprocess.run(check, cwd=PROJECT, check=True)
    else:
        output.rename(destination)


def main() -> None:
    """仅在仓库内部的真实缓存目录临时展开已核验的归档，结束时由 Python 回收本次创建的目录。"""
    # Windows 管道默认按本地代码页写入，和 Node 的 UTF-8 构建日志统一输出。
    sys.stdout.reconfigure(encoding='utf-8')
    if os.name != 'nt' or sys.version_info[:2] != (3, 12):
        raise RuntimeError('本实验只核对过 Windows 的 Python 3.12 和配套 Emscripten')
    node = shutil.which('node')
    if not node or not BUNDLE.is_file():
        raise RuntimeError('缺少 Node 或本地 Emscripten 压缩包，请先查看构建规范，脚本不会下载')
    if CACHE.resolve() != CACHE or BUNDLE.resolve() != BUNDLE:
        raise ValueError('实验缓存和工具包不允许重定向')
    with tempfile.TemporaryDirectory(dir=CACHE, prefix='wasm-build-') as folder:
        root = Path(folder).resolve()
        if root.parent != CACHE or not root.name.startswith('wasm-build-'):
            raise ValueError('编译临时目录不在本项目缓存内')
        if sys.argv[1:] not in ([], ['--rtp'], ['--camera'], ['--page-codec'], ['--page-codec-64']):
            raise ValueError('复编只允许单独给出 --rtp、--camera、--page-codec 或 --page-codec-64')
        compact = '--page-codec-64' in sys.argv
        build(root, node, '--rtp' in sys.argv, '--camera' in sys.argv, '--page-codec' in sys.argv or compact, compact)


if __name__ == '__main__':
    main()
