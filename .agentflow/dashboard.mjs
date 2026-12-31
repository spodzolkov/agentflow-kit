import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAllowlist, runSecurityScan, saveFindings, appendSecurityReport } from './security-scanner.mjs';

function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try { return JSON.parse(readFileSync(filePath, 'utf-8')); } catch { return fallback; }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function renderHtml(projectName) {
  return '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" />' +
    '<meta name="viewport" content="width=device-width,initial-scale=1.0" />' +
    '<title>' + projectName + ' — AgentFlow Dashboard</title>' +
    '<style>' +
    ':root{--bg:#f4f5f7;--card:#fff;--border:#e2e6ec;--text:#1a1d21;--muted:#5c6370;--accent:#64ad18;--ok:#15803d;--ok-bg:#dcfce7;--err:#b91c1c;--err-bg:#fee2e2;--warn:#b45309;--warn-bg:#fef3c7}' +
    '[data-theme="dark"]{--bg:#121212;--card:#1e1e1e;--border:#2f2f2f;--text:#f5f5f5;--muted:#a8a8a8;--accent:#78c228;--ok:#86efac;--ok-bg:#14532d;--err:#fca5a5;--err-bg:#7f1d1d;--warn:#fcd34d;--warn-bg:#78350f}' +
    '*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--text);font-size:14px}' +
    'header{display:flex;justify-content:space-between;align-items:center;padding:12px 20px;background:var(--card);border-bottom:1px solid var(--border)}' +
    'main{max-width:1280px;margin:0 auto;padding:18px;display:flex;flex-direction:column;gap:14px}' +
    '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}' +
    '.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:14px}' +
    'button{padding:6px 12px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--text);cursor:pointer}' +
    '.primary{background:var(--accent);color:#fff;border-color:var(--accent);font-weight:600}' +
    '.badge{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:700}' +
    '.PASS,.done{background:var(--ok-bg);color:var(--ok)}.FAIL,.BLOCKED,.high,.critical{background:var(--err-bg);color:var(--err)}.moderate,.pending{background:var(--warn-bg);color:var(--warn)}' +
    'table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border)}' +
    '</style></head><body>' +
    '<header><strong>' + projectName + ' — AgentFlow Dashboard</strong>' +
    '<div style="display:flex;gap:8px"><button id="scanBtn" class="primary">Run Security Scan</button><button id="themeBtn">Theme</button></div></header>' +
    '<main><div class="grid" id="kpis"></div><div class="card"><h3>Tasks</h3><div id="tasks"></div></div>' +
    '<div class="card"><h3>Security Findings</h3><div id="findings"></div></div></main>' +
    '<script>' +
    'const esc=s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");' +
    'async function load(){const r=await fetch("/api/overview");const d=await r.json();' +
    'const sec=d.security?d.security.verdict:"PENDING";' +
    'document.getElementById("kpis").innerHTML=' +
    '"<div class=\"card\"><small>Docs Version</small><h2>v"+esc(d.version.docVersion)+"</h2></div>"+' +
    '"<div class=\"card\"><small>Tasks</small><h2>"+esc(d.tasks.tasks.length)+"</h2></div>"+' +
    '"<div class=\"card\"><small>Security Gate</small><h2><span class=\"badge "+esc(sec)+"\">"+esc(sec)+"</span></h2></div>"+' +
    '"<div class=\"card\"><small>Waivers</small><h2>"+esc((d.allowlist.waivers||[]).length)+"</h2></div>";' +
    'const trows=(d.tasks.tasks||[]).map(t=>"<tr><td><b>"+esc(t.id)+"</b></td><td>"+esc(t.title)+"</td><td>"+esc(t.type)+"</td><td><span class=\"badge "+esc(t.status)+"\">"+esc(t.status)+"</span></td><td>"+esc(t.testStatus||"pending")+"</td><td>"+esc(t.securityStatus||"pending")+"</td></tr>").join("");' +
    'document.getElementById("tasks").innerHTML="<table><thead><tr><th>ID</th><th>Title</th><th>Type</th><th>Status</th><th>Tests</th><th>Security</th></tr></thead><tbody>"+trows+"</tbody></table>";' +
    'const frows=((d.security&&d.security.findings)||[]).map(f=>"<tr><td><span class=\"badge "+esc(f.severity)+"\">"+esc(f.severity)+"</span></td><td>"+esc(f.id)+"</td><td>"+esc(f.title)+"</td></tr>").join("");' +
    'document.getElementById("findings").innerHTML=frows?"<table><thead><tr><th>Severity</th><th>ID</th><th>Title</th></tr></thead><tbody>"+frows+"</tbody></table>":"<p>No security findings.</p>";}' +
    'document.getElementById("scanBtn").onclick=async()=>{await fetch("/api/security/scan",{method:"POST"});await load();};' +
    'document.getElementById("themeBtn").onclick=()=>{const r=document.documentElement;r.dataset.theme=r.dataset.theme==="dark"?"light":"dark";};' +
    'load();' +
    '</script></body></html>';
}

export function startDashboard(rootDir, port = 4310) {
  const config = readJson(join(rootDir, '.agentflow', 'config.json'), { projectName: 'Project' });
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1:' + port);
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderHtml(String(config.projectName || 'Project').replace(/[<>]/g, '')));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/overview') {
      sendJson(res, 200, {
        config,
        version: readJson(join(rootDir, 'docs', 'VERSION.json'), { docVersion: '1.0.0', history: [] }),
        tasks: readJson(join(rootDir, 'docs', 'tasks', 'registry.json'), { lastNumber: 0, tasks: [] }),
        allowlist: loadAllowlist(rootDir).allowlist,
        security: readJson(join(rootDir, 'docs', 'security', 'findings.json'), null),
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/security/scan') {
      const report = runSecurityScan(rootDir);
      saveFindings(rootDir, report);
      appendSecurityReport(rootDir, report, 'dashboard');
      sendJson(res, 200, report);
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  });

  server.listen(port, '127.0.0.1', () => {
    console.log('AgentFlow Dashboard running at http://127.0.0.1:' + port);
  });
  return server;
}
