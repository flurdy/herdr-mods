// Shared Docker Compose discovery for the sidebar and the read-only Servers panel.
// How deep under the project folder a stack is looked for: its compose file or `.ddev` folder at
// most this many folders down (`a/b/.ddev/config.yaml` is 3).
export const DEPTH = 3;

export const COMPOSE_PROJECT = "com.docker.compose.project";
// Read each label directly: Docker's .Labels joins label values and labels with the same comma.
export const PS_FORMAT = [
  `"project":{{json (.Label "${COMPOSE_PROJECT}")}}`,
  '"service":{{json (.Label "com.docker.compose.service")}}',
  '"dependsOn":{{json (.Label "com.docker.compose.depends_on")}}',
  '"state":{{json .State}}',
  '"status":{{json .Status}}',
].join(",");

export const parent = (p) => p.replace(/\/[^/]*$/, "") || "/";
export const base = (p) => p.replace(/\/+$/, "").split("/").pop();
export const under = (p, dir) => p === dir || p.startsWith(`${dir}/`);
export const levels = (p, dir) => p.slice(dir.length).split("/").filter(Boolean).length;

// A folder too wide to look in: the root, a home folder or one holding it, or one just under the root
// (a disk under /Volumes). A space at home has no project.
export function tooWide(folder, home) {
  const f = folder.replace(/\/+$/, "");
  const h = home.replace(/\/+$/, "");
  return !f || f.split("/").filter(Boolean).length < 3 || under(h, f);
}

// `docker compose ls --all --format json`, without DDEV's own stacks (they are its projects). A stack
// with a compose file in a `.devcontainer` folder is a dev container's (`dev`: the project folder that
// holds it), made by VS Code or the devcontainer CLI.
export function readCompose(stdout) {
  let list;
  try { list = JSON.parse(stdout || "[]"); } catch { return null; }
  if (!Array.isArray(list)) return null;
  return list.filter((c) => typeof c?.Name === "string" && !c.Name.startsWith("ddev-") && !String(c.ConfigFiles ?? "").includes("/.ddev/"))
    .map((c) => {
      const files = String(c.ConfigFiles ?? "").split(",").filter(Boolean);
      const inDev = files.find((f) => f.includes("/.devcontainer/"));
      return { name: c.Name, files, status: String(c.Status ?? ""), dev: inDev ? inDev.slice(0, inDev.indexOf("/.devcontainer/")) || "/" : null };
    });
}

// `docker ps --format` emits one JSON object per line. A broken response cannot prove a stack healthy.
export function readComposeContainers(stdout) {
  const projects = new Map();
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    let c;
    try { c = JSON.parse(line); } catch { return null; }
    if (!c?.project || [c.project, c.service, c.dependsOn, c.state, c.status].some((v) => typeof v !== "string")) return null;
    const completed = c.dependsOn.split(",").map((dep) => dep.trim().split(":"))
      .filter(([, condition]) => condition === "service_completed_successfully")
      .map(([service]) => service);
    if (!projects.has(c.project)) projects.set(c.project, []);
    projects.get(c.project).push({ service: c.service, state: c.state, status: c.status, ports: c.ports, completed });
  }
  return projects;
}

export function composeFolder(c, folder) {
  const dir = c.dev ?? (c.files[0] ? parent(c.files[0]) : null);
  return dir && under(dir, folder) && levels(dir, folder) <= DEPTH ? dir : null;
}
