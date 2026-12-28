"""Exercise installation privately. Only the owner's notarization check may need network access."""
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


def check_mac_arch(path):
    if subprocess.check_output(['/usr/bin/lipo', '-archs', path], text=True).strip() != 'arm64':
        raise ValueError('Expected an arm64 executable')


def mac_requirement(cert):
    return f'notarized and certificate leaf = H"{cert}"'


def check_signed_mac(path, cert):
    check_mac_arch(path)
    subprocess.run(['/usr/bin/codesign', '--verify', '--strict', '--check-notarization',
                    '-R=' + mac_requirement(cert), path], check=True)


class InstallTests(unittest.TestCase):
    @staticmethod
    def editor_packager():
        spec = importlib.util.spec_from_file_location('packager', ROOT / 'scripts/package_editor.py')
        packager = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(packager)
        return packager

    def test_editor_package_skips_relative_and_checkout_local_tools(self):
        packager = self.editor_packager()
        checkout = self.root / 'project'
        checkout.mkdir()
        self.bin.mkdir(exist_ok=True)
        for tool in ['git', 'npm', 'node']:
            name = (tool + ('.cmd' if tool == 'npm' else '.exe')) if os.name == 'nt' else tool
            for folder in [checkout, self.bin]:
                stub = folder / name
                stub.write_bytes(b'inert')
                stub.chmod(0o755)
            with patch.object(packager, 'ROOT', checkout), patch.dict(os.environ, {'PATH': os.pathsep.join(['.', str(checkout)])}):
                with self.assertRaises(SystemExit):
                    packager.trusted_tool(tool, packager.trusted_path())
                os.environ['PATH'] += os.pathsep + str(self.bin)
                directories = packager.trusted_path()
                self.assertEqual(directories, [str(self.bin.resolve())])
                self.assertEqual(Path(packager.trusted_tool(tool, directories)), (self.bin / name).resolve())

        # An npm interpreter lookup must inherit the same checked directories.
        env = {'PATH': os.pathsep.join([str(checkout), '.', str(self.bin)])}
        with patch.object(packager, 'ROOT', checkout), patch.dict(os.environ, env, clear=True), \
                patch.object(packager, 'check_output', return_value=b'fixture'), \
                patch.object(packager, 'run', side_effect=RuntimeError('stop before npm')) as npm:
            with self.assertRaisesRegex(RuntimeError, 'stop before npm'):
                packager.main()
            self.assertEqual(npm.call_args.kwargs['env']['PATH'], str(self.bin.resolve()))

    def test_editor_package_rejects_git_overrides_before_using_tools(self):
        packager = self.editor_packager()
        for key in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
                    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'):
            with self.subTest(key=key), patch.dict(os.environ, {key: ''}, clear=True), \
                    patch.object(packager, 'check_output') as git, patch.object(packager, 'trusted_tool') as lookup:
                with self.assertRaisesRegex(SystemExit, key):
                    packager.main()
                git.assert_not_called()
                lookup.assert_not_called()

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

    @patch.object(installer.sys, 'platform', 'darwin')
    @patch.object(installer.platform, 'machine', return_value='arm64')
    def test_mac_upgrade_rejects_intel_baseline_before_launch(self, _machine):
        # The earlier CLI is compiled separately. Its fixture copies the host
        # architecture into the manifest even if rustc targeted an Intel Mac.
        old = self.archive('0.1.0-dev')
        new = self.archive('0.2.0-dev')
        with patch.object(self, 'baseline_archive', return_value=old), \
                patch.object(subprocess, 'check_output', return_value='x86_64\n') as command:
            with self.assertRaisesRegex(ValueError, 'arm64'):
                self.check_upgrade('0.2.0-dev', new)
            command.assert_called_once_with(['/usr/bin/lipo', '-archs', self.target], text=True)

    @patch.object(installer.sys, 'platform', 'darwin')
    @patch.object(installer, 'BINARY', 'no-sheep')
    @patch.object(installer.platform, 'machine', return_value='arm64')
    def test_owner_checks_signed_bytes_before_launch(self, _machine):
        self.target = self.bin / 'no-sheep'
        revision, cert = 'a' * 40, 'b' * 40
        archive = self.archive('0.2.0', host='aarch64-apple-darwin')
        self.pins.clear()
        with patch.object(self, 'check_upgrade') as upgrade, \
                patch.object(subprocess, 'check_output') as arch, \
                patch.object(subprocess, 'run') as verify:
            with self.assertRaisesRegex(AssertionError, 'archive digest'):
                self.check_bundle(archive, revision, '0' * 64, cert)
            pin = digest(archive.read_bytes())
            with self.assertRaisesRegex(AssertionError, 'archive digest'):
                self.check_bundle(archive, revision, None, cert)
            for bad_cert in (None, '', 'f' * 39):
                with self.assertRaisesRegex(AssertionError, 'certificate'):
                    self.check_bundle(archive, revision, pin, bad_cert)
            dev = self.archive('0.2.0-dev', host='aarch64-apple-darwin')
            with self.assertRaisesRegex(AssertionError, 'release version'):
                self.check_bundle(dev, revision, digest(dev.read_bytes()), cert)
            arch.assert_not_called()
            arch.return_value = 'x86_64'
            with self.assertRaisesRegex(ValueError, 'arm64'):
                self.check_bundle(archive, revision, pin, cert)
            arch.assert_called_once_with(['/usr/bin/lipo', '-archs', self.target], text=True)
            verify.assert_not_called()
            arch.return_value = 'arm64'
            verify.side_effect = subprocess.CalledProcessError(1, 'codesign')
            with self.assertRaises(subprocess.CalledProcessError):
                self.check_bundle(archive, revision, pin, cert)
            upgrade.assert_not_called()
            verify.assert_called_once_with(['/usr/bin/codesign', '--verify', '--strict',
                                            '--check-notarization', f'-R=notarized and certificate leaf = H"{cert}"',
                                            self.target], check=True)
            verify.side_effect = None
            self.check_bundle(archive, revision, pin, cert)
            upgrade.assert_called_once_with('0.2.0', archive)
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

    def test_signed_rehearsal_rejects_ci_before_bundle_lookup(self):
        for marker in ('CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD',
                       'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI'):
            env = {marker: '', 'NS_TEST_BUNDLE_REVISION': 'a' * 40,
                   'NS_TEST_MACOS_SHA256': 'b' * 64, 'NS_TEST_MACOS_CERT': 'c' * 40}
            with self.subTest(marker=marker), patch.object(os, 'environ', env), \
                    patch.object(installer, 'host_arch', side_effect=AssertionError('Unexpected host lookup')):
                with self.assertRaisesRegex(AssertionError, 'outside CI'):
                    self.test_host_binary_on_path()

    def test_host_binary_on_path(self):
        pin, cert = os.getenv('NS_TEST_MACOS_SHA256'), os.getenv('NS_TEST_MACOS_CERT')
        if pin is None and cert is None and 'NS_TEST_BUNDLE_REVISION' not in os.environ:
            self.skipTest('requires a fresh host build')
        if pin is not None or cert is not None:
            # Match the signing policy in scripts/package.mjs, including empty markers.
            ci_markers = {'CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD',
                          'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI'}
            self.assertTrue(ci_markers.isdisjoint(os.environ),
                             'Run the signed rehearsal on the release owner’s Mac outside CI')
        revision = os.environ['NS_TEST_BUNDLE_REVISION']
        self.assertRegex(revision, r'^[0-9a-f]{40}\Z')
        if installer.sys.platform == 'darwin' and cert is None and pin is None:
            # Exercise the native requirement parser without a key or ticket lookup.
            subprocess.run(['/usr/bin/csreq', '-r-', '-t'], input=mac_requirement('0' * 40),
                           text=True, stdout=subprocess.DEVNULL, check=True)
        directory = ROOT / 'target/bundles'
        (archive,) = directory.glob(f'no-sheep-*-{installer.sys.platform}-{installer.host_arch()}-{revision}.tar.gz')
        self.check_bundle(archive, revision, pin, cert)

    def check_bundle(self, archive, revision, pin, cert):
        data = archive.read_bytes()
        archive_hash = digest(data)
        signed = pin is not None or cert is not None
        if signed:
            self.assertEqual(installer.sys.platform, 'darwin')
            self.assertRegex(cert or '', r'^[0-9a-fA-F]{40}\Z', 'Invalid certificate fingerprint')
            # Check the independent owner pin before reading any archive metadata.
            self.assertEqual(archive_hash, pin, 'Wrong owner archive digest')
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as tar:
            manifest = json.load(tar.extractfile('manifest.json'))
        version = manifest['version']
        if signed:
            self.assertRegex(version, r'^[0-9]+\.[0-9]+\.[0-9]+\Z', 'Expected a release version')
            self.assertEqual(manifest['host'], 'aarch64-apple-darwin')
        # Host CI uses its own fresh build. The installer rechecks the archive
        # and executable digests on every install, even after a file replacement.
        self.pins[version] = (revision, {installer.sys.platform: (
            archive_hash, manifest['sha256'][installer.BINARY])})
        self.assertNotEqual(version, '0.1.0-dev')
        # Remove the candidate itself as well as the old CLI left by rollback.
        installer.install(self.bin, version, archive)
        if signed:
            check_signed_mac(self.target, cert)
        installer.uninstall(self.bin)
        self.assertFalse(self.target.exists())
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
            if installer.sys.platform == 'darwin':
                check_mac_arch(self.target)
            # Windows resolves executables using the parent's PATH.
            with patch.dict(os.environ, dict(env, PATH=str(self.bin)), clear=True):
                output = subprocess.check_output([installer.BINARY, '--version'], cwd=self.root, text=True)
            self.assertEqual(output.strip(), 'no-sheep ' + expected)
            if expected == version:
                demo = subprocess.check_output([self.target, 'demo'], cwd=self.root, env=env,
                                               stdin=subprocess.DEVNULL, encoding='utf-8')
                for state in ('blocked (regression)', 'blocked (unjustified)', 'satisfied for this plan'):
                    self.assertIn(state, demo)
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
