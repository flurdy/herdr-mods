"""Read one workspace's pull requests with gh and the installed PR skills. Never writes."""

import json
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SKILLS = Path.home() / ".agents/skills"
SCRIPTS = SKILLS / "pr-status/scripts"
MEMBERS = SKILLS / "wrap-up/scripts/multirepo.sh"
REPO = re.compile(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")
HOST = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)+")
MAX_OUTPUT = 4 * 1024 * 1024
# A desktop launcher often starts Herdr without these. PATH still wins.
TOOL_DIRS = (
    str(Path.home() / ".local/bin"),
    "/home/linuxbrew/.linuxbrew/bin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
)


class Unavailable(Exception):
    pass


def explain(text):
    """Name the usual failures without showing raw command output."""
    text = text.lower()
    if "rate limit" in text:
        return "GitHub rate limit reached · try again later"
    if re.search(
        r"gh auth login|not logged in|authentication|bad credentials|http 401", text
    ):
        return "Not signed in to GitHub · run gh auth login"
    if re.search(
        r"error connecting|dial tcp|no such host|timeout|timed out|deadline|network|connection re|unreachable",
        text,
    ):
        return "GitHub unreachable · check your network or VPN"
    return "GitHub request failed · refresh to try again"


def query(command, cwd, deadline):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(
        GIT_TERMINAL_PROMPT="0",
        GH_PROMPT_DISABLED="1",
        GH_NO_UPDATE_NOTIFIER="1",
        NO_COLOR="1",
    )
    result = subprocess.run(
        command,
        check=False,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=max(0.1, deadline - time.monotonic()),
    )
    if len(result.stdout) > MAX_OUTPUT:
        raise Unavailable("GitHub result too large")
    return result


def need(*paths):
    if not all(path.is_file() for path in paths):
        raise Unavailable(
            "Needs the pr-status and wrap-up skills from agent-skills in ~/.agents/skills"
        )


def need_tools(*names):
    labels = {"gh": "the GitHub CLI (gh)"}
    for name in names:
        if not shutil.which(name):
            raise Unavailable(
                f"Needs {labels.get(name, name)} · not found on PATH or in the usual install folders"
            )


def workspace_root(folder, deadline):
    if not folder or not Path(folder).is_absolute() or not Path(folder).is_dir():
        return None
    lines = query([MEMBERS, "--members-only"], folder, deadline).stdout.splitlines()
    root = lines[lines.index("---ROOT---") + 1] if "---ROOT---" in lines else ""
    if not root.startswith("/"):
        root = query(
            ["git", "rev-parse", "--show-toplevel"], folder, deadline
        ).stdout.strip()
    return root or None


def scope(deadline, folder, cwd):
    """Which GitHub repositories belong to this Space. Local Git only, no network."""
    helper = SCRIPTS / "gh-pr-checkout.py"
    need(helper, MEMBERS, SCRIPTS / "github_remote.py")
    launch = workspace_root(folder, deadline)
    root = launch or workspace_root(cwd, deadline)
    if not root:
        return {"root": None, "repos": [], "problems": []}
    sys.path.insert(0, str(SCRIPTS))
    from github_remote import known_github_hosts

    repos, problems = [], set()
    for host in sorted(known_github_hosts()):
        found = json.loads(
            query([helper, "--scope", "--host", host], root, deadline).stdout
        )
        repos += [{"host": host, "repo": repo} for repo in found["repositories"]]
        if found["errors"]:
            problems.add("Some workspace repositories could not be read")
    return {
        "root": root,
        "name": Path(root).name,
        "fixed": bool(launch),
        "repos": repos,
        "problems": sorted(problems),
    }


def by_host(repos):
    hosts = {}
    for item in repos:
        if not HOST.fullmatch(item["host"]) or not REPO.fullmatch(item["repo"]):
            raise Unavailable("Unsupported repository name")
        hosts.setdefault(item["host"], []).append(item["repo"])
    return hosts


def open_prs(host, repos, deadline):
    """My open PRs on one host, limited to repos. Reads the viewer's own list, not the search index."""
    names, aliases, args = [], [], []
    for i, repo in enumerate(repos):
        owner, name = repo.split("/")
        names.append(f"$o{i}:String!,$n{i}:String!")
        aliases.append(f"r{i}:repository(owner:$o{i},name:$n{i}){{nameWithOwner}}")
        args += ["-f", f"o{i}={owner}", "-f", f"n{i}={name}"]
    text = (
        f"query({','.join(names)}){{viewer{{pullRequests(states:OPEN,first:100,"
        "orderBy:{field:UPDATED_AT,direction:DESC}){totalCount "
        f"nodes{{number title isDraft repository{{nameWithOwner}}}}}}}} {' '.join(aliases)}}}"
    )
    result = query(
        ["gh", "api", "--hostname", host, "graphql", "-f", f"query={text}", *args],
        None,
        deadline,
    )
    try:
        reply = json.loads(result.stdout)
        data = reply["data"]
        found = data["viewer"]["pullRequests"]
    except (ValueError, KeyError, TypeError):
        raise Unavailable(explain(result.stderr + result.stdout[:2000])) from None
    problems = []
    # A renamed repository answers with its current name, so match on that.
    current = {}
    for i, repo in enumerate(repos):
        if data.get(f"r{i}"):
            current[data[f"r{i}"]["nameWithOwner"].lower()] = data[f"r{i}"][
                "nameWithOwner"
            ]
        else:
            problems.append(f"{repo} could not be read")
    other = [
        e
        for e in reply.get("errors") or []
        if not re.fullmatch(r"r\d+", str((e.get("path") or [""])[0]))
    ]
    if other or None in found["nodes"]:
        problems.append(
            "GitHub left some results out · check your organisation sign-in"
        )
    if found["totalCount"] > 100:
        problems.append("Only your 100 most recently updated PRs were checked")
    rows = []
    for item in found["nodes"]:
        repo = item and current.get(item["repository"]["nameWithOwner"].lower())
        if repo and REPO.fullmatch(repo):
            rows.append(
                row("mine", host, repo, item["number"], item["title"], item["isDraft"])
            )
    return rows, problems


def row(kind, host, repo, number, title, draft):
    number = int(number)
    return {
        "kind": kind,
        "key": f"{kind}:{host}/{repo}#{number}",
        "host": host,
        "repo": repo,
        "number": number,
        "title": str(title or "Untitled")[:300],
        "url": f"https://{host}/{repo}/pull/{number}",
        "draft": bool(draft),
    }


def count(value):
    return value if type(value) is int and value >= 0 else None


def add_details(host, repo, rows, deadline):
    owner, name = repo.split("/")
    numbers = [str(item["number"]) for item in rows]
    result = query(
        [SCRIPTS / "gh-pr-details.sh", "--host", host, owner, name, *numbers],
        None,
        deadline,
    )
    details = (
        {item["number"]: item for item in json.loads(result.stdout)}
        if not result.returncode
        else {}
    )
    for item in rows:
        found = details.get(item["number"])
        item["known"] = bool(found)
        if found:
            item.update(
                draft=bool(found["isDraft"]),
                branch=str(found["branch"] or "")[:200],
                ci=found["checksState"],
                decision=found["reviewDecision"],
                approvals=len(found["approvers"]),
                requested=count(found["reviewRequestCount"]),
                threads=count(found["unresolvedThreads"]),
                mergeable=found["mergeable"],
                merge=found["mergeState"],
                behind=count(found["behindBy"]),
            )


def mine(deadline, root, repos):
    need(SCRIPTS / "gh-pr-details.sh")
    need_tools("gh", "jq")
    hosts = by_host(repos)
    rows, problems, failures = [], [], []
    with ThreadPoolExecutor(4) as pool:
        jobs = {
            host: pool.submit(open_prs, host, names, deadline)
            for host, names in hosts.items()
        }
        for host, job in jobs.items():
            try:
                found, notes = job.result()
                rows += found
                problems += notes
            except (Unavailable, subprocess.TimeoutExpired) as exc:
                failures.append(
                    f"{host}: {exc if isinstance(exc, Unavailable) else explain('timed out')}"
                )
        if len(failures) == len(hosts):
            raise Unavailable(failures[0].split(": ", 1)[1])
        groups = {}
        for item in rows:
            groups.setdefault((item["host"], item["repo"]), []).append(item)
        details = {
            key: pool.submit(add_details, *key, group, deadline)
            for key, group in groups.items()
        }
        for key, job in details.items():
            try:
                job.result()
            except (
                OSError,
                ValueError,
                KeyError,
                TypeError,
                subprocess.SubprocessError,
            ):
                pass  # Its rows stay listed with an unknown status.
            for item in groups[key]:
                item.setdefault("known", False)
            if not all(item["known"] for item in groups[key]):
                problems.append(f"Status of {key[1]} could not be read")
    return {"rows": rows, "problems": failures + problems}


def requests(deadline, root, repos):
    script = SCRIPTS / "gh-pr-review-requests.py"
    need(script)
    need_tools("gh")
    limit = max(1, int(deadline - time.monotonic()) - 2)
    result = query([script, "--timeout", str(limit)], root, deadline)
    data = json.loads(result.stdout)
    if data.get("schemaVersion") != 2:
        raise Unavailable("Unsupported pr-status skill version · update agent-skills")
    errors = [f"{e.get('kind')} {e.get('message')}" for e in data.get("errors") or []]
    if data["status"] == "failed":
        raise Unavailable(explain(" ".join(errors)))
    allowed = {(item["host"], item["repo"].lower()) for item in repos}
    rows = []
    for item in data["requests"]:
        host, repo = item.get("host") or "github.com", item["repository"]
        if (host, repo.lower()) not in allowed or not REPO.fullmatch(repo):
            continue
        rows.append(
            {
                **row(
                    "request",
                    host,
                    repo,
                    item["number"],
                    item["title"],
                    item["isDraft"],
                ),
                "author": str(item.get("author") or "")[:100],
                "available": item.get("available") is True
                and item.get("state") == "OPEN",
                "team": item.get("requestSource") != "direct",
                "again": bool(item.get("reRequestCount")),
                "ci": item.get("checksState"),
                "merge": item.get("mergeState"),
            }
        )
    problems = [
        f"{name} could not be read" for name in data.get("failedRepositories") or []
    ]
    if data["status"] != "complete" and not problems:
        problems = [
            explain(" ".join(errors)) if errors else "This list may be incomplete"
        ]
    return {"rows": rows, "problems": problems}


if __name__ == "__main__":
    os.environ["PATH"] = os.pathsep.join(
        [os.environ.get("PATH", os.defpath), *TOOL_DIRS]
    )
    try:
        action = {"scope": scope, "mine": mine, "requests": requests}[sys.argv[1]]
        reply = action(
            time.monotonic() + float(sys.argv[3]) / 1000, **json.loads(sys.argv[2])
        )
    except Unavailable as exc:
        reply = {"error": str(exc)}
    except subprocess.TimeoutExpired:
        reply = {
            "error": explain("timed out")
            if sys.argv[1] != "scope"
            else "Reading the workspace timed out"
        }
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        AttributeError,
        ImportError,
    ):
        reply = {
            "error": "Pull requests unavailable · check gh and the pr-status skill"
        }
    print(json.dumps(reply, ensure_ascii=False))
