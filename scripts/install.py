"""Install only the CLI from a pinned No-Sheep release. No shell or archive extraction."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import sys
import tarfile
import tempfile
from urllib.request import urlopen

# Version -> (source commit, platform -> (published tarball SHA-256, CLI SHA-256)).
# Keep older reviewed pins for explicit rollback. Never trust a download to pin itself.
RELEASES = {
    '0.1.0': ('be39b49d3cdfed13a72b3ad26fbc7ea0dc2b7b83', {
        'linux': ('07e0db18694243ddf61c51251210b7a84ad4de61685fd9af884e4e6c5df8200c',
                  '0dddaa17f2d6642542366fdb4030d786b496a2ec3cb7b5e5f5f90660a2b6feed'),
        'win32': ('564c61b230a845eea0758c5766ccb17107f32873556ea8a78e9268a03239bde6',
                  '7e0d22e6ac6f92c39ef717fb6dad66a3fbb9396f03fd28d7d74775631f881fd5'),
    }),
}
BINARY = 'no-sheep.exe' if sys.platform == 'win32' else 'no-sheep'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def host_arch():
    machine = platform.machine().lower()
    if sys.platform == 'darwin' and machine == 'arm64':
        return 'arm64'
    if sys.platform in ('linux', 'win32') and machine in ('amd64', 'x86_64'):
        return 'x64'
    raise ValueError(f'Unsupported host: {sys.platform}-{machine}')


def check_existing(path):
    if path.is_symlink():
        raise ValueError(f'Refusing symlink: {path}')
    if path.exists():
        host_arch()
        known = {pins[sys.platform][1] for _, pins in RELEASES.values() if sys.platform in pins}
        if not path.is_file() or digest(path.read_bytes()) not in known:
            raise ValueError(f'Unrecognized or modified executable: {path}')


def uninstall(directory):
    path = directory / BINARY
    check_existing(path)
    path.unlink(missing_ok=True)


def install(directory, version, archive):
    revision, pins = RELEASES[version]
    arch = host_arch()
    if sys.platform not in pins:
        raise ValueError(f'No pinned release for {version} on {sys.platform}-{arch}')
    archive_hash, binary_hash = pins[sys.platform]
    asset = f'no-sheep-{version}-{sys.platform}-{arch}-{revision}.tar.gz'
    url = f'https://github.com/shyamsridhar123/no-sheep/releases/download/v{version}/{asset}'
    with (archive.open('rb') if archive else urlopen(url, timeout=45)) as source:
        data = source.read(16 * 1024 * 1024)
        if source.read(1) or digest(data) != archive_hash:
            raise ValueError('Release archive digest mismatch')
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as tar:
        manifest = json.load(tar.extractfile('manifest.json'))
        expected = dict(kind='local-bundle', revision=revision, platform=sys.platform,
                        version=version, arch=arch)
        if any(manifest.get(k) != v for k, v in expected.items()):
            raise ValueError('Release identity mismatch')
        binary = tar.extractfile(BINARY).read()
        if digest(binary) != binary_hash or manifest['sha256'].get(BINARY) != binary_hash:
            raise ValueError('CLI digest mismatch')

    directory.mkdir(parents=True, exist_ok=True)
    target = directory / BINARY
    temp = tempfile.NamedTemporaryFile(dir=directory, delete=False)
    staged = Path(temp.name)
    try:
        with temp:
            temp.write(binary)
        staged.chmod(0o755)
        check_existing(target)
        os.replace(staged, target)
    finally:
        staged.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bin-dir', type=Path, default=Path.home() / '.local' / 'bin')
    parser.add_argument('--version', choices=RELEASES)
    parser.add_argument('--archive', type=Path, help='local copy instead of downloading')
    parser.add_argument('--uninstall', action='store_true')
    args = parser.parse_args()
    if args.uninstall and (args.version or args.archive):
        parser.error('--uninstall does not take --archive or --version')
    try:
        if args.uninstall:
            uninstall(args.bin_dir)
            print(f'{args.bin_dir / BINARY} is absent.')
        else:
            version = args.version or '0.1.0'
            install(args.bin_dir, version, args.archive)
            print(f'Installed experimental No-Sheep {version} in {args.bin_dir.resolve()}.')
            print('Include that directory on PATH, then check no-sheep --version.')
    except (OSError, ValueError, tarfile.TarError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
