{
/* ======================= basics ======================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o ?? null));
const cls = (s) => String(s || "").replace(/[^A-Za-z0-9]+/g, "-");
const newId = () => "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); };
const fmtTime = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const tierChip = (t) => (["Low", "Medium", "High", "Critical"].includes(t) ? `<span class="chip t-${t}"><i class="dot"></i>${t}</span>` : `<span class="chip">${esc(t || "–")}</span>`);
const rateChip = (r) => `<span class="chip r-${cls(r)}">${esc(r)}</span>`;
const statusChip = (s) => `<span class="chip st-${cls(s)}">${esc(s)}</span>`;
let toastT;
function toast(msg) { const l = $("#layer"); let t = $(".toast", l); if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); l.append(t); } t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200); }
const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

const RATINGS = ["Effective", "Largely Effective", "Partially Effective", "Not Effective", "Not Applicable", "Not Tested"];
const ROLES = {
  business: { name: "Business user", steps: [0, 1, 2], does: "Describes the AI use case and answers the Step 1 and Step 2 questions." },
  tester: { name: "Control tester", steps: [5], does: "Tests the use-case controls in Step 4 and the bank-level controls, and records the results and evidence." },
  reviewer: { name: "Reviewer (2nd line)", steps: [3, 4, 6], does: "Checks the risks and residual rating, confirms risk appetite and approves or returns the assessment." },
};
const STEPS = [
  { n: 0, d: "i", t: "Use case details", s: "Name, owner, ID" },
  { n: 1, d: 1, t: "Materiality", s: "21 questions" },
  { n: 2, d: 2, t: "Risk applicability", s: "31 questions" },
  { n: 3, d: 3, t: "Applicable and inherent risks", s: "No input needed" },
  { n: 5, d: 4, t: "Control testing", s: "Rate each control" },
  { n: 6, d: 5, t: "Residual and sign-off", s: "Result and approval" },
];
const STATUS = ["Draft", "Ready for testing", "Ready for review", "Returned", "Approved"];


/* ======================= sign-in ======================= */
const supabaseConfig = window.VIGILANZA_SUPABASE_CONFIG || {};
const authConfigReady = typeof supabaseConfig.url === "string"
  && supabaseConfig.url.startsWith("https://")
  && !supabaseConfig.url.includes("PASTE_")
  && typeof supabaseConfig.publishableKey === "string"
  && supabaseConfig.publishableKey.length > 0
  && !supabaseConfig.publishableKey.includes("PASTE_");
const authClient = window.supabase && authConfigReady
  ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.publishableKey)
  : null;
let session = null;
let booted = false;
const initials = (n) => (n || "?").split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join("");
function paintMe() {
  const n = session ? session.name : "";
  $("#meName").textContent = n; $("#meAv").textContent = initials(n);
}
function gateMsg(t) { const m = $("#gMsg"); m.textContent = t; m.hidden = false; }
function resetMsg(t) { const m = $("#gResetMsg"); m.textContent = t; m.hidden = false; }
function authSetupMessage() {
  if (!window.supabase) return "Supabase couldn't load. Check your connection and reload.";
  return "Add your Supabase project URL and publishable key to supabase-config.js.";
}
let pendingFresh = false;
function afterSignIn(fresh) {
  if (booted) { syncAccess(); startDataSubscriptions(); render(); }
  if (fresh && session && session.demo && !listLoaded) return setTimeout(() => afterSignIn(true), 300);
  document.body.classList.remove("signedout"); paintMe();
  const tourKey = "vig.tourShown." + (session.id || "demo");
  if (!lsGet(tourKey, false)) { lsSet(tourKey, true); showTour(0); }
}
function appSession(authSession) {
  const u = authSession && authSession.user;
  if (!u) return null;
  const email = u.email || "";
  const name = u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)
    || email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return { id: u.id, email, name, at: u.last_sign_in_at || new Date().toISOString() };
}
function setAuthSession(authSession, fresh) {
  const wasSignedIn = !!session;
  const nextSession = appSession(authSession);
  const changingUser = session && nextSession && session.id !== nextSession.id;
  if ((wasSignedIn && !nextSession) || changingUser) {
    stopDataSubscriptions();
    dir = null; methodCfg = null; proposal = null; prog = { ctrl: {}, audit: [] };
    list = []; listLoaded = false; listNote = ""; cur = null;
  }
  session = nextSession;
  me = session ? session.id : null;
  canEdit = !!session;
  if (!session) {
    role = "business";
    closeModal();
    document.body.classList.add("signedout");
    if (booted) {
      location.hash = "home"; syncAccess(); render();
    }
    return;
  }
  if (booted) afterSignIn(fresh);
  else if (fresh) pendingFresh = true;
}
function showResetForm() {
  document.body.classList.add("signedout");
  $("#gForm").hidden = true;
  $("#gResetForm").hidden = false;
  $("#gResetMsg").hidden = true;
  $("#gNewPw").focus();
}
function showSignInForm() {
  $("#gResetForm").hidden = true;
  $("#gForm").hidden = false;
  $("#gNewPw").value = "";
  $("#gEmail").focus();
}
if (authClient) authClient.auth.onAuthStateChange((event, authSession) => {
  if (event === "PASSWORD_RECOVERY") { showResetForm(); return; }
  setAuthSession(authSession, event === "SIGNED_IN");
});
$("#gForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const em = $("#gEmail").value.trim(), pw = $("#gPw").value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { gateMsg("Enter your work email, for example name@yourbank.com."); return $("#gEmail").focus(); }
  if (!pw) { gateMsg("Enter your password."); return $("#gPw").focus(); }
  if (!authClient) return gateMsg(authSetupMessage());
  const submit = $("#gForm button[type=submit]");
  submit.disabled = true; $("#gMsg").hidden = true;
  try {
    const { error } = await authClient.auth.signInWithPassword({ email: em, password: pw });
    $("#gPw").value = "";
    if (error) gateMsg(error.message);
  } catch (error) {
    gateMsg(error && error.message ? error.message : "Couldn't connect to Supabase. Check your connection and try again.");
  } finally { submit.disabled = false; }
});
$("#gGoogle").addEventListener("click", async () => {
  if (!authClient) return gateMsg(authSetupMessage());
  const button = $("#gGoogle");
  button.disabled = true; $("#gMsg").hidden = true;
  try {
    const { error } = await authClient.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) gateMsg(error.message);
  } catch (error) {
    gateMsg(error && error.message ? error.message : "Couldn't start Google sign-in. Check your connection and try again.");
  } finally { button.disabled = false; }
});
$("#gCreateAccount").addEventListener("click", () => {
  $("#gForm").hidden = true;
  $("#gSignUpForm").hidden = false;
  $("#gSignUpEmail").value = $("#gEmail").value.trim();
  $("#gMsg").hidden = true;
  $("#gName").focus();
});
$("#gSignUpCancel").addEventListener("click", () => {
  $("#gSignUpForm").hidden = true;
  $("#gForm").hidden = false;
  $("#gEmail").value = $("#gSignUpEmail").value.trim();
  $("#gSignUpMsg").hidden = true;
  $("#gEmail").focus();
});
$("#gSignUpForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#gName").value.trim();
  const email = $("#gSignUpEmail").value.trim();
  const password = $("#gSignUpPw").value;
  if (!name) { $("#gSignUpMsg").textContent = "Enter your name."; $("#gSignUpMsg").hidden = false; return $("#gName").focus(); }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("#gSignUpMsg").textContent = "Enter a valid work email."; $("#gSignUpMsg").hidden = false; return $("#gSignUpEmail").focus(); }
  if (password.length < 8) { $("#gSignUpMsg").textContent = "Use a password with at least 8 characters."; $("#gSignUpMsg").hidden = false; return $("#gSignUpPw").focus(); }
  if (!authClient) { $("#gSignUpMsg").textContent = authSetupMessage(); $("#gSignUpMsg").hidden = false; return; }
  const submit = $("#gSignUpForm button[type=submit]");
  submit.disabled = true; $("#gSignUpMsg").hidden = true;
  try {
    const { data, error } = await authClient.auth.signUp({
      email,
      password,
      options: { data: { full_name: name }, emailRedirectTo: window.location.origin },
    });
    if (error) { $("#gSignUpMsg").textContent = error.message; $("#gSignUpMsg").hidden = false; }
    else if (data.session) {
      $("#gSignUpForm").hidden = true;
      $("#gSignUpPw").value = "";
    }
    else if (!data.session) {
      $("#gSignUpMsg").textContent = "Account created. Check your email to confirm your account, then sign in.";
      $("#gSignUpMsg").hidden = false;
      $("#gSignUpPw").value = "";
    }
  } catch (error) {
    $("#gSignUpMsg").textContent = error && error.message ? error.message : "Couldn't create your account. Check your connection and try again.";
    $("#gSignUpMsg").hidden = false;
  } finally { submit.disabled = false; }
});
document.querySelectorAll("[data-sso]").forEach((b) => b.addEventListener("click", () => gateMsg(b.dataset.sso + " single sign-on is set up for each organisation in the hosted version. For now, sign in with your work email.")));
$("#gForgot").addEventListener("click", async () => {
  const email = $("#gEmail").value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { gateMsg("Enter your work email first."); return $("#gEmail").focus(); }
  if (!authClient) return gateMsg(authSetupMessage());
  try {
    const { error } = await authClient.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) gateMsg(error.message);
    else gateMsg("If an account exists for that address, Supabase will send a password reset link.");
  } catch (error) {
    gateMsg(error && error.message ? error.message : "Couldn't request a password reset. Try again.");
  }
});
$("#gResetForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = $("#gNewPw").value;
  if (!password) return resetMsg("Enter your new password.");
  if (!authClient) return resetMsg(authSetupMessage());
  const submit = $("#gResetForm button[type=submit]");
  submit.disabled = true; $("#gResetMsg").hidden = true;
  try {
    const { error } = await authClient.auth.updateUser({ password });
    if (error) return resetMsg(error.message);
    const signedOut = await authClient.auth.signOut();
    if (signedOut.error) return resetMsg("Password updated, but sign-out failed. Reload the page before signing in again.");
    showSignInForm();
    gateMsg("Password updated. Sign in with your new password.");
  } catch (error) {
    resetMsg(error && error.message ? error.message : "Couldn't update your password. Try again.");
  } finally { submit.disabled = false; }
});
$("#gResetCancel").addEventListener("click", async () => {
  if (authClient) {
    try {
      const { error } = await authClient.auth.signOut();
      if (error) return resetMsg(error.message);
    } catch (error) {
      return resetMsg(error && error.message ? error.message : "Couldn't leave password reset. Try again.");
    }
  }
  showSignInForm();
});
$("#gDemo").addEventListener("click", () => {
  session = { email: "", name: "Demo visitor", demo: true, at: new Date().toISOString() };
  if (booted) afterSignIn(true); else { pendingFresh = true; document.body.classList.remove("signedout"); paintMe(); }
});
$("#signOut").addEventListener("click", async () => {
  closeModal();
  if (session && session.demo) { setAuthSession(null, false); $("#gEmail").focus(); return; }
  if (!authClient) return toast(authSetupMessage());
  try {
    const { error } = await authClient.auth.signOut();
    if (error) toast("Couldn't sign out: " + error.message);
  } catch (error) {
    toast(error && error.message ? "Couldn't sign out: " + error.message : "Couldn't sign out.");
  }
});


/* ======================= governance: people, roles, audit, method versions ======================= */
let dir = null;            // config/users: { users: { email: { name, roles: [], admin } }, log: [] }
let methodCfg = null;      // config/method: { method, version, log: [] }
let proposal = null;       // config/methodProposal
let hostReadOnly = false;
const ROLE_KEYS = ["business", "tester", "reviewer"];
const lc = (s) => String(s || "").trim().toLowerCase();
const dirUsers = () => (dir && dir.users) || {};
const hasDir = () => Object.keys(dirUsers()).length > 0;
const myEntry = () => (session && !session.demo ? dirUsers()[lc(session.email)] : null);
function myRoles() {
  if (!session) return [];
  if (session.demo) return ROLE_KEYS.slice();
  const e = myEntry(); return e ? ROLE_KEYS.filter((r) => (e.roles || []).includes(r)) : [];
}
const isAdmin = () => !!session && canEdit && (session.demo || !!(myEntry() || {}).admin);
// Identity used for segregation of duties. In the demo, each role acts as a separate person.
const actorId = () => (session && session.demo ? "demo-" + role : lc(session && session.email));
const actorName = () => (session && session.demo ? "Demo " + ROLES[role].name.toLowerCase() : (myEntry() || {}).name || (session && session.name) || "Unknown");
const actor = () => ({ id: actorId(), name: actorName(), at: new Date().toISOString() });
const methodVersion = () => "v1." + ((methodCfg && methodCfg.version) || 0);
const vlabel = (s) => String(s || "").replace(/^v11\./, "v1.");
function syncAccess() {
  const roles = myRoles();
  if (session && !roles.includes(role)) role = roles[0] || "business";
  readOnly = hostReadOnly || (!!session && roles.length === 0);
  const sel = $("#role"); if (!sel) return;
  sel.innerHTML = roles.map((r) => `<option value="${r}" ${r === role ? "selected" : ""}>${esc(ROLES[r].name)}</option>`).join("");
  $("#roleWrap").hidden = roles.length < 2;
  $("#roleOne").textContent = roles.length === 1 ? ROLES[roles[0]].name : roles.length ? "" : "No role yet";
  $("#roleOne").hidden = roles.length > 1;
  const u = document.querySelector("[data-nav=users]"); if (u) u.hidden = !isAdmin();
}
// Field-level change log. Typing in one field within a minute is one entry.
function audit(field, from, to) {
  if (!cur || !cur.a) return;
  const L = (cur.a.audit ||= []), id = actorId(), now = Date.now();
  const show = (v) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v)).slice(0, 300);
  const last = L[L.length - 1];
  if (last && last.field === field && last.by === id && now - Date.parse(last.at) < 60000) { last.to = show(to); last.at = new Date(now).toISOString(); if (last.to === last.from) L.pop(); return; }
  if (show(from) === show(to)) return;
  L.push({ at: new Date(now).toISOString(), by: id, byName: actorName(), role, field, from: show(from), to: show(to) });
  if (L.length > 3000) L.splice(0, L.length - 3000);
}
const ctrlLabel = (id, f) => `Control ${id}: ${({ rating: "rating", evidence: "evidence", finding: "finding", notes: "notes" })[f] || f}`;
const FIELD_NAMES = { name: "use case name", inventoryId: "inventory ID", businessOwner: "business owner", assessor: "assessor", date: "assessment date", thirdParty: "third-party AI", description: "description", assignTester: "assigned tester", assignReviewer: "assigned reviewer", keyControls: "key controls", justification: "justification", withinAppetite: "within risk appetite", approvedBy: "approved by", nextReview: "next review date" };
const bindLabel = (k, f) => (k === "header" ? "Details: " : k === "residualInfo" ? "Sign-off: " : k + ": ") + (FIELD_NAMES[f] || f);
// Segregation of duties: who may do the next step on this assessment
function sodBlock(v, a) {
  const p = a.people || {}, me_ = actorId(), as = a.header || {};
  if (v === "toReview") {
    if (p.preparer && p.preparer.id === me_) return "You prepared this assessment, so a different person must test the controls.";
    if (as.assignTester && !session.demo && lc(as.assignTester) !== me_) return "This assessment is assigned to another tester.";
  }
  if (v === "approve" || v === "return") {
    if (p.preparer && p.preparer.id === me_) return "You prepared this assessment, so you can't review or approve it.";
    if (p.tester && p.tester.id === me_) return "You tested the controls, so you can't review or approve it.";
    if (as.assignReviewer && !session.demo && lc(as.assignReviewer) !== me_) return "This assessment is assigned to another reviewer.";
  }
  return "";
}
function peopleCard(a) {
  const p = a.people || {}, h = a.header || {}, u = dirUsers();
  const who = (x, assigned) => x ? `<b>${esc(x.name)}</b><div class="small mute">${esc(fmtTime(x.at))}</div>` : assigned ? `<span class="mute">Assigned: ${esc((u[lc(assigned)] || {}).name || assigned)}</span>` : `<span class="mute">Not yet</span>`;
  return `<div class="sec-h"><h3>People on this assessment</h3><span class="small mute">One person can't hold two of these roles</span></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Role</th><th>Person</th></tr></thead><tbody>
   <tr><td>Preparer (sent for testing)</td><td>${who(p.preparer)}</td></tr>
   <tr><td>Control tester (sent for review)</td><td>${who(p.tester, h.assignTester)}</td></tr>
   <tr><td>Approver (2nd line)</td><td>${who(p.approver, h.assignReviewer)}</td></tr></tbody></table></div>`;
}
function auditCard(a) {
  const L = (a.audit || []).slice().reverse(), n = ui.auditAll ? L.length : 25;
  return `<div class="sec-h"><h3>Change log</h3><span class="toolbar" style="margin:0"><span class="small mute">${L.length} change${L.length === 1 ? "" : "s"}</span><button class="btn sm" data-act="auditCsv" ${L.length && downloads ? "" : "disabled"}>Download CSV</button><button class="btn sm" data-act="auditCopy" ${L.length ? "" : "disabled"}>Copy</button></span></div>
  <div class="card" style="padding:4px 8px"><div class="scroll"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>Field</th><th>From</th><th>To</th></tr></thead><tbody>
  ${L.slice(0, n).map((x) => `<tr><td class="nowrap small">${esc(fmtTime(x.at))}</td><td class="small">${esc(x.byName || x.by)}${x.role && ROLES[x.role] ? `<div class="mute">${esc(ROLES[x.role].name)}</div>` : ""}</td><td class="small">${esc(x.field)}</td><td class="small mute">${esc(x.from) || "–"}</td><td class="small">${esc(x.to) || "–"}</td></tr>`).join("") || `<tr><td colspan="5" class="mute">No changes recorded yet. Every edit from now on is logged here.</td></tr>`}
  </tbody></table></div>${L.length > n ? `<button class="btn sm" data-act="auditAll" style="margin:8px 0">Show all ${L.length}</button>` : ""}</div>`;
}
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function auditCsv(a) {
  const rows = [["When (ISO)", "Who", "User ID", "Role", "Field", "From", "To"], ...(a.audit || []).map((x) => [x.at, x.byName || "", x.by, x.role ? ROLES[x.role]?.name || x.role : "", x.field, x.from, x.to])];
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
// Method versions: flatten for a readable diff
function flat(o, pre = "", out = {}) { if (o && typeof o === "object") { for (const k of Object.keys(o)) flat(o[k], pre ? pre + "." + k : k, out); } else out[pre] = o; return out; }
function methodDiff(from, to) { const A = flat(from), B = flat(to); return [...new Set([...Object.keys(A), ...Object.keys(B)])].filter((k) => String(A[k]) !== String(B[k])).map((k) => [k, A[k], B[k]]); }
const diffLabel = (k) => k.replace(/^dimWeights\./, "Group weight: ").replace(/^thresholds\./, "Tier threshold: ").replace(/^effScores\./, "Control score: ").replace(/^qWeights\./, "Question weight: ").replace(/^optionScores\./, "Option score: ").replace(/^matrix\.(\d)\.(\d)$/, (_, l, i) => `Matrix: likelihood ${+l + 1}, impact ${+i + 1}`).replace(/^bands\.(\d)\./, (_, i) => `Residual band ${+i + 1}: `);
function viewUsers() {
  if (!isAdmin()) return `<div class="card empty"><h2>Only administrators can manage users</h2><p class="mute">Ask your Vigilanza administrator to change your access.</p><a class="btn pri" href="#home">Back to assessments</a></div>`;
  const U = Object.entries(dirUsers()).sort((x, y) => String(x[1].name).localeCompare(String(y[1].name)));
  const box = (email, r, on) => `<label class="small" style="display:inline-flex;gap:6px;align-items:center;min-height:36px;margin-right:12px"><input type="checkbox" data-uset="${esc(email)}|${r}" ${on ? "checked" : ""}> ${r === "admin" ? "Administrator" : esc(ROLES[r].name)}</label>`;
  return `<h1>Users and roles</h1><p class="lead mute">Assign app roles to Supabase accounts. Create or invite the account in Supabase Authentication first. The person who prepares an assessment can't test or approve it, and the tester can't approve it.</p>
  ${!hasDir() ? `<div class="banner">No workspace users are configured. Set up the first administrator in Supabase before adding team members.</div>` : ""}
  <div class="card" style="margin-bottom:16px"><h3>Add a person</h3>
   <div class="form2" style="margin-top:10px"><div class="field"><label for="nuName">Name</label><input id="nuName" autocomplete="off"></div><div class="field"><label for="nuEmail">Work email</label><input id="nuEmail" type="email" autocomplete="off" value="${!hasDir() && session && session.email ? esc(session.email) : ""}"></div></div>
   <div style="margin-top:10px">${ROLE_KEYS.map((r) => `<label class="small" style="display:inline-flex;gap:6px;align-items:center;min-height:36px;margin-right:12px"><input type="checkbox" id="nu_${r}" ${r === "business" ? "checked" : ""}> ${esc(ROLES[r].name)}</label>`).join("")}<label class="small" style="display:inline-flex;gap:6px;align-items:center;min-height:36px"><input type="checkbox" id="nu_admin" ${!hasDir() ? "checked" : ""}> Administrator</label></div>
   <div class="toolbar"><button class="btn pri" data-act="userAdd">Add person</button></div></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Person</th><th>Roles</th><th></th></tr></thead><tbody>
  ${U.map(([email, u]) => `<tr><td><b>${esc(u.name)}</b><div class="small mute">${esc(email)}</div></td><td>${ROLE_KEYS.map((r) => box(email, r, (u.roles || []).includes(r))).join("")}${box(email, "admin", u.admin)}</td><td><button class="btn sm danger" data-act="userDel" data-v="${esc(email)}">Remove</button></td></tr>`).join("") || `<tr><td colspan="3" class="mute">No users yet.</td></tr>`}
  </tbody></table></div>
  <details class="card" style="margin-top:16px"><summary style="cursor:pointer;font-weight:700;min-height:32px">Access change log</summary><ul class="hist">${((dir && dir.log) || []).slice().reverse().slice(0, 100).map((x) => `<li><b>${esc(x.what)}</b> · ${esc(x.byName)} · ${esc(fmtTime(x.at))}</li>`).join("") || "<li class='mute'>No changes yet.</li>"}</ul></details>`;
}
async function saveDir(next, what) {
  const lastAdmin = Object.values(next.users).some((u) => u.admin);
  if (Object.keys(next.users).length && !lastAdmin) { toast("Keep at least one administrator."); render(); return false; }
  next.log = [...((dir && dir.log) || []), { at: new Date().toISOString(), by: actorId(), byName: actorName(), what }].slice(-500);
  try { await Store.set("config/users", next); dir = next; syncAccess(); render(); toast(what + "."); return true; }
  catch (e) { toast(e && e.code === "invalid_argument" ? "Only administrators can change users." : "Couldn't save the change."); return false; }
}


/* ======================= bank-level (programme) controls ======================= */
let prog = { ctrl: {}, audit: [] };
const progSave = { t: 0, dirty: false, busy: false };
const progFor = (a) => (a && a.status === "Approved" && a.progSnapshot ? a.progSnapshot : (prog && prog.ctrl) || {});
const TRACKS = { E: ["Enterprise controls", "Tested once for the whole bank: governance, policies, frameworks, standards and programmes."], C: ["Baseline controls", "Common processes that run the same way for every AI use case, so they are tested once at programme level."], A: ["Evidenced by assessments", "Controls that completing a Vigilanza assessment itself satisfies, such as identifying the use case and assessing its risk materiality."] };
const EVIDENCED_BY = {
  "AIRM-2.2(b)-D1": "Step 3 calibrates the applicable risks and Step 4 selects the controls to test from the use case's risk materiality.",
  "AIRM-FN12": "Steps 2 to 4 decide which life cycle controls apply to the use case and how deeply they are tested.",
  "AIRM-4.3-D1": "Creating the assessment records the use case and reports it to the designated control function.",
  "AIRM-4.7-D1": "Use case details (name, inventory ID, owner, third-party status) and the assessment results are kept with each assessment.",
  "AIRM-4.10-D1": "Step 1 applies the bank's materiality methodology to the use case.",
  "AIRM-FN26": "Step 2 asks about dependencies on other AI systems or models.",
  "AIRM-4.11": "Steps 1 to 5 assess inherent and residual risk materiality; Step 5 records risk appetite and the next review date.",
  "AIRM-4.11-D1": "Step 5 records residual risk, the risk appetite decision and the next review date before approval.",
  "AIRM-4.12(a)": "Step 1 Impact questions.",
  "AIRM-4.12(b)": "Step 1 Complexity questions.",
  "AIRM-4.12(c)": "Step 1 Reliance questions.",
  "AIRM-4.13-D1": "The business user completes Steps 1 and 2 and sends the assessment for testing, recorded in the history.",
  "AIRM-5.2": "The assessment scales testing depth to materiality and records residual risk against appetite.",
  "AIRM-5.11-D1": "Step 5 records whether residual risk is within the bank's risk appetite and who approved it.",
};
function progTouch() {
  progSave.dirty = true; clearTimeout(progSave.t);
  progSave.t = setTimeout(async () => {
    if (progSave.busy) return progTouch();
    progSave.busy = true; progSave.dirty = false;
    try { prog.updatedAt = new Date().toISOString(); await Store.set("programme/controls", prog); toast("Saved."); }
    catch (e) { toast(e && e.code === "invalid_argument" ? "Your access doesn't allow saving bank-level results." : "Couldn't save. Retrying…"); progSave.dirty = true; }
    finally { progSave.busy = false; }
  }, 700);
}
function progAudit(id, f, from, to) {
  const L = (prog.audit ||= []), now = Date.now(), field = ctrlLabel(id, f), last = L[L.length - 1];
  if (last && last.field === field && last.by === actorId() && now - Date.parse(last.at) < 60000) { last.to = String(to || ""); last.at = new Date(now).toISOString(); return; }
  if (String(from || "") === String(to || "")) return;
  L.push({ at: new Date(now).toISOString(), by: actorId(), byName: actorName(), role, field, from: String(from || "").slice(0, 300), to: String(to || "").slice(0, 300) });
  if (L.length > 3000) L.splice(0, L.length - 3000);
}
const masBlock = (x) => `<details class="why" style="margin-left:0"><summary>MAS AIRMG paragraph ${esc(x.ref)}: source text</summary><blockquote>${esc(x.mas)}</blockquote></details>`;
// One control card, used by the assessment (kind "c") and by bank-level testing (kind "p")
function ctlCard(c, x, r, open, locked, kind, extraDl) {
  const b = kind === "p" ? "pbind" : "cbind", tx = kind === "p" ? "ptext" : "ctext", k = kind + "_" + cls(c.id);
  const sel = (field, val) => `<select id="${field}_${k}" data-${b}="${esc(c.id)}|${field}" ${dis(locked)}><option value="">Not recorded</option>${RATINGS.map((o) => `<option ${val === o ? "selected" : ""}>${o}</option>`).join("")}</select>`;
  return `<div class="ctl" id="ctl_${cls(c.id)}"><button type="button" class="ctl-h" data-act="${kind === "p" ? "toggleP" : "toggleC"}" data-id="${esc(c.id)}" aria-expanded="${open}"><span><span class="ctl-id">${esc(c.id)}</span><br><span class="small mute">${esc(x.owner)}</span></span><span class="ctl-req">${esc(x.stmt)}</span>${rateChip(c.rating)}</button>
    ${open ? `<div class="ctl-b"><p><b>${esc(x.stmt)}</b></p>${masBlock(x)}
      <dl class="dl small" style="margin-top:10px">${extraDl || ""}<dt>Control level</dt><dd>${esc(x.level)} · applies to ${esc(x.appliesTo)}</dd><dt>Life cycle</dt><dd>${esc(x.stages)}</dd><dt>MAS reference</dt><dd>Paragraph ${esc(x.ref)} (${esc(x.type.toLowerCase())})</dd></dl>
      <h3 style="margin:14px 0 6px">Test steps</h3><div class="steps">${esc(x.steps)}</div>
      <div class="form2" style="margin-top:14px">
        <div class="field"><label for="design_${k}">Design effectiveness</label>${sel("design", r.design)}<span class="hint">${esc(D.method.effMeaning[r.design] || "Is the control designed to address the risk?")}</span></div>
        <div class="field"><label for="operating_${k}">Operating effectiveness</label>${sel("operating", r.operating)}<span class="hint">${esc(D.method.effMeaning[r.operating] || "Did it work in practice over the period tested?")}</span></div>
        <div class="field"><label for="reviewer_${k}">Tested by</label><input id="reviewer_${k}" data-${tx}="${esc(c.id)}|reviewer" value="${esc(r.reviewer)}" ${dis(locked)}></div>
        <div class="field"><label for="date_${k}">Date tested</label><input type="date" id="date_${k}" data-${tx}="${esc(c.id)}|date" value="${esc(r.date)}" ${dis(locked)}></div>
        <div class="field" style="grid-column:1/-1"><label for="evidence_${k}">Evidence and comments</label><span class="hint">What you looked at: documents, samples, system screens, interviews.</span><textarea class="note" rows="2" id="evidence_${k}" data-${tx}="${esc(c.id)}|evidence" ${dis(locked)}>${esc(r.evidence)}</textarea></div>
        <div class="field" style="grid-column:1/-1"><label for="link_${k}">Evidence link</label><span class="hint">A link to where the evidence is stored, for example SharePoint.</span><input type="url" id="link_${k}" placeholder="https://" data-${tx}="${esc(c.id)}|link" value="${esc(r.link)}" ${dis(locked)}>${/^https:\/\//.test(r.link || "") ? `<a class="small" href="${esc(r.link)}" target="_blank" rel="noopener">Open evidence link</a>` : ""}</div>
        <div class="field" style="grid-column:1/-1"><label for="finding_${k}">Finding and remediation</label><span class="hint">If the control is not fully effective: what is wrong, the fix, the owner and the due date.</span><textarea class="note" rows="2" id="finding_${k}" data-${tx}="${esc(c.id)}|finding" ${dis(locked)}>${esc(r.finding)}</textarea></div>
      </div>
      <div class="toolbar" style="margin-top:12px"><button class="btn sm pri" data-act="${kind === "p" ? "nextP" : "nextC"}" data-id="${esc(c.id)}">Save and open next control</button><button class="btn sm" data-act="${kind === "p" ? "toggleP" : "toggleC"}" data-id="${esc(c.id)}">Close</button></div>
    </div>` : ""}</div>`;
}
function viewProgramme() {
  const f = ui.pf, q = f.q.toLowerCase(), T = TRACKS[f.track], res = prog.ctrl || {};
  const R = Eng.run(D, M, { ctrl: {}, prog: res, mat: {}, appl: {} });
  const byId = Object.fromEntries(R.ctrls.map((c) => [c.id, c]));
  const all = D.controls.filter((x) => x.track === f.track);
  const rows = all.filter((x) => ui.popen.has(x.id) || (!f.owner || x.owner === f.owner) && (!f.status || byId[x.id].rating === f.status) && (!q || (x.id + " " + x.stmt + " " + x.mas + " " + x.owner).toLowerCase().includes(q)));
  const canTest = role === "tester" && !readOnly && myRoles().includes("tester");
  const n = (t) => D.controls.filter((x) => x.track === t).length;
  const rated = (t) => D.controls.filter((x) => x.track === t && !["Not Tested", "Evidenced"].includes(byId[x.id].rating)).length;
  const owners = [...new Set(all.map((x) => x.owner))].sort();
  const approved = list.filter((x) => !x.data.archived && x.data.status === "Approved").length;
  const linkedRisks = (id) => D.mapping.filter((m) => m.control === id).map((m) => m.risk);
  const body = f.track === "A"
    ? rows.map((x) => `<div class="card" style="margin-bottom:8px"><div class="q-h"><span class="ctl-id">${esc(x.id)}</span><span style="flex:1"><b>${esc(x.stmt)}</b></span><span class="chip st-Approved">Evidenced</span></div>
        <p class="small" style="margin:8px 0 4px"><b>How Vigilanza evidences it:</b> ${esc(EVIDENCED_BY[x.id] || "Completing and approving the assessment.")}</p>${masBlock(x)}</div>`).join("")
    : rows.map((x) => { const lr = linkedRisks(x.id); return ctlCard(byId[x.id], x, res[x.id] || {}, ui.popen.has(x.id), !canTest, "p", `<dt>Feeds into</dt><dd>${lr.length ? `Residual risk of every assessment where ${esc(lr.join(", "))} applies` : "Not linked to a MindForge risk; tested for MAS compliance only"}</dd>`); }).join("");
  return `<h1>Bank-level controls</h1>
  <p class="lead mute">These controls are not tested inside each assessment. Enterprise and baseline controls are tested once for the whole bank, and their latest results feed into the residual risk of every assessment they relate to. Some controls are met by completing the assessment itself.</p>
  <div class="kpis"><div class="kpi"><div class="fig-num">${rated("E")}/${n("E")}</div><div class="l">Enterprise controls rated</div></div><div class="kpi"><div class="fig-num">${rated("C")}/${n("C")}</div><div class="l">Baseline controls rated</div></div><div class="kpi"><div class="fig-num">${n("A")}</div><div class="l">Evidenced by assessments</div></div><div class="kpi"><div class="fig-num">${approved}</div><div class="l">Approved assessments as evidence</div></div></div>
  <div class="tabs" role="group" aria-label="Control group">${Object.keys(TRACKS).map((t) => `<button type="button" data-act="ptrack" data-v="${t}" aria-pressed="${f.track === t}">${TRACKS[t][0]} · ${n(t)}</button>`).join("")}</div>
  <p class="mute">${esc(T[1])}</p>
  ${f.track !== "A" && !canTest ? `<div class="banner info">Act as a Control tester to record results here. Everyone can read them.</div>` : ""}
  <div class="toolbar"><input id="pf_q" type="search" placeholder="Search control ID or text" value="${esc(f.q)}" data-pf="q" aria-label="Search controls">
   <select id="pf_owner" data-pf="owner" aria-label="Owner"><option value="">All owners</option>${owners.map((o) => `<option ${f.owner === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
   ${f.track !== "A" ? `<select id="pf_status" data-pf="status" aria-label="Result"><option value="">Any result</option>${RATINGS.map((r) => `<option ${f.status === r ? "selected" : ""}>${r}</option>`).join("")}</select>` : ""}</div>
  <p class="small mute">${rows.length} of ${all.length} controls shown.</p>
  ${body || `<div class="card empty mute">No controls match.</div>`}
  ${f.track !== "A" ? `<details class="card" style="margin-top:16px"><summary style="cursor:pointer;font-weight:700;min-height:32px">Change log for bank-level testing (${(prog.audit || []).length})</summary><ul class="hist">${(prog.audit || []).slice().reverse().slice(0, 100).map((x) => `<li><b>${esc(x.field)}</b>: ${esc(x.from) || "–"} → ${esc(x.to) || "–"} · ${esc(x.byName)} · ${esc(fmtTime(x.at))}</li>`).join("") || "<li class='mute'>No changes yet.</li>"}</ul></details>` : ""}`;
}

/* ======================= state ======================= */
let D, DEF, M, Eng = window.AIRMEngine;
let db = null, user = null, downloads = null, me = null, canEdit = false, readOnly = false;
let list = [], listLoaded = false, listNote = "";
let cur = null; // {id, a, c, unsubA, unsubC}
const names = {};
const ui = { auditAll: false, step: 0, dim: "Impact", cf: { scope: "in", owner: "", status: "", q: "" }, open: new Set(), pf: { track: "E", q: "", owner: "", status: "" }, popen: new Set(), homeQ: "", homeS: "" };
const save = { a: { t: 0, busy: false, again: false, dirty: false }, c: { t: 0, busy: false, again: false, dirty: false }, state: "" };
let role = lsGet("airm.role", "business");

/* ======================= store ======================= */
const Local = {
  key: (p) => "airm.db." + p,
  subs: {},
  emit(prefix) { (this.subs[prefix] || []).forEach((f) => f()); },
  list(col) { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(this.key(col + "/"))) { const v = JSON.parse(localStorage.getItem(k)); if (v) out.push({ id: k.split("/").pop(), data: v }); } } } catch {} return out; },
  all() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("airm.db.")) continue;
      const path = key.slice("airm.db.".length), slash = path.indexOf("/");
      if (slash < 1 || slash === path.length - 1) continue;
      let body;
      try { body = JSON.parse(localStorage.getItem(key)); }
      catch (error) { throw new Error("Couldn't read saved browser data at " + path + ": " + error.message); }
      if (body && typeof body === "object") out.push({ collection: path.slice(0, slash), document_id: path.slice(slash + 1), body });
    }
    return out;
  },
};
const hasRemoteSession = () => !!authClient && !!session && !session.demo;
const privateCollections = new Set(["assessments", "controlResults"]);
const remoteDocumentId = (collection, documentId) => privateCollections.has(collection) && session
  ? session.id + "/" + documentId
  : documentId;
const storeError = (error) => {
  const result = new Error(error && error.message ? error.message : "Supabase data request failed.");
  result.code = error && error.code === "42501" ? "invalid_argument" : error && error.code;
  return result;
};
const Store = {
  subscribeList(col, cb) {
    if (db) {
      const t = setTimeout(() => { listNote = "The saved assessments can't be reached yet. Check your connection."; render(); }, 10000);
      return db.collection(col).onSnapshot((snap) => { if (!snap.metadata.fromCache) { clearTimeout(t); listNote = ""; } cb(snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, data: d.data() }))); },
        (e) => { clearTimeout(t); listNote = "Couldn't load saved assessments (" + e.code + ")."; cb([]); });
    }
    if (hasRemoteSession()) {
      let active = true;
      const prefix = session.id + "/";
      const refresh = async () => {
        try {
          const { data, error } = await authClient.from("vigilanza_documents")
            .select("document_id, body").eq("collection", col).order("updated_at", { ascending: false });
          if (!active) return;
          if (error) {
            listNote = "Couldn't load saved assessments (" + error.message + ").";
            cb([]);
            return;
          }
          listNote = "";
          cb((data || [])
            .filter((row) => !privateCollections.has(col) || row.document_id.startsWith(prefix))
            .map((row) => ({ id: privateCollections.has(col) ? row.document_id.slice(prefix.length) : row.document_id, data: row.body })));
        } catch (error) {
          if (!active) return;
          listNote = "Couldn't load saved assessments (" + (error.message || "network error") + ").";
          cb([]);
        }
      };
      const channel = authClient.channel("documents-list-" + col + "-" + Math.random().toString(36).slice(2))
        .on("postgres_changes", { event: "*", schema: "public", table: "vigilanza_documents", filter: "collection=eq." + col }, refresh)
        .subscribe((status) => {
          if (active && (status === "CHANNEL_ERROR" || status === "TIMED_OUT")) {
            listNote = "Live updates aren't available. Reload to check for changes.";
            render();
          }
        });
      const timer = setTimeout(() => {
        if (active && !listLoaded) { listNote = "Your assessments are taking longer than expected to load."; render(); }
      }, 10000);
      const done = () => clearTimeout(timer);
      refresh().then(done, (error) => {
        if (!active) return;
        done(); listNote = "Couldn't load saved assessments (" + error.message + ")."; cb([]);
      });
      return () => { active = false; done(); authClient.removeChannel(channel); };
    }
    const f = () => cb(Local.list(col)); (Local.subs[col] ||= []).push(f); f(); return () => {};
  },
  subscribeDoc(path, cb) {
    if (db) return db.doc(path).onSnapshot((s) => cb(s.exists ? s.data() : null, s.metadata), () => cb(null, {}));
    const col = path.split("/")[0], f = () => cb(lsGet(Local.key(path), null), {});
    if (hasRemoteSession()) {
      const documentId = remoteDocumentId(col, path.slice(path.indexOf("/") + 1));
      let active = true;
      const refresh = async () => {
        try {
          const { data, error } = await authClient.from("vigilanza_documents")
            .select("body").eq("collection", col).eq("document_id", documentId).maybeSingle();
          if (!active) return;
          cb(error ? null : data ? data.body : null, error ? { error } : { fromCache: false });
        } catch (error) {
          if (active) cb(null, { error });
        }
      };
      const channel = authClient.channel("document-" + col + "-" + documentId + "-" + Math.random().toString(36).slice(2))
        .on("postgres_changes", { event: "*", schema: "public", table: "vigilanza_documents", filter: "collection=eq." + col }, (event) => {
          const row = event.new && event.new.document_id ? event.new : event.old;
          if (row && row.document_id === documentId) refresh();
        })
        .subscribe();
      refresh();
      return () => { active = false; authClient.removeChannel(channel); };
    }
    (Local.subs[col] ||= []).push(f); f(); return () => { Local.subs[col] = (Local.subs[col] || []).filter((x) => x !== f); };
  },
  async get(path) {
    if (db) { const s = await db.doc(path).get(); return s.exists ? s.data() : null; }
    if (hasRemoteSession()) {
      const [collection, ...parts] = path.split("/"), documentId = remoteDocumentId(collection, parts.join("/"));
      const { data, error } = await authClient.from("vigilanza_documents")
        .select("body").eq("collection", collection).eq("document_id", documentId).maybeSingle();
      if (error) throw storeError(error);
      return data ? data.body : null;
    }
    return lsGet(Local.key(path), null);
  },
  async set(path, data) {
    if (db) return db.doc(path).set(data);
    if (hasRemoteSession()) {
      const [collection, ...parts] = path.split("/"), documentId = remoteDocumentId(collection, parts.join("/"));
      const table = authClient.from("vigilanza_documents");
      const { data: existing, error: readError } = await table.select("document_id")
        .eq("collection", collection).eq("document_id", documentId).maybeSingle();
      if (readError) throw storeError(readError);
      if (existing) {
        const { data: updated, error } = await table.update({ body: data })
          .eq("collection", collection).eq("document_id", documentId).select("document_id").maybeSingle();
        if (error) throw storeError(error);
        if (!updated) throw new Error("The shared record could not be updated. Reload and try again.");
      } else {
        const { error } = await table.insert({ collection, document_id: documentId, body: data });
        if (error) throw storeError(error);
      }
      return;
    }
    try { localStorage.setItem(Local.key(path), JSON.stringify(data)); } catch (e) { throw { code: "quota_exceeded", message: "Browser storage is full." }; }
    Local.emit(path.split("/")[0]);
  },
  async del(path) {
    if (db) return db.doc(path).delete();
    if (hasRemoteSession()) {
      const [collection, ...parts] = path.split("/"), documentId = remoteDocumentId(collection, parts.join("/"));
      const { error } = await authClient.from("vigilanza_documents").delete()
        .eq("collection", collection).eq("document_id", documentId);
      if (error) throw storeError(error);
      return;
    }
    try { localStorage.removeItem(Local.key(path)); } catch {}
    Local.emit(path.split("/")[0]);
  },
};
let dataUnsubs = [];
let dataSubscriptionsStarted = false;
function stopDataSubscriptions() {
  dataUnsubs.forEach((unsubscribe) => unsubscribe());
  dataUnsubs = [];
  dataSubscriptionsStarted = false;
  if (cur) {
    cur.unsubA && cur.unsubA(); cur.unsubC && cur.unsubC(); cur = null;
  }
  ["a", "c"].forEach((kind) => { clearTimeout(save[kind].t); save[kind].dirty = false; });
}
function startDataSubscriptions() {
  if (dataSubscriptionsStarted || !session) return;
  dataSubscriptionsStarted = true;
  dataUnsubs = [
    Store.subscribeDoc("config/method", (data) => {
      methodCfg = data || null;
      if (data && data.method) { M = { ...clone(DEF), ...clone(data.method) }; if (location.hash !== "#settings" || !proposal) draftM = null; }
      render();
    }),
    Store.subscribeDoc("config/methodProposal", (data) => {
      proposal = data && data.method ? data : null;
      if (location.hash === "#settings") draftM = null;
      render();
    }),
    Store.subscribeDoc("programme/controls", (data) => {
      if (progSave.dirty || progSave.busy) return;
      prog = data && data.ctrl ? data : { ctrl: {}, audit: [] };
      if (location.hash === "#programme" || cur) render(true);
    }),
    Store.subscribeDoc("config/users", (data, meta) => {
      if (meta && meta.error) {
        listNote = "Couldn't load workspace roles (" + meta.error.message + ").";
        syncAccess(); render(); return;
      }
      listNote = "";
      dir = data && data.users ? data : null;
      syncAccess(); refreshLocalMigration(); render();
    }),
    Store.subscribeList("assessments", (rows) => {
      list = rows; listLoaded = true; if (!cur) render();
    }),
  ].filter(Boolean);
  refreshLocalMigration();
}
let localMigrationCount = 0;
let localMigrationError = "";
function refreshLocalMigration() {
  localMigrationCount = 0; localMigrationError = "";
  if (!hasRemoteSession() || lsGet("airm.supabase.migrationComplete", 0)) return;
  try { localMigrationCount = Local.all().filter((doc) => privateCollections.has(doc.collection)).length; }
  catch (error) { localMigrationError = error.message || "Couldn't inspect browser data."; }
}
async function migrateLocalData() {
  if (!hasRemoteSession()) return toast("Sign in before migrating browser data.");
  let docs;
  try { docs = Local.all(); }
  catch (error) { return toast(error.message || "Couldn't read browser data."); }
  if (!docs.length) { localMigrationCount = 0; return toast("No saved browser data was found."); }
  try {
    let imported = 0;
    for (let i = 0; i < docs.length; i += 25) {
      const { data, error } = await authClient.rpc("import_vigilanza_documents", { p_documents: docs.slice(i, i + 25) });
      if (error) throw storeError(error);
      imported += Number(data) || 0;
    }
    lsSet("airm.supabase.migrationComplete", 1);
    localMigrationCount = 0; localMigrationError = ""; render();
    toast(`Imported ${imported} records. Existing shared records were kept.`);
  } catch (error) {
    toast("Couldn't migrate browser data: " + (error.message || "Supabase returned an error."));
  }
}

/* ======================= calc helpers ======================= */
const methodFor = (a) => (a && a.status === "Approved" && a.methodSnapshot ? a.methodSnapshot : M);
function calc(a, c) { return Eng.run(D, methodFor(a), { ...a, ctrl: (c && c.ctrl) || {}, prog: progFor(a) }); }
function stepDone(R, a) {
  return [
    !!(a.header && a.header.name),
    R.s1.allOK,
    R.summary.applAnswered === R.summary.applTotal && R.summary.pendingRisks === 0,
    R.s1.allOK && R.summary.pendingRisks === 0,
    R.s1.allOK && R.summary.pendingRisks === 0,
    R.summary.inScope > 0 && R.summary.tested === R.summary.inScope,
    a.status === "Approved",
  ];
}
function summaryOf(R) {
  const tot = 21 + R.summary.applTotal + R.summary.inScope;
  const done = R.s1.answered + R.summary.applAnswered + R.summary.tested;
  return { materiality: R.s1.materiality, level: R.s1.level, residual: R.summary.residual, applicable: R.summary.applicable, inScope: R.summary.inScope, tested: R.summary.tested, progress: tot ? Math.round((done / tot) * 100) : 0 };
}
function blankAssessment(extra = {}) {
  const now = new Date().toISOString();
  return { header: { name: "", inventoryId: "", businessOwner: "", assessor: "", date: today(), thirdParty: "", description: "" }, mat: {}, matNotes: {}, appl: {}, applNotes: {}, residualInfo: {}, status: "Draft", history: [{ at: now, by: session ? actorId() : me, byName: session ? actorName() : "", role, action: "Created" }], audit: [], people: {}, methodVersion: methodVersion(), createdAt: now, updatedAt: now, createdBy: me, ...extra };
}

/* ======================= saving ======================= */
function setSaveState(s) { save.state = s; const el = $("#saveState"); if (el) el.textContent = s; }
function touch(kind) {
  if (!cur || readOnly) return;
  save[kind].dirty = true; setSaveState("Saving…");
  clearTimeout(save[kind].t); save[kind].t = setTimeout(() => flush(kind), 700);
}
async function flush(kind) {
  const S = save[kind]; if (!cur) return;
  if (S.busy) { S.again = true; return; }
  S.busy = true; S.dirty = false;
  const id = cur.id;
  try {
    if (kind === "a") { cur.a.updatedAt = new Date().toISOString(); cur.a.summary = summaryOf(calc(cur.a, cur.c)); await Store.set("assessments/" + id, cur.a); }
    else await Store.set("controlResults/" + id, cur.c);
    if (!save.a.dirty && !save.c.dirty) setSaveState("All changes saved");
  } catch (e) {
    if (e && e.code === "invalid_argument") { readOnly = true; setSaveState("View only"); toast("You can view this page but your access doesn't allow saving changes."); render(); }
    else if (e && e.code === "quota_exceeded") { setSaveState("Couldn't save"); toast("Storage is full. Delete old assessments or shorten long notes, then try again."); }
    else { setSaveState("Couldn't save, retrying…"); S.dirty = true; setTimeout(() => flush(kind), 2500 + Math.random() * 1500); }
  } finally {
    S.busy = false;
    if (S.again) { S.again = false; flush(kind); }
  }
}
// The controls change the summary on the assessment too, so save both.
function touchControls() { touch("c"); touch("a"); }
function logEvent(action, note) { cur.a.history = cur.a.history || []; cur.a.history.push({ at: new Date().toISOString(), by: actorId(), byName: actorName(), role, action, note: note || "" }); }

/* ======================= names ======================= */
async function resolveNames(ids) {
  if (!user || !user.profiles) return;
  const need = [...new Set(ids.filter((x) => x && !(x in names)))];
  if (!need.length) return;
  need.forEach((x) => (names[x] = ""));
  try { const ps = await user.profiles(need); let any = false; for (const x of need) { const n = (ps && ps[x] && ps[x].name) || ""; if (n) { names[x] = n; any = true; } } if (any) render(); } catch {}
}
const nameOf = (id) => (id && id === me ? "You" : names[id] || "Someone");

/* ======================= routing ======================= */
function route() {
  const h = location.hash.replace(/^#/, "");
  const m = h.match(/^(a[a-z0-9]+)-s([0-6])$/);
  document.querySelectorAll("[data-nav]").forEach((a) => a.removeAttribute("aria-current"));
  if (m) { if (m[2] === "4") { history.replaceState(null, "", "#" + m[1] + "-s3"); } ui.step = m[2] === "4" ? 3 : +m[2]; openAssessment(m[1]); return; }
  closeAssessment();
  const nav = ["guide", "settings", "users", "programme"].includes(h) ? h : "home";
  const el = document.querySelector(`[data-nav=${nav}]`); if (el) el.setAttribute("aria-current", "page");
  render();
}
function go(h) { if (location.hash === "#" + h) route(); else location.hash = h; }
function openAssessment(id) {
  if (cur && cur.id === id) { render(); window.scrollTo(0, 0); return; }
  closeAssessment();
  cur = { id, a: null, c: { ctrl: {} }, loaded: false };
  ui.open.clear();
  render();
  const t = setTimeout(() => { if (cur && cur.id === id && !cur.loaded) { cur.missing = "slow"; render(); } }, 10000);
  cur.unsubA = Store.subscribeDoc("assessments/" + id, (data, meta) => {
    if (!cur || cur.id !== id) return;
    if (meta && meta.error) {
      clearTimeout(t); cur.missing = "error"; cur.loadError = meta.error.message; cur.loaded = true; render(); return;
    }
    if (meta && meta.fromCache === false) clearTimeout(t);
    if (save.a.dirty || save.a.busy) return;
    if (!data) { if (meta && meta.fromCache) return; clearTimeout(t); cur.missing = "gone"; cur.loaded = true; render(); return; }
    clearTimeout(t);
    const same = cur.a && JSON.stringify(cur.a) === JSON.stringify(data);
    cur.a = clone(data); cur.loaded = true; cur.missing = "";
    resolveNames((cur.a.history || []).map((h) => h.by));
    if (!same) render(true);
  });
  cur.unsubC = Store.subscribeDoc("controlResults/" + id, (data) => {
    if (!cur || cur.id !== id || save.c.dirty || save.c.busy) return;
    const next = data ? clone(data) : { ctrl: {} }; next.ctrl ||= {};
    const same = JSON.stringify(cur.c) === JSON.stringify(next);
    cur.c = next; if (!same && cur.loaded) render(true);
  });
  window.scrollTo(0, 0);
}
function closeAssessment() {
  if (!cur) return;
  if (save.a.dirty) flush("a"); if (save.c.dirty) flush("c");
  cur.unsubA && cur.unsubA(); cur.unsubC && cur.unsubC(); cur = null;
}

/* ======================= render root ======================= */
function render(keepFocus) {
  const app = $("#app"); if (!D) return;
  const fid = keepFocus !== false && document.activeElement && document.activeElement.id;
  const h = location.hash.replace(/^#/, "");
  let html;
  if (cur) html = viewAssessment();
  else if (h === "guide") html = viewGuide();
  else if (h === "settings") html = viewSettings();
  else if (h === "users") html = viewUsers();
  else if (h === "programme") html = viewProgramme();
  else html = viewHome();
  app.innerHTML = html;
  if (fid) { const el = document.getElementById(fid); if (el) el.focus({ preventScroll: true }); }
}

/* ======================= HOME ======================= */
function viewHome() {
  const banner = !db && !hasRemoteSession() ? `<div class="banner">Supabase isn't available, so this account's assessments are saved only in this browser and won't appear on other devices until sync is restored.</div>` : "";
  const migration = localMigrationError ? `<div class="banner">Couldn't inspect saved browser data: ${esc(localMigrationError)}</div>`
    : localMigrationCount ? `<div class="banner info">Found ${localMigrationCount} assessment-related records in this browser. Import records owned by this account into your private Supabase workspace? <button class="btn sm" data-act="migrateLocal">Import my browser data</button></div>` : "";
  const q = ui.homeQ.toLowerCase();
  const rows = list.filter((x) => (!q || JSON.stringify([x.data.header?.name, x.data.header?.inventoryId, x.data.header?.businessOwner]).toLowerCase().includes(q)) && (ui.homeS === "Archived" ? !!x.data.archived : !x.data.archived && (!ui.homeS || x.data.status === ui.homeS)))
    .sort((a, b) => String(b.data.updatedAt || "").localeCompare(String(a.data.updatedAt || "")));
  const counts = STATUS.map((s) => [s, list.filter((x) => !x.data.archived && x.data.status === s).length]);
  const table = !listLoaded ? `<div class="loading">Loading saved assessments…</div>`
    : !list.length ? `<div class="card empty"><h2>No assessments yet</h2><p class="mute lead" style="margin:10px auto 18px">Start with the sample to see how a finished assessment looks, or start your own. Everything you enter is saved as you go.</p><div class="toolbar" style="justify-content:center"><button class="btn pri" data-act="new">Start a new assessment</button><button class="btn" data-act="sample">Open a sample assessment</button></div></div>`
    : `<div class="toolbar"><input id="homeQ" type="search" placeholder="Search by name, ID or owner" value="${esc(ui.homeQ)}" aria-label="Search assessments">
       <select id="homeS" aria-label="Filter by status"><option value="">All statuses</option>${[...STATUS, "Archived"].map((s) => `<option ${ui.homeS === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
       <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>AI use case</th><th>Status</th><th>Materiality</th><th>Residual risk</th><th>Progress</th><th>Updated</th><th></th></tr></thead><tbody>
       ${rows.map((x) => { const a = x.data, s = a.summary || {}; return `<tr class="click" data-open="${esc(x.id)}"><td><b>${esc(a.header?.name || "Untitled use case")}</b>${a.sample ? ` <span class="chip">Sample</span>` : ""}<div class="small mute">${esc([a.header?.inventoryId, a.header?.businessOwner].filter(Boolean).join(" · "))}</div></td>
         <td>${statusChip(a.status || "Draft")}</td><td>${tierChip(s.materiality || "Incomplete")}</td><td>${tierChip(s.residual || "Incomplete")}</td>
         <td><div class="bar" title="${s.progress || 0}% complete"><i style="width:${Math.max(0, Math.min(100, +s.progress || 0))}%"></i></div><span class="small mute">${+s.progress || 0}%</span></td>
         <td class="nowrap small">${esc(fmtDate(a.updatedAt))}</td><td><button class="btn sm" data-open="${esc(x.id)}">Open</button></td></tr>`; }).join("") || `<tr><td colspan="7" class="mute">No assessments match your search.</td></tr>`}
       </tbody></table></div>`;
  const access = session && !myRoles().length ? `<div class="banner">You're signed in as ${esc(session.email)}, but haven't been assigned a role. Ask your Vigilanza administrator to add you; your assessments stay unavailable until then.</div>` : isAdmin() && !hasDir() && !session.demo ? `<div class="banner info">No users are set up yet. <a href="#users">Set up users and roles</a> to enable access.</div>` : session && session.demo ? `<div class="banner info">Demo workspace: switch "Acting as" to play each role. Each role counts as a different person, so segregation of duties still applies.</div>` : "";
  return `${banner}${access}${migration}${listNote ? `<div class="banner">${esc(listNote)}</div>` : ""}
  <section class="hero">
    <div><h1>Assess an AI use case against the MAS AI risk guidelines</h1>
      <p class="lead mute">Answer plain questions about the AI, and the portal works out its materiality, the risks that apply, the controls to test and the residual risk. It follows the AI Risk Control Testing Sheet step for step.</p>
      <div class="toolbar"><button class="btn pri" data-act="new">Start a new assessment</button><button class="btn" data-act="sample">Open a sample</button><a class="btn ghost" href="#guide">How it works</a></div>
      <p class="small mute">You are acting as <b>${esc(ROLES[role].name)}</b>. ${esc(ROLES[role].does)}</p></div>
    <div class="hero-pic" aria-label="The five steps">
      <div class="small" style="opacity:.75">Five steps for each AI use case</div>
      <div class="flow">${[["1", "Materiality"], ["2", "Risk questions"], ["3", "Risks and inherent rating"], ["4", "Test controls"], ["5", "Residual risk"]].map(([n, t]) => `<div><b>${n}</b><span>${t}</span></div>`).join("")}</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:14px;margin-top:6px">${counts.filter(([, n]) => n).map(([s, n]) => `<span><b class="fig-num" style="font-size:26px">${n}</b> ${esc(s.toLowerCase())}</span>`).join("") || `<span style="opacity:.75">Your assessments will be counted here.</span>`}</div>
    </div>
  </section>
  <div class="sec-h"><h2>Assessments</h2><span class="small mute">${list.length} saved</span></div>
  ${table}`;
}

/* ======================= ASSESSMENT ======================= */
function viewAssessment() {
  if (!cur.loaded) return cur.missing === "slow" ? `<div class="banner">This assessment can't be reached yet. Check your connection; it will appear as soon as it loads.</div>` : `<div class="loading">Opening assessment…</div>`;
  if (cur.missing === "error") return `<div class="card empty"><h2>Couldn't load this assessment</h2><p class="mute">${esc(cur.loadError || "Check your connection and access, then try again.")}</p><a class="btn pri" href="#home">Back to assessments</a></div>`;
  if (cur.missing === "gone" || !cur.a) return `<div class="card empty"><h2>This assessment was not found</h2><p class="mute">It may have been deleted.</p><a class="btn pri" href="#home">Back to assessments</a></div>`;
  const a = cur.a, R = calc(a, cur.c), done = stepDone(R, a);
  const locked = a.status === "Approved" || readOnly || !!a.archived;
  const canArchive = role === "reviewer" || isAdmin();
  const body = [stepDetails, step1, step2, step3, step3, step5, step6][ui.step](a, R, locked);
  return `<div class="ahead"><div><a href="#home" class="small">← All assessments</a><h1>${esc(a.header?.name || "Untitled use case")}</h1>
      <div class="toolbar" style="margin:6px 0 0">${statusChip(a.status)}${a.archived ? `<span class="chip">Archived</span>` : ""}${a.sample ? `<span class="chip">Sample</span>` : ""}<span class="chip" title="Method version">Method ${esc(vlabel(a.status === "Approved" && a.methodVersion ? a.methodVersion : methodVersion()))}</span><span class="saving" id="saveState" aria-live="polite">${esc(save.state)}</span></div></div>
    <div class="toolbar" style="margin:0">
      <button class="btn sm" data-act="xlsx" ${downloads ? "" : "disabled title='Downloads are not available in this view'"}>Excel workbook</button>
      <button class="btn sm" data-act="pdf" ${downloads ? "" : "disabled title='Downloads are not available in this view'"}>PDF summary</button>
      <button class="btn sm" data-act="copyA">Duplicate</button>
      ${a.archived ? `<button class="btn sm" data-act="restore" ${readOnly || !canArchive ? "disabled" : ""}>Restore</button>${isAdmin() ? `<button class="btn sm danger" data-act="del">Delete permanently</button>` : ""}` : `<button class="btn sm" data-act="archive" ${readOnly || !canArchive ? "disabled" : ""}>Archive</button>`}</div></div>
  ${a.archived ? `<div class="banner info">Archived by ${esc(a.archived.name)} on ${esc(fmtDate(a.archived.at))}. It is read-only and hidden from the main list. Restore it to make changes.</div>` : ""}
  ${a.status === "Approved" && !readOnly && !a.archived ? `<div class="banner info">This assessment is approved, so it is locked and uses the method values that applied when it was approved. A reviewer can reopen it on Step 5.</div>` : ""}
  ${readOnly ? `<div class="banner">You can view this assessment, but your access doesn't allow changes.</div>` : ""}
  <div class="alay">
    <nav class="rail" aria-label="Steps">${STEPS.map((s) => `<a href="#${cur.id}-s${s.n}" ${ui.step === s.n ? 'aria-current="step"' : ""} class="${done[s.n] ? "done" : ""}"><span class="n">${done[s.n] ? "✓" : s.d}</span><span><span class="t">${s.t}</span><br><span class="s">${s.s}</span>${ROLES[role].steps.includes(s.n) ? `<br><span class="who">Your step</span>` : ""}</span></a>`).join("")}</nav>
    <section id="stepBody" aria-live="off">${body}${navButtons()}</section>
    <aside class="side" id="side">${sidePanel(a, R)}</aside>
  </div>`;
}
function navButtons() {
  const i = STEPS.findIndex((s) => s.n === ui.step), p = STEPS[i - 1], n = STEPS[i + 1];
  return `<div class="toolbar" style="justify-content:space-between;margin-top:26px">${p ? `<a class="btn" href="#${cur.id}-s${p.n}">← ${p.t}</a>` : "<span></span>"}${n ? `<a class="btn pri" href="#${cur.id}-s${n.n}">Next: ${n.t} →</a>` : ""}</div>`;
}
function sidePanel(a, R) {
  const s = R.summary;
  return `<div class="verdict"><div class="lbl">Residual risk</div><div class="big tierword ${esc(s.residual)}">${esc(s.residual)}</div>
    <div class="row"><span>Inherent materiality</span><b class="tierword ${esc(R.s1.materiality)}">${esc(R.s1.materiality)}</b></div>
    <div class="row"><span>Level of assessment</span><b>${esc(R.s1.level)}</b></div>
    <div class="row"><span>Risks that apply</span><b>${s.applicable} of 41${s.pendingRisks ? ` (+${s.pendingRisks} pending)` : ""}</b></div>
    <div class="row"><span>High or Critical inherent</span><b>${s.highCrit}</b></div>
    <div class="row"><span>Controls tested</span><b>${s.tested} of ${s.inScope}</b></div></div>
   <div class="panel small"><b>What to do next</b><p>${esc(nextHint(a, R))}</p></div>`;
}
function nextHint(a, R) {
  const s = R.summary;
  if (!a.header?.name) return "Give the use case a name on the details step so others can find it.";
  if (!R.s1.allOK) return `Answer the materiality questions: ${R.s1.answered} of 21 done.`;
  if (s.applAnswered < s.applTotal || s.pendingRisks) return `Answer the risk applicability questions: ${s.applAnswered} of ${s.applTotal} done.`;
  if (a.status === "Draft" || a.status === "Returned") return "Steps 1 and 2 are complete. The business user can now send the assessment for control testing on Step 5.";
  if (s.tested < s.inScope) return `Test the in-scope controls on Step 4: ${s.tested} of ${s.inScope} rated. Untested controls count as Not Effective.`;
  if (a.status === "Ready for testing") return "All controls are rated. The tester can now send the assessment for review on Step 5.";
  if (a.status === "Ready for review") return "The reviewer checks the residual rating, confirms risk appetite and approves on Step 5.";
  if (a.status === "Approved") return "Approved. Download the Excel or PDF for your records.";
  return "";
}
function about(key, title, html) {
  const seen = lsGet("airm.about", {}); const open = !seen[key];
  return `<details class="about" data-about="${key}" ${open ? "open" : ""}><summary>${title}</summary>${html}</details>`;
}
const dis = (locked) => (locked ? "disabled" : "");

/* ---------- step 0 ---------- */
function stepDetails(a, R, locked) {
  const h = a.header || {};
  const f = (k, label, hint, type = "text") => `<div class="field"><label for="h_${k}">${label}</label>${hint ? `<span class="hint">${hint}</span>` : ""}<input id="h_${k}" type="${type}" data-bind="header.${k}" value="${esc(h[k])}" ${dis(locked)}></div>`;
  const U = Object.entries(dirUsers());
  const pick = (k, r, label) => `<div class="field"><label for="h_${k}">${label}</label><span class="hint">${U.length ? "Only this person can do that step" : "Add users on the Users page to assign people"}</span><select id="h_${k}" data-bind="header.${k}" ${dis(locked || !U.length)}><option value="">Anyone with the role</option>${U.filter(([, u]) => (u.roles || []).includes(r)).map(([e, u]) => `<option value="${esc(e)}" ${lc(h[k]) === e ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></div>`;
  return `${about("s0", "About this step: who and what", `<p><b>Who:</b> the business user who owns the AI use case. <b>Time:</b> about 2 minutes.</p><p>Give the use case a clear name and owner. One assessment covers one AI use case. If you assess the same AI again later, use <b>Duplicate</b> at the top and update the answers.</p>`)}
  <h2>Use case details</h2><p class="mute">These appear at the top of the Excel and PDF exports.</p>
  <div class="card form2" style="margin-top:12px">
    ${f("name", "AI use case name", "For example: Customer service chatbot")}
    ${f("inventoryId", "Inventory ID", "The ID in your AI inventory, if there is one")}
    ${f("businessOwner", "Business owner", "Person or role accountable for the use case")}
    ${f("assessor", "Assessor", "Who is completing this assessment")}
    ${f("date", "Assessment date", "", "date")}
    <div class="field"><label for="h_thirdParty">Third-party AI?</label><span class="hint">Is the AI or its model bought, licensed or hosted by a vendor?</span>
      <select id="h_thirdParty" data-bind="header.thirdParty" ${dis(locked)}><option value="">Choose</option>${["Y", "N"].map((v) => `<option value="${v}" ${h.thirdParty === v ? "selected" : ""}>${v === "Y" ? "Yes" : "No"}</option>`).join("")}</select></div>
    ${pick("assignTester", "tester", "Assigned control tester")}
    ${pick("assignReviewer", "reviewer", "Assigned reviewer (2nd line)")}
    <div class="field" style="grid-column:1/-1"><label for="h_description">What does the AI do?</label><span class="hint">Two or three sentences in plain language. This is for reviewers and is not scored.</span>
      <textarea id="h_description" class="note" rows="3" data-bind="header.description" ${dis(locked)}>${esc(h.description)}</textarea></div>
  </div>`;
}

/* ---------- step 1 ---------- */
function step1(a, R, locked) {
  const dims = ["Impact", "Complexity", "Reliance"];
  const dq = D.questions.filter((q) => q.dim === ui.dim);
  const qr = Object.fromEntries(R.s1.qs.map((q) => [q.id, q]));
  const Mx = methodFor(a);
  const dimHelp = { Impact: "How bad the consequences would be if the AI failed or performed poorly.", Complexity: "How likely failures are and how hard they are to spot, given the technology and data.", Reliance: "How much the outcome depends on the AI without a person correcting it." };
  return `${about("s1", "About this step: materiality", `<p><b>Who:</b> the business user, with help from the AI developer if needed. <b>Time:</b> 15 to 25 minutes.</p>
    <ul><li>There are 21 questions in three groups: <b>Impact</b> (8), <b>Complexity</b> (7) and <b>Reliance</b> (6).</li>
    <li>Pick the option that best describes the use case today. Where it says <b>select all that apply</b>, tick every option that fits; the highest one counts.</li>
    <li>Open <b>Why this question?</b> to see the MAS guideline text and how the scoring was set.</li>
    <li>Not sure between two options? Choose the higher one and explain in the comments box.</li></ul>
    <p>The result is the <b>inherent risk materiality</b> (Low to Critical) and the <b>level of assessment</b> needed, shown on the right as you go.</p>`)}
  <h2>Step 1: Materiality</h2>
  <div class="tabs" role="group" aria-label="Question group" style="margin-top:12px">${dims.map((d) => { const x = R.s1.dims[d]; return `<button type="button" data-act="dim" data-v="${d}" aria-pressed="${ui.dim === d}">${d} · ${x.done} of ${x.total}</button>`; }).join("")}</div>
  <p class="mute">${esc(dimHelp[ui.dim])} Weight in the overall score: ${esc(Mx.dimWeights[ui.dim])}%.</p>
  ${dq.map((q) => { const r = qr[q.id]; return `<div class="q ${r.ok ? "okq" : ""}">
    <div class="q-h"><span class="q-id">${q.id}</span><span class="q-t">${esc(q.text)}</span>${r.ok ? `<span class="chip">Score ${r.score}</span>` : ""}</div>
    <div class="q-meta">${q.multi ? "Select all that apply. The highest scoring option counts." : "Choose one."} Question weight ${esc(Mx.qWeights[q.id])}%.${!r.ok && r.picked.length ? ` <b style="color:var(--high)">${esc(r.check)}</b>` : ""}</div>
    <div class="opts" role="${q.multi ? "group" : "radiogroup"}" aria-label="${esc(q.id)} options">${q.options.map((o) => { const on = r.picked.includes(o.id); return `<label class="opt ${on ? "on" : ""}"><input type="${q.multi ? "checkbox" : "radio"}" name="q_${q.id}" id="o_${cls(o.id)}" data-opt="${q.id}|${o.id}" ${on ? "checked" : ""} ${dis(locked)}><span>${esc(o.text)}</span><span class="sc">${esc(Mx.optionScores[o.id])} · ${esc(["", "Low", "Medium", "High", "Critical", "Severe"][Mx.optionScores[o.id]] || "")}</span></label>`; }).join("")}</div>
    <details class="why"><summary>Why this question?</summary><p><b>MAS reference:</b> ${esc(q.ref)}</p><blockquote>${esc(q.anchor)}</blockquote><p>${esc(q.rationale)}</p></details>
    <div class="notewrap"><textarea class="note" rows="1" id="n_${q.id}" placeholder="Evidence or comments (optional)" aria-label="Evidence or comments for ${q.id}" data-bind="matNotes.${q.id}" ${dis(locked)}>${esc((a.matNotes || {})[q.id])}</textarea></div></div>`; }).join("")}
  <div class="toolbar">${dims.filter((d) => d !== ui.dim).map((d) => `<button class="btn sm" data-act="dim" data-v="${d}">Go to ${d} questions</button>`).join("")}</div>
  <div class="sec-h"><h3>Your materiality result</h3></div>
  <div class="card"><table><thead><tr><th>Group</th><th class="num">Answered</th><th class="num">Weight</th><th class="num">Score</th><th>Tier</th></tr></thead><tbody>
  ${dims.map((d) => { const x = R.s1.dims[d]; return `<tr><td>${d}</td><td class="num">${x.done} of ${x.total}</td><td class="num">${x.weight}%</td><td class="num">${x.score ?? "–"}</td><td>${x.tier ? tierChip(x.tier) : "–"}</td></tr>`; }).join("")}
  <tr><td><b>Overall weighted score</b></td><td></td><td></td><td class="num"><b>${R.s1.overall ?? "–"}</b></td><td>${R.s1.tierName ? tierChip(R.s1.tierName) : "–"}</td></tr>
  <tr><td>Override floor</td><td colspan="4">${esc(R.s1.floorText || "–")}${R.s1.floor === 3 ? " (an Impact answer is Critical or an answer is above Critical, so the result is at least High)" : R.s1.floor === 4 ? " (a customer or regulated decision relies heavily on AI, so the result is Critical)" : ""}</td></tr>
  <tr><td><b>Inherent risk materiality</b></td><td colspan="4">${tierChip(R.s1.materiality)}</td></tr>
  <tr><td><b>Level of assessment</b></td><td colspan="4"><b>${esc(R.s1.level)}</b><div class="small mute">${esc(R.s1.involves)}</div></td></tr></tbody></table></div>`;
}

/* ---------- step 2 ---------- */
function step2(a, R, locked) {
  const res = Object.fromEntries(R.s2.map((q) => [q.id, q]));
  const rname = Object.fromEntries(D.risks.map((r) => [r.id, r.name]));
  const autos = D.applicability.filter((q) => q.auto.length), biz = D.applicability.filter((q) => !q.auto.length && !q.fixed), base = D.applicability.find((q) => q.fixed);
  const answeredBiz = biz.filter((q) => res[q.id].final).length;
  const card = (q) => { const r = res[q.id], isAuto = q.auto.length > 0; const v = r.user;
    return `<div class="q ${r.final ? "okq" : ""}">${isAuto ? `<p class="prefill">This is pre-filled based on responses from Materiality Assessment</p>` : ""}<div class="q-h"><span class="q-id">${q.id}</span><span class="q-t">${esc(q.text)}</span>${r.final ? `<span class="chip">${esc(r.final)}${r.triggered === "Yes" ? " · risks apply" : ""}</span>` : ""}</div>
    ${isAuto ? `<div class="q-meta">Filled in from Step 1 (${esc(q.how.replace("Auto: ", ""))}): <b>${esc(r.auto)}</b>${r.user ? ` · you changed it to <b>${esc(r.user)}</b>` : ""}</div>` : `<div class="q-meta">Risks apply when the answer is <b>${esc(q.trigger)}</b> or Not sure.</div>`}
    <div class="opts" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center"><div class="seg" role="group" aria-label="Answer ${q.id}">${(isAuto ? ["", "Yes", "No", "Not sure"] : ["Yes", "No", "Not sure"]).map((x) => `<button type="button" data-act="appl" data-q="${q.id}" data-v="${x}" aria-pressed="${v === x}" ${dis(locked)}>${x === "" ? "Use Step 1 answer" : x}</button>`).join("")}</div></div>
    <details class="why"><summary>Why it matters and which risks it affects</summary><p>${esc(q.why)}</p><p class="small"><b>Risks:</b> ${q.risks.map((id) => `${esc(id)} ${esc(rname[id])}`).join("; ")}</p></details></div>`; };
  return `${about("s2", "About this step: risk applicability", `<p><b>Who:</b> the business user. <b>Time:</b> about 10 minutes.</p>
    <ul><li><b>${autos.length} questions</b> are filled in from your Step 1 answers. Check them and change any that are wrong.</li>
    <li><b>${biz.length} questions</b> need your answer: Yes, No or Not sure.</li>
    <li><b>Not sure</b> is treated as "the risks apply" until someone confirms otherwise, so the assessment stays on the safe side.</li>
    <li>Six baseline risks always apply to every AI use case.</li></ul>`)}
  <h2>Step 2: Risk applicability</h2><p class="mute">${R.summary.applAnswered} of ${R.summary.applTotal} answered.</p>
  <div class="q okq"><div class="q-h"><span class="q-id">${base.id}</span><span class="q-t">${esc(base.text)}</span><span class="chip">Always applies</span></div><div class="q-meta">${esc(base.why)}</div></div>
  <div class="sec-h"><h3>Your questions</h3><span class="small mute">${answeredBiz} of ${biz.length} answered</span></div>${biz.map(card).join("")}
  <div class="sec-h"><h3>Filled in from Step 1</h3><span class="small mute">Change only if the automatic answer is wrong</span></div>${autos.map(card).join("")}`;
}

/* ---------- step 3 ---------- */
function step3(a, R) {
  const groups = [...new Set(D.risks.map((r) => r.dim))];
  const rk = Object.fromEntries(D.risks.map((r) => [r.id, r]));
  const s = R.summary, T = Eng.TIERS, Mx = methodFor(a);
  const app = R.risks.filter((r) => r.num > 0);
  const cnt = (l, i) => app.filter((r) => r.lik === l && r.impact === i).length;
  const imp = R.risks[0].impact, lb = R.risks[0].likBase;
  return `${about("s3", "About this step: applicable and inherent risks", `<p><b>Who:</b> the reviewer checks it; no input needed.</p><ul><li><b>Applicable risks.</b> The portal checks each of the 41 risks in the MindForge AI risk taxonomy. A risk <b>applies</b> when at least one Step 2 answer triggers it, and is <b>pending</b> while a linked question is unanswered.</li><li><b>Inherent risk</b> is the risk before any controls. <b>Impact level</b> comes from your Step 1 Impact score, and <b>likelihood level</b> from the average of your Complexity and Reliance scores. If ${esc(Mx.upliftAnswers)} or more Step 2 answers trigger the same risk, its likelihood goes up one level. The two levels are read off the matrix.</li></ul>`)}
  <h2>Step 3: Applicable and inherent risks</h2>
  <div class="kpis" style="margin-top:12px"><div class="kpi"><div class="fig-num">${s.applicable}</div><div class="l">Risks apply</div></div><div class="kpi"><div class="fig-num">${41 - s.applicable - s.pendingRisks}</div><div class="l">Do not apply</div></div><div class="kpi"><div class="fig-num">${s.pendingRisks}</div><div class="l">Pending answers</div></div>
   ${T.slice().reverse().map((t) => `<div class="kpi"><div class="fig-num">${app.filter((r) => r.inherent === t).length}</div><div class="l">${t} inherent</div></div>`).join("")}</div>
  ${imp == null || lb == null ? `<div class="banner">Complete Step 1 to calculate inherent risk.</div>` : ""}
  <div class="card"><h3 style="margin-bottom:4px">Where the applicable risks sit</h3><p class="small mute" style="margin:0 0 10px">Impact level ${imp ?? "–"} of 4 · likelihood base level ${lb ?? "–"} of 4. Numbers show how many applicable risks fall in each cell.</p>
   <div class="matrix" role="table" aria-label="Inherent risk matrix"><div class="ax"></div>${[1, 2, 3, 4].map((i) => `<div class="ax">Impact ${i}</div>`).join("")}
   ${[4, 3, 2, 1].map((l) => `<div class="ax" style="display:flex;align-items:center">Likelihood ${l}</div>${[1, 2, 3, 4].map((i) => { const t = Mx.matrix[l - 1][i - 1], n = cnt(l, i); return `<div class="c t-${esc(t)}" style="${n ? "" : "opacity:.55"}"><b>${n || ""}</b><span>${esc(t)}</span></div>`; }).join("")}`).join("")}</div></div>
  ${groups.map((g) => { const rs = R.risks.filter((r) => r.dim === g).slice().sort((x, y) => (y.num || 0) - (x.num || 0)); return `<div class="sec-h"><h3>${esc(g)}</h3><span class="small mute">${rs.filter((r) => r.applicable === "Yes").length} of ${rs.length} apply</span></div>
    <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Risk</th><th>Applies?</th><th>Inherent risk</th><th>Triggered by</th></tr></thead><tbody>${rs.map((r) => `<tr><td><details><summary style="cursor:pointer"><b>${esc(r.id)}</b> ${esc(r.name)}${r.abs ? ` <span class="chip">ABS top risk</span>` : ""}</summary><p class="small">${esc(rk[r.id].definition)}</p><p class="small mute">Linked questions: ${esc(r.mappedQs.join(", "))}</p>${r.num > 0 ? `<p class="small mute">How the inherent rating was worked out: ${esc(r.how)}</p>` : ""}</details></td>
      <td>${r.applicable === "Yes" ? `<span class="chip t-High">Applies</span>` : r.applicable === "Pending" ? `<span class="chip t-Medium">Pending</span>` : `<span class="chip">No</span>`}</td><td>${r.num > 0 ? tierChip(r.inherent) : `<span class="mute">–</span>`}</td><td class="small">${esc(r.by.join(", ") || "–")}</td></tr>`).join("")}</tbody></table></div>`; }).join("")}`;
}

/* ---------- step 5 ---------- */
function step5(a, R, locked) {
  const Mx = methodFor(a);
  const byC = Object.fromEntries(D.controls.map((c) => [c.id, c]));
  const app = new Set(R.risks.filter((r) => r.applicable === "Yes").map((r) => r.id));
  const rname = Object.fromEntries(D.risks.map((r) => [r.id, r.name]));
  const f = ui.cf, q = f.q.toLowerCase();
  const scopeTest = { in: (c) => c.inScope, linked: (c) => c.scope.startsWith("In scope: linked"), baseline: (c) => c.scope.startsWith("In scope: applies"), out: (c) => c.scope.startsWith("Out") || c.scope.startsWith("Pending"), all: (c) => c.track === "U" }[f.scope] || ((c) => c.inScope);
  const useN = D.controls.filter((x) => x.track === "U").length;
  const appIds = new Set(R.risks.filter((r) => r.applicable === "Yes").map((r) => r.id));
  const inh = R.ctrls.filter((c) => c.inherited && D.mapping.some((m) => m.control === c.id && appIds.has(m.risk)));
  const inhRated = inh.filter((c) => c.score > 0).length;
  const rows = R.ctrls.filter((c) => ui.open.has(c.id) || scopeTest(c) && (!f.owner || c.owner === f.owner) && (!f.status || c.rating === f.status) && (!q || (c.id + " " + byC[c.id].stmt + " " + byC[c.id].mas + " " + byC[c.id].owner).toLowerCase().includes(q)));
  const s = R.summary;
  const counts = RATINGS.map((r) => [r, R.ctrls.filter((c) => c.inScope && c.rating === r).length]);
  const owners = [...new Set(D.controls.map((c) => c.owner))].sort();
  const res = (cur.c && cur.c.ctrl) || {};
  const lv = D.method.levels[R.s1.materiality];
  const sel = (id, field, val) => `<select id="${field}_${cls(id)}" data-cbind="${esc(id)}|${field}" ${dis(locked)}><option value="">Not recorded</option>${RATINGS.map((r) => `<option ${val === r ? "selected" : ""}>${r}</option>`).join("")}</select>`;
  return `${about("s5", "About this step: control testing", `<p><b>Who:</b> the control tester, working with each control owner. <b>Time:</b> depends on the number of controls.</p>
    <ul><li>Only use-case controls are tested here: those that address an applicable risk, plus those that apply to every use case.</li><li>Enterprise and baseline controls are tested once for the whole bank on the <a href="#programme">Bank-level controls</a> page. Their latest results feed into residual risk automatically, and any not yet tested count as Not Effective. Controls met by completing this assessment are listed there too.</li>
    <li>Open a control, follow its <b>test steps</b>, then record <b>design</b> and <b>operating</b> effectiveness, the evidence you saw, and any finding with an owner and due date.</li>
    <li>If design is Not Effective, the control counts as Not Effective. A control not yet tested counts as Not Effective. Not Applicable is left out of scoring.</li>
    <li>Use the filters to see only your department's controls or only those still to test.</li></ul>`)}
  <h2>Step 4: Control testing</h2>
  ${lv ? `<div class="banner info"><b>${esc(lv.level)}.</b> ${esc(lv.involves)}</div>` : `<div class="banner">Complete Step 1 to see how deep the testing needs to be.</div>`}
  ${s.pendingScope ? `<div class="banner">${s.pendingScope} controls are waiting on unanswered Step 2 questions before their scope is known.</div>` : ""}
  <div class="card" style="margin-bottom:14px"><b>Not tested here.</b> ${inh.length} bank-level controls relate to this use case's applicable risks; ${inhRated} of them have been tested at bank level. Their results feed into residual risk, and any not yet tested count as Not Effective, as for any control. ${s.evidenced} controls are met by completing this assessment. <a href="#programme">Open bank-level controls</a></div>
  <div class="kpis"><div class="kpi"><div class="fig-num">${s.inScope}</div><div class="l">In scope (${s.linked} linked, ${s.baseline} apply to every use case)</div></div><div class="kpi"><div class="fig-num">${s.tested}</div><div class="l">Rated</div></div>
   ${counts.filter(([r]) => r !== "Not Applicable").map(([r, n]) => `<div class="kpi"><div class="fig-num">${n}</div><div class="l">${r}</div></div>`).join("")}</div>
  <div class="toolbar"><input id="cf_q" type="search" placeholder="Search control ID or text" value="${esc(f.q)}" data-cf="q" aria-label="Search controls">
   <select id="cf_scope" data-cf="scope" aria-label="Scope"><option value="in" ${f.scope === "in" ? "selected" : ""}>In scope (${s.inScope})</option><option value="linked" ${f.scope === "linked" ? "selected" : ""}>Linked to applicable risks (${s.linked})</option><option value="baseline" ${f.scope === "baseline" ? "selected" : ""}>Apply to every use case (${s.baseline})</option><option value="out" ${f.scope === "out" ? "selected" : ""}>Out of scope or pending (${s.outScope + s.pendingScope})</option><option value="all" ${f.scope === "all" ? "selected" : ""}>All use-case controls (${useN})</option></select>
   <select id="cf_owner" data-cf="owner" aria-label="Owner"><option value="">All owners</option>${owners.map((o) => `<option ${f.owner === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
   <select id="cf_status" data-cf="status" aria-label="Result"><option value="">Any result</option>${RATINGS.map((r) => `<option ${f.status === r ? "selected" : ""}>${r}</option>`).join("")}</select></div>
  <p class="small mute">${rows.length} controls shown. Select a control to open it.</p>
  ${rows.map((c) => { const x = byC[c.id]; return ctlCard(c, x, res[c.id] || {}, ui.open.has(c.id), locked, "c", `<dt>Scope</dt><dd>${esc(c.scope)}</dd><dt>Risks it addresses</dt><dd>${x.risks.length ? x.risks.map((id) => `<span class="${app.has(id) ? "" : "mute"}">${esc(id)} ${esc(rname[id])}${app.has(id) ? " (applies)" : ""}</span>`).join("<br>") : "Not linked to a MindForge risk"}</dd>`); }).join("")}`;
}

/* ---------- step 6 ---------- */
function step6(a, R, locked) {
  const T = Eng.TIERS, s6 = R.s6, s = R.summary, ri = a.residualInfo || {};
  const app = s6.rows.filter((r) => r.num > 0).sort((x, y) => y.resNum - x.resNum || y.num - x.num);
  const byC = Object.fromEntries(D.controls.map((c) => [c.id, c]));
  const res = (cur.c && cur.c.ctrl) || {};
  const fld = (k, label, hint, type = "text") => `<div class="field"><label for="ri_${k}">${label}</label>${hint ? `<span class="hint">${hint}</span>` : ""}${type === "area" ? `<textarea class="note" rows="2" id="ri_${k}" data-bind="residualInfo.${k}" ${dis(locked)}>${esc(ri[k])}</textarea>` : `<input id="ri_${k}" type="${type}" data-bind="residualInfo.${k}" value="${esc(ri[k])}" ${dis(locked)}>`}</div>`;
  resolveNames((a.history || []).map((h) => h.by));
  return `${about("s6", "About this step: residual risk and sign-off", `<p><b>Who:</b> the reviewer (2nd line), with the business owner.</p>
    <ul><li>Residual risk is the inherent risk after controls. For each risk, the portal averages the scores of its in-scope controls: an average of 3.5 or more brings the risk down two tiers, 2.5 or more one tier, lower averages no reduction.</li>
    <li>A Critical inherent risk never falls below ${esc(methodFor(a).criticalFloor)}. The use case's residual risk is the highest residual among its risks.</li>
    <li>Record whether the residual risk is within the bank's risk appetite and who approved it, then approve.</li></ul>`)}
  <h2>Step 5: Residual risk and sign-off</h2>
  <div class="kpis" style="margin-top:12px"><div class="kpi"><div class="l">Residual risk</div><div style="margin-top:6px">${tierChip(s.residual)}</div></div><div class="kpi"><div class="l">Inherent materiality</div><div style="margin-top:6px">${tierChip(R.s1.materiality)}</div></div>
   <div class="kpi"><div class="fig-num">${s.applicable}</div><div class="l">Applicable risks</div></div><div class="kpi"><div class="fig-num">${s.tested}/${s.inScope}</div><div class="l">Controls rated</div></div><div class="kpi"><div class="fig-num">${s6.weak.length}</div><div class="l">Not or partially effective</div></div></div>
  <div class="card"><h3>How controls moved the risks</h3><p class="small mute">Rows are inherent risk, columns are residual risk. Numbers are counts of risks.</p>
   <div class="scroll"><table><thead><tr><th>Inherent \\ Residual</th>${T.map((t) => `<th class="num">${t}</th>`).join("")}</tr></thead><tbody>${T.map((t, i) => `<tr><td>${tierChip(t)}</td>${s6.grid[i].map((n) => `<td class="num">${n || "·"}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>
  <div class="sec-h"><h3>Residual risk by risk</h3></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Risk</th><th>Inherent</th><th class="num">Controls rated</th><th class="num">Average score</th><th>Control effectiveness</th><th>Residual</th></tr></thead><tbody>
  ${app.map((r) => `<tr><td><b>${esc(r.id)}</b> ${esc(r.name)}</td><td>${tierChip(r.inherent)}</td><td class="num">${r.rated - (r.inheritedN || 0)} of ${r.linked}${r.inheritedN ? `<div class="small mute">+ ${r.inheritedN} bank-level</div>` : ""}</td><td class="num">${r.avg ?? "–"}</td><td class="small">${esc(r.eff)}${r.reduce ? ` (down ${r.reduce})` : ""}</td><td>${tierChip(r.residual)}</td></tr>`).join("") || `<tr><td colspan="6" class="mute">No applicable risks yet.</td></tr>`}</tbody></table></div>
  <div class="sec-h"><h3>Controls that need fixing</h3><span class="small mute">${s6.weak.length}</span></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Control</th><th>Result</th><th>Owner</th><th>Finding and remediation</th></tr></thead><tbody>
  ${s6.weak.map((c) => `<tr><td><b>${esc(c.id)}</b><div class="small mute">${esc(byC[c.id].req.slice(0, 140))}${byC[c.id].req.length > 140 ? "…" : ""}</div></td><td>${rateChip(c.rating)}</td><td class="small">${esc(c.owner)}</td><td class="small">${esc((res[c.id] || {}).finding || "No finding recorded yet")}</td></tr>`).join("") || `<tr><td colspan="4" class="mute">None so far.</td></tr>`}</tbody></table></div>
  <details class="card" style="margin-top:16px"><summary style="cursor:pointer;font-weight:700;min-height:32px">Results by risk dimension and by control owner</summary>
   <div class="scroll"><table><thead><tr><th>Risk dimension</th><th class="num">Applicable</th><th>Highest inherent</th><th>Highest residual</th></tr></thead><tbody>${s6.dims.map((d) => `<tr><td>${esc(d.dim)}</td><td class="num">${d.applicable}</td><td>${d.inh === "-" ? "–" : tierChip(d.inh)}</td><td>${d.res === "-" ? "–" : tierChip(d.res)}</td></tr>`).join("")}</tbody></table></div>
   <div class="scroll" style="margin-top:14px"><table><thead><tr><th>Control owner</th><th class="num">In scope</th><th class="num">Effective</th><th class="num">Largely</th><th class="num">Partially</th><th class="num">Not effective</th><th class="num">Not tested</th><th class="num">N/A</th></tr></thead><tbody>${s6.owners.filter((o) => o.inScope).map((o) => `<tr><td>${esc(o.owner)}</td><td class="num">${o.inScope}</td><td class="num">${o.Effective}</td><td class="num">${o["Largely Effective"]}</td><td class="num">${o["Partially Effective"]}</td><td class="num">${o["Not Effective"]}</td><td class="num">${o["Not Tested"]}</td><td class="num">${o["Not Applicable"]}</td></tr>`).join("")}</tbody></table></div></details>
  <div class="sec-h"><h3>Risk appetite and approval</h3></div>
  <div class="card form2">
    ${fld("keyControls", "Key controls in place that reduce the risk", "", "area")}
    ${fld("justification", "Justification for any change from the inherent rating, or for overriding the calculated residual", "", "area")}
    <div class="field"><label for="ri_withinAppetite">Within the bank's risk appetite before deployment?</label><span class="hint">MAS 4.11: residual risk must meet the risk appetite before deployment.</span><select id="ri_withinAppetite" data-bind="residualInfo.withinAppetite" ${dis(locked)}><option value="">Choose</option>${["Y", "N"].map((v) => `<option value="${v}" ${ri.withinAppetite === v ? "selected" : ""}>${v === "Y" ? "Yes" : "No"}</option>`).join("")}</select></div>
    ${fld("approvedBy", "Approved by (designated control function, name and date)", "")}
    ${fld("nextReview", "Next review date", esc(D.method.levels[R.s1.materiality]?.cycle || ""), "date")}
  </div>
  <div id="signoff">${signoff(a, R)}</div>
  ${peopleCard(a)}
  ${auditCard(a)}`;
}

function signoff(a, R) {
  const s = R.summary, ri = a.residualInfo || {};
  const checks = [
    ["Steps 1 and 2 complete", R.s1.allOK && s.applAnswered === s.applTotal && !s.pendingRisks],
    ["All in-scope controls rated", s.inScope > 0 && s.tested === s.inScope],
    ["Within risk appetite answered", !!ri.withinAppetite],
    ["Approver independent of preparer and tester", !sodBlock("approve", a)],
  ];
  const st = a.status;
  const roleName = ROLES[role].name;
  const actions = [];
  const ro = readOnly || !!a.archived;
  const blk = (v) => { const m = sodBlock(v, a); return m ? `<p class="small" style="color:var(--high);margin:4px 0">${esc(m)}</p>` : ""; };
  if (st === "Draft" || st === "Returned") actions.push(role === "business" ? `<button class="btn pri" data-act="flow" data-v="toTesting" ${checks[0][1] && !ro ? "" : "disabled"}>Send for control testing</button>` : `<p class="small mute">The business user sends this for control testing once Steps 1 and 2 are complete.</p>`);
  if (st === "Ready for testing") actions.push(role === "tester" ? `<button class="btn pri" data-act="flow" data-v="toReview" ${ro || sodBlock("toReview", a) ? "disabled" : ""}>Send for review</button>${blk("toReview")}${checks[1][1] ? "" : `<span class="small mute">${s.inScope - s.tested} controls are not rated yet and will count as Not Effective.</span>`}` : `<p class="small mute">A control tester sends this for review when testing is done.</p>`);
  if (st === "Ready for review") actions.push(role === "reviewer" ? `<button class="btn acc" data-act="flow" data-v="approve" ${checks.every((c) => c[1]) && s.residual !== "Incomplete" && !ro && !sodBlock("approve", a) ? "" : "disabled"}>Approve assessment</button>${blk("approve")}` : `<p class="small mute">A reviewer (2nd line) approves or returns the assessment.</p>`);
  if ((st === "Ready for review" || st === "Ready for testing") && role === "reviewer") actions.push(`<button class="btn danger" data-act="flow" data-v="return" ${ro || sodBlock("return", a) ? "disabled" : ""}>Return with comments</button>`);
  if (st === "Approved" && role === "reviewer" && !ro) actions.push(`<button class="btn" data-act="flow" data-v="reopen">Reopen for changes</button>`);
  return `<div class="sec-h"><h3>Sign-off</h3><span>${statusChip(st)}</span></div>
  <div class="card"><ul class="hist" style="margin-bottom:12px">${checks.map(([t, ok]) => `<li>${ok ? "✓" : "○"} ${t}</li>`).join("")}</ul>
   <p class="small mute">You are acting as ${esc(roleName)} (${esc(actorName())}).</p><div class="toolbar">${actions.join("")}</div>
   <h3 style="margin-top:14px">History</h3><ul class="hist">${(a.history || []).slice().reverse().map((h) => `<li><b>${esc(h.action)}</b> · ${esc(h.byName || nameOf(h.by))}${h.role && ROLES[h.role] ? ` as ${esc(ROLES[h.role].name)}` : ""} · ${esc(fmtTime(h.at))}${h.note ? `<div class="mute">${esc(h.note)}</div>` : ""}</li>`).join("")}</ul></div>`;
}

/* ======================= GUIDE ======================= */
function viewGuide() {
  const m = D.method, Mx = M;
  return `<h1>How the assessment works</h1><p class="lead mute">A plain guide for first-time users. The portal follows the AI Risk Control Testing Sheet, based on the MAS Guidelines on AI Risk Management and the MindForge AI risk taxonomy.</p>
  <div class="sec-h"><h2>Quick start</h2></div>
  <div class="card"><ol style="margin:0;padding-left:1.3em"><li>Sign in or create an account. New accounts start as Business users; an administrator can assign Control tester or Reviewer roles. If you hold more than one, pick the one you're acting as at the top of the page.</li><li>Select <b>Start a new assessment</b>, or open the sample to explore one that is already filled in.</li><li>Work through the steps in order. Each step starts with a short "About this step" box, and every question has a <b>Why this question?</b> link.</li><li>Your answers save automatically to your account and follow you to other devices. Assessment records are private to your login; bank-wide method and control settings are shared.</li><li>When the assessment is approved, download the Excel workbook (with live formulas) or a PDF summary.</li></ol></div>
  <div class="sec-h"><h2>Who does what</h2></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Role</th><th>Steps</th><th>What they do</th></tr></thead><tbody>${Object.values(ROLES).map((r) => `<tr><td><b>${r.name}</b></td><td>${r.steps.filter((n) => n !== 4).map((n) => STEPS.find((s) => s.n === n).t).join(", ")}</td><td>${r.does}</td></tr>`).join("")}</tbody></table></div>
  <div class="sec-h"><h2>Status of an assessment</h2></div>
  <div class="card"><p>${["Draft", "Ready for testing", "Ready for review", "Approved"].map(statusChip).join(" → ")}</p><p class="small mute">A reviewer can return an assessment with comments (status ${statusChip("Returned")}), and reopen an approved one. Approved assessments are locked and keep the method values in force when they were approved.</p></div>
  <div class="sec-h"><h2>The method</h2><a class="btn sm" href="#settings">See or change method values</a></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
   <div class="card"><h3>Materiality score</h3><p>Each answer scores 1 (Low) to 4 (Critical); a few score 5 where a case is worse than Critical. Group scores are weighted averages. Overall = Impact ${esc(Mx.dimWeights.Impact)}%, Complexity ${esc(Mx.dimWeights.Complexity)}%, Reliance ${esc(Mx.dimWeights.Reliance)}%.</p><p class="small">Tier thresholds: Medium from ${esc(Mx.thresholds.Medium)}, High from ${esc(Mx.thresholds.High)}, Critical from ${esc(Mx.thresholds.Critical)}.</p></div>
   <div class="card"><h3>Override floors</h3>${m.overrides.map((o) => `<p><b>${esc(o.rule)}</b>: ${esc(o.floor)}.<br><span class="small mute">${esc(o.why)}</span></p>`).join("")}</div>
   <div class="card"><h3>Levels of assessment</h3>${Object.entries(m.levels).map(([t, l]) => `<p>${tierChip(t)} <b>${esc(l.level)}</b><br><span class="small">${esc(l.involves)}</span><br><span class="small mute">Review: ${esc(l.cycle)}</span></p>`).join("")}</div>
   <div class="card"><h3>Control effectiveness</h3>${Object.entries(m.effMeaning).map(([k, v]) => `<p>${rateChip(k)} ${k in Mx.effScores ? `score ${esc(Mx.effScores[k])}` : "not scored"}<br><span class="small">${esc(v)}</span></p>`).join("")}</div>
   <div class="card"><h3>Residual risk</h3>${Mx.bands.map((b) => `<p><b>Average from ${esc(b.from)}</b>: ${esc(b.band)}, down ${esc(b.reduce)} tier${b.reduce == 1 ? "" : "s"}.</p>`).join("")}<p class="small mute">${esc(m.residualNote)} A Critical inherent risk cannot fall below ${esc(Mx.criticalFloor)}.</p></div>
   <div class="card"><h3>Inherent risk matrix</h3><p class="small">${esc(m.matrixNote)}</p></div>
  </div>
  <div class="sec-h"><h2>Singapore references used</h2></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Reference</th><th>Used in</th><th>How it is used</th><th>Status</th></tr></thead><tbody>${m.references.map((r) => `<tr><td><b>${esc(r.ref)}</b></td><td>${esc(r.usedIn)}</td><td class="small">${esc(r.what)}</td><td class="small">${esc(r.status)}</td></tr>`).join("")}</tbody></table></div>
  <div class="sec-h"><h2>Glossary</h2></div>
  <div class="card"><dl class="dl">${[
    ["Materiality", "How significant the AI use case is, from its impact, complexity and reliance (MAS 4.10 to 4.13)."],
    ["Inherent risk", "The risk before any controls are taken into account."],
    ["Residual risk", "The risk that remains after the controls, based on how effective they were found to be."],
    ["Level of assessment", "How much testing and independent review the use case needs, set by its materiality."],
    ["Applicable risk", "One of the 41 MindForge risks that applies to this use case because of your Step 2 answers."],
    ["Likelihood uplift", `If ${Mx.upliftAnswers} or more answers trigger the same risk, its likelihood goes up one level.`],
    ["Design effectiveness", "Whether the control, as designed, would address the risk."],
    ["Operating effectiveness", "Whether the control actually worked in practice over the period tested."],
    ["Baseline control", "A use case control not linked to a specific risk. It is in scope for every use case."],
    ["Enterprise control", "A bank-wide control, tested once at bank level rather than for each use case."],
    ["ABS top risk", "A risk the Association of Banks in Singapore lists among the top AI risks."],
  ].map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join("")}</dl></div>`;
}

/* ======================= SETTINGS ======================= */
let draftM = null;
function viewSettings() {
  draftM ||= clone(M);
  const X = draftM, lock = !isAdmin() || !!proposal;
  const num = (path, v, step = "any") => `<input type="number" step="${step}" data-mbind="${path}" value="${esc(v)}" ${lock ? "disabled" : ""} style="width:90px;min-height:40px;border:1px solid var(--line);border-radius:8px;padding:0 8px;background:var(--bg);font-size:16px" aria-label="${esc(path)}">`;
  const dims = ["Impact", "Complexity", "Reliance"];
  const qsum = (d) => D.questions.filter((q) => q.dim === d).reduce((s, q) => s + Number(X.qWeights[q.id] || 0), 0);
  const dsum = dims.reduce((s, d) => s + Number(X.dimWeights[d] || 0), 0);
  const errs = validateMethod(X);
  const dif = proposal ? methodDiff(M, proposal.method) : [];
  const prop = proposal ? `<div class="card" style="border-color:var(--acc);margin-bottom:16px"><h3>Change waiting for approval</h3><p class="small mute">Proposed by ${esc(proposal.byName)} on ${esc(fmtTime(proposal.at))}, based on ${esc(vlabel(proposal.base))}. Reason: ${esc(proposal.note)}</p>
    <div class="scroll"><table><thead><tr><th>Value</th><th class="num">Now</th><th class="num">Proposed</th></tr></thead><tbody>${dif.map(([k, f, t]) => `<tr><td>${esc(diffLabel(k))}</td><td class="num">${esc(f)}</td><td class="num"><b>${esc(t)}</b></td></tr>`).join("")}</tbody></table></div>
    ${isAdmin() ? (proposal.by === actorId() ? `<p class="small mute">You proposed this change, so another administrator must approve or reject it.</p>` : `<div class="toolbar"><button class="btn acc" data-act="approveM">Approve change</button><button class="btn danger" data-act="rejectM">Reject</button></div>`) : ""}</div>` : "";
  const hist = ((methodCfg && methodCfg.log) || []).slice().reverse();
  return `<h1>Method values <span class="chip" style="vertical-align:middle">${esc(methodVersion())} in force</span></h1><p class="lead mute">These are the weights, thresholds and rules from the Materiality_Method sheet of the AI Risk Control Testing Sheet. They apply to every assessment that is not yet approved.</p>
  ${prop}${!isAdmin() ? `<div class="banner info">Only administrators can propose method changes. You can read the values here.</div>` : `<div class="banner">Changes need a second administrator's approval. Once approved they apply to every open assessment; approved assessments keep the version they were approved with.</div>`}
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
   <div class="card"><h3>Group weights</h3><p class="small mute">Must total 100. Now ${dsum}.</p>${dims.map((d) => `<p>${d} ${num("dimWeights." + d, X.dimWeights[d])} %</p>`).join("")}</div>
   <div class="card"><h3>Tier thresholds</h3><p class="small mute">Weighted score from which each tier starts.</p>${["Medium", "High", "Critical"].map((t) => `<p>${t} from ${num("thresholds." + t, X.thresholds[t])}</p>`).join("")}<p>Likelihood uplift after ${num("upliftAnswers", X.upliftAnswers, 1)} triggering answers</p></div>
   <div class="card"><h3>Control scores</h3>${["Effective", "Largely Effective", "Partially Effective", "Not Effective", "Not Tested"].map((k) => `<p>${k} ${num("effScores." + k, X.effScores[k])}</p>`).join("")}</div>
   <div class="card"><h3>Residual reduction</h3>${X.bands.map((b, i) => `<p>${esc(b.band)}: from ${num(`bands.${i}.from`, b.from)} down ${num(`bands.${i}.reduce`, b.reduce, 1)} tiers</p>`).join("")}
     <p>Lowest residual for a Critical risk <select data-mbind="criticalFloor" ${lock ? "disabled" : ""} style="min-height:40px">${Eng.TIERS.map((t) => `<option ${X.criticalFloor === t ? "selected" : ""}>${t}</option>`).join("")}</select></p></div>
   <div class="card"><h3>Inherent risk matrix</h3><div class="scroll"><table><thead><tr><th></th>${[1, 2, 3, 4].map((i) => `<th>Impact ${i}</th>`).join("")}</tr></thead><tbody>${[0, 1, 2, 3].map((l) => `<tr><td>Likelihood ${l + 1}</td>${[0, 1, 2, 3].map((i) => `<td><select data-mbind="matrix.${l}.${i}" ${lock ? "disabled" : ""} style="min-height:40px">${Eng.TIERS.map((t) => `<option ${X.matrix[l][i] === t ? "selected" : ""}>${t}</option>`).join("")}</select></td>`).join("")}</tr>`).join("")}</tbody></table></div></div>
  </div>
  <div class="sec-h"><h2>Question weights and option scores</h2></div>
  ${dims.map((d) => `<details class="card" style="margin-bottom:10px"><summary style="cursor:pointer;font-weight:700;min-height:32px">${d} questions · weights total ${qsum(d)} (must be 100)</summary>
    ${D.questions.filter((q) => q.dim === d).map((q) => `<div style="padding:10px 0;border-top:1px solid var(--line)"><p><b>${q.id}</b> ${esc(q.text)} · weight ${num("qWeights." + q.id, X.qWeights[q.id])} %</p>${q.options.map((o) => `<p class="small" style="margin-left:16px">${num("optionScores." + o.id, X.optionScores[o.id])} ${esc(o.text)}</p>`).join("")}</div>`).join("")}</details>`).join("")}
  ${errs.length ? `<div class="banner">${errs.map(esc).join("<br>")}</div>` : ""}
  ${lock ? "" : `<div class="toolbar"><button class="btn pri" data-act="saveM" ${errs.length ? "disabled" : ""}>Propose these changes</button><button class="btn" data-act="resetM">Start from the default values</button><button class="btn ghost" data-act="discardM">Discard changes</button></div>`}
  <div class="sec-h"><h2>Method history</h2><span class="small mute">Every version and who approved it</span></div>
  <div class="card" style="padding:4px 8px"><table class="stack"><thead><tr><th>Version</th><th>Proposed by</th><th>Decision</th><th>Reason</th><th class="num">Changes</th></tr></thead><tbody>
  ${hist.map((x) => `<tr><td><b>${esc(x.rejected ? "Not adopted" : vlabel(x.version))}</b><div class="small mute">${esc(fmtTime(x.at))}</div></td><td>${esc(x.byName)}</td><td>${x.rejected ? `Rejected by ${esc(x.approvedByName)}${x.decision ? `<div class="small mute">${esc(x.decision)}</div>` : ""}` : `Approved by ${esc(x.approvedByName)}`}</td><td class="small">${esc(x.note)}</td><td class="num">${esc(x.changes)}</td></tr>`).join("")}
  <tr><td><b>v1.0</b></td><td>Built in</td><td>Default values from the AI Risk Control Testing Sheet</td><td></td><td class="num">–</td></tr></tbody></table></div>`;
}
function validateMethod(X) {
  const e = [];
  const dsum = ["Impact", "Complexity", "Reliance"].reduce((s, d) => s + Number(X.dimWeights[d] || 0), 0);
  if (Math.abs(dsum - 100) > 1e-9) e.push(`Group weights total ${dsum}; they must total 100.`);
  for (const d of ["Impact", "Complexity", "Reliance"]) { const s = D.questions.filter((q) => q.dim === d).reduce((t, q) => t + Number(X.qWeights[q.id] || 0), 0); if (Math.abs(s - 100) > 1e-9) e.push(`${d} question weights total ${s}; they must total 100.`); }
  if (!(X.thresholds.Medium < X.thresholds.High && X.thresholds.High < X.thresholds.Critical)) e.push("Thresholds must go up from Medium to High to Critical.");
  const nums = [...Object.values(X.optionScores), ...Object.values(X.effScores), X.upliftAnswers, ...X.bands.flatMap((b) => [b.from, b.reduce])];
  if (nums.some((n) => typeof n !== "number" || isNaN(n))) e.push("Every value must be a number.");
  return e;
}
function setPath(obj, path, val) { const ks = path.split("."); let o = obj; ks.slice(0, -1).forEach((k) => (o = o[k])); o[ks[ks.length - 1]] = val; }

/* ======================= modals ======================= */
function modal(html) { $("#layer").innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div>${html}</div></div>`; const f = $("#layer .modal button, #layer .modal textarea"); f && f.focus(); }
function closeModal() { const t = $(".toast", $("#layer")); $("#layer").innerHTML = ""; if (t) $("#layer").append(t); }
let pending = null;
function ask(title, text, okLabel, withNote, cb) {
  pending = cb;
  modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p>${withNote ? `<textarea id="askNote" class="note" rows="3" placeholder="Comments"></textarea>` : ""}<div class="toolbar" style="justify-content:flex-end;margin-top:16px"><button class="btn" data-act="mClose">Cancel</button><button class="btn pri" data-act="mOk">${esc(okLabel)}</button></div>`);
}
const TI = {
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  steps: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  ctl: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
  bank: '<path d="M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M15 14.5c3 0 6 1.5 6 4.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01"/>',
  audit: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>',
  go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
const tIcon = (k) => `<span class="tour-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${TI[k]}</svg></span>`;
function tourSlides() {
  const roles = session ? myRoles() : [];
  const stepPills = STEPS.map((x) => `<li><b>${x.d === "i" ? "i" : x.d}</b><span>${esc(x.t)}<small>${esc(x.s)}</small></span></li>`).join("");
  return [
    { ic: "shield", k: "Welcome", t: "Welcome to Vigilanza", p: "Vigilanza assesses one AI use case at a time against the MAS Guidelines on AI Risk Management (AIRMG). You answer plain questions, and it works out the ratings using a fixed, versioned method.",
      b: ["Materiality, applicable risks, inherent risk, control testing and residual risk in one place.", "Every question and control traces back to the MAS paragraph behind it.", "The outputs are an Excel workbook with live formulas and a PDF summary for your records."] },
    { ic: "steps", k: "How an assessment flows", t: "Five steps, in order", p: "Each step unlocks the next. The right-hand panel always shows the result so far and what to do next.", html: `<ol class="tour-steps">${stepPills}</ol>` },
    { ic: "ctl", k: "Controls", t: "Controls live in the right place", p: "Each control is a standalone statement, with the MAS paragraph and its original text one click away.",
      b: ["<b>Use-case controls</b> are tested inside each assessment in Step 4.", "<b>Enterprise and baseline controls</b> are tested once for the whole bank on the Bank controls page, and their results feed into every use case's residual risk.", "<b>Controls evidenced by the assessment</b>, such as materiality assessment and the AI inventory, are met by completing it."], raw: true },
    { ic: "people", k: "Roles", t: "Who does what", p: "Your administrator gives you one or more roles. Steps that are yours are marked \"Your step\".",
      html: `<ul class="tour-roles">${Object.keys(ROLES).map((r) => `<li class="${roles.includes(r) ? "on" : ""}"><b>${esc(ROLES[r].name)}${roles.includes(r) ? ` <span class="chip">You</span>` : ""}</b><span>${esc(ROLES[r].does)}</span></li>`).join("")}</ul><p class="small mute">Segregation of duties is enforced: whoever prepares an assessment can't test or approve it.</p>` },
    { ic: "help", k: "Guidance", t: "Help on every screen", p: "You shouldn't need a manual.",
      b: ["Each step opens with an \"About this step\" box that says who acts and what to do.", "Every question has a \"Why this question?\" link with the MAS text behind it.", "Questions pre-filled from the materiality assessment are marked, so you only confirm them."] },
    { ic: "audit", k: "Governance", t: "Built for audit", p: "Everything is recorded, so second line and internal audit can rely on it.",
      b: ["Answers save as you type, and every change is logged with who, when and what.", "The method is versioned. Approved assessments keep the method and bank-level results they used.", "Assessments can be returned with comments, re-opened, archived and exported."] },
  ];
}
let tourI = 0;
function showTour(i = 0) {
  const S = tourSlides(); tourI = Math.max(0, Math.min(i, S.length)); const last = tourI === S.length;
  const dots = Array.from({ length: S.length + 1 }, (_, j) => `<button type="button" class="${j === tourI ? "on" : ""}" data-act="tour" data-v="${j}" aria-label="Go to slide ${j + 1}"></button>`).join("");
  let body;
  if (last) {
    const roles = session ? myRoles() : [];
    const acts = [];
    if (!roles.length || roles.includes("business")) acts.push(["tourNew", "Start a new assessment", "Describe a use case and answer the materiality questions.", true]);
    if (roles.includes("tester")) acts.push(["tourGo:programme", "Test bank-level controls", "Rate enterprise and baseline controls once for the bank."]);
    if (roles.includes("tester") || roles.includes("reviewer")) acts.push(["tourGo:home", "See assessments waiting for me", "Open the list and pick up items marked for your role."]);
    acts.push(["tourSample", "Explore the sample", "A finished chatbot assessment, ready to click through."]);
    acts.push(["tourGo:guide", "Read how it works", "The full method, roles and scoring rules."]);
    body = `${tIcon("go")}<p class="tour-k">Get started</p><h2>Where would you like to begin?</h2>
      <div class="tour-go">${acts.map(([a, t, d, pri]) => `<button type="button" class="${pri ? "pri" : ""}" data-act="${a}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join("")}</div>`;
  } else {
    const x = S[tourI];
    body = `${tIcon(x.ic)}<p class="tour-k">${esc(x.k)}</p><h2>${esc(x.t)}</h2><p class="lead">${esc(x.p)}</p>${x.b ? `<ul class="tour-b">${x.b.map((l) => `<li>${x.raw ? l : esc(l)}</li>`).join("")}</ul>` : ""}${x.html || ""}`;
  }
  modal(`<div class="tour" data-tour="1"><div class="tour-top"><div class="tour-dots">${dots}</div><span class="small mute">${tourI + 1} of ${S.length + 1}</span></div>${body}
   <div class="toolbar" style="justify-content:space-between;margin-top:20px"><button class="btn ghost" data-act="tourEnd">${last ? "Close" : "Skip tour"}</button><span style="display:flex;gap:8px;flex-wrap:wrap">${tourI ? `<button class="btn" data-act="tour" data-v="${tourI - 1}">Back</button>` : ""}${last ? "" : `<button class="btn pri" data-act="tour" data-v="${tourI + 1}">Next</button>`}</span></div>
   <p class="small mute" style="margin:12px 0 0">Tip: use the arrow keys to move, Esc to close. The tour opens once per account on this browser; reopen it any time with "Take the tour".</p></div>`);
  const f = $("#layer [data-tour] .toolbar .btn.pri") || $("#layer .tour-go button"); if (f) f.focus();
}

/* ======================= actions ======================= */
async function createAssessment(a, ctrl) {
  if (!isAdmin() && !myRoles().includes("business")) {
    toast("Only a business user or administrator can create assessments.");
    return false;
  }
  const id = newId();
  a.summary = summaryOf(Eng.run(D, M, { ...a, ctrl: ctrl || {} }));
  try {
    await Store.set("assessments/" + id, a);
    if (ctrl) await Store.set("controlResults/" + id, { ctrl });
    go(id + "-s" + (a.sample ? 6 : 0));
    return true;
  } catch (e) {
    toast(e && e.code === "quota_exceeded" ? "Storage is full. Delete an old assessment first." : e && e.code === "invalid_argument" ? "Your access to this page doesn't allow creating assessments." : "Couldn't create the assessment. Please try again.");
    return false;
  }
}
function sampleAssessment() {
  const a = blankAssessment({ sample: true });
  a.header = { name: "Customer service chatbot (sample)", inventoryId: "AI-SAMPLE-001", businessOwner: "Head of Customer Service", assessor: "Sample assessor", date: today(), thirdParty: "Y", description: "A generative AI chatbot on the bank's website and app that answers customer questions about products and fees. It is built on a third-party large language model and hands over to a human agent when it cannot help. This is sample data for exploring the portal." };
  const pick = { I1: ["I1.c"], I2: ["I2.b"], I3: ["I3.b"], I4: ["I4.b"], I5: ["I5.c"], I6: ["I6.b"], I7: ["I7.e"], I8: ["I8.d"], C1: ["C1.d"], C2: ["C2.b"], C3: ["C3.c", "C3.e"], C4: ["C4.c"], C5: ["C5.b"], C6: ["C6.c"], C7: ["C7.a"], R1: ["R1.d"], R2: ["R2.a"], R3: ["R3.b"], R4: ["R4.a"], R5: ["R5.b"], R6: ["R6.c"] };
  a.mat = pick;
  a.matNotes = { I7: "Available to all retail customers on web and app.", C3: "Answers are grounded on internal FAQ documents; the vendor model was pre-trained on internet-scale data." };
  a.appl = { RA14: "Yes", RA15: "Yes", RA16: "Yes", RA17: "No", RA18: "No", RA19: "No", RA20: "No", RA21: "No", RA22: "Yes", RA23: "Yes", RA24: "Yes", RA25: "Yes", RA26: "Yes", RA27: "Yes", RA28: "Yes", RA29: "No", RA30: "No" };
  a.residualInfo = { keyControls: "Grounding on approved FAQ content, output filters, human hand-off, monthly conversation sampling.", justification: "" };
  a.status = "Ready for testing";
  a.history.push({ at: new Date().toISOString(), by: "sample-preparer", byName: "Sample preparer", role: "business", action: "Sent for control testing", note: "Sample data" }); a.people = { preparer: { id: "sample-preparer", name: "Sample preparer", at: new Date().toISOString() } };
  const R = Eng.run(D, M, { ...a, ctrl: {} });
  const ctrl = {}; const cycle = ["Effective", "Effective", "Largely Effective", "Effective", "Partially Effective", "Largely Effective", "Effective", "Not Effective"];
  R.ctrls.filter((c) => c.inScope).slice(0, 40).forEach((c, i) => { const op = cycle[i % cycle.length]; ctrl[c.id] = { design: op === "Not Effective" ? "Partially Effective" : "Effective", operating: op, reviewer: "Sample tester", date: today(), evidence: "Sample evidence note: reviewed procedure document and a sample of 25 records.", finding: op === "Partially Effective" || op === "Not Effective" ? "Sample finding: gaps found in sample; owner to fix within 60 days." : "" }; });
  return [a, ctrl];
}
function doFlow(v) {
  const a = cur.a;
  const map = { toTesting: ["Ready for testing", "Sent for control testing"], toReview: ["Ready for review", "Sent for review"], approve: ["Approved", "Approved"], return: ["Returned", "Returned with comments"], reopen: ["Draft", "Reopened for changes"] };
  const [st, label] = map[v];
  const need = { toTesting: "business", toReview: "tester", approve: "reviewer", return: "reviewer", reopen: "reviewer" }[v];
  if (!myRoles().includes(need) || role !== need) return toast("Only a " + ROLES[need].name + " can do this.");
  const block = sodBlock(v, a); if (block) return toast(block);
  const run = (note) => {
    const from = a.status; a.status = st; a.people ||= {};
    if (v === "toTesting") { a.people.preparer = actor(); delete a.people.tester; delete a.people.approver; }
    if (v === "toReview") a.people.tester = actor();
    if (v === "approve") { a.people.approver = actor(); a.methodSnapshot = clone(M); a.progSnapshot = clone(prog.ctrl || {}); a.methodVersion = methodVersion(); a.residualInfo ||= {}; if (!a.residualInfo.approvedBy) a.residualInfo.approvedBy = actorName() + ", " + today(); }
    if (v === "reopen") { delete a.methodSnapshot; delete a.progSnapshot; delete a.people.approver; }
    audit("Status", from, st); logEvent(label, note); touch("a"); render(); toast(label + ".");
  };
  if (v === "return") ask("Return this assessment", "Say what needs to change. The comments are kept in the history.", "Return", true, (note) => { if (!note.trim()) { toast("Please add a comment so the team knows what to change."); return false; } run(note.trim()); });
  else if (v === "approve") ask("Approve this assessment?", "It will be locked and keep today's method values. A reviewer can reopen it later.", "Approve", true, (note) => run(note.trim()));
  else if (v === "toReview" && cur && calc(a, cur.c).summary.tested < calc(a, cur.c).summary.inScope) ask("Send for review with untested controls?", "Controls that are not rated count as Not Effective in the residual risk.", "Send for review", false, () => run(""));
  else run("");
}

async function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load " + src)); document.head.append(s); }); }
const fileBase = (a) => (a.header?.name || "AI use case").replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "_").slice(0, 60) || "Assessment";
async function saveFile(filename, data) {
  if (!downloads) { toast("Downloads aren't available in this view."); return; }
  try { await downloads.save({ filename, data }); } catch (e) { if (e && e.code !== "declined") toast(e.code === "host_unavailable" ? "This app can't save files. Open the page in a browser to download." : "The download didn't complete."); }
}
async function exportXlsx() {
  const a = cur.a; toast("Preparing the Excel workbook…");
  try {
    if (!window.ExcelJS) await loadScript("https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js");
    const b64 = (await (await fetch("template.b64.txt")).text()).trim(); const bin = atob(b64); const buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === "string" && /\bv11\b/i.test(c.value)) c.value = c.value.replace(/\s*\(v11\)/gi, "").replace(/^v11 adds /i, "This workbook includes ").replace(/\bv11\b/gi, "this version"); })));
    const pc = progFor(a), merged = { ...cur.c.ctrl }; D.controls.forEach((x) => { if (x.track === "E" || x.track === "C") merged[x.id] = pc[x.id] || {}; });
    window.AIRMExporter.fill(wb, D, methodFor(a), { ...a, ctrl: merged });
    const out = await wb.xlsx.writeBuffer();
    await saveFile(fileBase(a) + "_AI_Risk_Control_Testing.xlsx", new Blob([out]));
  } catch (e) { toast("Couldn't build the Excel file: " + (e.message || e)); }
}
async function exportPdf() {
  const a = cur.a, R = calc(a, cur.c), s = R.summary, h = a.header || {};
  toast("Preparing the PDF…");
  try {
    if (!window.jspdf) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    if (!window.jspdf.jsPDF.API.autoTable) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
    const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    doc.setFillColor(255, 74, 28); doc.rect(0, 0, W, 8, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.text("Vigilanza · AI risk assessment summary", 40, 50);
    doc.setFontSize(13); doc.text(h.name || "Untitled use case", 40, 72);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(90);
    doc.text(`Status: ${a.status}   ·   Generated ${new Date().toLocaleString()}   ·   Method: Vigilanza ${vlabel(a.methodVersion || methodVersion())}`, 40, 88);
    doc.setTextColor(0);
    const T = (head, body, opts = {}) => doc.autoTable({ head: [head], body, startY: (doc.lastAutoTable ? doc.lastAutoTable.finalY : 96) + 16, styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [20, 17, 16] }, margin: { left: 40, right: 40 }, ...opts });
    T(["Use case", ""], [["Inventory ID", h.inventoryId || ""], ["Business owner", h.businessOwner || ""], ["Assessor / date", [h.assessor, h.date].filter(Boolean).join(" / ")], ["Third-party AI", h.thirdParty === "Y" ? "Yes" : h.thirdParty === "N" ? "No" : ""], ["Description", h.description || ""]], { columnStyles: { 0: { cellWidth: 130, fontStyle: "bold" } } });
    T(["Result", ""], [["Residual risk (use case)", s.residual], ["Inherent risk materiality", R.s1.materiality], ["Level of assessment", R.s1.level], ["Overall weighted score", String(R.s1.overall ?? "Incomplete")], ["Override floor", R.s1.floorText || ""], ["Applicable risks", `${s.applicable} of 41`], ["Controls rated (in scope)", `${s.tested} of ${s.inScope}`], ["Not / partially effective controls", String(R.s6.weak.length)], ["Within risk appetite", a.residualInfo?.withinAppetite === "Y" ? "Yes" : a.residualInfo?.withinAppetite === "N" ? "No" : "Not confirmed"], ["Approved by", a.residualInfo?.approvedBy || ""], ["Next review", a.residualInfo?.nextReview || ""]], { columnStyles: { 0: { cellWidth: 170, fontStyle: "bold" } } });
    T(["Group", "Score", "Tier"], ["Impact", "Complexity", "Reliance"].map((d) => [d, String(R.s1.dims[d].score ?? "–"), R.s1.dims[d].tier || "–"]));
    T(["Risk", "Dimension", "Inherent", "Avg control score", "Residual"], R.s6.rows.filter((r) => r.num > 0).sort((x, y) => y.resNum - x.resNum).map((r) => [`${r.id} ${r.name}`, r.dim, r.inherent, String(r.avg ?? "–"), r.residual]));
    const byC = Object.fromEntries(D.controls.map((c) => [c.id, c]));
    if (R.s6.weak.length) T(["Control", "Result", "Owner", "Finding / remediation"], R.s6.weak.map((c) => [c.id, c.rating, c.owner, (cur.c.ctrl[c.id] || {}).finding || ""]), { columnStyles: { 3: { cellWidth: 220 } } });
    T(["Key controls / justification", ""], [["Key controls", a.residualInfo?.keyControls || ""], ["Justification", a.residualInfo?.justification || ""]], { columnStyles: { 0: { cellWidth: 130, fontStyle: "bold" } } });
    T(["History", "Who", "When", "Note"], (a.history || []).map((x) => [x.action, `${x.byName || nameOf(x.by)}${x.role && ROLES[x.role] ? " (" + ROLES[x.role].name + ")" : ""}`, fmtTime(x.at), x.note || ""]));
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Page ${i} of ${pages}`, W - 80, doc.internal.pageSize.getHeight() - 20); }
    await saveFile(fileBase(a) + "_AI_Risk_Summary.pdf", doc.output("blob"));
  } catch (e) { toast("Couldn't build the PDF: " + (e.message || e)); }
}

/* ======================= events ======================= */
document.addEventListener("click", (ev) => {
  const open = ev.target.closest("[data-open]");
  if (open && !ev.target.closest("[data-act]")) { go(open.dataset.open + "-s0"); return; }
  const el = ev.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act === "open") return;
  if (act === "migrateLocal") return migrateLocalData();
  if (act === "new") return createAssessment(blankAssessment());
  if (act === "sample") { const [a, c] = sampleAssessment(); return createAssessment(a, c); }
  if (act === "tour") return showTour(+v);
  if (act === "tourEnd") return closeModal();
  if (act === "tourNew") { closeModal(); return createAssessment(blankAssessment()); }
  if (act === "tourSample") { closeModal(); const ex = list.find((x) => x.data && x.data.sample && !x.data.archived); if (ex) return go(ex.id + "-s0"); const [a, c] = sampleAssessment(); return createAssessment(a, c); }
  if (act.startsWith("tourGo:")) { closeModal(); return go(act.slice(7)); }
  if (act === "mClose") { pending = null; return closeModal(); }
  if (act === "mOk") { const note = ($("#askNote") || {}).value || ""; const f = pending; if (f && f(note) === false) return; pending = null; return closeModal(); }
  if (act === "saveM") return saveMethod();
  if (act === "ptrack") { ui.pf = { track: v, q: "", owner: "", status: "" }; ui.popen.clear(); return render(); }
  if (act === "toggleP") { const id = el.dataset.id; ui.popen.has(id) ? ui.popen.delete(id) : (ui.popen.clear(), ui.popen.add(id)); render(false); const t = document.getElementById("ctl_" + cls(id)); if (t && ui.popen.has(id)) t.scrollIntoView({ block: "nearest" }); return; }
  if (act === "nextP") { const ids = [...document.querySelectorAll(".ctl")].map((n) => n.id); const i = ids.indexOf("ctl_" + cls(el.dataset.id)); ui.popen.clear(); const nx = ids[i + 1]; const c = nx && D.controls.find((x) => "ctl_" + cls(x.id) === nx); if (c) ui.popen.add(c.id); render(false); const t = nx && document.getElementById(nx); if (t) t.scrollIntoView({ block: "start" }); return; }
  if (act === "approveM") return decideMethod(true);
  if (act === "rejectM") return decideMethod(false);
  if (act === "userAdd") {
    const name = $("#nuName").value.trim(), email = lc($("#nuEmail").value);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast("Enter a name and a valid work email.");
    const roles = ROLE_KEYS.filter((r) => $("#nu_" + r).checked);
    const next = clone(dir || { users: {} }); next.users ||= {};
    next.users[email] = { name, roles, admin: $("#nu_admin").checked };
    return saveDir(next, `${dirUsers()[email] ? "Updated" : "Added"} ${name} (${email})`);
  }
  if (act === "userDel") { const email = v, u = dirUsers()[email]; return ask("Remove " + (u ? u.name : email) + "?", "They will no longer be able to act on assessments. Their past actions stay in every history and change log.", "Remove", false, () => { const next = clone(dir); delete next.users[email]; saveDir(next, `Removed ${u ? u.name : ""} (${email})`); }); }
  if (act === "resetM") { draftM = clone(DEF); render(); return toast("Loaded the default values. Select Propose to send them for approval."); }
  if (act === "discardM") { draftM = clone(M); return render(); }
  if (!cur || !cur.a) return;
  if (act === "dim") { ui.dim = v; render(); return window.scrollTo({ top: $("#stepBody").offsetTop - 80 }); }
  if (act === "appl") { if (cur.a.status === "Approved" || readOnly || cur.a.archived) return; cur.a.appl ||= {}; audit("Applicability " + el.dataset.q, cur.a.appl[el.dataset.q] || "Use Step 1 answer", v || "Use Step 1 answer"); if (v === "") delete cur.a.appl[el.dataset.q]; else cur.a.appl[el.dataset.q] = v; touch("a"); return render(); }
  if (act === "toggleC") { const id = el.dataset.id; ui.open.has(id) ? ui.open.delete(id) : (ui.open.clear(), ui.open.add(id)); render(false); const t = document.getElementById("ctl_" + cls(id)); if (t && ui.open.has(id)) t.scrollIntoView({ block: "nearest" }); return; }
  if (act === "nextC") { const ids = [...document.querySelectorAll(".ctl")].map((n) => n.id); const i = ids.indexOf("ctl_" + cls(el.dataset.id)); ui.open.clear(); const nx = ids[i + 1]; const ctrlId = nx && D.controls.find((c) => "ctl_" + cls(c.id) === nx); if (ctrlId) ui.open.add(ctrlId.id); render(false); const t = nx && document.getElementById(nx); if (t) t.scrollIntoView({ block: "start" }); return; }
  if (act === "flow") return doFlow(v);
  if (act === "auditAll") { ui.auditAll = true; return render(false); }
  if (act === "auditCsv") return saveFile(fileBase(cur.a) + "_change_log.csv", new Blob([auditCsv(cur.a)], { type: "text/csv" }));
  if (act === "auditCopy") { navigator.clipboard.writeText(auditCsv(cur.a)).then(() => toast("Change log copied as CSV."), () => toast("Couldn't copy. Use Download CSV instead.")); return; }
  if (act === "archive") {
    if (role !== "reviewer" && !isAdmin()) return toast("Only a reviewer or administrator can archive assessments.");
    return ask("Archive this assessment?", "It becomes read-only and moves out of the main list. Nothing is deleted, and it can be restored at any time.", "Archive", true, (note) => { const from = cur.a.status; cur.a.archived = { ...actor(), note: note.trim() }; audit("Archived", "No", "Yes"); logEvent("Archived", note.trim()); touch("a"); render(); toast("Assessment archived."); });
  }
  if (act === "restore") {
    if (role !== "reviewer" && !isAdmin()) return toast("Only a reviewer or administrator can restore assessments.");
    delete cur.a.archived; audit("Archived", "Yes", "No"); logEvent("Restored from archive"); touch("a"); render(); return toast("Assessment restored.");
  }
  if (act === "xlsx") return exportXlsx();
  if (act === "pdf") return exportPdf();
  if (act === "copyA") {
    const a = clone(cur.a); a.header.name = (a.header.name || "Untitled") + " (copy)"; a.status = "Draft"; delete a.methodSnapshot; a.sample = false;
    a.history = [{ at: new Date().toISOString(), by: actorId(), byName: actorName(), role, action: "Created as a copy" }];
    a.audit = []; a.people = {}; delete a.archived; a.methodVersion = methodVersion(); a.createdAt = a.updatedAt = new Date().toISOString(); a.createdBy = me;
    return createAssessment(a).then((created) => { if (created) toast("Copied. Control test results were cleared for a fresh test."); });
  }
  if (act === "del") { const id = cur.id; if (!isAdmin() || !cur.a.archived) return; return ask("Delete permanently?", "This removes the assessment and its change log for everyone. It can't be undone. Archiving keeps the record instead.", "Delete permanently", false, async () => { try { await Store.del("assessments/" + id); await Store.del("controlResults/" + id); toast("Assessment deleted."); go("home"); } catch { toast("Couldn't delete it. Your access may not allow it."); } }); }
});
document.addEventListener("toggle", (ev) => { const d = ev.target; if (d.matches && d.matches("details[data-about]") && !d.open) { const s = lsGet("airm.about", {}); s[d.dataset.about] = 1; lsSet("airm.about", s); } }, true);
document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.id === "role") { if (!myRoles().includes(t.value)) return; role = t.value; lsSet("airm.role", role); render(); return toast("Acting as " + ROLES[role].name + "."); }
  if (t.dataset.uset) { const [email, r] = t.dataset.uset.split("|"); const next = clone(dir); const u = next.users[email]; if (!u) return; if (r === "admin") u.admin = t.checked; else u.roles = t.checked ? [...new Set([...(u.roles || []), r])] : (u.roles || []).filter((x) => x !== r); return saveDir(next, `${t.checked ? "Gave" : "Removed"} ${r === "admin" ? "Administrator" : ROLES[r].name} ${t.checked ? "to" : "from"} ${u.name}`); }
  if (t.id === "homeS") { ui.homeS = t.value; return render(); }
  if (t.dataset.mbind) { setPath(draftM, t.dataset.mbind, t.tagName === "SELECT" ? t.value : t.value === "" ? NaN : Number(t.value)); return render(); }
  if (t.dataset.cf) { ui.cf[t.dataset.cf] = t.value; return render(); }
  if (t.dataset.pf) { ui.pf[t.dataset.pf] = t.value; return render(); }
  if (t.dataset.pbind) { if (readOnly || role !== "tester") return; const [id, f] = t.dataset.pbind.split("|"); prog.ctrl ||= {}; progAudit(id, f, (prog.ctrl[id] || {})[f], t.value); prog.ctrl[id] = { ...(prog.ctrl[id] || {}), [f]: t.value }; progTouch(); return render(); }
  if (!cur || !cur.a || readOnly) return;
  if (t.dataset.opt) {
    if (cur.a.status === "Approved" || cur.a.archived) return;
    const [qid, oid] = t.dataset.opt.split("|"); const q = D.questions.find((x) => x.id === qid);
    cur.a.mat ||= {}; let arr = cur.a.mat[qid] || []; const before = arr.slice();
    arr = q.multi ? (t.checked ? [...new Set([...arr, oid])] : arr.filter((x) => x !== oid)) : [oid];
    cur.a.mat[qid] = arr; const txt = (ids) => ids.map((o) => (q.options.find((x) => x.id === o) || {}).text || o); audit("Materiality " + qid, txt(before), txt(arr)); touch("a"); return render();
  }
  if (t.dataset.cbind) { if (cur.a.archived) return; const [id, f] = t.dataset.cbind.split("|"); cur.c.ctrl ||= {}; audit(ctrlLabel(id, f), (cur.c.ctrl[id] || {})[f], t.value); cur.c.ctrl[id] = { ...(cur.c.ctrl[id] || {}), [f]: t.value }; touchControls(); return render(); }
  if (t.tagName === "SELECT" && t.dataset.bind) { bindSet(t); render(); }
});
function bindSet(t) { if (cur.a.archived) return; const [k, f] = t.dataset.bind.split("."); cur.a[k] ||= {}; audit(bindLabel(k, f), cur.a[k][f], t.value); cur.a[k][f] = t.value; touch("a"); }
document.addEventListener("input", (ev) => {
  const t = ev.target;
  if (t.id === "homeQ") { ui.homeQ = t.value; const pos = t.selectionStart; render(); const n = $("#homeQ"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } return; }
  if (t.dataset.pf === "q") { ui.pf.q = t.value; clearTimeout(t._t); const pos = t.selectionStart; t._t = setTimeout(() => { render(); const n = $("#pf_q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 250); return; }
  if (t.dataset.ptext) { if (readOnly || role !== "tester") return; const [id, f] = t.dataset.ptext.split("|"); prog.ctrl ||= {}; progAudit(id, f, (prog.ctrl[id] || {})[f], t.value); prog.ctrl[id] = { ...(prog.ctrl[id] || {}), [f]: t.value }; progTouch(); return; }
  if (t.dataset.cf === "q") { ui.cf.q = t.value; clearTimeout(t._t); const pos = t.selectionStart; t._t = setTimeout(() => { render(); const n = $("#cf_q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 250); return; }
  if (!cur || !cur.a || readOnly) return;
  if (t.dataset.bind && t.tagName !== "SELECT") { bindSet(t); refreshSide(); if (t.dataset.bind === "header.name") { const h = $(".ahead h1"); if (h) h.textContent = t.value || "Untitled use case"; } }
  if (t.dataset.ctext) { if (cur.a.archived) return; const [id, f] = t.dataset.ctext.split("|"); cur.c.ctrl ||= {}; audit(ctrlLabel(id, f), (cur.c.ctrl[id] || {})[f], t.value); cur.c.ctrl[id] = { ...(cur.c.ctrl[id] || {}), [f]: t.value }; touchControls(); }
});
function refreshSide() { if (!cur || !cur.a) return; const R = calc(cur.a, cur.c); const s = $("#side"); if (s) s.innerHTML = sidePanel(cur.a, R); const g = $("#signoff"); if (g) g.innerHTML = signoff(cur.a, R); }
async function saveMethod() {
  const errs = validateMethod(draftM); if (errs.length) return toast(errs[0]);
  const changes = methodDiff(M, draftM); if (!changes.length) return toast("Nothing has changed.");
  if (proposal) return toast("Another change is waiting for approval. Approve or reject it first.");
  ask("Propose " + changes.length + " method change" + (changes.length > 1 ? "s" : ""), "A second administrator must approve the change before it applies. Say why it is needed; the reason is kept with the method version.", "Send for approval", true, (note) => {
    if (!note.trim()) { toast("Please give a reason for the change."); return false; }
    Store.set("config/methodProposal", { method: draftM, base: methodVersion(), by: actorId(), byName: actorName(), at: new Date().toISOString(), note: note.trim() })
      .then(() => toast("Change sent for approval."), (e) => toast(e && e.code === "invalid_argument" ? "Only administrators can propose method changes." : "Couldn't send the change."));
  });
}
async function decideMethod(ok) {
  if (!proposal) return;
  if (proposal.by === actorId()) return toast("You proposed this change, so another administrator must approve or reject it.");
  const P = proposal, n = ((methodCfg && methodCfg.version) || 0) + 1;
  if (!ok) return ask("Reject this method change?", "Say why. The proposer sees the reason in the method history.", "Reject", true, async (note) => {
    const log = [...((methodCfg && methodCfg.log) || []), { version: methodVersion(), rejected: true, by: P.by, byName: P.byName, approvedByName: actorName(), at: new Date().toISOString(), note: P.note, decision: note.trim(), changes: methodDiff(M, P.method).length }];
    try { await Store.set("config/method", { ...(methodCfg || { method: M, version: 0 }), log }); await Store.del("config/methodProposal"); toast("Change rejected."); } catch { toast("Couldn't record the decision."); }
  });
  ask("Approve this method change?", `It becomes method v1.${n} and applies to every assessment that isn't approved yet. Approved assessments keep the version they were approved with.`, "Approve", false, async () => {
    const log = [...((methodCfg && methodCfg.log) || []), { version: "v1." + n, by: P.by, byName: P.byName, approvedBy: actorId(), approvedByName: actorName(), at: new Date().toISOString(), note: P.note, changes: methodDiff(M, P.method).length }];
    try { await Store.set("config/method", { method: P.method, version: n, log, updatedAt: new Date().toISOString() }); await Store.del("config/methodProposal"); draftM = null; toast("Method v1." + n + " is now in force."); } catch { toast("Couldn't approve the change."); }
  });
}
document.getElementById("tourBtn").addEventListener("click", () => showTour(0));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#layer .modal")) { pending = null; closeModal(); return; }
  if ($("#layer [data-tour]") && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || "")) {
    if (e.key === "ArrowRight") { e.preventDefault(); showTour(tourI + 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); showTour(tourI - 1); }
  }
});
window.addEventListener("hashchange", route);
window.addEventListener("beforeunload", () => { if (save.a.dirty) flush("a"); if (save.c.dirty) flush("c"); });

/* ======================= boot ======================= */
(async function boot() {
  $("#role").value = role;
  if (!authClient) gateMsg(authSetupMessage());
  else {
    const { data, error } = await authClient.auth.getSession();
    if (error) gateMsg("Couldn't restore your Supabase session: " + error.message);
    else setAuthSession(data.session, false);
  }
  try { D = await (await fetch("data.json")).json(); }
  catch { $("#app").innerHTML = `<div class="banner">The assessment method couldn't be loaded. Reload the page to try again.</div>`; return; }
  DEF = Eng.defaultMethod(D); M = clone(DEF);
  const use = (n) => (window.claude && window.claude.use ? timeout(window.claude.use(n).catch(() => null), 10000) : Promise.resolve(null));
  [db, user, downloads] = await Promise.all([use("db"), use("user"), use("downloads")]);
  if (user) {
    try { me = await user.id(); } catch {}
    try { canEdit = !!(await user.canEdit()); } catch {}
    try { const w = await user.can("data.write"); if (w === false) hostReadOnly = readOnly = true; } catch {}
  }
  if (!db) canEdit = true; // browser-only mode: the person owns their own copy
  syncAccess();
  route();
  booted = true;
  if (session) afterSignIn(pendingFresh);
})();
}
