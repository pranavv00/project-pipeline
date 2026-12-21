/**
 * Where each wheel of a counter stands, units last. A wheel turns only while the
 * one to its right passes from 9 to 0, as on a real odometer, so the wheels are
 * between digits together during a carry.
 */
export function wheelPositions(value: number, wheels: number): number[] {
  const positions: number[] = [];
  let carry = value - Math.floor(value);
  let rest = Math.floor(value);
  for (let i = 0; i < wheels; i++) {
    const digit = rest % 10;
    positions.unshift(digit + carry);
    carry = digit === 9 ? carry : 0;
    rest = Math.floor(rest / 10);
  }
  return positions;
}
