"""本地试用包的独立检查。只在每项测试新建的临时目录中工作，不读工程的 dist、原件或网络。"""
from __future__ import annotations

from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

# -I 隔离模式不依赖当前目录的模块搜索路径。只加载工具函数，避免执行命令行入口。
PROJECT = Path(__file__).resolve().parents[2]
evaluate = run_path(str(PROJECT / 'build/integrated/archive.py'))['evaluate']


class ArchiveTest(unittest.TestCase):
    """构造 37 个很小的合成运行文件，模拟完整清单、现有包、字节漂移和重新打包。"""

    def setUp(self) -> None:
        """每次在全新的绝对路径下按测试清单生成文件，另置一份清单以外的调试文件。"""
        temporary = TemporaryDirectory(prefix='icp-local-archive-')
        self.addCleanup(temporary.cleanup)
        self.dist = Path(temporary.name).resolve()
        files = []
        for index in range(37):
            name = f'sdk/multi/js/{index}.js' if index < 18 else f'assets/audio/{index}.wav'
            data = bytes([index])
            files.append({'path': name, 'bytes': len(data), 'sha256': sha256(data).hexdigest()})
        self.manifest = {'stage': 1, 'version': '026.100.090', 'original': False, 'files': files}
        self.root, self.digest = self.write_manifest()
        for index, item in enumerate(files):
            file = self.root / 'runtime' / item['path']
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(bytes([index]))
        (self.root / 'debug-only.txt').write_bytes(b'test')

    def write_manifest(self) -> tuple[Path, str]:
        """目录名与清单摘要一致，测试不在原目录里冒充另一版本。"""
        data = json.dumps(self.manifest).encode()
        digest = sha256(data).hexdigest()
        root = self.dist / 'sdk' / f'integrated-{digest[:20]}'
        root.mkdir(parents=True)
        (root / 'sdk.json').write_bytes(data)
        return root, digest

    def test_reproducible_and_read_only(self) -> None:
        """只读核验不创建目录，正常打包只含已登记条目，重复核验和同环境重打得到相同摘要。"""
        with self.assertRaises(FileNotFoundError):
            evaluate(self.dist, self.digest, True)
        self.assertFalse((self.dist / 'evaluation').exists())
        file, digest = evaluate(self.dist, self.digest, False)
        with ZipFile(file) as bundle:
            names = ['runtime/' + item['path'] for item in self.manifest['files']]
            self.assertEqual(bundle.namelist(), ['sdk.json', *names])
        self.assertEqual(sha256(file.read_bytes()).hexdigest(), digest)
        self.assertEqual(evaluate(self.dist, self.digest, True), (file, digest))
        self.assertEqual(evaluate(self.dist, self.digest, False), (file, digest))
        file.rename(file.with_suffix('.first'))
        self.assertEqual(evaluate(self.dist, self.digest, False), (file, digest))

    def test_changed_input(self) -> None:
        """同长度字节漂移时不留下半包。改回运行件后，再确认清单自身也会核对完整摘要。"""
        file = self.root / 'runtime/sdk/multi/js/0.js'
        file.write_bytes(b'x')
        with self.assertRaisesRegex(ValueError, '摘要'):
            evaluate(self.dist, self.digest, False)
        self.assertEqual(list((self.dist / 'evaluation').iterdir()), [])
        file.write_bytes(bytes([0]))
        (self.root / 'sdk.json').write_bytes(b'{}')
        with self.assertRaisesRegex(ValueError, '摘要'):
            evaluate(self.dist, self.digest, False)

    def test_refuse_modified_archive(self) -> None:
        """已有包多出调试文件时只报错。即使调用者选择打包，也不覆盖已有文件。"""
        file, _ = evaluate(self.dist, self.digest, False)
        with ZipFile(file, 'a') as bundle:
            bundle.writestr('debug-only.txt', b'wrong')
        previous = file.read_bytes()
        for verify_only in (True, False):
            with self.assertRaisesRegex(ValueError, '条目'):
                evaluate(self.dist, self.digest, verify_only)
        self.assertEqual(file.read_bytes(), previous)

    def test_wrong_bytes_with_same_names(self) -> None:
        """压缩包目录、长度和 CRC 均自洽时，仍须通过原清单的 SHA-256 才能作为试用包。"""
        file, _ = evaluate(self.dist, self.digest, False)
        saved = file.with_suffix('.first')
        file.rename(saved)
        with ZipFile(saved) as source, ZipFile(file, 'x') as changed:
            for name in source.namelist():
                data = b'x' if name == 'runtime/sdk/multi/js/0.js' else source.read(name)
                changed.writestr(name, data)
        with self.assertRaisesRegex(ValueError, '内容'):
            evaluate(self.dist, self.digest, True)

    def test_reject_wrong_entries(self) -> None:
        """清单中的跳级路径、大小写重复或错误角色不能导入。"""
        for name in ('sdk/multi/js/../extra', 'sdk/multi/js/1.JS', 'mock/data/debug.json'):
            self.manifest['files'][0]['path'] = name
            _, digest = self.write_manifest()
            with self.assertRaisesRegex(ValueError, '路径'):
                evaluate(self.dist, digest, False)
        self.manifest['original'] = True
        _, digest = self.write_manifest()
        with self.assertRaisesRegex(ValueError, '组合清单'):
            evaluate(self.dist, digest, False)
        self.assertFalse((self.dist / 'evaluation').exists())


if __name__ == '__main__':
    unittest.main()
