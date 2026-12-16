import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { HalfFloatType } from "three";

/**
 * Post-processing chain for the "high" render quality:
 * - N8AO screen-space ambient occlusion: contact darkening in corners, under furniture and in panel joints,
 * - bloom only for really bright pixels (lamps, sun glints on chrome),
 * - neutral filmic tone mapping (keeps material colours true, rolls off highlights on the white van),
 * - SMAA edge smoothing and a very light vignette, like a camera lens.
 *
 * `interior` tightens the AO radius for close-up views inside the cargo area.
 */
export function Effects({ interior, night }: { interior: boolean; night: boolean }) {
  return (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType} renderPriority={1}>
      <N8AO aoRadius={interior ? 0.35 : 0.6} distanceFalloff={interior ? 0.6 : 1} intensity={night ? 2 : 2.6} quality="medium" halfRes depthAwareUpsampling />
      <Bloom mipmapBlur intensity={night ? 0.6 : 0.25} luminanceThreshold={night ? 0.7 : 1.0} luminanceSmoothing={0.2} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <SMAA />
      <Vignette eskil={false} offset={0.32} darkness={0.42} />
    </EffectComposer>
  );
}
