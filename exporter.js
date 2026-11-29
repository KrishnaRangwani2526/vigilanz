/* Fills the v11 workbook template with one assessment's inputs.
   Only the yellow input cells are written; every formula stays in place,
   so Excel recalculates the same results the portal shows. */
(function (root) {
  function fill(wb, D, M, A) {
    const ma = wb.getWorksheet("Materiality_Assessment");
    const ra = wb.getWorksheet("Risk_Applicability");
    const ct = wb.getWorksheet("Controls_To_Test");
    const mm = wb.getWorksheet("Materiality_Method");
    const h = A.header || {};
    const set = (ws, addr, v) => { ws.getCell(addr).value = v === undefined || v === "" ? null : v; };

    set(ma, "C4", h.name); set(ma, "C5", h.inventoryId); set(ma, "C6", h.businessOwner);
    set(ma, "C7", [h.assessor, h.date].filter(Boolean).join(" / "));
    set(ma, "C8", h.thirdParty);

    const sel = A.mat || {}, notes = A.matNotes || {};
    D.questions.forEach((q) => {
      ma.getCell("G" + q.row).value = Number(M.qWeights[q.id]);
      set(ma, "N" + q.row, notes[q.id]);
      q.options.forEach((o) => {
        ma.getCell("E" + o.row).value = Number(M.optionScores[o.id]);
        set(ma, "F" + o.row, (sel[q.id] || []).includes(o.id) ? "X" : "");
      });
    });
    const r = A.residualInfo || {};
    set(ma, "C138", r.keyControls); set(ma, "C140", r.justification); set(ma, "C141", r.withinAppetite);
    set(ma, "C142", r.approvedBy); set(ma, "C143", r.nextReview);

    const ans = A.appl || {};
    D.applicability.forEach((q) => { if (!q.fixed) set(ra, "E" + q.row, ans[q.id]); });

    const res = A.ctrl || {};
    D.controls.forEach((c) => {
      const x = res[c.id] || {};
      set(ct, "M" + c.row, x.design); set(ct, "N" + c.row, x.operating);
      set(ct, "Q" + c.row, [x.reviewer, x.date].filter(Boolean).join(" / "));
      set(ct, "R" + c.row, [x.evidence, x.link].filter(Boolean).join("\n"));
      set(ct, "S" + c.row, x.finding);
    });

    // Method values, in case an admin changed them in the portal
    mm.getCell("B5").value = Number(M.dimWeights.Impact);
    mm.getCell("B6").value = Number(M.dimWeights.Complexity);
    mm.getCell("B7").value = Number(M.dimWeights.Reliance);
    mm.getCell("B18").value = Number(M.thresholds.Medium);
    mm.getCell("B19").value = Number(M.thresholds.High);
    mm.getCell("B20").value = Number(M.thresholds.Critical);
    M.matrix.forEach((row, i) => row.forEach((v, j) => (mm.getCell(44 + i, 2 + j).value = v)));
    mm.getCell("B49").value = Number(M.upliftAnswers);
    ["Effective", "Largely Effective", "Partially Effective", "Not Effective", "Not Tested"].forEach((k, i) => (mm.getCell(53 + i, 2).value = Number(M.effScores[k])));
    M.bands.forEach((b, i) => { mm.getCell(61 + i, 2).value = Number(b.from); mm.getCell(61 + i, 3).value = Number(b.reduce); });
    mm.getCell("B65").value = M.criticalFloor;

    wb.calcProperties = Object.assign(wb.calcProperties || {}, { fullCalcOnLoad: true });
    return wb;
  }
  const api = { fill };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AIRMExporter = api;
})(typeof window !== "undefined" ? window : globalThis);
