#!/usr/bin/env python3
"""Reset test data while preserving exactly two live published quizzes.
Run in Cloud Shell: python3 scripts/release/reset-test-data-cloudshell.py --apply
No credentials printed, no deployment, no Cloud Storage or Auth deletion.
"""
import argparse
import collections
from concurrent.futures import ThreadPoolExecutor, as_completed
import time
from datetime import datetime, timezone
import json
import subprocess
import urllib.error
import urllib.parse
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("--apply", action="store_true")
parser.add_argument("--workers", type=int, default=12, choices=range(1,17), metavar="1-16")
parser.add_argument("--cancel-stale-job", metavar="JOB_ID", help="Cancel only this abandoned test job before resetting history")
args = parser.parse_args()
PROJECT = "sat-quiz-fd317"
ROOT = f"projects/{PROJECT}/databases/(default)/documents"
BASE = "https://firestore.googleapis.com/v1/" + ROOT
num = subprocess.check_output(["gcloud", "projects", "describe", PROJECT, "--format=value(projectNumber)"], text=True).strip()
if num != "476816329871":
    raise SystemExit("STOP: unexpected project number")
token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()

def call(path="", body=None, query=None):
    url = BASE + path + ("?" + urllib.parse.urlencode(query) if query else "")
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    attempts = 1 if path == ":commit" else 3
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=30) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:500]
            if exc.code not in (429, 500, 502, 503, 504) or attempt + 1 == attempts:
                raise RuntimeError(f"Firestore {exc.code} at {path}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt + 1 == attempts:
                raise RuntimeError(f"Firestore request failed at {path}: {exc}") from exc
        time.sleep(2 ** attempt)

def relative(doc):
    return doc["name"][len(ROOT)+1:]

def field(doc, name):
    val = doc.get("fields", {}).get(name, {})
    return val.get("stringValue", val.get("integerValue", val.get("booleanValue")))

def list_docs(path):
    out, cursor = [], None
    while True:
        params = {"pageSize": 200, "showMissing": "true"}
        if cursor:
            params["pageToken"] = cursor
        data = call("/" + path, query=params)
        out += data.get("documents", [])
        cursor = data.get("nextPageToken")
        if not cursor:
            return out

def child_collections(path):
    out, cursor = [], None
    while True:
        body = {"pageSize": 100}
        if cursor:
            body["pageToken"] = cursor
        result = call("/" + path + ":listCollectionIds", body)
        out += result.get("collectionIds", [])
        cursor = result.get("nextPageToken")
        if not cursor:
            return out

def direct_children(doc):
    path = relative(doc)
    return [child for coll in child_collections(path)
            for child in list_docs(path + "/" + coll)]

def walk_trees(roots, label):
    # Bounded parallel, breadth-first discovery. Missing parent placeholders
    # must still be visited because Firestore can retain subcollections.
    seen = set()
    pending = list(roots)
    total = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        while pending:
            level = []
            for doc in pending:
                if doc["name"] not in seen:
                    seen.add(doc["name"])
                    level.append(doc)
            pending = []
            if not level:
                break
            futures = {pool.submit(direct_children, doc): doc for doc in level}
            for future in as_completed(futures):
                doc = futures[future]
                pending.extend(future.result())
                total += 1
                if total == 1 or total % 25 == 0:
                    print(f"SCAN {label}: {total} documents, {len(pending)} discovered children", flush=True)
                yield doc
    print(f"SCAN {label} DONE: {total} documents", flush=True)

def real(doc):
    return bool(doc.get("updateTime"))

quizzes = list_docs("quizzes")
keep = [q for q in quizzes if field(q, "lifecycle") == "active" and field(q, "publishedRevisionId")]
if len(keep) != 2:
    raise SystemExit(f"STOP: expected exactly two live published quizzes, found {len(keep)}")
keep_ids = {relative(q).split("/")[-1] for q in keep}
EXPECTED = {"cloud-17c1fa52eebb3b0a14aa3b19aba3", "cloud-4f11a92d88ad120b0df2ee33d421"}
if keep_ids != EXPECTED:
    raise SystemExit("STOP: published quiz IDs differ from the two explicitly protected quizzes")
pins = set()
protected_roots = []
def scan_pins(value):
    if isinstance(value, dict):
        for k, v in value.items():
            if k == "problemId" and isinstance(v, dict) and v.get("stringValue"):
                pins.add(v["stringValue"])
            else:
                scan_pins(v)
    elif isinstance(value, list):
        for v in value:
            scan_pins(v)

for q in keep:
    path = relative(q)
    rev = call("/" + path + "/revisions/" + field(q, "publishedRevisionId"))
    if field(rev, "state") != "ready" or field(q, "publishingJobId"):
        raise SystemExit("STOP: publication not settled: " + path)
    print("KEEP:", field(q, "title"), path, flush=True)
    for collection in ("draftItems", "revisions"):
        protected_roots.extend(list_docs(path + "/" + collection))
for doc in walk_trees(protected_roots, "protected quiz sources"):
    scan_pins(doc.get("fields", {}))
print("PROTECTED_PROBLEM_IDS:", json.dumps(sorted(pins)), flush=True)

jobs = list_docs("jobs")
active = [j for j in jobs if field(j, "status") in ("queued", "running")]
def timestamp(value):
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))

if active:
    for j in active:
        lease = j.get("fields", {}).get("leaseExpiresAt", {}).get("timestampValue")
        print("ACTIVE_JOB:", json.dumps({
            "id": relative(j), "kind": field(j, "kind"),
            "status": field(j, "status"), "targetId": field(j, "targetId"),
            "lastUpdate": j.get("updateTime"), "leaseExpiresAt": lease
        }), flush=True)
    if not args.apply or not args.cancel_stale_job or len(active) != 1:
        raise SystemExit("STOP: ordinary Quizer jobs still queued/running")
    j = active[0]
    if relative(j) != "jobs/" + args.cancel_stale_job:
        raise SystemExit("STOP: selected job is not the only active job")
    if field(j, "kind") not in ("grade_attempt", "import", "duplicate_quiz", "publish_quiz", "export_quiz", "export_results"):
        raise SystemExit("STOP: job may manage shared assets or infrastructure; inspect first")
    if field(j, "kind") == "publish_quiz" and field(j, "targetId") in keep_ids:
        raise SystemExit("STOP: job belongs to a protected publication")
    now = datetime.now(timezone.utc)
    updated = timestamp(j.get("updateTime"))
    lease = timestamp(j.get("fields", {}).get("leaseExpiresAt", {}).get("timestampValue"))
    if updated is None or (now - updated).total_seconds() < 900 or (lease and (now - lease).total_seconds() < 600):
        raise SystemExit("STOP: job is recent or its worker lease is not safely expired")
    call(":commit", {"writes": [{
        "update": {"name": j["name"], "fields": {
            "status": {"stringValue": "cancelled"},
            "leaseOwner": {"nullValue": None},
            "leaseExpiresAt": {"nullValue": None},
            "updatedAt": {"timestampValue": now.isoformat()}
        }},
        "updateMask": {"fieldPaths": ["status", "leaseOwner", "leaseExpiresAt", "updatedAt"]},
        "currentDocument": {"updateTime": j["updateTime"]}
    }]})
    print("STALE_JOB_CANCELLED:", relative(j), flush=True)
    jobs = list_docs("jobs")
    if any(field(row, "status") in ("queued", "running") for row in jobs):
        raise SystemExit("STOP: new active job detected")

delete = {}
roots = []
def add_tree(doc):
    roots.append(doc)
def add_collection(path):
    rows = list_docs(path)
    roots.extend(rows)
    print(f"ROOTS {path}: {len(rows)}", flush=True)

for q in quizzes:
    if relative(q).split("/")[-1] not in keep_ids:
        add_tree(q)
    else:
        for coll in ("statistics", "participants"):
            add_collection(relative(q) + "/" + coll)

# Keep published catalogue entries, join links and all immutable assets.
for row in list_docs("catalog"):
    if relative(row).split("/")[-1] not in keep_ids:
        add_tree(row)
for row in list_docs("joinLinks"):
    if field(row, "quizId") not in keep_ids:
        add_tree(row)
for row in list_docs("problems"):
    if relative(row).split("/")[-1] not in pins:
        add_tree(row)

# History only, not users/roles, authentication, rate limits or system config.
for coll in ("attempts", "jobs", "mimoChatJobs", "mimoExtractionJobs",
             "mimoBatchJobs", "mimoDraftLinks", "mimoChatGuards"):
    add_collection(coll)
users = [u for u in list_docs("users") if real(u)]
for u in users:
    add_collection(relative(u) + "/notifications")

print(f"Discovering history and unwanted quiz data ({len(roots)} root documents)…", flush=True)
for row in walk_trees(roots, "cleanup"):
    if real(row):
        delete[row["name"]] = row["updateTime"]
# Delete descendants before parents. A failed batch can be rerun safely.
delete = dict(sorted(delete.items(), key=lambda item: (-item[0].count("/"), item[0])))
counts = collections.Counter(name[len(ROOT)+1:].split("/")[0] for name in delete)
print("USER_PROFILE_COUNT:", len(users), flush=True)
print("DELETE_COUNTS:", json.dumps(dict(counts), sort_keys=True))
print("PROTECTED_PROBLEM_IDS:", json.dumps(sorted(pins)))
if not args.apply:
    print("PLAN ONLY. Run again with --apply to perform this scoped reset.")
    raise SystemExit(0)

# Every existing document is conditional on its observed update time.
# If a user edits a record concurrently, stop rather than deleting the change.
# Recheck the protected publication set and the ordinary job queue before writing.
latest = [q for q in list_docs("quizzes") if field(q, "lifecycle") == "active" and field(q, "publishedRevisionId")]
if {relative(q).split("/")[-1]: q.get("updateTime") for q in latest} != {relative(q).split("/")[-1]: q.get("updateTime") for q in keep}:
    raise SystemExit("STOP: protected quiz changed during planning")
if any(field(j, "status") in ("queued", "running") for j in list_docs("jobs")):
    raise SystemExit("STOP: new active job detected")
items = list(delete.items())
for start in range(0, len(items), 250):
    writes = [{"delete": name, "currentDocument": {"updateTime": updated}}
              for name, updated in items[start:start+250]]
    call(":commit", {"writes": writes})
    print("Deleted", min(start+250, len(items)), "/", len(items), flush=True)

after = [q for q in list_docs("quizzes") if real(q)]
if {relative(q).split("/")[-1] for q in after} != keep_ids:
    raise SystemExit("STOP: quiz list changed during reset")
print("QUIZER_FIRESTORE_RESET_PASS")
print("PROTECTED_PROBLEM_IDS:", json.dumps(sorted(pins)))
