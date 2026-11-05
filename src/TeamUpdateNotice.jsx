import { useEffect, useRef, useState } from "react";
import { doc, getDoc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";
import { COOLDOWN_UPDATE_ID, shouldShowCooldownUpdate } from "./teamUpdates.js";

export function CooldownUpdateDialog({ onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    dialogRef.current?.querySelector("button")?.focus();
    return () => previousFocus?.focus?.();
  }, []);

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    if (event.key === "Tab") {
      const buttons = [...dialogRef.current.querySelectorAll("button")];
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 10000, display: "grid", placeItems: "center", padding: 16, background: "rgba(2,6,23,0.88)" }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cooldown-update-title" aria-describedby="cooldown-update-description" onKeyDown={handleKeyDown}
        style={{ position: "relative", width: "min(520px, 100%)", boxSizing: "border-box", maxHeight: "calc(100dvh - 32px)", overflowY: "auto", padding: 28, borderRadius: 20, border: "1px solid #22c55e", background: "#0f172a", color: "#f8fafc", boxShadow: "0 24px 80px rgba(0,0,0,0.5)" }}>
        <button onClick={onClose} aria-label="Update schließen" style={{ position: "absolute", top: 12, right: 12, minWidth: 44, minHeight: 44, fontSize: 24, color: "#cbd5e1", background: "transparent", border: "none", cursor: "pointer" }}>×</button>
        <h2 id="cooldown-update-title" style={{ margin: "0 48px 8px 0", color: "#4ade80", fontSize: 32 }}>UPDATE!</h2>
        <h3 style={{ margin: "0 0 16px", fontSize: 21 }}>Neue Regel für die Antwortprüfung</h3>
        <div id="cooldown-update-description" style={{ lineHeight: 1.6, color: "#e2e8f0" }}>
          <p>Nach jeder <strong>falschen oder nur teilweise richtigen Antwort</strong> startet für diese Frage ein Cooldown:</p>
          <table style={{ width: "100%", borderCollapse: "collapse", margin: "16px 0", background: "#1e293b", borderRadius: 12 }}>
            <caption style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}>Cooldown nach Quizrunde</caption>
            <tbody>{[["Runde 1", "2 Minuten"], ["Runde 2", "4 Minuten"], ["Runde 3", "6 Minuten"]].map(([round, duration]) => (
              <tr key={round}><th scope="row" style={{ padding: "10px 16px", textAlign: "left" }}>{round}</th><td style={{ padding: "10px 16px", color: "#fbbf24", fontWeight: 700 }}>{duration}</td></tr>
            ))}</tbody>
          </table>
          <p>Die Pause gilt <strong>pro Team und pro Frage – auf allen Geräten</strong>. Währenddessen sind das Antwortfeld und der Prüfen-Button dieser Frage gesperrt. Eine 🚩 Flagge zeigt die Restzeit und die Uhrzeit an, ab der ihr es erneut versuchen könnt.</p>
          <p><strong>Alle anderen Fragen bleiben verfügbar.</strong> Richtige Antworten lösen keinen Cooldown aus und bleiben wie gewohnt gesperrt.</p>
          <p>Nach Ablauf könnt ihr die Frage wieder bearbeiten, solange die Runde und die Antwortzeit noch offen sind. Jeder weitere falsche oder teilweise richtige Versuch startet dieselbe Pause der jeweiligen Runde erneut.</p>
        </div>
        <button onClick={onClose} style={{ width: "100%", minHeight: 48, marginTop: 8, border: "none", borderRadius: 12, background: "#22c55e", color: "#052e16", fontWeight: 800, fontSize: 18, cursor: "pointer" }}>Verstanden – weiter zum Quiz</button>
      </section>
    </div>
  );
}

export default function TeamUpdateNotice({ teamId, sessionCreatedAt }) {
  const [createdAt, setCreatedAt] = useState(undefined);
  const [acknowledged, setAcknowledged] = useState(undefined);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    getDoc(doc(db, "teams", teamId)).then((snapshot) => {
      if (active) setCreatedAt(snapshot.data()?.createdAt || sessionCreatedAt || null);
    }).catch(() => { if (active) setCreatedAt(sessionCreatedAt || null); });
    const unsubscribe = onSnapshot(doc(db, "teams", teamId, "updates", COOLDOWN_UPDATE_ID), (snapshot) => {
      if (active) setAcknowledged(snapshot.exists());
    }, () => { if (active) setAcknowledged(false); });
    return () => { active = false; unsubscribe(); };
  }, [teamId, sessionCreatedAt]);

  function close() {
    setDismissed(true);
    const ref = doc(db, "teams", teamId, "updates", COOLDOWN_UPDATE_ID);
    runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) transaction.set(ref, { acknowledgedAt: serverTimestamp() });
    }).catch((error) => console.error("UPDATE ACKNOWLEDGEMENT ERROR:", error));
  }

  if (dismissed || acknowledged === undefined || createdAt === undefined || !shouldShowCooldownUpdate(createdAt, acknowledged)) return null;
  return <CooldownUpdateDialog onClose={close} />;
}
