"""只封装第一阶段已核验的多窗口运行件，供本机试用和回退留档。

Node 根据源码重建清单并逐件核对，向本程序传入完整清单摘要。本程序再次检查实际入包字节，
不递归打包目录，不读取真实业务配置，已有同名文件只能校验。脚本不调用旧工程构建或发布流程。
"""
from __future__ import annotations

import argparse
from hashlib import file_digest, sha256
import json
import os
from pathlib import Path, PurePosixPath
import re
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo

PROJECT = Path(__file__).resolve().parents[2]
# ZIP 的 DOS 时间戳下限。使用固定值与清单顺序，避免文件复制时间和本地时区影响同环境重打。
FIXED_DATE = (1980, 1, 1, 0, 0, 0)
Entries = dict[str, tuple[int, str]]


def checked_bytes(file: Path, length: int, digest: str) -> bytes:
    """读取清单指定的普通文件。校验后直接使用同一缓冲区，防止二次打开时换入不同版本。"""
    if file.resolve(strict=True) != file or not file.is_file() or file.stat().st_size != length:
        raise ValueError(f'文件类型或长度异常 {file.name}')
    data = file.read_bytes()
    if len(data) != length or sha256(data).hexdigest() != digest:
        raise ValueError(f'文件与清单摘要不符 {file.name}')
    return data


def read_entries(root: Path, digest: str) -> Entries:
    """固定版本、入口与文件数。只接收普通相对路径，避免目录向上跳转、解压重名或引入调试页。"""
    file = root / 'sdk.json'
    size = file.stat().st_size
    manifest = json.loads(checked_bytes(file, size, digest))
    if (
        manifest['stage'] != 1
        or manifest['original'] is not False
        or manifest['version'] != '026.100.090'
        or len(manifest['files']) != 37
    ):
        raise ValueError('需要第一阶段 026.100.090 组合清单')
    entries = {'sdk.json': (size, digest)}
    names = set()
    for item in manifest['files']:
        name = item['path']
        path = PurePosixPath(name)
        if (
            path.as_posix() != name
            or '..' in path.parts
            or '\\' in name
            or ':' in name
            or not name.startswith(('sdk/multi/js/', 'assets/audio/'))
            or name.casefold() in names
        ):
            raise ValueError('运行件路径异常或重复')
        names.add(name.casefold())
        entries['runtime/' + name] = (item['bytes'], item['sha256'])
    return entries


def verify_bundle(file: Path, entries: Entries) -> str:
    """不落盘解压，逐项核对顺序、路径、长度、CRC 和 SHA-256。验证失败不修复或覆盖已有包。"""
    if file.resolve(strict=True) != file or not file.is_file():
        raise ValueError('试用包必须是本地普通文件')
    with file.open('rb') as stream:
        with ZipFile(stream, 'r') as bundle:
            if bundle.namelist() != list(entries):
                raise ValueError('压缩包条目与运行清单不一致')
            for name, (size, digest) in entries.items():
                if bundle.getinfo(name).file_size != size:
                    raise ValueError(f'压缩包长度与运行清单不一致 {name}')
                # 播放器和 WASM 都有十多 MiB，解包与整包校验分块读取，避免同时留存多份大文件。
                with bundle.open(name) as part:
                    if file_digest(part, 'sha256').hexdigest() != digest:
                        raise ValueError(f'压缩包内容与运行清单不一致 {name}')
        stream.seek(0)
        return file_digest(stream, 'sha256').hexdigest()


def evaluate(dist: Path, digest: str, verify_only: bool) -> tuple[Path, str]:
    """只读检查或创建本地试用包。输出目录固定，创建时先在同卷临时目录校验，再以独占文件名交付。"""
    if not re.fullmatch('[0-9a-f]{64}', digest):
        raise ValueError('需要完整的清单 SHA-256')
    root = dist / 'sdk' / f'integrated-{digest[:20]}'
    entries = read_entries(root, digest)
    output = dist / 'evaluation'
    if output.resolve() != output:
        raise ValueError('试用包目录不能是链接')
    file = output / f'icp-multi-026.100.090-stage1-{digest[:20]}.zip'
    if verify_only or file.exists():
        return file, verify_bundle(file, entries)

    output.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='.pack-', dir=output) as temporary:
        draft = Path(temporary) / file.name
        with ZipFile(draft, 'x') as bundle:
            for name, (size, expected) in entries.items():
                data = checked_bytes(root / name, size, expected)
                info = ZipInfo(name, FIXED_DATE)
                info.create_system = 0
                bundle.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=6)
                del data
        archive_digest = verify_bundle(draft, entries)
        # Windows 直接改名遇到同名文件会失败。其它平台的 rename 可能覆盖旧包，改用同卷独占硬链接。
        # 两种方式都只登记已经校验的整包，不允许其它任务看到写到一半的压缩数据。
        if os.name == 'nt':
            draft.rename(file)
        else:
            file.hardlink_to(draft)
    return file, archive_digest


def main() -> None:
    """命令行只接收 Node 核验过的清单摘要和只读开关，输出文件名、大小及供另机比对的整包摘要。"""
    parser = argparse.ArgumentParser(description='核对第一阶段多窗口 SDK 试用包')
    parser.add_argument('digest')
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    file, digest = evaluate(PROJECT / 'dist', args.digest, args.verify)
    print(f'试用包已核对 37 个运行文件及 sdk.json，{file.relative_to(PROJECT)}，{file.stat().st_size} 字节')
    print(f'ZIP SHA-256 {digest}')


if __name__ == '__main__':
    try:
        main()
    except (BadZipFile, KeyError, OSError, RuntimeError, TypeError, ValueError) as error:
        raise SystemExit(f'试用包操作失败 {error}') from error
