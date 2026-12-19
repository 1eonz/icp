"""在本机从已核验的源文件、库和工具包复编免插件单线程 Worker 的 JS 与 WASM。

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


def build(root: Path, node: str, rtp: bool) -> None:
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
        if sys.argv[1:] not in ([], ['--rtp']):
            raise ValueError('复编仅接受独立的 --rtp 选项')
        build(root, node, bool(sys.argv[1:]))


if __name__ == '__main__':
    main()
