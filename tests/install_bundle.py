"""Exercise the distribution path without network, user directories or client calls."""
import hashlib
import importlib.util
import io
import json
import os
import subprocess
from pathlib import Path
import tarfile
import tempfile
import unittest
import zipfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('installer', ROOT / 'scripts/install.py')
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

    def archive(self, label, *, payload=None, source='a'*40, **changes):
        version = label
        if payload is None:
            payload = ('binary ' + version).encode()
        manifest = dict(kind='local-bundle', version=version, revision=source,
                        platform=installer.sys.platform, arch=installer.host_arch(), sha256={installer.BINARY: digest(payload)})
        manifest.update(changes)
        path = self.root / (version + '.tar.gz')
        with tarfile.open(path, 'w:gz') as tar:
            for name, data in [('manifest.json', json.dumps(manifest).encode()), (installer.BINARY, payload)]:
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
        self.pins[version] = (source, {installer.sys.platform: (digest(path.read_bytes()), digest(payload))})
        return path

    @patch.object(installer.sys, 'platform', 'darwin')
    @patch.object(installer, 'BINARY', 'no-sheep')
    @patch.object(installer.platform, 'machine', return_value='arm64')
    @patch.object(installer, 'urlopen')
    def test_mac_requires_its_own_arm64_release(self, download, machine):
        self.pins['old'] = ('a'*40, {'linux': ('unused', 'unused')})
        with self.assertRaises(ValueError):
            installer.install(self.bin, 'old', None)
        archive = self.archive('new', arch='arm64')
        machine.return_value = 'x86_64'
        with self.assertRaises(ValueError):
            installer.install(self.bin, 'new', None)
        download.assert_not_called()
        machine.return_value = 'arm64'
        download.return_value = io.BytesIO(archive.read_bytes())
        installer.install(self.bin, 'new', None)
        self.assertTrue(download.call_args.args[0].endswith(f"/no-sheep-new-darwin-arm64-{'a'*40}.tar.gz"))
        with self.assertRaisesRegex(ValueError, 'identity'):
            installer.install(self.bin, 'bad', self.archive('bad', arch='x64'))
        self.assertEqual((self.bin / 'no-sheep').read_bytes(), b'binary new')
        installer.uninstall(self.bin)
        self.assertFalse((self.bin / 'no-sheep').exists())

    def test_uninstall_after_cpu_change(self):
        archive = self.archive('old')
        installer.install(self.bin, 'old', archive)
        with patch.object(installer.platform, 'machine', return_value='unsupported'):
            with self.assertRaisesRegex(ValueError, 'Unsupported host'):
                installer.install(self.bin, 'old', archive)
            self.assertTrue(self.target.exists())
            installer.uninstall(self.bin)
        self.assertFalse(self.target.exists())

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

    def baseline_archive(self, env):
        # Build an actual earlier CLI, not a second copy of today's CLI with a different label.
        # Only the installer inputs are wrapped for this test. This is not a macOS release.
        revision = 'a1a1a9aab3833a891b845cdf758e9e1990b21a3e'
        source = self.root / 'baseline'
        data = subprocess.check_output([
            'git', '--no-replace-objects', 'archive', '--format=zip', revision, '--',
            'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'src/*.rs',
            'anti-slop-catalog.json', 'no-sheep-agent.md'], cwd=ROOT,
            env=dict(env, GIT_NO_LAZY_FETCH='1', GIT_ALLOW_PROTOCOL=''))
        with zipfile.ZipFile(io.BytesIO(data)) as files:
            files.extractall(source)
        host = subprocess.check_output(['rustc', '--print', 'host-tuple'], cwd=source, env=env, text=True).strip()
        target = source / 'target'
        subprocess.run(['cargo', 'build', '--frozen', '--release', '--bin', 'no-sheep',
                        '--target', host, '--target-dir', target], cwd=source, check=True,
                       env=dict(env, CARGO_BUILD_BUILD_DIR=str(target)))
        binary = target / host / 'release' / installer.BINARY
        return self.archive('0.1.0-dev', source=revision, payload=binary.read_bytes())

    @unittest.skipUnless(os.environ.get('NS_TEST_BUNDLE_REVISION'), 'requires a fresh host build')
    def test_host_binary_on_path(self):
        # The host job has just built and checked this archive. This isolated
        # test pin exercises installation, not trust in an external download.
        revision = os.environ['NS_TEST_BUNDLE_REVISION']
        directory = ROOT / 'target/bundles'
        (archive,) = directory.glob(f'no-sheep-*-{installer.sys.platform}-{installer.host_arch()}-{revision}.tar.gz')
        with tarfile.open(archive, 'r:gz') as tar:
            manifest = json.load(tar.extractfile('manifest.json'))
        version = manifest['version']
        self.pins[version] = (revision, {installer.sys.platform: (
            digest(archive.read_bytes()), manifest['sha256'][installer.BINARY])})
        self.assertNotEqual(version, '0.1.0-dev')
        foreign_index = self.root / 'foreign.index'
        with patch.dict(os.environ, {'GIT_INDEX_FILE': str(foreign_index)}):
            self.check_upgrade(version, archive)
        self.assertFalse(foreign_index.exists())
        installer.uninstall(self.bin)
        self.assertFalse(self.target.exists())

    def check_upgrade(self, version, archive):
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith('GIT_')}
        env.update(GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=str(self.root / 'no-config'),
                   GIT_CEILING_DIRECTORIES=str(self.root))
        old = self.baseline_archive(env)
        project = self.root / 'project'
        subprocess.run(['git', 'init', '-q', project], cwd=self.root, env=env, check=True)
        (project / 'order.ts').write_text('showTotal(formatMoney(order.total))\n')
        subprocess.run(['git', 'add', 'order.ts'], cwd=project, env=env, check=True)
        index = project / '.git/index'
        staged = index.read_bytes()
        for expected, bundle in [('0.1.0-dev', old), (version, archive), ('0.1.0-dev', old)]:
            installer.install(self.bin, expected, bundle)
            _, platforms = self.pins[expected]
            self.assertEqual(digest(self.target.read_bytes()), platforms[installer.sys.platform][1])
            # Windows resolves executables using the parent's PATH.
            with patch.dict(os.environ, dict(env, PATH=str(self.bin)), clear=True):
                output = subprocess.check_output([installer.BINARY, '--version'], cwd=self.root, text=True)
            self.assertEqual(output.strip(), 'no-sheep ' + expected)
            packet = json.loads(subprocess.check_output(
                [self.target, 'review', '--staged', '--intent', 'Format the total', '--json'], cwd=project, env=env))
            self.assertEqual(packet['status'], 'pending_review')
            self.assertEqual(packet['files'], ['order.ts'])
            self.assertIn('+showTotal(formatMoney(order.total))', packet['patch'])
            self.assertEqual(index.read_bytes(), staged)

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
