/* Assessment engine: the workbook's formulas, rewritten in JavaScript.
   Each function names the sheet and cells it mirrors. Works in the browser
   (window.AIRMEngine) and in Node (module.exports) for testing. */
(function (root) {
  const TIERS = ["Low", "Medium", "High", "Critical"];
  const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

  // Default method values from Materiality_Method. Admins may change these.
  function defaultMethod(D) {
    const m = D.method;
    const optionScores = {};
    D.questions.forEach((q) => q.options.forEach((o) => (optionScores[o.id] = o.score)));
    return {
      dimWeights: { ...m.dimWeights },
      qWeights: Object.fromEntries(D.questions.map((q) => [q.id, q.weight])),
      optionScores,
      thresholds: { ...m.thresholds },
      matrix: m.matrix.map((r) => r.slice()),
      upliftAnswers: m.upliftAnswers,
      effScores: { ...m.effScores },
      bands: m.bands.map((b) => ({ band: b.band, from: b.from_, reduce: b.reduce })),
      criticalFloor: m.criticalFloor,
    };
  }

  function band(score, th) {
    if (typeof score !== "number") return null;
    return score < th.Medium ? 1 : score < th.High ? 2 : score < th.Critical ? 3 : 4;
  }

  // ---------------- Step 1: Materiality_Assessment ----------------
  function step1(D, M, A) {
    const sel = A.mat || {};
    const qs = D.questions.map((q) => {
      const picked = (sel[q.id] || []).filter((id) => q.options.some((o) => o.id === id));
      const n = picked.length;
      const ok = q.multi ? n >= 1 : n === 1;
      const check = n === 0 ? (q.multi ? "Select at least one" : "Select one") : !q.multi && n > 1 ? "Select only one" : "OK";
      const score = n ? Math.max(...picked.map((id) => Number(M.optionScores[id]))) : null; // H
      const weight = Number(M.qWeights[q.id]); // G
      return { id: q.id, dim: q.dim, picked, ok, check, score, weight, points: score == null ? null : (weight * score) / 100 };
    });
    const dims = {};
    const counts = { Impact: 8, Complexity: 7, Reliance: 6 };
    for (const d of Object.keys(M.dimWeights)) {
      const dq = qs.filter((q) => q.dim === d);
      const done = dq.filter((q) => q.ok).length;
      let score = null;
      if (done >= counts[d]) {
        const pts = dq.reduce((s, q) => s + (q.points || 0), 0);
        const w = dq.reduce((s, q) => s + q.weight, 0);
        score = round2((pts / w) * 100); // E11:E13
      }
      dims[d] = { total: dq.length, done, weight: Number(M.dimWeights[d]), score, tier: score == null ? "" : TIERS[band(score, M.thresholds) - 1] };
    }
    const allOK = qs.filter((q) => q.ok).length >= 21;
    let overall = null, tierNum = null, floor = null, materiality = "Incomplete", level = "Incomplete", involves = "";
    if (allOK) {
      const dw = Object.values(dims).reduce((s, d) => s + d.weight, 0);
      overall = round2(Object.values(dims).reduce((s, d) => s + d.score * d.weight, 0) / dw); // E14
      tierNum = band(overall, M.thresholds); // E15
      const byId = Object.fromEntries(qs.map((q) => [q.id, q]));
      // E16: O2 = (I1 or I6 >= 4) and Reliance >= 3 ; O1 = any Impact q >= 4 or any q >= 5
      if (((byId.I1.score || 0) >= 4 || (byId.I6.score || 0) >= 4) && dims.Reliance.score >= 3) floor = 4;
      else if (qs.some((q) => q.dim === "Impact" && q.score >= 4) || qs.some((q) => q.score >= 5)) floor = 3;
      else floor = 1;
      materiality = TIERS[Math.max(tierNum, floor) - 1]; // E17
      const lv = D.method.levels[materiality];
      level = lv.level; // E18
      involves = lv.involves; // E19
    }
    return {
      qs, dims, allOK, answered: qs.filter((q) => q.ok).length, overall, tierNum,
      tierName: tierNum ? TIERS[tierNum - 1] : "", floor,
      floorText: floor == null ? "" : floor === 4 ? "O2 applies" : floor === 3 ? "O1 applies" : "None",
      materiality, level, involves,
    };
  }

  // ---------------- Step 2: Risk_Applicability ----------------
  function step2(D, A, s1) {
    const sel = A.mat || {};
    const okq = Object.fromEntries(s1.qs.map((q) => [q.id, q.ok]));
    const chosen = new Set(Object.values(sel).flat());
    const ans = A.appl || {};
    return D.applicability.map((q) => {
      let auto;
      if (q.fixed) auto = "Yes";
      else if (q.auto.length) {
        if (q.auto.some((id) => chosen.has(id))) auto = "Yes";
        else if (q.autoReq.every((id) => okq[id])) auto = "No";
        else auto = "Answer Step 1 first";
      } else auto = "n/a (business user question)";
      const user = q.fixed ? "" : ans[q.id] || "";
      const final = q.fixed ? "Yes" : user !== "" ? user : auto === "Yes" || auto === "No" ? auto : ""; // F
      const triggered = final === "" ? "Pending" : final === q.trigger || final === "Not sure" ? "Yes" : "No"; // H
      return { id: q.id, auto, user, final, triggered, overridden: !!user && q.auto.length > 0 && user !== auto };
    });
  }

  // ---------------- Step 3 and 4: Applicable_Risks, Inherent_Risk ----------------
  function step34(D, M, s1, s2) {
    const trig = Object.fromEntries(s2.map((q) => [q.id, q.triggered]));
    const impact = band(s1.dims.Impact.score, M.thresholds); // D4
    const c = s1.dims.Complexity.score, r = s1.dims.Reliance.score;
    const likBase = typeof c === "number" && typeof r === "number" ? band((c + r) / 2, M.thresholds) : null; // D5
    return D.risks.map((rk) => {
      const qs = D.applicability.filter((q) => q.risks.includes(rk.id));
      const by = qs.filter((q) => trig[q.id] === "Yes").map((q) => q.id);
      const applicable = by.length ? "Yes" : qs.some((q) => trig[q.id] === "Pending") ? "Pending" : "No";
      const uplift = by.length >= Number(M.upliftAnswers) ? 1 : 0;
      const lik = likBase == null ? null : Math.min(4, likBase + uplift);
      let inherent;
      if (applicable === "No") inherent = "Not applicable";
      else if (applicable === "Pending") inherent = "Pending";
      else if (impact == null || lik == null) inherent = "Complete Step 1";
      else inherent = M.matrix[lik - 1][impact - 1];
      const num = TIERS.indexOf(inherent) + 1;
      const how = num > 0 ? `Impact ${impact} x Likelihood ${lik}` + (uplift ? ` (base ${likBase} +1: ${by.length} triggering answers)` : "") : "";
      return { id: rk.id, dim: rk.dim, name: rk.name, abs: rk.abs, applicable, by, mappedQs: qs.map((q) => q.id), impact, likBase, uplift, lik, inherent, num, how };
    });
  }

  // ---------------- Step 5: Controls_To_Test ----------------
  function step5(D, M, A, risks) {
    const app = Object.fromEntries(risks.map((r) => [r.id, r.applicable]));
    const res = A.ctrl || {}, prog = A.prog || {};
    const rate = (design, operating) => design === "Not Applicable" || operating === "Not Applicable" ? "Not Applicable" : design === "Not Effective" ? "Not Effective" : operating === "" || operating === "Not Tested" ? "Not Tested" : operating;
    return D.controls.map((c) => {
      const track = c.track || "U";
      if (track === "A") return { id: c.id, track, scope: c.staticScope, inScope: false, inherited: false, applicableCount: 0, design: "", operating: "", rating: "Evidenced", score: null, owner: c.owner };
      if (track !== "U") {
        const p = prog[c.id] || {}, rating = rate(p.design || "", p.operating || "");
        const score = rating in M.effScores ? Number(M.effScores[rating]) : null;
        return { id: c.id, track, scope: c.staticScope, inScope: false, inherited: true, applicableCount: 0, design: p.design || "", operating: p.operating || "", rating, score, owner: c.owner };
      }
      let scope = c.staticScope, applicableCount = 0;
      if (!scope) {
        const rows = D.mapping.filter((m) => m.control === c.id);
        applicableCount = rows.filter((m) => app[m.risk] === "Yes").length; // K
        scope = applicableCount > 0 ? "In scope: linked to applicable risk"
          : rows.some((m) => app[m.risk] === "Pending") ? "Pending: complete Step 2" : "Out of scope: linked risks not applicable";
      }
      const r = res[c.id] || {};
      const design = r.design || "", operating = r.operating || "";
      let rating;
      if (scope.startsWith("Out")) rating = "Out of scope";
      else if (scope.startsWith("Pending")) rating = "Pending";
      else if (design === "Not Applicable" || operating === "Not Applicable") rating = "Not Applicable";
      else if (design === "Not Effective") rating = "Not Effective";
      else if (operating === "" || operating === "Not Tested") rating = "Not Tested";
      else rating = operating; // O
      const score = rating in M.effScores ? Number(M.effScores[rating]) : null; // P
      return { id: c.id, track, scope, inScope: scope.startsWith("In scope"), inherited: false, applicableCount, design, operating, rating, score, owner: c.owner };
    });
  }

  // ---------------- Step 6: Residual_Risk_Dashboard ----------------
  function step6(D, M, risks, ctrls) {
    const byId = Object.fromEntries(ctrls.map((c) => [c.id, c]));
    const floorNum = TIERS.indexOf(M.criticalFloor) + 1;
    const bands = M.bands.slice().sort((a, b) => b.from - a.from);
    const rows = risks.map((rk) => {
      const maps = D.mapping.filter((m) => m.risk === rk.id).map((m) => byId[m.control]).filter(Boolean);
      const inScope = maps.filter((c) => c.inScope);
      // Enterprise and baseline controls are tested once for the bank; their latest rated result feeds in here.
      const inherited = maps.filter((c) => c.inherited && c.score > 0);
      const rated = inScope.filter((c) => c.score > 0).concat(inherited);
      const tested = inScope.filter((c) => c.rating !== "Not Tested" && c.rating !== "Not Applicable");
      const avg = rated.length ? round2(rated.reduce((s, c) => s + c.score, 0) / rated.length) : null;
      let eff = "";
      if (avg == null) eff = rk.num > 0 ? "No rated controls" : "";
      else {
        const b = bands.find((b) => avg >= b.from);
        eff = b ? b.band : "Not Effective";
      }
      const bandRow = M.bands.find((b) => b.band === eff);
      const reduce = rk.num > 0 ? (bandRow ? Number(bandRow.reduce) : 0) : null;
      const resNum = rk.num > 0 ? Math.max(rk.num === 4 ? floorNum : 1, rk.num - reduce) : 0;
      const residual = resNum > 0 ? TIERS[resNum - 1] : rk.inherent;
      return { ...rk, linked: inScope.length, inheritedN: inherited.length, inheritedIds: inherited.map((c) => c.id), rated: rated.length, tested: tested.length, avg, eff, reduce, resNum, residual, controls: inScope.map((c) => c.id) };
    });
    const incomplete = rows.some((r) => r.inherent === "Pending" || r.inherent === "Complete Step 1");
    const maxRes = Math.max(0, ...rows.map((r) => r.resNum));
    const overall = incomplete || maxRes === 0 ? "Incomplete" : TIERS[maxRes - 1];
    const grid = TIERS.map((i) => TIERS.map((r) => rows.filter((x) => x.inherent === i && x.residual === r).length));
    const dims = [...new Set(D.risks.map((r) => r.dim))].sort().map((d) => {
      const dr = rows.filter((r) => r.dim === d);
      const mi = Math.max(0, ...dr.map((r) => r.num)), mr = Math.max(0, ...dr.map((r) => r.resNum));
      return { dim: d, applicable: dr.filter((r) => r.inherent !== "Not applicable").length, inh: mi ? TIERS[mi - 1] : "-", res: mr ? TIERS[mr - 1] : "-" };
    });
    const owners = D.departments.map((d) => {
      const oc = ctrls.filter((c) => c.owner === d.name && c.inScope);
      const k = (x) => oc.filter((c) => c.rating === x).length;
      return { owner: d.name, inScope: oc.length, Effective: k("Effective"), "Largely Effective": k("Largely Effective"), "Partially Effective": k("Partially Effective"), "Not Effective": k("Not Effective"), "Not Tested": k("Not Tested"), "Not Applicable": k("Not Applicable") };
    });
    const weak = ctrls.filter((c) => c.inScope && (c.rating === "Not Effective" || c.rating === "Partially Effective"));
    return { rows, overall, grid, dims, owners, weak };
  }

  function run(D, M, A) {
    const s1 = step1(D, M, A);
    const s2 = step2(D, A, s1);
    const risks = step34(D, M, s1, s2);
    const ctrls = step5(D, M, A, risks);
    const s6 = step6(D, M, risks, ctrls);
    const inScope = ctrls.filter((c) => c.inScope);
    const summary = {
      materiality: s1.materiality, level: s1.level,
      applAnswered: s2.filter((q) => q.final !== "").length, applTotal: s2.length,
      applicable: risks.filter((r) => r.applicable === "Yes").length,
      pendingRisks: risks.filter((r) => r.applicable === "Pending").length,
      highCrit: risks.filter((r) => r.inherent === "High" || r.inherent === "Critical").length,
      inScope: inScope.length,
      linked: ctrls.filter((c) => c.scope === "In scope: linked to applicable risk").length,
      baseline: ctrls.filter((c) => c.scope === "In scope: applies to every use case").length,
      enterprise: ctrls.filter((c) => c.track === "E").length,
      programme: ctrls.filter((c) => c.inherited).length,
      evidenced: ctrls.filter((c) => c.track === "A").length,
      outScope: ctrls.filter((c) => c.scope.startsWith("Out")).length,
      pendingScope: ctrls.filter((c) => c.scope.startsWith("Pending")).length,
      tested: inScope.filter((c) => c.rating !== "Not Tested").length,
      residual: s6.overall,
    };
    return { s1, s2, risks, ctrls, s6, summary };
  }

  const api = { TIERS, defaultMethod, run, band };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AIRMEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
