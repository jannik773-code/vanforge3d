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
 * AO and vignette are deliberately light: the planning view must keep every corner of the interior readable.
 * `interior` tightens and weakens the AO further for close-up views inside the cargo area.
 */
export function Effects({ interior, night }: { interior: boolean; night: boolean }) {
  return (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType} renderPriority={1}>
      <N8AO aoRadius={interior ? 0.2 : 0.4} distanceFalloff={interior ? 0.5 : 1} intensity={interior ? 0.7 : 1.2} quality="medium" halfRes depthAwareUpsampling />
      <Bloom mipmapBlur intensity={night ? 0.6 : 0.25} luminanceThreshold={night ? 0.7 : 1.0} luminanceSmoothing={0.2} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <SMAA />
      <Vignette eskil={false} offset={0.4} darkness={0.2} />
    </EffectComposer>
  );
}
