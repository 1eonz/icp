"""在隔离缓存中复编第一阶段的按需解码器。输入和工具链由 wasm-rebuild.py 按原摘要核对。

不执行旧工程脚本，不联网，不覆盖已有供件。先在临时目录生成计量与非计量的 64/512 MiB 对照，
对旧页端和 Worker 用不同入口，各自的胶水、内存与导出表由 session-codec.ts 独立检查。
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile

# -I 模式下不从环境搜索本地模块。只加载同目录的已有复编函数，不执行它的命令行入口。
legacy = runpy.run_path(str(Path(__file__).with_name('wasm-rebuild.py')))
PROJECT = legacy['PROJECT']
CACHE = legacy['CACHE']
SOURCE = legacy['SOURCE']
HEADERS = PROJECT / 'src/sdk/wasm'


def assemble(source: Path, page: bool) -> None:
    """只改本次临时副本。保持基线函数、音视频包、回调和原有有界 Worker 组帧逻辑。"""
    if page:
        legacy['adapt_camera'](source)
        legacy['adapt_page_decoder'](source)
        shutil.copyfile(HEADERS / 'page-sessions.h', source / 'page-sessions.h')
    else:
        legacy['adapt_rtp'](source)
    shutil.copyfile(HEADERS / 'lazy-codec.h', source / 'lazy-codec.h')
    target = source / 'web_player_wasm.cpp'
    data = target.read_bytes().replace(b'\r\n', b'\n')

    def replace(before: bytes, after: bytes, count: int = 1) -> None:
        """先检查唯一性，任一基线锚点发生变化都不能继续编译。"""
        nonlocal data
        if data.count(before) != count:
            raise ValueError(f'组装按需解码入口失败 {before!r}')
        data = data.replace(before, after)

    # 配置与三类函数指针仍在 InitDecoder 中登记。删除一次建五种解码器的分支，
    # 只在有效音频解码前或完整视频进入软解前取得当前种类。硬解的提取路径不分配视频上下文。
    includes = b'#include "global.h"'
    replace(includes, includes + b'\n#include "lazy-codec.h"')
    setup = b'DECODER.DecodingMode = mode;\n\t\t'
    if not page:
        # 专用线程的软解上下文没有上一代的参数。只在原统计完整看见数据后尝试跳过起播切片。
        # 暂存时插入独立头文件，页端和历史 RTP 实验不改，原导出、包内容、分流与回调保持一致。
        shutil.copyfile(HEADERS / 'worker-start.h', source / 'worker-start.h')
        replace(b'#include "rtp-frame.h"', b'#include "rtp-frame.h"\n#include "worker-start.h"')
        setup = b'resetWorkerCodecs(DECODER);\n\t\tworkerVideoStart.reset(mode);\n\t\t' + setup
        stats = b'stats_iter->second.update(seq_no, rtp_timestamp, length);'
        replace(stats, stats + b'\n\t\tif (workerVideoStart.skip(data, length, rtp_header->payload, '
                b'rtp_timestamp, stats_iter->second)) return;')
    # 插入工作线程专用头后段落偏移已经改变，必须在最后一次替换后重新定位函数体。
    begin = data.index(b'DECODER.DecodingMode = mode;')
    end = data.index(b'DECODER.VideoCallback = video_callback;', begin)
    replace(data[begin:end], setup)
    state = b'readingPageDecoder->state' if page else b'DECODER'
    audio = b'AVPacket pkt;\n\tif (av_new_packet(&pkt, data_size - offset)'
    replace(audio, b'if (!prepareAudioCodec(' + state + b', pytype)) return;\n\t' + audio)
    video = b'void decode_buffer(uint8_t *buffer, int data_size, int rtp_payload_type, uint32_t timestamp)\n{'
    replace(video, video + b'\n\tif (!prepareVideoCodec(' + state + b', rtp_payload_type)) return;')

    # RTP 固定头不足、填充超出有效载荷或声明长度为零的填充不能用于读取音频；
    # EAGAIN 表示还没有输出帧，不能把旧 AVFrame 当成本次新声音。保留原成功分支和输入时标。
    replace(b'rtp_payload_size -= padding_length;',
            b'if (!padding_length || padding_length > rtp_payload_size) return -1;\n\t\trtp_payload_size -= padding_length;')
    replace(b'if (ret < 0 && ret != AVERROR(EAGAIN))', b'if (ret < 0)')
    push = b'void PushVideoRTPPacket(int cid, char *data, int length)\n\t{'
    guard = b'\n\t\tif (!data || length <= static_cast<int>(sizeof(RTP_FIXED_HEADER))) return;'
    if page:
        # 旧公开方法仍接收原 cid。只有新播放器使用两个私有入口，带入原生作用域编号。
        # 不能将编号借作 cid，底层音频回调的第三个参数和原统计仍须是原呼叫号。
        header = b'#include "page-decoder.h"'
        replace(header, header + b'\n#include "page-sessions.h"')
        # 删除原页端逐包 new 出的 1500 字节尾包和每帧固定 2 MiB 输出。
        # 同一份有界组帧代码仅改变读取模式的上下文，不改触发交付的下一包时标或旧回调格式。
        frame = (HEADERS / 'rtp-frame.h').read_bytes()
        worker_map = b'static map<int, RtpFrame> rtpmap;'
        if frame.count(worker_map) != 1 or frame.count(b'DECODER.DecodingMode') != 1:
            raise ValueError('有界组帧器与页端装配约定不一致')
        frame = frame.replace(worker_map, b'').replace(b'DECODER.DecodingMode', state + b'.DecodingMode')
        (source / 'page-rtp-frame.h').write_bytes(frame)
        replace(b'map<int, std::shared_ptr<PageRtpQueue>> rtpmap;', b'')
        stop = b'void StopRTPParse(int cid)\n\t{'
        replace(stop, stop + b'\n\t\tStopPageRTPParse(0, cid);\n\t}\n'
                b'\tvoid StopPageRTPParse(PlayerKey owner, int cid)\n\t{\n\t\treleasePagePlayer(owner);')
        replace(push, push + b'\n\t\tPushPageRTPPacket(0, 0, cid, data, length);\n\t}\n'
                b'\tvoid PushPageRTPPacket(PlayerKey owner, int mode, int cid, char *data, int length)\n\t{' + guard)
        replace(b'PageDecodeCall call;', b'PlayerDecodeCall call(owner, mode);')
        replace(b'int last_ts;', b'')

        def section(start: bytes, end: bytes, result: bytes) -> None:
            """整段替换只使用已验证的两个锚点，不能误删后续统计、编解码或上行逻辑。"""
            if data.count(start) != 1 or data.count(end) != 1:
                raise ValueError(f'找不到原始页端组帧段 {start!r}')
            left = data.index(start)
            right = data.index(end, left + len(start))
            replace(data[left:right], result)

        section(b'auto rtpitem = rtpmap.find(cid);', b'auto stats_item = rtpStatsMap.find(cid);',
                b'if (!releasePageVideo(owner, cid)) return;\n\t\t')
        section(b'void parse_rtp_packet(', b'vector<vector<uint8_t>> extractNALUs(', b'')
        section(b'buffer_data *p_buf = new buffer_data();', b'\n\t}\n}\n\nextern "C"\n{\n\tint GetFirstRTPPacket',
                b'submitPageVideo(owner, cid, data, length, rtp_header->payload, rtp_timestamp);')
    else:
        replace(push, push + guard)
    target.write_bytes(data)


def compile_pair(root: Path, output: Path, compiler: list[str], env: dict[str, str], page: bool) -> None:
    """每个角色复用同一编译目录和源文件。四组仅改变初始页数与计量开关，不混用任何历史生成物。"""
    source = root / ('page' if page else 'worker')
    source.mkdir()
    for name, expected in legacy['INPUTS'].items():
        path = source / name
        shutil.copyfile(SOURCE / name, path)
        if legacy['digest'](path) != expected:
            raise ValueError(f'原生编译输入已变化 {name}')
    assemble(source, page)
    shutil.copyfile(HEADERS / 'camera-heap.h', source / 'camera-heap.cpp')
    for size in (64, 512):
        for measured in (False, True):
            group = output / (source.name + str(size) + ('-measured' if measured else ''))
            group.mkdir()
            args = legacy['arguments'](size)
            exports = list(legacy['EXPORTS'])
            if page:
                exports.extend(['_RetireCameraEncoder', '_RetirePageDecoder', '_PushPageRTPPacket', '_StopPageRTPParse'])
            if measured:
                args.insert(0, 'camera-heap.cpp')
                exports.append('_CameraAllocatedBytes')
            index = next(i for i, argument in enumerate(args) if argument.startswith('-sEXPORTED_FUNCTIONS='))
            args[index] = '-sEXPORTED_FUNCTIONS=' + json.dumps(exports)
            subprocess.run(compiler + args, cwd=source, env=env, check=True)
            for name in ('sdk.js', 'sdk.wasm'):
                (source / name).rename(group / name)
                print(group.name, name, legacy['digest'](group / name), flush=True)


def main() -> None:
    """固定 Windows 工具包和缓存父目录。生成独立的候选批次，任何失败均不写入运行供件。"""
    sys.stdout.reconfigure(encoding='utf-8')
    if sys.argv[1:] or os.name != 'nt' or sys.version_info[:2] != (3, 12):
        raise RuntimeError('请使用 Windows x64 上的 Python 3.12，无额外参数')
    node = shutil.which('node')
    if not node or CACHE.resolve() != CACHE or legacy['BUNDLE'].resolve() != legacy['BUNDLE']:
        raise RuntimeError('工具链不可用或缓存路径已重定向')
    with tempfile.TemporaryDirectory(dir=CACHE, prefix='codec-build-') as folder:
        root = Path(folder).resolve()
        if root.parent != CACHE or not root.name.startswith('codec-build-'):
            raise ValueError('本次临时目录必须在项目缓存内')
        legacy['unpack'](legacy['BUNDLE'], legacy['BUNDLE_HASH'], root)
        legacy['unpack'](SOURCE / 'lib.zip', legacy['LIB_HASH'], root / 'libraries')
        env = legacy['configure'](root, node)
        compiler = [sys.executable, str(root / 'install/emscripten/emcc.py')]
        subprocess.run(compiler + ['--version'], cwd=root, env=env, check=True)
        output = root / 'pairs'
        output.mkdir()
        # 先编译带起播保护的线程，尽早报告专用入口的装配错误。页端仍在独立目录中使用同一工具链。
        for page in (False, True):
            compile_pair(root, output, compiler, env, page)
        destination = Path(tempfile.mkdtemp(dir=CACHE, prefix='session-pairs-')).resolve()
        if destination.parent != CACHE:
            raise ValueError('暂存路径不在工程缓存中')
        output.rename(destination / 'pairs')
        print('待复核的本地对照组', destination / 'pairs', flush=True)


if __name__ == '__main__':
    main()
