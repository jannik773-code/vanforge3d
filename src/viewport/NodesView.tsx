import { memo, useCallback, useEffect, useMemo } from "react";
import { create } from "zustand";
import type { ThreeEvent } from "@react-three/fiber";
import { useThree } from "@react-three/fiber";
import { Edges } from "@react-three/drei";
import { DeviceDetails } from "./DeviceDetails";
import { findProduct } from "../core/products";
import { useRenderInfo } from "./render/quality";
import { familyOf, grainAxis, lookOf, makeBoxGeometry, makeCutGeometry, surfaceOf, texturesFor, tileOf, type Look } from "./materialLook";
import { Plane, Raycaster, Vector2, Vector3, type Object3D } from "three";
import type { GroupNode, LivingMode, Material, PartNode, SceneNode, Vec3 } from "../core/model";
import { DEG2RAD, roundTo, snap } from "../core/units";
import { useStore } from "../state/store";
import { WindowModel } from "./windowModel";
import { FastenerModel } from "./fastenerModel";
import { findFastener } from "../core/fasteners";
import { useDevice } from "../state/device";
import { LONG_PRESS_MS, classifyTouchHold } from "../core/touch";
import { objectRegistry, partPointer, useRegistryVersion, worldToCad } from "./registry";
import { actions } from "../ui/actions";
import { tr } from "../core/i18n";

interface Ctx {
  byParent: Map<string | null, SceneNode[]>;
  mode: LivingMode;
  materials: Map<string, Material>;
  selection: Set<string>;
  collided: Set<string>;
  /** Node id → parent id */
  parents: Map<string, string | null>;
}

function jointPosition(n: GroupNode): [number, number, number] {
  const j = n.joint!;
  if (j.type !== "prismatic") return [0, 0, 0];
  const l = Math.hypot(j.axis.x, j.axis.y, j.axis.z) || 1;
  return [(j.axis.x / l) * j.value, (j.axis.y / l) * j.value, (j.axis.z / l) * j.value];
}

/** Nearest ancestor (including itself) with a joint */
function jointAncestor(id: string): GroupNode | null {
  const nodes = useStore.getState().project.nodes;
  let cur = nodes.find((n) => n.id === id);
  while (cur) {
    if (cur.type === "group" && cur.joint) return cur;
    const pid: string | null = cur.parentId;
    cur = pid ? nodes.find((n) => n.id === pid) : undefined;
  }
  return null;
}

function hasLockedAncestor(id: string): boolean {
  const nodes = useStore.getState().project.nodes;
  let cur = nodes.find((n) => n.id === id);
  while (cur) {
    if (cur.locked) return true;
    const pid = cur.parentId;
    cur = pid ? nodes.find((n) => n.id === pid) : undefined;
  }
  return false;
}

function topLevel(id: string): string {
  const nodes = useStore.getState().project.nodes;
  let cur = nodes.find((n) => n.id === id);
  while (cur && cur.parentId) {
    const pid: string = cur.parentId;
    cur = nodes.find((n) => n.id === pid);
  }
  return cur?.id ?? id;
}

const register = (id: string) => (o: Object3D | null) => {
  if (o) {
    if (objectRegistry.get(id) !== o) {
      objectRegistry.set(id, o);
      useRegistryVersion.getState().bump();
    }
  } else if (objectRegistry.has(id)) {
    objectRegistry.delete(id);
  }
};

const PartMesh = memo(function PartMesh({ node, ctx }: { node: PartNode; ctx: Ctx }) {
  const fastener = findFastener(node.fastenerId);
  if (fastener) return <FastenerPart node={node} ctx={ctx} />;
  return <BoxPart node={node} ctx={ctx} />;
});

/** Screw, rivet, rivet nut … to scale (not as a box) */
function FastenerPart({ node, ctx }: { node: PartNode; ctx: Ctx }) {
  const onPointerDown = usePartPointer(node);
  const spec = findFastener(node.fastenerId)!;
  return <FastenerModel spec={spec} nodeId={node.id} selected={ctx.selection.has(node.id) || isAncestorSelected(node, ctx)} onPointerDown={onPointerDown} />;
}

/** Placed fasteners light up together with the selected part or assembly they sit on */
function isAncestorSelected(node: PartNode, ctx: Ctx): boolean {
  if (ctx.selection.size === 0) return false;
  let pid = node.parentId;
  while (pid) {
    if (ctx.selection.has(pid)) return true;
    pid = ctx.parents.get(pid) ?? null;
  }
  return false;
}

const BoxPart = memo(function BoxPart({ node, ctx }: { node: PartNode; ctx: Ctx }) {
  const mat = ctx.materials.get(node.materialId);
  const selected = ctx.selection.has(node.id);
  const collided = ctx.collided.has(node.id);
  const onPointerDown = usePartPointer(node);
  const product = findProduct(node.productId);
  const look = product ? "plastic" : lookOf(mat);
  const color = product?.color ?? mat?.color ?? "#cccccc";
  const shaped = node.category === "panel" && !!node.cut;
  const geometry = useMemo(
    () => (shaped ? makeCutGeometry(node, tileOf(look), grainAxis(node), node.id) : makeBoxGeometry(node.size, tileOf(look), grainAxis(node), node.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [node.size.x, node.size.y, node.size.z, node.thicknessAxis, node.grain, node.id, look, shaped ? node.cut : null],
  );
  // Cut part: the geometry already spans 0 … size, a box is centred
  const meshPos: [number, number, number] = shaped ? [0, 0, 0] : [node.size.x / 2, node.size.y / 2, node.size.z / 2];
  useEffect(() => () => geometry.dispose(), [geometry]);
  const tex = useMemo(() => texturesFor(look, color), [look, color]);
  const map = tex?.map ?? null;
  const surf = surfaceOf(look);
  // High quality: light and ambient occlusion show the edges, CAD outlines only for selection and conflicts
  const high = useRenderInfo((s) => s.high);
  if (product?.kind === "window") {
    // Window: own model in the outer skin; the box stays invisible as a handle for selecting/moving
    return (
      <WindowModel node={node} selected={selected || collided}>
        <mesh position={[node.size.x / 2, node.size.y / 2, node.size.z / 2]} geometry={geometry} onPointerDown={onPointerDown} userData={{ nodeId: node.id }}>
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </WindowModel>
    );
  }
  const mesh = (
    <mesh position={meshPos} geometry={geometry} castShadow receiveShadow onPointerDown={onPointerDown} userData={{ nodeId: node.id }}>
      <meshStandardMaterial
        key={map ? "tex" : "plain"}
        map={map}
        color={collided ? "#ff8a8d" : map ? "#ffffff" : color}
        emissive={selected ? "#2f7dff" : collided ? "#a0141a" : "#000000"}
        emissiveIntensity={selected ? 0.35 : collided ? 0.45 : 0}
        normalMap={tex?.normal ?? null}
        roughnessMap={tex?.roughness ?? null}
        roughness={surf.roughness}
        metalness={surf.metalness}
        envMapIntensity={surf.env}
      />
      {(selected || collided || !high) && <Edges color={selected ? "#2f7dff" : collided ? "#d92d33" : edgeColor(look)} threshold={10} />}
    </mesh>
  );
  if (!product?.electric) return mesh;
  return (
    <>
      {mesh}
      <DeviceDetails product={product} size={node.size} />
    </>
  );
});

function edgeColor(look: Look): string {
  switch (familyOf(look)) {
    case "metal":
      return "#6b7178";
    case "wood":
    case "mdf":
      return "#8a6a44";
    default:
      return "#5a5f66";
  }
}

const NodeView = memo(function NodeView({ node, ctx }: { node: SceneNode; ctx: Ctx }) {
  const kids = ctx.byParent.get(node.id) ?? [];
  const t = node.transform;
  const inner =
    node.type === "part" ? (
      <>
        <PartMesh node={node} ctx={ctx} />
        {/* Befestiger, die auf diesem Teil sitzen (lokales System des Teils) */}
        {kids.map((k) => (
          <NodeView key={k.id} node={k} ctx={ctx} />
        ))}
      </>
    ) : (
      kids.map((k) => <NodeView key={k.id} node={k} ctx={ctx} />)
    );
  return (
    <group ref={register(node.id)} name={node.id} position={[t.position.x, t.position.y, t.position.z]} rotation={[t.rotation.x * DEG2RAD, t.rotation.y * DEG2RAD, t.rotation.z * DEG2RAD, "XYZ"]} visible={node.visible && (!node.modeOnly || node.modeOnly === ctx.mode)}>
      {node.type === "group" && node.joint ? <JointGroup node={node}>{inner}</JointGroup> : inner}
    </group>
  );
});

function JointGroup({ node, children }: { node: GroupNode; children: React.ReactNode }) {
  const j = node.joint!;
  if (j.type === "prismatic") return <group position={jointPosition(node)}>{children}</group>;
  const l = Math.hypot(j.axis.x, j.axis.y, j.axis.z) || 1;
  const a = new Vector3(j.axis.x / l, j.axis.y / l, j.axis.z / l);
  return (
    <group position={[j.pivot.x, j.pivot.y, j.pivot.z]}>
      <group quaternion={[...quatFromAxisAngle(a, j.value * DEG2RAD)] as [number, number, number, number]}>
        <group position={[-j.pivot.x, -j.pivot.y, -j.pivot.z]}>{children}</group>
      </group>
    </group>
  );
}

function quatFromAxisAngle(a: Vector3, ang: number): [number, number, number, number] {
  const s = Math.sin(ang / 2);
  return [a.x * s, a.y * s, a.z * s, Math.cos(ang / 2)];
}

/**
 * Pointer logic of a part:
 *  - measuring tool active: ignored (MeasureTool handles the clicks)
 *  - part belongs to a joint: dragging moves the joint along its axis (clamped), a click on the handle
 *    opens/closes it with an animation
 *  - otherwise a click selects the assembly; double click or Alt-click selects the single part; Ctrl adds
 *  - moving (dragging furniture or a drawer) only with the RIGHT mouse button; a left drag orbits the camera.
 *    On touch screens a long press picks the part up instead, and a swipe orbits the camera.
 */
function usePartPointer(node: PartNode) {
  const { camera, gl, controls } = useThree();
  return useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0 && e.button !== 2) return;
      if (useStore.getState().ui.sketchTool) return; // sketch mode: clicks belong to the sketch tool
      if (useStore.getState().ui.fastenerTool) return; // placing fasteners: clicks belong to the placing tool
      if (useStore.getState().ui.measureMode) return; // measuring tool picks its points itself (MeasureTool)
      const touch = e.pointerType === "touch";
      // A finger picks a part up after a long press; until then (or if it swipes) it orbits the camera
      let rightButton = e.button === 2;
      e.stopPropagation();
      partPointer.lastTimeStamp = e.nativeEvent.timeStamp;
      const st = useStore.getState();
      const joint = jointAncestor(node.id);
      const pointerId = e.nativeEvent.pointerId;
      const startX = e.nativeEvent.clientX;
      const startY = e.nativeEvent.clientY;
      const startPoint = e.point.clone();
      const startEvent = { ctrlKey: e.nativeEvent.ctrlKey, shiftKey: e.nativeEvent.shiftKey, metaKey: e.nativeEvent.metaKey };
      let moved = false;
      let dragSetup: null | { axisWorld: Vector3; plane: Plane; startHit: Vector3; startValue: number; mmPerWorld: number } = null;
      const ctrl = controls as unknown as { enabled: boolean } | null;
      const rect = gl.domElement.getBoundingClientRect();
      const raycaster = new Raycaster();
      /** Drag plane: horizontal (floor) or facing the camera's view direction (height). */
      const dragPlane = (vertical: boolean, through: Vector3): Plane => {
        let normal = new Vector3(0, 1, 0);
        if (vertical) {
          const camDir = new Vector3();
          camera.getWorldDirection(camDir);
          normal = new Vector3(camDir.x, 0, camDir.z);
          if (normal.lengthSq() < 1e-8) normal = new Vector3(0, 0, 1);
          normal.normalize();
        }
        return new Plane().setFromNormalAndCoplanarPoint(normal, through);
      };
      const hitAt = (cx: number, cy: number, plane: Plane): Vector3 | null => {
        const ndc = new Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        return raycaster.ray.intersectPlane(plane, new Vector3());
      };
      // Ctrl (or Shift) + right mouse button, or the height switch on touch screens: move the whole assembly up and
      // down, even when a drawer was hit
      const heightKey = (ev: { ctrlKey: boolean; shiftKey: boolean; metaKey: boolean }) => ev.ctrlKey || ev.metaKey || ev.shiftKey || useDevice.getState().heightDrag;
      let moveSetup: null | { id: string; obj: Object3D; start: Vec3; plane: Plane; startHit: Vector3; vertical: boolean } = null;
      const pickUp = () => {
        const wantHeight = heightKey(startEvent);
        if (!wantHeight && joint && joint.joint!.type === "prismatic" && !node.locked) {
          const obj = objectRegistry.get(joint.id);
          if (obj) {
            obj.updateWorldMatrix(true, false);
            const j = joint.joint!;
            const axisWorld = new Vector3(j.axis.x, j.axis.y, j.axis.z).transformDirection(obj.matrixWorld);
            const mmPerWorld = 1 / obj.matrixWorld.getMaxScaleOnAxis();
            const camDir = new Vector3();
            camera.getWorldDirection(camDir);
            const side = new Vector3().crossVectors(axisWorld, camDir);
            let normal = new Vector3().crossVectors(axisWorld, side).normalize();
            if (normal.lengthSq() < 1e-8) normal = camDir.clone().negate();
            const plane = new Plane().setFromNormalAndCoplanarPoint(normal, startPoint.clone());
            dragSetup = { axisWorld, plane, startHit: startPoint.clone(), startValue: j.value, mmPerWorld };
          }
        }
        // Free move: dragging a piece of furniture (not a drawer) moves the whole assembly on the floor plane with
        // grid snapping; with Ctrl or Shift held, in height. The key may be pressed or released while dragging.
        if (!dragSetup) {
          const topId = topLevel(node.id);
          const top = st.project.nodes.find((n) => n.id === topId);
          const obj = objectRegistry.get(topId);
          if (top && !top.locked && obj && !hasLockedAncestor(node.id)) {
            const plane = dragPlane(wantHeight, startPoint.clone());
            moveSetup = { id: topId, obj, start: { ...top.transform.position }, plane, startHit: startPoint.clone(), vertical: wantHeight };
          }
        }
        // Right mouse button on a movable part: lock the camera right away
        if ((dragSetup || moveSetup) && ctrl) ctrl.enabled = false;
      };
      if (rightButton) pickUp();
      let holdTimer: ReturnType<typeof setTimeout> | null = null;
      let orbiting = false;
      const cancelHold = () => {
        if (holdTimer) clearTimeout(holdTimer);
        holdTimer = null;
      };
      if (touch && !rightButton) {
        holdTimer = setTimeout(() => {
          holdTimer = null;
          if (orbiting || moved) return;
          rightButton = true;
          pickUp();
          if (dragSetup || moveSetup) {
            if (moveSetup) useStore.getState().select([moveSetup.id]);
            navigator.vibrate?.(12);
          }
        }, LONG_PRESS_MS);
      }
      // A second finger (pinch) during the long press belongs to the camera
      const onOtherDown = (ev: PointerEvent) => {
        if (ev.pointerId === pointerId) return;
        cancelHold();
        orbiting = true;
      };
      let lastPos: Vec3 | null = null;
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (holdTimer && classifyTouchHold(0, Math.hypot(ev.clientX - startX, ev.clientY - startY)) === "orbit") {
          // The finger swiped before the long press: a camera orbit, not a pick-up
          cancelHold();
          orbiting = true;
        }
        if (orbiting) {
          moved = true;
          return;
        }
        if (holdTimer) return;
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) {
          moved = true;
          if (moveSetup) useStore.getState().select([moveSetup.id]);
        }
        if (moved && moveSetup) {
          const vertical = heightKey(ev);
          if (vertical !== moveSetup.vertical) {
            // Mode switched: keep dragging from the current position on the new plane
            const here = hitAt(ev.clientX, ev.clientY, moveSetup.plane);
            if (here) {
              if (lastPos) moveSetup.start = lastPos;
              moveSetup.vertical = vertical;
              moveSetup.plane = dragPlane(vertical, here);
              moveSetup.startHit = here.clone();
            }
          }
          const hit = hitAt(ev.clientX, ev.clientY, moveSetup.plane);
          if (!hit) return;
          const a = worldToCad(moveSetup.startHit.clone());
          const b = worldToCad(hit);
          const set = useStore.getState().project.settings;
          const grid = set.snapEnabled ? set.gridMm : 0;
          const p = moveSetup.start;
          lastPos = moveSetup.vertical
            ? { x: p.x, y: p.y, z: roundTo(snap(p.z + (b.z - a.z), grid), 4) }
            : { x: roundTo(snap(p.x + (b.x - a.x), grid), 4), y: roundTo(snap(p.y + (b.y - a.y), grid), 4), z: p.z };
          moveSetup.obj.position.set(lastPos.x, lastPos.y, lastPos.z);
          return;
        }
        if (moved && dragSetup && joint) {
          const hit = hitAt(ev.clientX, ev.clientY, dragSetup.plane);
          if (!hit) return;
          const delta = hit.sub(dragSetup.startHit).dot(dragSetup.axisWorld) * dragSetup.mmPerWorld;
          useStore.getState().setJointValue(joint.id, dragSetup.startValue + delta);
        }
      };
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cancelHold();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        window.removeEventListener("pointerdown", onOtherDown);
        if (ctrl) ctrl.enabled = true;
        if (moved) {
          if (moveSetup && lastPos) {
            const target = moveSetup.id;
            const pos = lastPos;
            useStore.getState().commit(tr("Verschieben"), (d) => {
              const dn = d.nodes.find((n) => n.id === target);
              if (dn) dn.transform.position = pos;
            });
            useStore.getState().select([target]);
            return;
          }
          if (dragSetup && joint) {
            const s2 = useStore.getState();
            s2.select([joint.id]);
          }
          return;
        }
        const s = useStore.getState();
        if (node.isHandle && joint && !rightButton) {
          const j = joint.joint!;
          const mid = (j.min + j.max) / 2;
          s.animateJoint(joint.id, j.value > mid ? j.min : j.max);
          return;
        }
        // The front of a cabinet without a joint yet (older projects): the handle makes it a flap and opens it
        if (node.isHandle && !joint && !rightButton && !hasLockedAncestor(node.id) && actions.openFrontOf(node.id)) return;
        const additive = ev.ctrlKey || ev.metaKey || ev.shiftKey;
        const top = topLevel(node.id);
        // a second click on an already selected assembly, or Alt-click, selects the single part
        const single = ev.altKey || ev.detail >= 2 || s.selection.includes(top) || s.selection.includes(node.id);
        let target = single ? node.id : top;
        if (single && joint && !s.selection.includes(joint.id) && s.selection.includes(top) && !ev.altKey) target = joint.id;
        s.select([target], additive);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      window.addEventListener("pointerdown", onOtherDown);
    },
    [node, camera, gl, controls],
  );
}

export function NodesView() {
  const nodes = useStore((s) => s.project.nodes);
  const materialsList = useStore((s) => s.project.materials);
  const selectionArr = useStore((s) => s.selection);
  const collidedArr = useCollidedIds();
  const mode = useStore((s) => s.project.mode ?? "day");
  const ctx = useMemo<Ctx>(() => {
    const byParent = new Map<string | null, SceneNode[]>();
    for (const n of nodes) {
      const arr = byParent.get(n.parentId) ?? [];
      arr.push(n);
      byParent.set(n.parentId, arr);
    }
    return { byParent, parents: new Map(nodes.map((n) => [n.id, n.parentId])), mode, materials: new Map(materialsList.map((m) => [m.id, m])), selection: new Set(selectionArr), collided: new Set(collidedArr) };
  }, [nodes, materialsList, selectionArr, collidedArr, mode]);
  const roots = ctx.byParent.get(null) ?? [];
  return (
    <group>
      {roots.map((n) => (
        <NodeView key={n.id} node={n} ctx={ctx} />
      ))}
    </group>
  );
}

/** List of colliding parts set by the analysis (for highlighting). */
export const useCollisionHighlight = create<{ ids: string[]; set: (ids: string[]) => void }>((set) => ({ ids: [], set: (ids) => set({ ids }) }));
function useCollidedIds() {
  return useCollisionHighlight((s) => s.ids);
}
