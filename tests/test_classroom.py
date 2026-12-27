"""Applied goal programming and matrix checks on the same transportation instance."""
import unittest

from app import app
from examples import get_examples
from sensitivity import analyze_problem, preview_problem
from solver import ModelError, generate_model, solve_problem


class AppliedTransportationTests(unittest.TestCase):
    def example(self, key='walsh', **params):
        return {**get_examples()[key]['problem'], 'strategy':'goal', 'compare':True, **params}

    def test_walsh_tradeoff(self):
        p = self.example()
        result = app.test_client().post('/api/solve',json=p).json['result']
        plans = result['plans']
        self.assertEqual(set(plans), {'cost', 'priority', 'goal'})
        self.assertEqual(plans['cost']['objective'], 10043)
        self.assertEqual(plans['goal']['objective'], 10091)
        self.assertEqual(result['total_delivered'], 260)
        self.assertEqual(result['weighted_deviation'], 0)
        self.assertEqual(min(d['rate'] for d in result['demands']), 85)
        self.assertEqual(result['matrices'],plans['goal']['matrices'])

    def test_no_preference_and_nonbinding_goal(self):
        for target in [0, 60, 75]:
            r = solve_problem(self.example(target_rate=target))
            self.assertEqual(r['objective'], 10043)
            self.assertEqual(r['weighted_deviation'], 0)

    def test_goal_uses_weights_before_cost(self):
        plans = solve_problem(self.example('priority'))['plans']
        self.assertEqual([plans[k]['objective'] for k in ['cost','priority','goal']],[185,395,352.25])
        self.assertEqual(plans['goal']['weighted_deviation'],18.5)
        self.assertEqual([d['delivered'] for d in plans['goal']['demands']], [34,38.25,2.75])
        self.assertEqual([d['weight'] for d in plans['goal']['demands']], [3,2,1])

    def test_binding_budget_and_mandatory_shipment(self):
        p = self.example('balanced',budget=200)
        for plan in solve_problem(p)['plans'].values():
            self.assertLessEqual(plan['objective'],200)
        p['supply_policy']='all'
        for plan in solve_problem(p)['plans'].values():
            self.assertEqual(plan['budget_over'],200)
            self.assertEqual(plan['total_shortage'],0)

    def test_disabled_routes_zero_demand(self):
        p = self.example('balanced')
        p['costs']['direct'] = [[None]*3 for _ in range(3)]
        p['demands'][0]['demand'] = 0
        r = solve_problem(p)
        self.assertEqual(r['total_delivered'],0)
        self.assertEqual(r['demands'][0]['deviation'],0)
        self.assertEqual(r['demands'][0]['rate'],100)

    def test_validate_target(self):
        for invalid in [-1,101,None,True,'80',float('inf')]:
            with self.subTest(invalid=invalid),self.assertRaises(ModelError):
                solve_problem(self.example(target_rate=invalid))

    def test_flow_conservation_and_convex_combinations(self):
        p = self.example()
        p['hubs'][0]['capacity'] = 160
        p['costs']['source_hub'][0][1] = None
        plans = solve_problem(p)['plans']
        for t in (0,0.2,0.5,0.8,1):
            def combine(key):
                a,b = (plans[k]['matrices'][key] for k in ('cost','goal'))
                return [[(1-t)*i+t*j for i,j in zip(x,y)] for x,y in zip(a,b)]
            x,y = combine('source_hub'),combine('hub_demand')
            self.assertEqual(x[0][1],0)
            for row,s in zip(x,p['supplies']):
                self.assertAlmostEqual(sum(row),s['supply'])
            for incoming,outgoing in zip(zip(*x),y):
                self.assertAlmostEqual(sum(incoming),sum(outgoing))
            self.assertLessEqual(sum(y[0]),160+1e-6)
            for col,d in zip(zip(*y),p['demands']):
                self.assertLessEqual(sum(col),d['demand']+1e-6)
            cost = sum(q*(c or 0) for key,m in [('source_hub',x),('hub_demand',y)]
                       for row,prices in zip(m,p['costs'][key]) for q,c in zip(row,prices))
            self.assertAlmostEqual(cost,(1-t)*plans['cost']['objective']+t*plans['goal']['objective'])

    def test_model_shows_goal_before_cost(self):
        m=generate_model(self.example())
        self.assertIn('加權未達量',m['steps'][0])
        self.assertIn('g1',[r for r in m['constraints'] if r['group']=='各點配送目標'][0]['formula'])

    def test_sensitivity_uses_goal(self):
        p = self.example('priority')
        analysis = analyze_problem(dict(problem=p,percent=10))
        self.assertEqual(analysis['baseline']['deviation'],18.5)
        change = dict(kind='supply',id='s1',value=45)
        s = preview_problem(dict(problem=p,change=change))['scenario']
        self.assertLess(s['after']['deviation'],18.5)
        self.assertEqual(s['quality'],'coverage_better')

    def test_interface_only_transportation(self):
        client=app.test_client()
        html=client.get('/').get_data(as_text=True)
        self.assertIn('比較配送方案',html)
        self.assertNotIn('矩陣運算',html)
        self.assertNotIn('data-page',html)
        self.assertEqual(client.post('/api/algebra').status_code,404)
        self.assertEqual(client.post('/api/goals').status_code,404)
