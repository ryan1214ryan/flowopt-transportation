"""Tests for the deployable Flask API (no external web service required)."""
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
