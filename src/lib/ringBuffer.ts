/**
 * Bounded immutable append helper implementing a fixed-capacity ring buffer.
 * Ensures sustained 1 Hz telemetry over multi-hour field tests stays O(capacity) in memory.
 */
export const DEFAULT_RING_BUFFER_CAPACITY = 600;

export function pushRingBuffer<T>(
  buffer: readonly T[],
  item: T,
  capacity: number = DEFAULT_RING_BUFFER_CAPACITY
): T[] {
  if (capacity <= 0) return [];
  if (buffer.length < capacity) {
    return [...buffer, item];
  }
  const excess = buffer.length - capacity + 1;
  return [...buffer.slice(excess), item];
}
