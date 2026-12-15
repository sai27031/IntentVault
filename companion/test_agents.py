"""Run with .agents-env/bin/python -m unittest test_agents. No model or repository needed."""
import unittest
from unittest.mock import patch
import agents

class AgentTests(unittest.TestCase):
    def run_review(self, source, *, path='example.py', issues=(), edit=''):
        payload=dict(source=source, path=path, issues=list(issues), related=[],
                     goal='Check edge cases', checks='Static checks')
        state=agents.validate(payload)
        with patch.object(agents,'ask',side_effect=lambda text,q,fix=False: edit if fix else 'Example analysis.'):
            stages={}
            for update in agents.WORKFLOW.stream(state,stream_mode='updates'):
                stages.update(update)
        return stages

    def test_clean_skips_fix(self):
        result=self.run_review('def total(xs):\n    return sum(xs)')
        self.assertEqual(list(result),['planner','analysis','reviewer','testing'])
        self.assertFalse(result['testing']['patch'])

    def test_missing_colon_preserves_line_endings(self):
        before='def total(xs)\r\n    return sum(xs)\r\n'
        result=self.run_review(before)
        self.assertEqual(result['testing']['patch'],before.replace('xs)','xs):',1))

    def test_bad_proposal_withheld(self):
        result=self.run_review('def total(:\n    pass',edit='def broken(')
        self.assertIn('Withheld',result['testing']['detail'])
        self.assertFalse(result['testing']['patch'])

    def test_review_cannot_execute_project(self):
        result=self.run_review('raise AssertionError("do not execute")')
        self.assertNotIn('fixer',result)

    def test_rule_triggers_model_draft(self):
        issue=dict(line=1,priority='High',title='Direct comparison with NaN',advice='Use Number.isNaN')
        proposed='const invalid = Number.isNaN(x)'
        result=self.run_review('const invalid = x === NaN',path='example.js',issues=[issue],edit=proposed)
        self.assertEqual(result['testing']['patch'],proposed)

    def test_reject_invalid_line(self):
        with self.assertRaises(ValueError):
            self.run_review('pass',issues=[dict(line=4)])

if __name__=='__main__':
    unittest.main()
