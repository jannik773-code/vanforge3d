/**
 * UI strings of the measuring tool ("Zollstock") in one place so they can be translated together.
 * The UI language is German.
 */
export const MEASURE_TEXT = {
  toolbarLabel: "📏 Zollstock",
  toolbarTitle: "Zollstock: Messlinie zwischen zwei Punkten ziehen, rastet an Ecken, Kanten und Kantenmitten ein (M)",
  status: "Zollstock: Startpunkt und Endpunkt anklicken · Umschalt = achsparallel · Alt = ohne Einrasten · Esc beendet",
  barTitle: "📏 Zollstock",
  hintStart: "Startpunkt anklicken",
  hintEnd: "Endpunkt anklicken · Umschalt hält die Linie achsparallel (X/Y/Z) · Alt rastet nicht ein",
  hintMouse: "Linke Maustaste ziehen dreht die Kamera wie gewohnt",
  count: (n: number) => (n === 1 ? "1 Messlinie" : `${n} Messlinien`),
  clearAll: "Alle löschen",
  clearAllTitle: "Alle Messlinien entfernen",
  done: "Fertig",
  doneTitle: "Zollstock beenden (Esc) – die Messlinien bleiben sichtbar",
  remove: "Messlinie löschen",
  snap: { vertex: "Ecke", midpoint: "Mitte", edge: "Kante", face: "Fläche", point: "Messpunkt" },
  axis: { x: "parallel X (quer)", y: "parallel Y (längs)", z: "parallel Z (Höhe)" },
} as const;
