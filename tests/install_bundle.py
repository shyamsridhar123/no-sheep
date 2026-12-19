"""Exercise the distribution path without network, user directories or client calls."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('installer', Path(__file__).resolve().parents[1] / 'scripts/install.py')
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class InstallTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.bin = self.root / 'new bin'
        self.target = self.bin / installer.BINARY
        self.pins = {}
        pins = patch.object(installer, 'RELEASES', self.pins)
        pins.start()
        self.addCleanup(pins.stop)

    def archive(self, label, **changes):
        version = label
        payload = ('binary ' + version).encode()
        manifest = dict(kind='local-bundle', version=version, revision='a'*40,
                        platform=installer.sys.platform, arch='x64', sha256={installer.BINARY: digest(payload)})
        manifest.update(changes)
        path = self.root / (version + '.tar.gz')
        with tarfile.open(path, 'w:gz') as tar:
            for name, data in [('manifest.json', json.dumps(manifest).encode()), (installer.BINARY, payload)]:
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
        self.pins[version] = ('a'*40, {installer.sys.platform: (digest(path.read_bytes()), digest(payload))})
        return path

    def test_round_trip(self):
        old, new = self.archive('old'), self.archive('new')
        self.bin.mkdir()
        other = self.bin / 'AGENTS.md'
        other.write_bytes(b'user-owned')
        for version, archive in [('old',old), ('new',new), ('old',old)]:
            installer.install(self.bin,version,archive)
            self.assertEqual(self.target.read_bytes(), ('binary ' + version).encode())
        installer.uninstall(self.bin)
        self.assertFalse(self.target.exists())
        self.assertEqual(other.read_bytes(), b'user-owned')

    def test_refusals_preserve_install(self):
        original = self.archive('old')
        installer.install(self.bin,'old',original)
        for field, bad in [('platform','different'), ('revision','b'*40), ('version','wrong'), ('arch','other'), ('kind','developer-candidate'), ('sha256',{})]:
            archive = self.archive('new', **{field: bad})
            with self.assertRaises(ValueError, msg=field):
                installer.install(self.bin,'new',archive)
        corrupt = self.archive('new')
        corrupt.write_bytes(b'broken')
        with self.assertRaisesRegex(ValueError, 'digest'):
            installer.install(self.bin,'new',corrupt)
        self.assertEqual(self.target.read_bytes(), b'binary old')
        self.target.write_bytes(b'local edit')
        with self.assertRaises(ValueError):
            installer.install(self.bin,'old',original)
        with self.assertRaises(ValueError):
            installer.uninstall(self.bin)
        self.assertEqual(self.target.read_bytes(), b'local edit')


if __name__ == '__main__':
    unittest.main()
