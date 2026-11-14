import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

spec = importlib.util.spec_from_file_location('deploy', Path(__file__).with_name('deploy_mac13.py'))
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.config = {
            'name': 'media-extractor-private',
            'services': {
                'app': {'image': 'old', 'read_only': True, 'network_mode': 'service:gateway',
                        'env_file': ['/private/speech.env'], 'volumes': ['budget:/speech-state']},
                'oauth': {'image': 'pinned-auth'},
                'browser': {'image': 'pinned-browser'},
            },
            'networks': {'isolated': {'internal': True}},
        }

    def test_only_app_image_changes(self):
        before = copy.deepcopy(self.config)
        candidate = deploy.candidate_config(self.config, 'new')
        self.assertEqual(self.config, before)
        candidate['services']['app']['image'] = 'old'
        self.assertEqual(candidate, before)

    def test_refuses_unexpected_installation_or_exposure(self):
        for change in [{'name': 'other'}, {'ports': ['4310:4310']},
                       {'read_only': False}, {'network_mode': 'host'}, {'build': '.'}]:
            value = copy.deepcopy(self.config)
            if 'name' in change:
                value.update(change)
            else:
                value['services']['app'].update(change)
            with self.assertRaises(RuntimeError):
                deploy.candidate_config(value, 'new')

    def test_failed_health_restores_exact_config_and_previous_app(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'config').mkdir()
            config = root / 'config/compose.json'
            original = json.dumps(self.config).encode()
            config.write_bytes(original)
            calls = []

            def run(args, **kwargs):
                calls.append((args, json.loads(config.read_text())['services']['app']['image']))

            with patch.object(deploy, 'run', side_effect=run), patch.object(
                deploy, 'verify', side_effect=RuntimeError('unhealthy')
            ):
                with self.assertRaisesRegex(RuntimeError, 'unhealthy'):
                    deploy.activate(root, ['compose'], deploy.candidate_config(self.config, 'new'),
                                    'revision', ['docker'], None)
            self.assertEqual(config.read_bytes(), original)
            self.assertEqual([image for _, image in calls], ['new', 'old'])
            self.assertTrue(all(args[-1] == 'app' and '--no-deps' in args for args, _ in calls))

    def test_failed_start_also_restores_previous_app(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'config').mkdir()
            deploy.write_json(root / 'config/compose.json', self.config)
            with patch.object(deploy, 'run', side_effect=[RuntimeError('start failed'), '']) as run:
                with self.assertRaisesRegex(RuntimeError, 'start failed'):
                    deploy.activate(root, ['compose'], deploy.candidate_config(self.config, 'new'),
                                    'revision', ['docker'], None)
            self.assertEqual(deploy.load(root / 'config/compose.json'), self.config)
            self.assertEqual(run.call_count, 2)

    def test_public_verification_keeps_tls_validation_and_rejects_open_access(self):
        trust = deploy.ssl.create_default_context()
        response = MagicMock()
        response.code = 401
        response.read.return_value = b''
        opener = MagicMock()
        opener.open.return_value = response
        with patch.object(deploy.ssl, 'create_default_context', return_value=trust) as context, patch.object(
            deploy.urllib.request, 'build_opener', return_value=opener
        ) as build:
            deploy.http('https://extractor.alfredji.com/mcp', [401])
            context.assert_called_once_with(cafile='/etc/ssl/cert.pem')
            self.assertTrue(trust.check_hostname)
            self.assertEqual(trust.verify_mode, deploy.ssl.CERT_REQUIRED)
            request = opener.open.call_args.args[0]
            self.assertEqual(request.get_header('User-agent'), 'media-extractor-deploy/1.0')
            self.assertTrue(any(isinstance(handler, deploy.NoRedirect) for handler in build.call_args.args))
            response.code = 200
            with self.assertRaisesRegex(RuntimeError, 'HTTP verification failed'):
                deploy.http('https://extractor.alfredji.com/mcp', [401])


if __name__ == '__main__':
    unittest.main()
