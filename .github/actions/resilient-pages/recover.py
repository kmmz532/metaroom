"""GitHub Pages recovery for a serialized deployment job."""
import json
import os
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, quote
from urllib.request import Request, urlopen

ACTIVE = {"", "queued", "pending", "in_progress", "deployment_in_progress", "deployment_pending"}
SUCCESS = {"succeed", "success"}
RETRYABLE = {"deployment_failed", "deployment_lost", "deployment_cancelled", "cancelled", "canceled"}
TRANSIENT = {429, 500, 502, 503, 504}


def docs_only(files):
    def document(path):
        return path.startswith("docs/") or path in {"README.md", "AGENTS.md"}
    return bool(files) and len(files) < 300 and all(
        document(f["filename"]) and document(f.get("previous_filename", f["filename"]))
        for f in files
    )


def candidate_runs(runs, current_id, current_sha, published_after=""):
    # Do not touch successful or currently executing SHAs. A successful
    # workflow may have skipped publication, so do not stop the scan there.
    protected = {r["head_sha"] for r in runs if r["status"] != "completed" or r["conclusion"] == "success"}
    seen = {current_sha}
    for run in runs:
        sha = run["head_sha"]
        if (run["id"] != current_id and sha not in seen and sha not in protected
                and run["status"] == "completed" and run["conclusion"] in {"failure", "cancelled", "timed_out"}
                and run.get("updated_at", "") >= published_after):
            seen.add(sha)
            yield run


class API:
    def __init__(self):
        self.root = os.environ["GITHUB_API_URL"].rstrip("/") + "/repos/" + os.environ["GITHUB_REPOSITORY"]
        self.token = os.environ["GH_TOKEN"]

    def request(self, path, method="GET", missing=False):
        for attempt in range(3):
            try:
                req = Request(self.root + "/" + path, method=method, headers={
                    "Authorization": "Bearer " + self.token,
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28",
                })
                with urlopen(req, timeout=20) as response:
                    body = response.read()
                    return json.loads(body) if body else None
            except HTTPError as exc:
                if missing and exc.code == 404:
                    return None
                if method != "GET" or exc.code not in TRANSIENT or attempt == 2:
                    raise
            except (URLError, TimeoutError):
                if method != "GET" or attempt == 2:
                    raise
            time.sleep(2 ** (attempt + 1))

    def status(self, sha):
        if not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise ValueError("Invalid deployment SHA")
        result = self.request(f"pages/deployments/{sha}", missing=True)
        return None if result is None else result["status"]

    def other_active(self, sha, current_id):
        runs = self.request("actions/runs?" + urlencode({"head_sha": sha, "per_page": 100}))
        # A truncated response must never authorize cancellation.
        return runs["total_count"] > len(runs["workflow_runs"]) or any(
            r["id"] != current_id and r["status"] != "completed" for r in runs["workflow_runs"]
        )

    def clear(self, sha, current_id):
        status = self.status(sha)
        if status not in ACTIVE or self.other_active(sha, current_id):
            return status
        # Re-read after checking runs, to avoid cancelling a just-completed deployment.
        status = self.status(sha)
        if status not in ACTIVE:
            return status
        print(f"Cancel residual Pages deployment {sha} (status={status!r})")
        try:
            self.request(f"pages/deployments/{sha}/cancel", method="POST")
        except (HTTPError, URLError, TimeoutError):
            # A failed response can still mean cancellation was accepted.
            pass
        return self.status(sha)


def preflight(api, sha, run_id, branch, deployment_job):
    head = api.request("git/ref/heads/" + quote(branch, safe=""))["object"]["sha"]
    if sha != head:
        diff = api.request(f"compare/{sha}...{head}")
        if diff["status"] not in {"ahead", "identical"} or not docs_only(diff.get("files", [])):
            return False
    current = api.request(f"actions/runs/{run_id}")
    runs = api.request(f"actions/workflows/{current['workflow_id']}/runs?" +
                       urlencode({"branch": branch, "per_page": 100}))["workflow_runs"]
    # A verified successful publication establishes that prior residual requests
    # were not blocking Pages. Keep failures that ended after that publication.
    published_after = ""
    successful = sorted((r for r in runs if r["status"] == "completed" and
                         r["conclusion"] == "success" and r.get("updated_at")),
                        key=lambda r: r["updated_at"], reverse=True)
    for run in successful[:5]:
        if api.status(run["head_sha"]) in SUCCESS:
            published_after = run["updated_at"]
            break
    for run in candidate_runs(runs, run_id, sha, published_after):
        old_sha = run["head_sha"]
        if api.status(old_sha) not in ACTIVE:
            continue
        jobs = api.request(f"actions/runs/{run['id']}/jobs?per_page=100")["jobs"]
        if any(j["name"] == deployment_job and j["status"] == "completed" and
               j["conclusion"] in {"failure", "cancelled", "timed_out"} for j in jobs):
            api.clear(old_sha, run_id)
    return True


def recover(api, sha, run_id):
    status = api.status(sha)
    if status in ACTIVE:
        # Let an accepted creation request settle before considering cancellation.
        time.sleep(10)
        status = api.clear(sha, run_id)
    return status


def output(name, value):
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
        f.write(f"{name}={value}\n")


def main():
    api = API()
    sha = os.environ["GITHUB_SHA"]
    run_id = int(os.environ["GITHUB_RUN_ID"])
    if sys.argv[1] == "preflight":
        proceed = preflight(api, sha, run_id, os.environ["PAGES_BRANCH"], os.environ["PAGES_JOB"])
        output("proceed", str(proceed).lower())
        if not proceed:
            print("Skipping superseded Pages build")
    elif sys.argv[1] == "recover":
        status = recover(api, sha, run_id)
        print(f"Pages deployment status after unsuccessful action: {status!r}")
        output("retry", str(status is None or status in RETRYABLE).lower())
        output("published", str(status in SUCCESS).lower())
    else:
        raise ValueError("Unknown recovery mode")


if __name__ == "__main__":
    main()
