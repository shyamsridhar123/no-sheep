"""Build an unsigned local VSIX from an explicit set of committed files."""
import os
from hashlib import sha256
from pathlib import Path
from subprocess import check_output, run
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]


def trusted_path():
    # npm can start Node by name. Exclude relative entries, the checkout
    # and aliases into it for both direct commands and child processes.
    root = ROOT.resolve()
    directories = []
    for entry in os.get_exec_path():
        directory = Path(entry.strip('"') if os.name == 'nt' else entry)
        if not directory.is_absolute() or directory.is_relative_to(root):
            continue
        try:
            directory = directory.resolve(strict=True)
            if not directory.is_dir() or directory.is_relative_to(root):
                continue
            if (directory / ('node.exe' if os.name == 'nt' else 'node')).resolve().is_relative_to(root):
                continue
            if os.pathsep not in str(directory):
                directories.append(str(directory))
        except (OSError, RuntimeError):
            continue
    return directories


def trusted_tool(name, directories):
    # Windows may search the current folder before PATH, even with shutil.which.
    filename = {'git': 'git.exe', 'npm': 'npm.cmd', 'node': 'node.exe'}[name] if os.name == 'nt' else name
    for directory in directories:
        try:
            path = (Path(directory) / filename).resolve(strict=True)
        except (OSError, RuntimeError):
            continue
        if not path.is_relative_to(ROOT.resolve()) and path.is_file() and os.access(path, os.X_OK):
            return str(path)
    raise SystemExit(f'Add a trusted {name} installation outside the checkout to PATH.')


def main():
    # Running Git in ROOT does not override an inherited repository or object store.
    for key in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
                'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'):
        if key in os.environ:
            raise SystemExit(f'Unset {key} before packaging this checkout.')
    directories = trusted_path()
    git_exe = trusted_tool('git', directories)
    npm = trusted_tool('npm', directories)
    trusted_tool('node', directories)
    env = dict(os.environ, PATH=os.pathsep.join(directories))

    def git(*args):
        return check_output([git_exe, '--no-replace-objects', *args], cwd=ROOT, env=env)

    revision = git('rev-parse', 'HEAD').decode().strip()
    target = ROOT / 'target' / f'no-sheep-editor-{revision}.vsix'
    if target.exists():
        raise SystemExit(f'Archive already exists at {target}')
    with TemporaryDirectory(prefix='no-sheep-editor-') as directory:
        folder = Path(directory)
        if folder.resolve().is_relative_to(ROOT.resolve()):
            raise SystemExit('Use a temporary directory outside the checkout.')
        inputs = {}
        for name in ('extension.cjs', 'review.cjs', 'package.json', 'README.md', 'LICENSE'):
            path = name if name == 'LICENSE' else f'integrations/vscode/{name}'
            inputs[name] = git('cat-file', 'blob', f'{revision}:{path}')
            (folder / name).write_bytes(inputs[name])
        run([npm, 'exec', '--yes', '--ignore-scripts', '--package=@vscode/vsce@4.1.1', '--',
             'vsce', 'package', '--no-dependencies', '--out', 'review.vsix',
             '--baseContentUrl', f'https://github.com/shyamsridhar123/no-sheep/blob/{revision}/integrations/vscode/'],
            cwd=folder, check=True, env=env)
        package = folder / 'review.vsix'
        with ZipFile(package) as archive:
            expected = ['[Content_Types].xml', 'extension.vsixmanifest', 'extension/readme.md',
                        'extension/LICENSE.txt', 'extension/package.json', 'extension/extension.cjs',
                        'extension/review.cjs']
            if sorted(archive.namelist()) != sorted(expected) or archive.testzip():
                raise ValueError('Unexpected or corrupt VSIX payload')
            for name in ('extension.cjs', 'review.cjs', 'package.json', 'LICENSE'):
                entry = 'LICENSE.txt' if name == 'LICENSE' else name
                if archive.read('extension/' + entry) != inputs[name]:
                    raise ValueError(f'Packaged {name} differs from the selected commit')
        data = package.read_bytes()
    target.parent.mkdir(exist_ok=True)
    with target.open('xb') as output:
        output.write(data)
    print(f'Local editor preview at {target}\nSHA-256 {sha256(data).hexdigest()}')


if __name__ == '__main__':
    main()
