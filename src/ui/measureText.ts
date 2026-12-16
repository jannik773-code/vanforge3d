/**
 * UI strings of the measuring tool ("Zollstock") in one place. German source text in `tr()`; the language is fixed
 * at startup, so module-level translation is safe.
 */
import { tr } from "../core/i18n";

export const MEASURE_TEXT = {
  toolbarLabel: tr("📏 Zollstock"),
  toolbarTitle: tr("Zollstock: Messlinie zwischen zwei Punkten ziehen, rastet an Ecken, Kanten und Kantenmitten ein (M)"),
  status: tr("Zollstock: Startpunkt und Endpunkt anklicken · Umschalt = achsparallel · Alt = ohne Einrasten · Esc beendet"),
  barTitle: tr("📏 Zollstock"),
  hintStart: tr("Startpunkt anklicken"),
  hintEnd: tr("Endpunkt anklicken · Umschalt hält die Linie achsparallel (X/Y/Z) · Alt rastet nicht ein"),
  hintMouse: tr("Linke Maustaste ziehen dreht die Kamera wie gewohnt"),
  count: (n: number) => (n === 1 ? tr("1 Messlinie") : tr("{0} Messlinien", n)),
  clearAll: tr("Alle löschen"),
  clearAllTitle: tr("Alle Messlinien entfernen"),
  done: tr("Fertig"),
  doneTitle: tr("Zollstock beenden (Esc) – die Messlinien bleiben sichtbar"),
  remove: tr("Messlinie löschen"),
  snap: { vertex: tr("Ecke"), midpoint: tr("Mitte"), edge: tr("Kante"), face: tr("Fläche"), point: tr("Messpunkt") },
  axis: { x: tr("parallel X (quer)"), y: tr("parallel Y (längs)"), z: tr("parallel Z (Höhe)") },
} as const;
