let islandIndex = 0;

export function nextIslandIndex(): number {
  return islandIndex++;
}

export function resetIslandCounter(): void {
  islandIndex = 0;
}
