"""Tests for the deployable Flask API (no external web service required)."""
import re
import unittest

from app import app
from examples import get_examples


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        app.config['TESTING'] = True
        self.client = app.test_client()

    def test_health(self):
        r = self.client.get('/health')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json, {'status': 'ok'})

    def test_index_loads(self):
        r = self.client.get('/')
        self.assertEqual(r.status_code, 200)
        self.assertIn(b'<html', r.data.lower())

    def test_frontend_is_one_versioned_script(self):
        page = self.client.get('/')
        self.assertTrue(page.cache_control.no_cache)
        scripts = re.findall(r'<script[^>]+src="([^"]+)"', page.get_data(as_text=True))
        self.assertEqual(len(scripts), 1)
        self.assertRegex(scripts[0], r'^/flowopt[.]js[?]v=[a-f0-9]{16}$')
        bundle = self.client.get(scripts[0])
        self.assertEqual(bundle.status_code, 200)
        self.assertEqual(bundle.mimetype, 'text/javascript')
        self.assertTrue(bundle.cache_control.no_cache)
        self.assertIn(b'function renderResult(', bundle.data)
        self.assertIn(b'function planComparison(', bundle.data)
        self.assertIn(b'const diagram =', bundle.data)
        self.assertLess(bundle.data.index(b'const planNames ='), bundle.data.index(b'showChat(readThreads()'))
        cached = self.client.get(scripts[0], headers={'If-None-Match': bundle.headers['ETag']})
        self.assertEqual(cached.status_code, 304)

    def test_examples_available(self):
        r = self.client.get('/api/examples')
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.json, (list, dict))

    def test_invalid_solve_rejected(self):
        r = self.client.post('/api/solve', json={})
        self.assertEqual(r.status_code, 400)
        self.assertFalse(r.json['ok'])

    def test_too_large_request_rejected(self):
        r = self.client.post('/api/model', data=b'x' * (130 * 1024), content_type='application/json')
        self.assertEqual(r.status_code, 413)


if __name__ == '__main__':
    unittest.main()
