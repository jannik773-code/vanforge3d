/**
 * Layout of the workshop hall around the vehicle (display only).
 *
 * Metres, relative to the floor point below the vehicle centre: x = right (sliding door side), z = rear, y = up;
 * the vehicle front points to −z. The hall leaves room for the default camera positions (perspective view and the
 * photo view from the rear right at standing height).
 */
export const HALL = {
  halfWidth: 4.7,
  front: -6.0,
  rear: 5.6,
  height: 3.9,
} as const;

/** Painted parking bay around the vehicle. */
export const BAY = {
  halfWidth: 1.55,
  front: -3.1,
  rear: 3.2,
} as const;

export type WallSide = "left" | "right" | "front" | "rear" | "ceiling";

/**
 * Whether a wall (and what is mounted on it) is drawn for a camera at (x, y, z) in hall coordinates.
 * A wall is hidden while the camera is outside the hall on its side, so orbiting out looks into the room.
 */
export function wallVisible(side: WallSide, x: number, y: number, z: number): boolean {
  switch (side) {
    case "left":
      return x > -HALL.halfWidth;
    case "right":
      return x < HALL.halfWidth;
    case "front":
      return z > HALL.front;
    case "rear":
      return z < HALL.rear;
    case "ceiling":
      return y < HALL.height;
  }
}
