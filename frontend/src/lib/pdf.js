import { jsPDF } from "jspdf";

/**
 * Sanitizes any text to strictly ensure no provider or internal LLM model names appear.
 */
export function sanitizeText(text) {
  if (!text) return "";
  return String(text)
    .replace(/groq/gi, "CodeSage Engine")
    .replace(/gpt-oss(?:-20b)?/gi, "CodeSage Reasoning Model")
    .replace(/openai/gi, "CodeSage AI")
    .replace(/anthropic|claude|llama|meta/gi, "CodeSage Analyzer");
}

export function generateReviewPdf(review, currentUser) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  function checkPageBreak(spaceNeeded = 25) {
    if (y + spaceNeeded > pageHeight - margin) {
      doc.addPage();
      y = margin;
      return true;
    }
    return false;
  }

  // --- Header ---
  doc.setFillColor(108, 99, 255); // Brand Accent #6c63ff
  doc.rect(margin, y, contentWidth, 3, "F");
  y += 10;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(40, 44, 52);
  doc.text("CodeSage AI", margin, y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(13);
  doc.setTextColor(100, 110, 125);
  doc.text("Automated Code Review Report", margin, y + 6);
  y += 16;

  // Metadata block
  doc.setFontSize(9);
  doc.setTextColor(120, 125, 135);
  const genDate = new Date().toLocaleString();
  doc.text(`Generated: ${genDate}`, margin, y);
  doc.text(`Review ID: ${review.id || "N/A"}`, margin + 70, y);
  const requester = currentUser?.name || currentUser?.full_name || currentUser?.email || currentUser?.phone;
  if (requester) {
    doc.text(`Requested By: ${String(requester).slice(0, 32)}`, margin + 130, y);
  }
  y += 6;

  doc.setDrawColor(220, 225, 235);
  doc.line(margin, y, margin + contentWidth, y);
  y += 8;

  // --- Executive Summary Box ---
  const summary = review.summary || {};
  const totalFindings = summary.total_findings || 0;
  const highCount = summary.high || 0;
  const mediumCount = summary.medium || 0;
  const lowCount = summary.low || 0;
  const files = review.files || review.review_files || [];
  const totalFiles = files.length;

  doc.setFillColor(245, 247, 250);
  doc.roundedRect(margin, y, contentWidth, 24, 3, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(70, 75, 85);
  doc.text("REVIEW SUMMARY", margin + 6, y + 7);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(80, 85, 95);
  doc.text(`Files Analyzed: ${totalFiles}`, margin + 6, y + 15);
  doc.text(`Total Findings: ${totalFindings}`, margin + 50, y + 15);

  // Severity Chips in Summary
  // High
  doc.setTextColor(235, 59, 90);
  doc.setFont("helvetica", "bold");
  doc.text(`High: ${highCount}`, margin + 100, y + 15);

  // Medium
  doc.setTextColor(243, 156, 18);
  doc.text(`Medium: ${mediumCount}`, margin + 125, y + 15);

  // Low
  doc.setTextColor(32, 191, 107);
  doc.text(`Low: ${lowCount}`, margin + 155, y + 15);

  y += 30;

  // --- Detailed Findings Per File ---
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(40, 44, 52);
  doc.text("Detailed Findings", margin, y);
  y += 8;

  // Use files defined above

  if (files.length === 0 || totalFindings === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(10);
    doc.setTextColor(110, 115, 125);
    doc.text("No issues or vulnerabilities detected across reviewed files.", margin, y);
    y += 15;
  } else {
    for (const file of files) {
      checkPageBreak(30);

      // File header banner
      doc.setFillColor(235, 240, 245);
      doc.roundedRect(margin, y, contentWidth, 9, 2, 2, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(45, 52, 54);
      doc.text(`File: ${sanitizeText(file.name)}`, margin + 4, y + 6);

      const fileFindingsCount = (file.findings || []).length;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(100, 110, 120);
      doc.text(
        `${fileFindingsCount} finding${fileFindingsCount === 1 ? "" : "s"}`,
        margin + contentWidth - 25,
        y + 6
      );
      y += 13;

      if (!file.findings || file.findings.length === 0) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(9);
        doc.setTextColor(120, 125, 135);
        doc.text("Clean - No issues reported for this file.", margin + 4, y);
        y += 8;
        continue;
      }

      for (const finding of file.findings) {
        checkPageBreak(40);

        // Severity indicator color
        const sev = (finding.severity || "Medium").toUpperCase();
        if (sev === "HIGH") {
          doc.setTextColor(235, 59, 90);
        } else if (sev === "LOW") {
          doc.setTextColor(32, 191, 107);
        } else {
          doc.setTextColor(243, 156, 18);
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.text(`[${sev}]`, margin + 4, y);

        // Title and Line Number
        doc.setTextColor(45, 52, 54);
        doc.text(`Line ${finding.line}: ${sanitizeText(finding.title)}`, margin + 24, y);
        y += 5;

        // Explanation
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(80, 85, 95);
        const explanationLines = doc.splitTextToSize(
          sanitizeText(finding.explanation),
          contentWidth - 8
        );
        doc.text(explanationLines, margin + 4, y);
        y += explanationLines.length * 4.2 + 2;

        // Suggested Fix (if present)
        if (finding.fix && finding.fix.trim()) {
          checkPageBreak(25);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8);
          doc.setTextColor(108, 99, 255);
          doc.text("Suggested Fix:", margin + 4, y);
          y += 4;

          const fixCode = sanitizeText(finding.fix.trim());
          const fixLines = doc.splitTextToSize(fixCode, contentWidth - 14);
          const fixBoxHeight = fixLines.length * 3.8 + 6;

          checkPageBreak(fixBoxHeight + 5);

          // Code background
          doc.setFillColor(40, 44, 52);
          doc.roundedRect(margin + 4, y, contentWidth - 8, fixBoxHeight, 2, 2, "F");

          doc.setFont("courier", "normal");
          doc.setFontSize(7.5);
          doc.setTextColor(220, 225, 235);
          doc.text(fixLines, margin + 7, y + 4.5);

          y += fixBoxHeight + 5;
        }

        // Divider line between findings
        doc.setDrawColor(230, 235, 240);
        doc.line(margin + 4, y, margin + contentWidth - 4, y);
        y += 6;
      }

      y += 6;
    }
  }

  // --- Footer: "CodeSage AI | Page X of Y" ---
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(130, 135, 145);
    doc.text(
      `CodeSage AI | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 10,
      { align: "center" }
    );
  }

  // Save the PDF
  const safeFilename = `CodeSage_AI_Report_${(review.id || "review").slice(0, 8)}.pdf`;
  doc.save(safeFilename);
}

export const generatePDFReport = generateReviewPdf;
