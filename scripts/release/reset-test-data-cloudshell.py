#!/usr/bin/env python3
"""Reset test data while preserving exactly two live published quizzes.
Run in Cloud Shell: python3 scripts/release/reset-test-data-cloudshell.py --apply
No credentials printed, no deployment, no Cloud Storage or Auth deletion.
"""
import argparse
import collections
import json
import subprocess
import urllib.error
import urllib.parse
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("--apply", action="store_true")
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
    with urllib.request.urlopen(req, timeout=90) as response:
        return json.load(response)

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

def descendants(doc):
    for coll in child_collections(relative(doc)):
        for child in list_docs(relative(doc) + "/" + coll):
            yield from descendants(child)
    yield doc

def real(doc):
    return bool(doc.get("updateTime"))

quizzes = list_docs("quizzes")
keep = [q for q in quizzes if field(q, "lifecycle") == "active" and field(q, "publishedRevisionId")]
if len(keep) != 2:
    raise SystemExit(f"STOP: expected exactly two live published quizzes, found {len(keep)}")
keep_ids = {relative(q).split("/")[-1] for q in keep}
pins = set()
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
    print("KEEP:", field(q, "title"), path)
    for collection in ("draftItems", "revisions"):
        for row in list_docs(path + "/" + collection):
            for doc in descendants(row):
                scan_pins(doc.get("fields", {}))

jobs = list_docs("jobs")
active = [j for j in jobs if field(j, "status") in ("queued", "running")]
if active:
    raise SystemExit("STOP: ordinary Quizer jobs still queued/running: " +
                     ", ".join(relative(j) for j in active))

delete = {}
def add_tree(doc):
    for row in descendants(doc):
        if real(row):
            delete[row["name"]] = row["updateTime"]
def add_collection(path):
    for row in list_docs(path):
        add_tree(row)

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

counts = collections.Counter(name[len(ROOT)+1:].split("/")[0] for name in delete)
print("USER_PROFILE_COUNT:", len(users))
print("DELETE_COUNTS:", json.dumps(dict(counts), sort_keys=True))
print("PROTECTED_PROBLEM_IDS:", json.dumps(sorted(pins)))
if not args.apply:
    print("PLAN ONLY. Run again with --apply to perform this scoped reset.")
    raise SystemExit(0)

# Every existing document is conditional on its observed update time.
# If a user edits a record concurrently, stop rather than deleting the change.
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
