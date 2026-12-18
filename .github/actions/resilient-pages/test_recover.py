import unittest
from unittest.mock import Mock, patch
from recover import API, candidate_runs, docs_only, preflight, recover

A, B, C = "a" * 40, "b" * 40, "c" * 40


def run(id, sha, status="completed", conclusion="failure"):
    return dict(id=id, head_sha=sha, status=status, conclusion=conclusion)


class RecoveryTests(unittest.TestCase):
    def test_only_old_failed_runs(self):
        runs = [run(1, A, conclusion="success"), run(2, A), run(3, B, "in_progress", None),
                run(4, B), run(5, C), run(6, C)]
        self.assertEqual([r["id"] for r in candidate_runs(runs, 9, "d" * 40)], [5])

    def test_verified_publish_boundary(self):
        older = dict(run(1, A), updated_at="2026-01-01T00:00:00Z")
        newer = dict(run(2, B), updated_at="2026-01-03T00:00:00Z")
        self.assertEqual(list(candidate_runs([older, newer], 9, C, "2026-01-02T00:00:00Z")), [newer])

    def test_docs_only_and_renames(self):
        self.assertTrue(docs_only([{"filename": "docs/README.md"}]))
        self.assertFalse(docs_only([{"filename": "docs/a", "previous_filename": "src/a"}]))
        self.assertFalse(docs_only([{"filename": "sample/README.md"}]))
        self.assertFalse(docs_only([]))
        self.assertFalse(docs_only([{"filename": "docs/a"}] * 300))

    def test_success_never_cancelled(self):
        api = Mock(spec=API)
        api.status.return_value = "succeed"
        self.assertEqual(API.clear(api, A, 1), "succeed")
        api.request.assert_not_called()

    def test_active_other_run_never_cancelled(self):
        api = Mock(spec=API)
        api.status.return_value = ""
        api.other_active.return_value = True
        self.assertEqual(API.clear(api, A, 1), "")
        api.request.assert_not_called()

    def test_completed_during_check_never_cancelled(self):
        api = Mock(spec=API)
        api.status.side_effect = ["", "succeed"]
        api.other_active.return_value = False
        self.assertEqual(API.clear(api, A, 1), "succeed")
        api.request.assert_not_called()

    def test_blank_status_cancellation(self):
        api = Mock(spec=API)
        api.status.side_effect = ["", "", "deployment_cancelled"]
        api.other_active.return_value = False
        self.assertEqual(API.clear(api, A, 1), "deployment_cancelled")
        api.request.assert_called_once_with(f"pages/deployments/{A}/cancel", method="POST")

    def test_permanent_content_failure_no_cancel(self):
        api = Mock(spec=API)
        api.status.return_value = "deployment_content_failed"
        self.assertEqual(recover(api, A, 1), "deployment_content_failed")
        api.clear.assert_not_called()

    @patch("recover.time.sleep")
    def test_failed_action_checks_accepted_request(self, sleep):
        api = Mock(spec=API)
        api.status.return_value = ""
        api.clear.return_value = "deployment_cancelled"
        self.assertEqual(recover(api, A, 1), "deployment_cancelled")
        api.clear.assert_called_once_with(A, 1)

    def test_superseded_build_skips(self):
        api = Mock(spec=API)
        api.request.side_effect = [{"object":{"sha": B}}, {"status":"ahead","files":[{"filename":"src/a"}]}]
        self.assertFalse(preflight(api, A, 1, "main", "deploy"))
        api.clear.assert_not_called()

    def test_preflight_only_clears_failed_deploy_job(self):
        api = Mock(spec=API)
        api.request.side_effect = [
            {"object":{"sha": A}}, {"workflow_id": 2}, {"workflow_runs":[run(3, B), run(4, C)]},
            {"jobs":[{"name":"build","status":"completed","conclusion":"failure"}]},
            {"jobs":[{"name":"deploy","status":"completed","conclusion":"failure"}]},
        ]
        api.status.return_value = ""
        self.assertTrue(preflight(api, A, 1, "main", "deploy"))
        api.clear.assert_called_once_with(C, 1)


if __name__ == "__main__":
    unittest.main()
