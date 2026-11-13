#!/usr/bin/env python3
"""Deploy merged main to the existing mac13 installation, with rollback."""

import argparse
import base64
import copy
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import ssl
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request


DEFAULT_ROOT = Path('/Users/admin/dev/personal-server/media-extractor')
REPOSITORY = Path(__file__).resolve().parents[2]


def run(args, *, cwd=None, env=None, log=None):
    result = subprocess.run(
        [str(arg) for arg in args], cwd=cwd, env=env,
        stdout=log or subprocess.PIPE, stderr=log or subprocess.PIPE,
        text=True, check=False,
    )
    if result.returncode:
        # Commands may read env files. Keep their output in private logs.
        raise RuntimeError(f'{Path(str(args[0])).name} failed ({result.returncode}); see deployment log.')
    return (result.stdout or '').strip()


def load(path):
    return json.loads(path.read_text())


def atomic(path, content):
    temporary = path.with_name(path.name + '.new')
    temporary.write_bytes(content)
    temporary.chmod(0o600)
    temporary.replace(path)


def write_json(path, value):
    atomic(path, (json.dumps(value, indent=2) + '\n').encode())


def checked_revision(repository):
    run(['git', 'fetch', 'origin', 'main'], cwd=repository)
    revision = run(['git', 'rev-parse', 'origin/main'], cwd=repository)
    if not re.fullmatch(r'[0-9a-f]{40}', revision):
        raise RuntimeError('Cannot resolve origin/main to a commit.')
    return revision


def candidate_config(config, image):
    candidate = copy.deepcopy(config)
    if candidate.get('name') != 'media-extractor-private':
        raise RuntimeError('Unexpected Compose project; refusing to deploy.')
    app = candidate['services']['app']
    if app.get('network_mode') != 'service:gateway' or not app.get('read_only'):
        raise RuntimeError('Unexpected application isolation settings.')
    if 'build' in app or app.get('ports'):
        raise RuntimeError('Unexpected app build or public ports.')
    app['image'] = image
    return candidate


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def http(url, expected, headers=None, data=None):
    request = urllib.request.Request(
        url, headers={'User-Agent': 'media-extractor-deploy/1.0', **(headers or {})}, data=data)
    # Standalone python.org installs on macOS may lack an initialized CA bundle.
    # Use macOS's maintained bundle, preserving hostname/certificate validation.
    trust = ssl.create_default_context(cafile='/etc/ssl/cert.pem')
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=trust), NoRedirect())
    try:
        response = opener.open(request, timeout=20)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        body = response.read(2 * 1024 * 1024 + 1)
        if response.code not in expected or len(body) > 2 * 1024 * 1024:
            raise RuntimeError(f'HTTP verification failed: {url} ({response.code}).')
        return body


def verify(root, docker, compose, revision):
    ids = run(compose + ['ps', '-q', 'app']).splitlines()
    if len(ids) != 1:
        raise RuntimeError('Expected exactly one application container.')
    info = json.loads(run(docker + ['inspect', ids[0]]))[0]
    if (info['State'].get('Health', {}).get('Status') != 'healthy'
            or info['Config']['Labels'].get('org.opencontainers.image.revision') != revision):
        raise RuntimeError('Running application health/revision mismatch.')
    password = (root / 'secrets/password').read_text().strip()
    auth = 'Basic ' + base64.b64encode(('admin:' + password).encode()).decode()
    local = 'http://127.0.0.1:4310'
    for path in ['/', '/api/health', '/mcp', '/api/assets/not-real']:
        http(local + path, [401])
    headers = {'Authorization': auth}
    health = json.loads(http(local + '/api/health', [200], headers))
    if any(not dependency['available'] for dependency in health['dependencies'].values()):
        raise RuntimeError('Required media dependency is unavailable.')
    html = http(local + '/', [200], headers)
    if b'<html' not in html.lower():
        raise RuntimeError('Built web application is missing.')
    http(local + '/api/health', [403], {**headers, 'Origin': 'https://untrusted.example'})
    payload = json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {
        'protocolVersion': '2025-03-26', 'capabilities': {},
        'clientInfo': {'name': 'mac13-deploy', 'version': '1.0'},
    }}).encode()
    mcp = http(local + '/mcp', [200], {**headers, 'Content-Type': 'application/json',
               'Accept': 'application/json, text/event-stream'}, payload)
    if b'protocolVersion' not in mcp:
        raise RuntimeError('MCP initialization failed.')
    origin = 'https://extractor.alfredji.com'
    http(origin + '/mcp', [401])
    # Browser API calls without a bearer/session are sent to the existing login.
    for path in ['/api/health', '/api/assets/not-real']:
        http(origin + path, [401, 302, 303, 307])
    http(origin + '/', [302, 303, 307])
    metadata = json.loads(http(origin + '/.well-known/oauth-protected-resource', [200]))
    if metadata.get('resource') != origin + '/mcp':
        raise RuntimeError('Public OAuth resource mismatch.')
    return {'localHealth': True, 'webBuild': True, 'mcpInitialize': True,
            'unauthenticatedAccessDenied': True, 'publicOAuthDiscovery': True}


def activate(root, compose, candidate, revision, docker, log):
    config = root / 'config/compose.json'
    previous = config.read_bytes()
    write_json(config, candidate)
    try:
        run(compose + ['up', '-d', '--no-deps', '--wait', '--wait-timeout', '120', 'app'], log=log)
        return verify(root, docker, compose, revision)
    except BaseException:
        atomic(config, previous)
        run(compose + ['up', '-d', '--no-deps', '--wait', '--wait-timeout', '120', 'app'], log=log)
        print('Previous application image/configuration restored.', flush=True)
        raise


def deploy(args, root, log):
    repository = args.repository.resolve()
    toolchain = load(root / 'config/deploy-toolchain.json')
    docker = [toolchain['docker'], '--context', 'orbstack']
    compose = docker + ['compose', '--file', str(root / 'config/compose.json')]
    config = load(root / 'config/compose.json')
    candidate_config(config, config['services']['app']['image'])
    run(compose + ['config', '--quiet'], log=log)
    revision = checked_revision(repository) if not args.rollback else None
    image = config['services']['app']['image']
    old_revision = run(docker + ['image', 'inspect', image, '--format',
                       '{{index .Config.Labels "org.opencontainers.image.revision"}}'])
    if args.rollback:
        receipt = load(root / 'deployments' / args.rollback / 'receipt.json')
        # Restore the exact prior app image, preserving current auth/proxy config.
        revision = receipt['previousRevision']
        image = receipt['previousImage']
        candidate = candidate_config(config, image)
    else:
        if old_revision == revision:
            verify(root, docker, compose, revision)
            print(f'Already deployed and verified: {revision}', flush=True)
            return
        infrastructure = run(['git', 'diff', '--name-only', old_revision, revision, '--',
                              'deploy/egress.py', 'scripts/production/gateway.ts'], cwd=repository)
        if infrastructure:
            raise RuntimeError('Gateway/egress source changed; review the installed proxy services before an app-only deploy.')
        print(f'Preparing main {revision[:12]} (previous {old_revision[:12]}).', flush=True)
        env = os.environ.copy()
        env['PATH'] = toolchain['path']
        env['CI'] = '1'
        env.pop('NODE_ENV', None)
        for name, expected in toolchain['versions'].items():
            actual = run([name, 'version' if name == 'gitleaks' else '--version'], env=env)
            if actual != expected:
                raise RuntimeError(f'{name} changed; review/update deploy-toolchain.json first.')
        for key in list(env):
            if key.startswith(('GROQ_', 'SPEECH_', 'EXTRACTOR_', 'PLAYWRIGHT_')):
                del env[key]
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            env['PLAYWRIGHT_PORT'] = str(listener.getsockname()[1])
        with tempfile.TemporaryDirectory(prefix='extractor-deploy-') as temporary:
            source = Path(temporary) / 'source'
            source.mkdir()
            archive = Path(temporary) / 'source.tar'
            with archive.open('wb') as output:
                subprocess.run(['git', 'archive', revision], cwd=repository, stdout=output, check=True)
            with tarfile.open(archive) as bundle:
                bundle.extractall(source, filter='data')
            print('Installing locked dependencies and running npm run check; production stays up.', flush=True)
            run(['npm', 'ci'], cwd=source, env=env, log=log)
            run(['npm', 'run', 'check'], cwd=source, env=env, log=log)
            tool_image = toolchain['image']
            if not re.fullmatch(r'sha256:[0-9a-f]{64}', tool_image):
                raise RuntimeError('Toolchain image must be an immutable local content ID.')
            run(docker + ['image', 'inspect', tool_image], log=log)
            tag = 'media-extractor-toolchain:' + tool_image[7:]
            run(docker + ['tag', tool_image, tag], log=log)
            build_tag = 'media-extractor:main-' + revision
            print('Building with the locked runtime image.', flush=True)
            run(docker + ['build', '--pull=false', '--build-arg', 'TOOLCHAIN_IMAGE=' + tag,
                         '--build-arg', 'REVISION=' + revision, '-t', build_tag,
                         '-f', Path(__file__).with_name('Dockerfile.mac13'), source], log=log)
            image = run(docker + ['image', 'inspect', build_tag, '--format', '{{.Id}}'])
            # Keep a clean source archive; npm/build output stays outside releases.
            release = root / 'releases' / revision
            if not release.exists():
                release.mkdir()
                with tarfile.open(archive) as bundle:
                    bundle.extractall(release, filter='data')
        if checked_revision(repository) != revision:
            raise RuntimeError('main changed during preparation. Production unchanged; run again.')
        candidate = candidate_config(config, image)
    if load(root / 'config/compose.json') != config:
        raise RuntimeError('Installed configuration changed during preparation. Production unchanged; run again.')
    deployment_id = time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '-' + revision[:12]
    record = root / 'deployments' / deployment_id
    record.mkdir(parents=True)
    record.chmod(0o700)
    atomic(record / 'previous-compose.json', (root / 'config/compose.json').read_bytes())
    candidate_path = record / 'candidate-compose.json'
    write_json(candidate_path, candidate)
    run(docker + ['compose', '--file', candidate_path, 'config', '--quiet'], log=log)
    receipt = {'revision': revision, 'image': image, 'previousRevision': old_revision,
               'previousImage': config['services']['app']['image'],
               'toolchain': toolchain, 'startedAt': deployment_id, 'status': 'activating',
               'mode': 'rollback' if args.rollback else 'deploy',
               'checks': 'retained release' if args.rollback else 'npm ci; npm run check passed',
               'log': log.name,
               'deployerSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
               'dockerfileSha256': hashlib.sha256(Path(__file__).with_name('Dockerfile.mac13').read_bytes()).hexdigest()}
    write_json(record / 'receipt.json', receipt)
    print('Activating application only, then verifying local and public access.', flush=True)
    try:
        receipt['verification'] = activate(root, compose, candidate, revision, docker, log)
    except BaseException:
        receipt['status'] = 'failed; inspect log and running app for rollback outcome'
        write_json(record / 'receipt.json', receipt)
        raise
    receipt['status'] = 'verified'
    receipt['finishedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    write_json(record / 'receipt.json', receipt)
    write_json(root / 'latest-deploy.json', receipt)
    current = root / 'current.new'
    if current.is_symlink():
        current.unlink()
    current.symlink_to(root / 'releases' / revision)
    current.replace(root / 'current')
    # Keep the installation's existing public/installation receipts current too.
    for name in ['deployment.json', 'public-deployment.json']:
        path = root / name
        value = load(path)
        value['latestScriptDeployment'] = str(record / 'receipt.json')
        if name == 'deployment.json':
            value['source']['sha'] = revision
            value['images']['app'] = image
            value['lastVerifiedAt'] = receipt['finishedAt']
        else:
            value['deployedSha'] = revision
            value['deployedImage'] = image
        write_json(path, value)
    print(f'Deployed {revision} to https://extractor.alfredji.com', flush=True)
    print(f'Receipt: {record / "receipt.json"}', flush=True)
    print(f'Rollback: python3 {Path(__file__).resolve()} --rollback {deployment_id}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=DEFAULT_ROOT)
    parser.add_argument('--repository', type=Path, default=REPOSITORY)
    parser.add_argument('--rollback', help='Deployment ID whose previous app image should be restored')
    args = parser.parse_args()
    if args.rollback and not re.fullmatch(r'\d{8}T\d{6}Z-[0-9a-f]{12}', args.rollback):
        parser.error('Invalid deployment ID')
    root = args.root.resolve()
    if not (root / 'config/deploy-toolchain.json').is_file():
        parser.error('Existing mac13 installation and config/deploy-toolchain.json required; see deploy/README.md.')
    os.umask(0o077)
    with (root / '.deploy.lock').open('w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error('Another deployment is already running.')
        logfile = root / 'logs' / ('deploy-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + '.log')
        with logfile.open('a') as log:
            try:
                deploy(args, root, log)
            except (Exception, KeyboardInterrupt) as error:
                print(f'Deployment failed: {error}\nPrivate log: {logfile}', file=sys.stderr)
                return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
