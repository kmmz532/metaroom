# Resilient GitHub Pages deployment

Use this composite action from a dedicated deploy job after uploading the Pages artifact. All workflows publishing to the same site must share a non-cancelling concurrency group. The runner must have Python 3.

```yaml
permissions:
  contents: read
  actions: read
  pages: write
  id-token: write
# In the deploy job:
# concurrency:
#   group: pages-deploy
#   cancel-in-progress: false
# steps:
#   - uses: actions/checkout@v4
#   - uses: ./.github/actions/resilient-pages
#     id: deployment
```

The action checks the main branch head, allowing only documentation-only differences when a newer revision exists. It examines the latest 100 runs of the current workflow and cancels only known active/blank Pages statuses for completed failed deploy jobs, with a second status check and a check for other active runs of that SHA. It does not cancel successful deployments or unknown statuses. After a failed official deploy action it checks its own SHA, cleans up if safe, and retries at most twice when no deployment exists or the status is retryable. A missing deployment can also indicate a permanent configuration error, so retries are bounded. A persistent API outage or ambiguous status requires manual investigation.

Inputs: `branch` (main), `deployment-job` (deploy), `token` (github.token). Use the same job name for deployments in the history. The output `page_url` is from the official action when available. If the API verifies success after an action failure, the URL may be empty. The current implementation only scans this workflow's recent run history; other workflows and very old residual deployments may require manual recovery.

Tests: `python3 -m unittest discover -s .github/actions/resilient-pages -p 'test_*.py'`.
