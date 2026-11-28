"use client";

/** Opens the system print sheet; "Save as PDF" (computer) or the share
 *  button in the print preview (iPhone) produces the PDF file. */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}
      style={{ background: "transparent", color: "#0f5c46", border: "1px solid #0f5c46", borderRadius: 10, padding: "12px 18px", fontSize: 16, fontWeight: 600, cursor: "pointer" }}>
      Print
    </button>
  );
}
