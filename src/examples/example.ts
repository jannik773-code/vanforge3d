import { defaultCabinetParams } from "../core/generators";
import { addCabinet, addPanel, createProject } from "../core/project";
import type { Project } from "../core/model";
import { tr } from "../core/i18n";

/**
 * Beispielprojekt: Proace City L2 mit
 *  - Küchenmodul an der linken Wand vor dem Radkasten (2 Schubladen, Front zur Fahrzeugmitte)
 *  - Bettunterbau zwischen den Radkästen mit Heckauszug (öffnet zur Hecktür)
 *  - Liegefläche aus 18 mm Birke Multiplex
 * Fahrzeugmaße, die nur GESCHÄTZT sind, führen bewusst zu Prüfhinweisen.
 */
export function buildExampleProject(): Project {
  const p = createProject("Beispiel: Proace City L2 Basis-Ausbau");
  p.meta.notes = tr("Beispielprojekt zum Ausprobieren. Maße der Möbel frei gewählt.");
  addCabinet(
    p,
    { ...defaultCabinetParams(), width: 800, depth: 450, height: 700, drawerCount: 2, extension: 380, drawerDepth: 400 },
    { name: "Küchenmodul links", position: { x: -355, y: 1250, z: 0 }, rotationZ: 90 },
  );
  addCabinet(
    p,
    { ...defaultCabinetParams(), width: 1200, depth: 1000, height: 290, drawerCount: 1, extension: 600, drawerDepth: 900, thickness: 15 },
    { name: "Bettunterbau mit Heckauszug", position: { x: -600, y: 80, z: 0 } },
  );
  addPanel(p, { name: "Liegefläche", size: { x: 1200, y: 1100, z: 18 }, position: { x: -600, y: 80, z: 290 }, thicknessAxis: "z", materialId: "birch" });
  return p;
}
