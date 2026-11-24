"""v3 scenario re-optimization regression tests."""
import copy
import math
import unittest
from examples import get_examples
from sensitivity import analyze_problem, apply_change, preview_problem
from solver import ModelError, solve_problem


class TestSensitivity(unittest.TestCase):
    def example(self, key):
        return copy.deepcopy(get_examples()[key]['problem'])

    def test_walsh_analysis_baseline(self):
        p = self.example('walsh')
        a = analyze_problem({'problem': p, 'percent': 10})
        self.assertEqual(a['baseline']['cost'], 10043)
        self.assertEqual(a['baseline']['shortage'], 30)
        self.assertTrue(a['rows'])
        self.assertTrue(all('plus' in r and 'minus' in r for r in a['rows']))
        self.assertEqual(solve_problem(p)['objective'], 10043)

    def test_priority_supply_addition_improves_shortage(self):
        p = self.example('priority')
        source = p['supplies'][0]
        result = preview_problem({'problem': p, 'change': {'kind': 'supply', 'id': source['id'],
                                                         'value': source['supply'] + 20}})
        self.assertTrue(result['scenario']['ok'])
        self.assertEqual(result['baseline']['shortage'], 35)
        self.assertEqual(result['scenario']['after']['shortage'], 15)
        self.assertEqual(result['scenario']['quality'], 'coverage_better')
        self.assertEqual(solve_problem(p)['total_shortage'], 35)  # original not mutated

    def test_all_supply_infeasible_scenario_is_reported(self):
        p = self.example('walsh')
        p['demands'][0]['demand'] = 70
        # make scenario impossible by lowering all total demand below required 260
        change = {'kind': 'demand', 'id': p['demands'][2]['id'], 'value': 0}
        result = preview_problem({'problem': p, 'change': change})
        self.assertFalse(result['scenario']['ok'])
        self.assertIn('可行解', result['scenario']['error'])

    def test_route_cost_preview_and_apply(self):
        p = self.example('balanced')
        s=p['supplies'][0];d=p['demands'][0]
        ch={'kind':'route_cost','stage':'direct','source_id':s['id'],'target_id':d['id'],'value':0}
        new, label = apply_change(p, ch)
        self.assertEqual(new['costs']['direct'][0][0],0)
        self.assertIn(s['name'],label)
        self.assertNotEqual(p['costs']['direct'][0][0],0)
        preview = preview_problem({'problem':p,'change':ch})
        self.assertTrue(preview['scenario']['ok'])
        self.assertLessEqual(preview['scenario']['after']['cost'],preview['baseline']['cost'])

    def test_restore_disabled_route(self):
        p=self.example('balanced')
        p['costs']['direct'][0][0]=None
        x=preview_problem({'problem':p,'change':{'kind':'route_cost','stage':'direct',
             'source_id':p['supplies'][0]['id'],'target_id':p['demands'][0]['id'],'value':1}})
        self.assertTrue(x['scenario']['ok'])

    def test_hub_capacity_relaxation(self):
        p=self.example('walsh');p['supply_policy']='up_to'
        p['hubs'][0]['capacity']=100;p['hubs'][1]['capacity']=110
        before=solve_problem(p)
        self.assertEqual(before['total_delivered'],210)
        new=preview_problem({'problem':p,'change':{'kind':'capacity','id':p['hubs'][0]['id'],'value':130}})
        self.assertTrue(new['scenario']['ok'])
        self.assertLessEqual(new['scenario']['after']['shortage'],before['total_shortage'])

    def test_bad_values_rejected(self):
        p=self.example('balanced')
        for bad in (float('inf'),float('nan'),-1,'bad',True):
            with self.subTest(bad=bad):
                with self.assertRaises(ModelError):
                    preview_problem({'problem':p,'change':{'kind':'supply','id':p['supplies'][0]['id'],'value':bad}})
        with self.assertRaises(ModelError):
            analyze_problem({'problem':p,'percent':99})

    def test_priority_comparison_respects_hierarchy(self):
        p=self.example('priority')
        result=analyze_problem({'problem':p, 'percent':20})
        for suggestion in result['suggestions']:
            self.assertIn(suggestion['quality'],('coverage_better','cost_better'))
            self.assertTrue(suggestion['ok'])
        self.assertTrue(any(s['kind']=='supply' for s in result['suggestions']))

    def test_no_routes_sensitivity_is_safe(self):
        p=self.example('balanced')
        p['costs']['direct']=[[None]*3 for _ in range(3)]
        result=analyze_problem({'problem':p,'percent':5})
        self.assertEqual(result['baseline']['cost'],0)
        self.assertEqual(result['baseline']['shortage'],100)
        self.assertEqual(len([r for r in result['rows'] if r['kind']=='route_cost']),0)

if __name__=='__main__':
    unittest.main()
