import unittest

from app import app
from examples import get_examples
from solver import solve_problem


class ClassroomTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def matrix(self, op, A, **kw):
        result = self.client.post('/api/algebra', json=dict(op=op, A=A, **kw))
        self.assertEqual(result.status_code, 200, result.json)
        return result.json['result']

    def goals(self, rows, integer=False):
        model = dict(integer=integer, n=len(rows[0][0]), rows=[
            dict(a=a, rel=rel, b=b, p=p, weight=w) for a, rel, b, p, w in rows
        ])
        response = self.client.post('/api/goals', json=model)
        self.assertEqual(response.status_code, 200, response.json)
        return response.json['result']

    def test_w10_pottery(self):
        r = self.goals([
            ([1,2], '>=', 40, 1, 1), ([40,50], '>=', 1600, 2, 1),
            ([4,3], '<=', 120, 3, 1), ([1,2], '<=', 50, 4, 1),
            ([1,0], '>=', 30, 5, 4), ([0,1], '>=', 20, 5, 5),
            ([1,0], '<=', 30, 0, 1), ([0,1], '<=', 20, 0, 1)])
        self.assertEqual(r['x'], [15,20])
        self.assertEqual([s['value'] for s in r['stages']], [0,0,0,5,60])

    def test_bay_city_integer(self):
        rows = [([80,24,15,40], '<=', 600, 0, 1), ([80,24,15,40], '>=', 600, 1, 1),
                ([1500,3000,500,1000], '>=', 20000, 2, 1), ([4,8,3,5], '<=', 50, 3, 1)]
        for i,(b,w) in enumerate(zip([7,10,8,12],[1500,3000,500,1000])):
            rows.append(([int(i==j) for j in range(4)], '=', b, 4, w))
        r = self.goals(rows, True)
        self.assertEqual(r['x'], [6,5,0,0])
        self.assertEqual([s['value'] for s in r['stages']], [0,0,14,32500])

    def test_weight_and_priority_are_distinct(self):
        self.assertEqual(self.goals([([1], '=', 1, 1, 1), ([1], '=', 2, 2, 50)])['x'], [1])
        self.assertEqual(self.goals([([1], '=', 1, 1, 1), ([1], '=', 2, 1, 50)])['x'], [2])

    def test_invalid_and_infeasible_goals(self):
        for b in [None, 0.5]:
            model = dict(integer=True, n=1, rows=[dict(a=[1],rel='=',b=b,p=0),
                         dict(a=[1],rel='>=',b=1,p=1,weight=1)])
            self.assertEqual(self.client.post('/api/goals',json=model).status_code,400)

    def test_budget_as_first_goal(self):
        p = get_examples()['balanced']['problem']
        p['budget'] = 200
        r = solve_problem(p)
        self.assertEqual(r['objective'],200)
        self.assertLess(r['total_delivered'],100)
        p['supply_policy'] = 'all'
        self.assertEqual(solve_problem(p)['budget_over'],200)

    def test_w24_inverse_and_determinant(self):
        a = [[1,2,3],[2,5,6],[3,4,8]]
        self.assertEqual(self.matrix('det',a)['answer'],[['-1']])
        inv = self.matrix('inv',a)
        self.assertTrue(inv['steps'])
        self.assertEqual(self.matrix('mul',a,B=inv['answer'])['answer'],
                         [['1','0','0'],['0','1','0'],['0','0','1']])
        self.assertEqual(self.matrix('inv',[[1,2],[2,4]])['answer'],[])
        self.assertEqual(self.matrix('inverseB',[[1,2],[3,5]],B=[[4],[7]])['answer'],[['-6'],['5']])

    def test_span_and_dependence(self):
        a = [[1,2],[2,4]]
        self.assertFalse(self.matrix('span',a,B=[[1],[0]])['answer'])
        result = self.matrix('solve',a,B=[[2],[4]])
        self.assertEqual(result['answer'],[['2'],['0']])
        self.assertIn('無限多解', result['notes'][0])
        self.assertIn('a2 = (2)a1',result['notes'])
        self.assertEqual(self.matrix('rref',a)['answer'],[['1','2'],['0','0']])

    def test_power_and_diagonalization(self):
        a = [[2,1],[1,2]]
        for k in [-3,0,3]:
            r = self.matrix('diag',a,P=[[1,1],[1,-1]],D=[[3,0],[0,1]],k=k)
            self.assertEqual(r['answer'],self.matrix('power',a,k=k)['answer'])
        self.assertEqual(r['answer'],[['14','13'],['13','14']])

    def test_exact_arithmetic(self):
        self.assertEqual(self.matrix('add',[['1/3']],B=[['0.5']])['answer'],[['5/6']])
        self.assertEqual(self.matrix('sub',[[1]],B=[[2]])['answer'],[['-1']])
        self.assertEqual(self.matrix('transpose',[[1,2]])['answer'],[['1'],['2']])

    def test_reject_bad_dimensions_and_invalid_fractions(self):
        for a in [[[1,2]], [['1/0']], [['1e999']], [[None]], [[1],[2,3]]]:
            response = self.client.post('/api/algebra',json=dict(op='inv',A=a))
            self.assertEqual(response.status_code,400)


if __name__ == '__main__':
    unittest.main()
