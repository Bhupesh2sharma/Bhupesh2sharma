// Builds the profile README cards from live GitHub data.
// Nothing here is hand-written: name, bio, links, projects, languages and
// activity all come from the GitHub GraphQL API.
//
//   GH_TOKEN=... node scripts/generate.mjs [login]
//
// Without GH_TOKEN it falls back to `gh auth token` for local runs.

import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "assets");
const LOGIN = process.argv[2] || process.env.PROFILE_LOGIN || "Bhupesh2sharma";

// ---------- theme ----------
const W = 880;
const PAD = 40;
const C = {
  card: "#0f1219",
  line: "#1f2533",
  tile: "#151a24",
  text: "#eef0f5",
  soft: "#b6bccb",
  muted: "#7d8597",
  accent: "#f5a524",
  ink: "#1a1205",
  heat: ["#1a1f2b", "#4a3410", "#8a5c12", "#c9821a", "#f5a524"],
};
const SANS = `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif`;
const MONO = `ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace`;
const MONO_W = 0.6; // monospace glyph width, in em

// ---------- data ----------
function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    return execSync("gh auth token", { encoding: "utf8" }).trim();
  } catch {
    throw new Error("Set GH_TOKEN (or log in with `gh auth login`).");
  }
}

const QUERY = `query($login: String!) {
  user(login: $login) {
    login name bio company location websiteUrl createdAt
    followers { totalCount }
    socialAccounts(first: 10) { nodes { provider url displayName } }
    pinnedItems(first: 6, types: REPOSITORY) {
      nodes { ... on Repository {
        name nameWithOwner url description isPrivate stargazerCount forkCount
        primaryLanguage { name color }
        languages(first: 4, orderBy: { field: SIZE, direction: DESC }) { nodes { name } }
      } }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes { languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
        edges { size node { name color } }
      } }
    }
    contributionsCollection {
      totalCommitContributions totalPullRequestContributions
      totalPullRequestReviewContributions totalIssueContributions
      totalRepositoriesWithContributedCommits
      commitContributionsByRepository(maxRepositories: 25) {
        repository { nameWithOwner url isPrivate primaryLanguage { name color } }
        contributions { totalCount }
      }
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

async function fetchUser() {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token()}`, "Content-Type": "application/json", "User-Agent": "profile-readme-generator" },
    body: JSON.stringify({ query: QUERY, variables: { login: LOGIN } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || json, null, 2));
  return json.data.user;
}

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n) => n.toLocaleString("en-US");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => {
  const d = new Date(iso + "T00:00:00Z");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const monoWidth = (text, size) => text.length * size * MONO_W;
const stripEmoji = (s) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").replace(/\s+/g, " ").trim();

function wrap(text, maxChars) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? line + " " + word : word;
  }
  if (line) lines.push(line);
  return lines;
}

const url = (u) => (/^https?:\/\//.test(u) ? u : `https://${u}`);
const host = (u) => url(u).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function svg(h, body, title) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<rect x="0.5" y="0.5" width="${W - 1}" height="${h - 1}" rx="20" fill="${C.card}" stroke="${C.line}"/>
${body}
</svg>
`;
}

const heading = (text, y = 64) =>
  `<text x="${PAD}" y="${y}" font-family="${SANS}" font-size="28" font-weight="800" letter-spacing="-0.8" fill="${C.text}">${esc(text)}</text>`;
const note = (text, y = 64) =>
  `<text x="${W - PAD}" y="${y}" text-anchor="end" font-family="${MONO}" font-size="12" fill="${C.muted}">${esc(text)}</text>`;

// ---------- stats ----------
function computeStats(cal) {
  const days = cal.weeks.flatMap((w) => w.contributionDays);
  let longest = 0, run = 0, busiest = days[0];
  for (const d of days) {
    run = d.contributionCount > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
    if (d.contributionCount > busiest.contributionCount) busiest = d;
  }
  // current streak: allow today to be empty without breaking it
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].contributionCount > 0) current++;
    else if (i === days.length - 1) continue;
    else break;
  }
  const active = days.filter((d) => d.contributionCount > 0).length;
  return { days, longest, current, busiest, active, total: cal.totalContributions };
}

// ---------- cards ----------
function hero(u, s) {
  const [first, ...rest] = (u.name || u.login).trim().split(/\s+/);
  const last = rest.join(" ");
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  const bioLines = wrap(stripEmoji(u.bio || ""), 46).slice(0, 4);
  const nameSize = 62;
  const nameY = 140;
  const lastY = last ? nameY + 64 : nameY;
  let y = lastY + 48;
  const bio = bioLines
    .map((l) => {
      const t = `<text x="${PAD + 8}" y="${y}" font-family="${SANS}" font-size="17" fill="${C.soft}">${esc(l)}</text>`;
      y += 26;
      return t;
    })
    .join("\n");

  const meta = [u.location && cap(u.location), `on GitHub since ${new Date(u.createdAt).getUTCFullYear()}`, `${u.followers.totalCount} followers`]
    .filter(Boolean)
    .join("  ·  ");
  y += 8;
  const metaText = `<text x="${PAD + 8}" y="${y}" font-family="${MONO}" font-size="12.5" fill="${C.muted}">${esc(meta)}</text>`;
  const h = Math.max(y + 44, 340);

  // right panel: last 30 days
  const px = 540, py = 40, pw = W - PAD - px, ph = h - 80;
  const last30 = s.days.slice(-30);
  const sum30 = last30.reduce((a, d) => a + d.contributionCount, 0);
  const max30 = Math.max(1, ...last30.map((d) => d.contributionCount));
  const gx = px + 24, gw = pw - 48, gTop = py + 110, gBot = py + ph - 44;
  const pts = last30.map((d, i) => [gx + (i * gw) / (last30.length - 1), gBot - (d.contributionCount / max30) * (gBot - gTop)]);
  const line = pts.map(([x, yy], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${yy.toFixed(1)}`).join(" ");
  const area = `${line} L${(gx + gw).toFixed(1)} ${gBot} L${gx} ${gBot} Z`;
  const peakIdx = last30.findIndex((d) => d.contributionCount === max30);
  const [peakX, peakY] = pts[peakIdx];

  const panel = `
<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="16" fill="${C.tile}" stroke="${C.line}"/>
<text x="${px + 24}" y="${py + 36}" font-family="${MONO}" font-size="12.5" fill="${C.muted}">last 30 days</text>
<text x="${px + 24}" y="${py + 84}" font-family="${SANS}" font-size="40" font-weight="800" letter-spacing="-1.2" fill="${C.text}">${fmt(sum30)}<tspan font-family="${MONO}" font-size="13" font-weight="400" letter-spacing="0" fill="${C.muted}" dx="10">contributions</tspan></text>
<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.accent}" stop-opacity="0.35"/><stop offset="1" stop-color="${C.accent}" stop-opacity="0"/></linearGradient></defs>
<line x1="${gx}" y1="${gBot}" x2="${gx + gw}" y2="${gBot}" stroke="${C.line}"/>
<path d="${area}" fill="url(#fade)"/>
<path d="${line}" fill="none" stroke="${C.accent}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
<circle cx="${peakX}" cy="${peakY}" r="4.5" fill="${C.accent}" stroke="${C.tile}" stroke-width="2"/>
<text x="${Math.min(peakX, gx + gw - 40)}" y="${peakY - 12}" text-anchor="middle" font-family="${MONO}" font-size="12" font-weight="700" fill="${C.accent}">${max30}</text>
<text x="${gx}" y="${gBot + 24}" font-family="${MONO}" font-size="11.5" fill="${C.muted}">${esc(day(last30[0].date))}</text>
<text x="${gx + gw}" y="${gBot + 24}" text-anchor="end" font-family="${MONO}" font-size="11.5" fill="${C.muted}">today</text>`;

  const body = `
<text x="${PAD + 8}" y="78" font-family="${MONO}" font-size="15" fill="${C.muted}">hi, I'm</text>
<text x="${PAD + 4}" y="${nameY}" font-family="${SANS}" font-size="${nameSize}" font-weight="800" letter-spacing="-2.6" fill="${C.text}">${esc(cap(first))}${last ? "" : `<tspan fill="${C.accent}">.</tspan>`}</text>
${last ? `<text x="${PAD + 4}" y="${lastY}" font-family="${SANS}" font-size="${nameSize}" font-weight="800" letter-spacing="-2.6" fill="${C.text}">${esc(cap(last))}<tspan fill="${C.accent}">.</tspan></text>` : ""}
${bio}
${metaText}
${panel}`;
  return svg(h, body, `${u.name || u.login}: ${stripEmoji(u.bio || "")}`);
}

function linkButton(label, primary) {
  const size = 15, h = 44;
  const w = Math.round(monoWidth(label, size) + 64);
  const fill = primary ? C.accent : C.tile;
  const color = primary ? C.ink : C.text;
  const ax = w - 30, ay = h / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${fill}" stroke="${primary ? fill : C.line}"/>
<text x="20" y="${h / 2 + 5}" font-family="${MONO}" font-size="${size}" font-weight="700" fill="${color}">${esc(label)}</text>
<path d="M${ax} ${ay + 5} L${ax + 9} ${ay - 4} M${ax + 2} ${ay - 4} H${ax + 9} V${ay + 3}" stroke="${color}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
</svg>
`;
}

function links(u) {
  const names = { TWITTER: "X", LINKEDIN: "LinkedIn", INSTAGRAM: "Instagram", FACEBOOK: "Facebook", YOUTUBE: "YouTube", MASTODON: "Mastodon", HOMETOWN: "Website", GENERIC: null };
  const out = [];
  if (u.websiteUrl) out.push({ label: host(u.websiteUrl), url: url(u.websiteUrl) });
  for (const a of u.socialAccounts.nodes) {
    const label = names[a.provider] ?? host(a.url);
    if (!out.some((o) => o.url === a.url)) out.push({ label: label || host(a.url), url: a.url });
  }
  return out.map((l, i) => ({ ...l, slug: l.label.toLowerCase().replace(/[^a-z0-9]+/g, "-"), primary: i === 0 }));
}

function statsCard(s, generatedOn) {
  const tiles = [
    [fmt(s.total), "contributions", "in the last year"],
    [fmt(s.active), "days with activity,", `${Math.round((s.active / s.days.length) * 100)}% of the year`],
    [fmt(s.longest), "day streak,", s.current ? `currently on ${s.current}` : "my longest this year"],
    [fmt(s.busiest.contributionCount), "on my busiest day,", day(s.busiest.date)],
  ];
  const gap = 16, tw = (W - PAD * 2 - gap * 3) / 4, th = 136, ty = 96;
  const body = tiles
    .map(([n, a, b], i) => {
      const x = PAD + i * (tw + gap);
      const hi = i === 0;
      return `<rect x="${x}" y="${ty}" width="${tw}" height="${th}" rx="16" fill="${hi ? C.accent : C.tile}" stroke="${hi ? C.accent : C.line}"/>
<text x="${x + 22}" y="${ty + 62}" font-family="${SANS}" font-size="44" font-weight="800" letter-spacing="-1.6" fill="${hi ? C.ink : C.text}">${n}</text>
<text x="${x + 22}" y="${ty + 94}" font-family="${MONO}" font-size="12.5" fill="${hi ? C.ink : C.soft}">${esc(a)}</text>
<text x="${x + 22}" y="${ty + 114}" font-family="${MONO}" font-size="12.5" fill="${hi ? C.ink : C.soft}">${esc(b)}</text>`;
    })
    .join("\n");
  const h = ty + th + 40;
  return svg(h, `${heading("The last year on GitHub")}\n${note(`redrawn nightly · ${generatedOn}`)}\n${body}`, `${s.total} contributions in the last year`);
}

function heatmap(cal) {
  const LV = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  const weeks = cal.weeks;
  const pitch = Math.min(15, (W - PAD * 2) / weeks.length);
  const cell = pitch - 3;
  const gy = 120;
  let cells = "", labels = "", lastMonth = -1;
  weeks.forEach((w, wi) => {
    const x = PAD + wi * pitch;
    const first = new Date(w.contributionDays[0].date + "T00:00:00Z");
    if (first.getUTCMonth() !== lastMonth && first.getUTCDate() <= 7 && wi < weeks.length - 2) {
      labels += `<text x="${x}" y="${gy - 10}" font-family="${MONO}" font-size="11" fill="${C.muted}">${MONTHS[first.getUTCMonth()]}</text>`;
      lastMonth = first.getUTCMonth();
    }
    for (const d of w.contributionDays) {
      const row = new Date(d.date + "T00:00:00Z").getUTCDay();
      cells += `<rect x="${x.toFixed(1)}" y="${gy + row * pitch}" width="${cell}" height="${cell}" rx="2.5" fill="${C.heat[LV[d.contributionLevel] ?? 0]}"><title>${d.contributionCount} on ${day(d.date)}</title></rect>`;
    }
  });
  let lx = W - PAD - 40 - 5 * 16;
  const legend =
    `<text x="${lx - 10}" y="64" text-anchor="end" font-family="${MONO}" font-size="12" fill="${C.muted}">less</text>` +
    C.heat.map((c, i) => `<rect x="${lx + i * 16}" y="53" width="12" height="12" rx="2.5" fill="${c}"/>`).join("") +
    `<text x="${W - PAD}" y="64" text-anchor="end" font-family="${MONO}" font-size="12" fill="${C.muted}">more</text>`;
  const h = gy + 7 * pitch + 36;
  return svg(h, `${heading("Every day of the last year")}\n${legend}\n${labels}\n${cells}`, "Contribution calendar for the last year");
}

function months(s) {
  const now = new Date();
  const buckets = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    buckets.push({ key: `${d.getUTCFullYear()}-${d.getUTCMonth()}`, label: MONTHS[d.getUTCMonth()], total: 0 });
  }
  for (const d of s.days) {
    const dt = new Date(d.date + "T00:00:00Z");
    const b = buckets.find((b) => b.key === `${dt.getUTCFullYear()}-${dt.getUTCMonth()}`);
    if (b) b.total += d.contributionCount;
  }
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const peak = buckets.reduce((a, b) => (b.total > a.total ? b : a));
  const slot = (W - PAD * 2) / 12, bw = 38, base = 236, maxH = 120;
  const bars = buckets
    .map((b, i) => {
      const x = PAD + i * slot + (slot - bw) / 2;
      const bh = Math.max(3, (b.total / max) * maxH);
      const current = i === 11;
      const fill = current ? "none" : b === peak ? C.accent : "#5c4313";
      const stroke = current ? ` stroke="${C.accent}" stroke-dasharray="4 3"` : "";
      return `<rect x="${x}" y="${base - bh}" width="${bw}" height="${bh}" rx="6" fill="${fill}"${stroke}/>
<text x="${x + bw / 2}" y="${base - bh - 10}" text-anchor="middle" font-family="${MONO}" font-size="12.5" font-weight="700" fill="${C.soft}">${b.total}</text>
<text x="${x + bw / 2}" y="${base + 24}" text-anchor="middle" font-family="${MONO}" font-size="12.5" fill="${C.muted}">${b.label}</text>`;
    })
    .join("\n");
  const body = `${heading("Month by month")}
<line x1="${PAD}" y1="${base}" x2="${W - PAD}" y2="${base}" stroke="${C.line}"/>
${bars}
<text x="${PAD}" y="${base + 58}" font-family="${MONO}" font-size="12" fill="${C.muted}">contributions per month · dashed: ${buckets[11].label} so far</text>`;
  return svg(base + 84, body, "Contributions per month");
}

function activity(cc) {
  const rows = [
    ["commits", cc.totalCommitContributions],
    ["pull requests", cc.totalPullRequestContributions],
    ["code reviews", cc.totalPullRequestReviewContributions],
    ["issues", cc.totalIssueContributions],
  ];
  const total = Math.max(1, rows.reduce((a, [, n]) => a + n, 0));
  const top = cc.commitContributionsByRepository.filter((r) => !r.repository.isPrivate).slice(0, 6);
  const topMax = Math.max(1, ...top.map((r) => r.contributions.totalCount));

  // left: kinds of work
  const lw = 300;
  let y = 120;
  const kinds = rows
    .map(([label, n]) => {
      const bw = (n / total) * lw;
      const out = `<text x="${PAD}" y="${y}" font-family="${MONO}" font-size="12.5" fill="${C.soft}">${label}</text>
<text x="${PAD + lw}" y="${y}" text-anchor="end" font-family="${MONO}" font-size="12.5" font-weight="700" fill="${C.text}">${fmt(n)}</text>
<rect x="${PAD}" y="${y + 10}" width="${lw}" height="8" rx="4" fill="${C.tile}"/>
${n ? `<rect x="${PAD}" y="${y + 10}" width="${Math.max(8, bw).toFixed(1)}" height="8" rx="4" fill="${C.accent}"/>` : ""}`;
      y += 50;
      return out;
    })
    .join("\n");

  // right: where the commits went
  const rx = 400, rw = W - PAD - rx;
  y = 120;
  const repos = top
    .map((r) => {
      const name = r.repository.nameWithOwner;
      const shown = name.length > 44 ? name.slice(0, 43) + "…" : name;
      const bw = (r.contributions.totalCount / topMax) * rw;
      const out = `<text x="${rx}" y="${y}" font-family="${MONO}" font-size="12.5" fill="${C.soft}">${esc(shown)}</text>
<text x="${rx + rw}" y="${y}" text-anchor="end" font-family="${MONO}" font-size="12.5" font-weight="700" fill="${C.text}">${r.contributions.totalCount}</text>
<rect x="${rx}" y="${y + 8}" width="${bw.toFixed(1)}" height="6" rx="3" fill="${r.repository.primaryLanguage?.color || C.muted}" opacity="0.9"/>`;
      y += 33;
      return out;
    })
    .join("\n");

  const h = Math.max(120 + rows.length * 50, 120 + top.length * 33) + 24;
  const body = `${heading("Where the work went")}
${note(`${cc.totalRepositoriesWithContributedCommits} repositories this year`)}
<text x="${PAD}" y="96" font-family="${MONO}" font-size="11" letter-spacing="2" font-weight="700" fill="${C.accent}">BY KIND</text>
<text x="${rx}" y="96" font-family="${MONO}" font-size="11" letter-spacing="2" font-weight="700" fill="${C.accent}">COMMITS BY REPOSITORY</text>
${kinds}
${repos}`;
  return svg(h, body, "Contribution breakdown by kind and repository");
}

function pinnedCard(r) {
  const h = 164, w = 412;
  const desc = wrap(r.description || "No description yet.", 50).slice(0, 2);
  const langs = r.languages.nodes.map((l) => l.name).join(" · ");
  const lang = r.primaryLanguage;
  const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(r.name)}">
<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="16" fill="${C.card}" stroke="${C.line}"/>
<text x="24" y="44" font-family="${SANS}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="${C.text}">${esc(r.name)}</text>
<path d="M${w - 38} 38 L${w - 28} 28 M${w - 36} 28 H${w - 28} V36" stroke="${C.accent}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
${desc.map((l, i) => `<text x="24" y="${76 + i * 22}" font-family="${SANS}" font-size="14.5" fill="${r.description ? C.soft : C.muted}">${esc(l)}</text>`).join("\n")}
${lang ? `<circle cx="30" cy="${h - 30}" r="5" fill="${lang.color || C.muted}"/>` : ""}
<text x="${lang ? 42 : 24}" y="${h - 26}" font-family="${MONO}" font-size="12" fill="${C.muted}">${esc(langs || "")}</text>
<text x="${w - 24}" y="${h - 26}" text-anchor="end" font-family="${MONO}" font-size="12" fill="${C.muted}">★ ${r.stargazerCount}${r.forkCount ? `  ⑂ ${r.forkCount}` : ""}</text>
</svg>
`;
  return body;
}

function languages(u) {
  const totals = new Map();
  for (const repo of u.repositories.nodes)
    for (const e of repo.languages.edges) {
      const t = totals.get(e.node.name) || { size: 0, color: e.node.color };
      t.size += e.size;
      totals.set(e.node.name, t);
    }
  const all = [...totals.entries()].sort((a, b) => b[1].size - a[1].size);
  const sum = all.reduce((a, [, t]) => a + t.size, 0) || 1;
  const shown = all.filter(([, t]) => t.size / sum >= 0.005).slice(0, 8);
  const top = [...shown];
  const otherSize = all.filter((e) => !shown.includes(e)).reduce((a, [, t]) => a + t.size, 0);
  if (otherSize) top.push(["Other", { size: otherSize, color: "#4b5263" }]);

  const bw = W - PAD * 2, by = 100;
  let x = PAD;
  const segs = top
    .map(([, t]) => {
      const w = (t.size / sum) * bw;
      const r = `<rect x="${x.toFixed(1)}" y="${by}" width="${Math.max(0, w - 2).toFixed(1)}" height="14" fill="${t.color || C.muted}"/>`;
      x += w;
      return r;
    })
    .join("");
  const cols = 3, cw = bw / cols;
  const legend = top
    .map(([name, t], i) => {
      const lx = PAD + (i % cols) * cw, ly = by + 52 + Math.floor(i / cols) * 30;
      return `<circle cx="${lx + 6}" cy="${ly - 4}" r="5.5" fill="${t.color || C.muted}"/>
<text x="${lx + 20}" y="${ly}" font-family="${MONO}" font-size="13" fill="${C.text}">${esc(name)}</text>
<text x="${lx + cw - 24}" y="${ly}" text-anchor="end" font-family="${MONO}" font-size="13" fill="${C.muted}">${((t.size / sum) * 100).toFixed(1)}%</text>`;
    })
    .join("\n");
  const h = by + 52 + Math.ceil(top.length / cols) * 30 + 16;
  const body = `${heading("Languages")}
${note(`across ${u.repositories.totalCount} public repositories`)}
<clipPath id="bar"><rect x="${PAD}" y="${by}" width="${bw}" height="14" rx="7"/></clipPath>
<g clip-path="url(#bar)">${segs}</g>
${legend}`;
  return svg(h, body, "Languages across public repositories");
}

// ---------- readme ----------
function readme(u, linkList, pinned) {
  const L = [];
  L.push(`<!-- Generated by scripts/generate.mjs from GitHub data. Edits here are overwritten nightly; change your GitHub profile instead. -->`);
  L.push(`<p align="center"><img src="assets/hero.svg" width="100%" alt="${esc(u.name || u.login)}"/></p>`);
  if (linkList.length)
    L.push(
      `<p align="center">\n` +
        linkList.map((l) => `  <a href="${esc(l.url)}"><img src="assets/link-${l.slug}.svg" height="40" alt="${esc(l.label)}"/></a>`).join("\n") +
        `\n</p>`
    );
  L.push(`<p align="center"><img src="assets/stats.svg" width="100%" alt="Contribution stats"/></p>`);
  L.push(`<p align="center"><img src="assets/heatmap.svg" width="100%" alt="Contribution calendar"/></p>`);
  L.push(`<p align="center"><img src="assets/months.svg" width="100%" alt="Contributions per month"/></p>`);
  L.push(`<p align="center"><img src="assets/activity.svg" width="100%" alt="Where the work went"/></p>`);
  if (pinned.length) {
    L.push(`<h3 align="left">Pinned</h3>`);
    L.push(
      `<p align="center">\n` +
        pinned.map((r, i) => `  <a href="${esc(r.url)}"><img src="assets/pinned-${i + 1}.svg" width="49%" alt="${esc(r.name)}"/></a>`).join("\n") +
        `\n</p>`
    );
  }
  L.push(`<p align="center"><img src="assets/languages.svg" width="100%" alt="Languages"/></p>`);
  return L.join("\n\n") + "\n";
}

// ---------- main ----------
const u = await fetchUser();
if (!u) throw new Error(`No GitHub user named ${LOGIN}`);
const cc = u.contributionsCollection;
const s = computeStats(cc.contributionCalendar);
const generatedOn = day(new Date().toISOString().slice(0, 10));

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (/^(link|pinned)-.*\.svg$/.test(f)) rmSync(join(OUT, f));
const write = (name, content) => writeFileSync(join(OUT, name), content);

write("hero.svg", hero(u, s));
const linkList = links(u);
for (const l of linkList) write(`link-${l.slug}.svg`, linkButton(l.label, l.primary));
write("stats.svg", statsCard(s, generatedOn));
write("heatmap.svg", heatmap(cc.contributionCalendar));
write("months.svg", months(s));
write("activity.svg", activity(cc));
const pinned = u.pinnedItems.nodes.filter((r) => r && !r.isPrivate);
pinned.forEach((r, i) => write(`pinned-${i + 1}.svg`, pinnedCard(r)));
write("languages.svg", languages(u));
writeFileSync(join(ROOT, "README.md"), readme(u, linkList, pinned));

console.log(`Built README for ${u.login}: ${s.total} contributions, ${pinned.length} pinned, ${linkList.length} links.`);
