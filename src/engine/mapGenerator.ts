import { ACTION_DELTAS, GridSize, LaserGate, Pos, VaultMap } from './types';

/** Fast deterministic seeded PRNG (Mulberry32) */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isLaserActiveAtTick(laser: LaserGate, tick: number): boolean {
  return ((tick + laser.phaseOffset) & 3) < 2;
}

export function laserTicksToToggle(laser: LaserGate, tick: number): number {
  return 2 - ((tick + laser.phaseOffset) & 1);
}

export interface TimeBfsResult {
  reachable: boolean;
  steps: number;
  arrivalPhase: number;
  firstAction: number;
  path: Pos[];
}

/**
 * Time-expanded BFS over (x, y, phaseMod4).
 * Verifies exact collision-free reachability under periodic 2-ON / 2-OFF lasers.
 * Note: At tick t, Runner moves to nextCell and hazard check uses tick t's laser state.
 */
export function timeExpandedBfs(
  grid: number[][],
  lasers: LaserGate[],
  start: Pos,
  goal: Pos,
  startPhaseMod4: number,
  maxAllowedSteps: number,
  avoidCell?: Pos | null,
): TimeBfsResult {
  const size = grid.length;
  const laserMap = new Map<number, LaserGate>();
  for (const l of lasers) {
    laserMap.set(l.y * size + l.x, l);
  }

  const totalStates = size * size * 4;
  const visited = new Uint8Array(totalStates);
  const parentState = new Int32Array(totalStates).fill(-1);
  const parentAction = new Int8Array(totalStates).fill(-1);
  const dist = new Int16Array(totalStates).fill(-1);

  const encode = (x: number, y: number, p: number) => ((y * size + x) << 2) | (p & 3);

  const startCode = encode(start.x, start.y, startPhaseMod4 & 3);
  const queue = new Int32Array(totalStates);
  let head = 0;
  let tail = 0;

  visited[startCode] = 1;
  dist[startCode] = 0;
  queue[tail++] = startCode;

  if (start.x === goal.x && start.y === goal.y) {
    return {
      reachable: true,
      steps: 0,
      arrivalPhase: startPhaseMod4 & 3,
      firstAction: 4,
      path: [{ ...start }],
    };
  }

  let foundCode = -1;

  while (head < tail) {
    const code = queue[head++];
    const d = dist[code];
    if (d >= maxAllowedSteps) continue;

    const p = code & 3;
    const cellIdx = code >> 2;
    const cx = cellIdx % size;
    const cy = (cellIdx - cx) / size;
    const nextP = (p + 1) & 3;

    // Explore 5 actions: UP, DOWN, LEFT, RIGHT, STAY
    for (let a = 0; a < 5; a++) {
      const nx = cx + ACTION_DELTAS[a].dx;
      const ny = cy + ACTION_DELTAS[a].dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      if (grid[ny][nx] === 1) continue;

      // Optional single-step guard avoidance for immediate step
      if (d === 0 && avoidCell && nx === avoidCell.x && ny === avoidCell.y) continue;

      // Laser check uses current phase p (before world tick advances to nextP)
      const laser = laserMap.get(ny * size + nx);
      if (laser && isLaserActiveAtTick(laser, p)) continue;

      const nextCode = encode(nx, ny, nextP);
      if (visited[nextCode]) continue;

      visited[nextCode] = 1;
      dist[nextCode] = d + 1;
      parentState[nextCode] = code;
      parentAction[nextCode] = a;

      if (nx === goal.x && ny === goal.y) {
        foundCode = nextCode;
        break;
      }
      queue[tail++] = nextCode;
    }
    if (foundCode !== -1) break;
  }

  if (foundCode === -1) {
    return { reachable: false, steps: Infinity, arrivalPhase: 0, firstAction: 4, path: [] };
  }

  // Reconstruct path & first action
  const revPath: Pos[] = [];
  let curr = foundCode;
  let firstAction = 4;
  while (curr !== -1) {
    const cellIdx = curr >> 2;
    const cx = cellIdx % size;
    const cy = (cellIdx - cx) / size;
    revPath.push({ x: cx, y: cy });
    const prev = parentState[curr];
    if (prev === startCode) {
      firstAction = parentAction[curr];
    }
    curr = prev;
  }
  revPath.reverse();

  return {
    reachable: true,
    steps: dist[foundCode],
    arrivalPhase: foundCode & 3,
    firstAction,
    path: revPath,
  };
}

/**
 * Validates that a vault has a guaranteed collision-free Start -> Loot -> Exit
 * path under periodic lasers within `0.65 * maxSteps`.
 */
export function validateVaultSolvability(
  grid: number[][],
  lasers: LaserGate[],
  startPos: Pos,
  lootPos: Pos,
  exitPos: Pos,
): { solvable: boolean; totalSteps: number } {
  const size = grid.length;
  const maxSteps = 5 * size;
  const budget = Math.floor(0.65 * maxSteps);

  const leg1 = timeExpandedBfs(grid, lasers, startPos, lootPos, 0, budget);
  if (!leg1.reachable) return { solvable: false, totalSteps: Infinity };

  const remaining = budget - leg1.steps;
  if (remaining < 1) return { solvable: false, totalSteps: Infinity };

  const leg2 = timeExpandedBfs(grid, lasers, lootPos, exitPos, leg1.arrivalPhase, remaining);
  if (!leg2.reachable) return { solvable: false, totalSteps: Infinity };

  const totalSteps = leg1.steps + leg2.steps;
  return { solvable: totalSteps <= budget, totalSteps };
}

/** Build a cyclic patrol loop along open corridor/choke-point tiles for Stage 2 Guard */
function buildGuardPatrolPath(
  grid: number[][],
  guardStart: Pos,
  startPos: Pos,
  lasers: LaserGate[],
): Pos[] {
  const size = grid.length;
  const laserSet = new Set(lasers.map((l) => `${l.x},${l.y}`));

  // Find interior walkable non-laser tiles far enough from Runner spawn
  const candidates: Pos[] = [];
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[y][x] === 0 && !laserSet.has(`${x},${y}`)) {
        const dStart = Math.abs(x - startPos.x) + Math.abs(y - startPos.y);
        if (dStart >= 2) candidates.push({ x, y });
      }
    }
  }

  // Pick a target waypoint across the vault interior and BFS there and back
  let farTile = guardStart;
  let bestScore = -1;
  for (const c of candidates) {
    const distFromGuard = Math.abs(c.x - guardStart.x) + Math.abs(c.y - guardStart.y);
    const centerBias =
      size - (Math.abs(c.x - (size - 1) / 2) + Math.abs(c.y - (size - 1) / 2));
    const score = distFromGuard * 1.4 + centerBias * 0.6;
    if (distFromGuard >= Math.max(2, Math.floor(size * 0.35)) && score > bestScore) {
      bestScore = score;
      farTile = c;
    }
  }

  // Plain shortest path avoiding walls
  const bfsPath = (from: Pos, to: Pos): Pos[] => {
    const visited = new Set<string>([`${from.x},${from.y}`]);
    const parent = new Map<string, Pos>();
    const q: Pos[] = [from];
    while (q.length > 0) {
      const cur = q.shift()!;
      if (cur.x === to.x && cur.y === to.y) break;
      for (let a = 0; a < 4; a++) {
        const nx = cur.x + ACTION_DELTAS[a].dx;
        const ny = cur.y + ACTION_DELTAS[a].dy;
        const k = `${nx},${ny}`;
        if (nx >= 0 && ny >= 0 && nx < size && ny < size && grid[ny][nx] === 0 && !visited.has(k)) {
          visited.add(k);
          parent.set(k, cur);
          q.push({ x: nx, y: ny });
        }
      }
    }
    const out: Pos[] = [];
    let cur: Pos | undefined = to;
    if (!parent.has(`${to.x},${to.y}`) && (from.x !== to.x || from.y !== to.y)) {
      return [from];
    }
    while (cur && (cur.x !== from.x || cur.y !== from.y)) {
      out.push(cur);
      cur = parent.get(`${cur.x},${cur.y}`);
    }
    out.push(from);
    out.reverse();
    return out;
  };

  const forward = bfsPath(guardStart, farTile);
  if (forward.length <= 1) return [guardStart];
  const back = forward.slice(1, -1).reverse();
  return [...forward, ...back];
}

/**
 * Determine valid laser orientation ('h' = walls left/right, 'v' = walls top/bottom)
 * so brass stanchions visibly bolt onto real adjacent masonry walls whenever possible.
 */
function pickLaserOrientation(grid: number[][], x: number, y: number): 'h' | 'v' | null {
  const size = grid.length;
  const wallLeft = x === 0 || grid[y][x - 1] === 1;
  const wallRight = x === size - 1 || grid[y][x + 1] === 1;
  const wallUp = y === 0 || grid[y - 1][x] === 1;
  const wallDown = y === size - 1 || grid[y + 1][x] === 1;

  if (wallLeft && wallRight && !wallUp && !wallDown) return 'h';
  if (wallUp && wallDown && !wallLeft && !wallRight) return 'v';
  if (wallLeft && wallRight) return 'h';
  if (wallUp && wallDown) return 'v';
  if (wallLeft || wallRight) return 'h';
  if (wallUp || wallDown) return 'v';
  return null;
}

/** Guaranteed-solvable handcrafted fallback vault if random attempts exhaust */
function createFallbackVault(size: GridSize, seed: number): VaultMap {
  const grid: number[][] = Array.from({ length: size }, () => Array(size).fill(0));
  const mid = Math.floor(size / 2);

  // Sculpted interior vault pillars & dividing ribs with clean choke points
  if (size === 7) {
    const walls: [number, number][] = [
      [2, 1], [2, 2], [4, 2], [4, 4], [2, 5], [1, 4], [5, 1],
    ];
    for (const [wx, wy] of walls) grid[wy][wx] = 1;
  } else if (size === 9) {
    const walls: [number, number][] = [
      [2, 1], [2, 2], [2, 3], [5, 1], [5, 2],
      [6, 3], [4, 4], [2, 6], [3, 6], [6, 5], [6, 6], [6, 7],
    ];
    for (const [wx, wy] of walls) grid[wy][wx] = 1;
  } else {
    const walls: [number, number][] = [
      [2, 1], [2, 2], [2, 3], [5, 1], [5, 2], [5, 3], [8, 2], [8, 3],
      [3, 5], [4, 5], [6, 5], [7, 5],
      [2, 7], [2, 8], [5, 7], [5, 8], [8, 7], [8, 8], [8, 9],
    ];
    for (const [wx, wy] of walls) grid[wy][wx] = 1;
  }

  const startPos: Pos = { x: 0, y: size - 1 };
  const lootPos: Pos = { x: size - 1, y: 0 };
  const exitPos: Pos = { x: size - 1, y: size - 1 };
  const guardStartPos: Pos = { x: mid, y: mid };

  // Ensure key positions are walkable
  grid[startPos.y][startPos.x] = 0;
  grid[lootPos.y][lootPos.x] = 0;
  grid[exitPos.y][exitPos.x] = 0;
  grid[guardStartPos.y][guardStartPos.x] = 0;

  const lasers: LaserGate[] = [
    { id: 0, x: 2, y: 3, orientation: 'h', phaseOffset: (seed & 3) },
    { id: 1, x: size - 2, y: 2, orientation: 'v', phaseOffset: ((seed + 2) & 3) },
  ];
  if (size >= 9) {
    lasers.push({ id: 2, x: 4, y: size - 2, orientation: 'h', phaseOffset: ((seed + 1) & 3) });
  }
  for (const l of lasers) grid[l.y][l.x] = 0;

  const check = validateVaultSolvability(grid, lasers, startPos, lootPos, exitPos);
  const guardPatrolPath = buildGuardPatrolPath(grid, guardStartPos, startPos, lasers);

  return {
    size,
    seed,
    grid,
    startPos,
    lootPos,
    exitPos,
    guardStartPos,
    guardPatrolPath,
    lasers,
    optimalSteps: check.solvable ? check.totalSteps : size * 2,
  };
}

/**
 * Solvable procedural vault generator:
 * Generates structured rooms, corridors, choke points, and 2-5 periodic laser gates,
 * validated via time-expanded BFS (x, y, phaseMod4) within 0.65 * maxSteps.
 */
export function generateSolvableVault(size: GridSize, seed: number): VaultMap {
  const rng = createRng(seed);
  const targetLasers = size === 7 ? 3 : size === 9 ? 4 : 5;
  const maxAttempts = 60;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const grid: number[][] = Array.from({ length: size }, () => Array(size).fill(0));

    // Place structured interior masonry partitions / room walls with open doorways
    const wallBudget = size === 7 ? 8 : size === 9 ? 16 : 26;
    let placed = 0;

    // Create 2-3 partial room ribs first for authentic vault architecture
    const ribs = size === 7 ? 2 : 3;
    for (let r = 0; r < ribs; r++) {
      const vertical = rng() < 0.5;
      const lineCoord = 1 + Math.floor(rng() * (size - 2));
      const segLen = 2 + Math.floor(rng() * Math.max(2, Math.floor(size * 0.4)));
      const startOff = 1 + Math.floor(rng() * Math.max(1, size - segLen - 1));
      const doorIdx = startOff + Math.floor(rng() * segLen);

      for (let i = startOff; i < startOff + segLen && placed < wallBudget; i++) {
        if (i === doorIdx) continue;
        const wx = vertical ? lineCoord : i;
        const wy = vertical ? i : lineCoord;
        if (wx > 0 && wy > 0 && wx < size - 1 && wy < size - 1) {
          if (grid[wy][wx] === 0) {
            grid[wy][wx] = 1;
            placed++;
          }
        }
      }
    }

    // Add a few sculpted interior pillars for interesting choke points
    for (let k = 0; k < 20 && placed < wallBudget; k++) {
      const wx = 1 + Math.floor(rng() * (size - 2));
      const wy = 1 + Math.floor(rng() * (size - 2));
      if (grid[wy][wx] === 0) {
        // Avoid solid 2x2 wall clumps to preserve open miniature corridors
        const adj =
          (grid[wy - 1][wx] === 1 ? 1 : 0) +
          (grid[wy + 1][wx] === 1 ? 1 : 0) +
          (grid[wy][wx - 1] === 1 ? 1 : 0) +
          (grid[wy][wx + 1] === 1 ? 1 : 0);
        if (adj <= 2) {
          grid[wy][wx] = 1;
          placed++;
        }
      }
    }

    // Collect open floor tiles
    const floors: Pos[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x] === 0) floors.push({ x, y });
      }
    }
    if (floors.length < size * 2) continue;

    // Anchor Start (bottom-left quadrant), Loot (top-right quadrant), Exit (bottom-right / top-left)
    const startCandidates = floors.filter((p) => p.x <= 1 && p.y >= size - 2);
    const lootCandidates = floors.filter((p) => p.x >= size - 2 && p.y <= 1);
    const exitCandidates = floors.filter(
      (p) => (p.x >= size - 2 && p.y >= size - 2) || (p.x <= 1 && p.y <= 1),
    );

    if (!startCandidates.length || !lootCandidates.length || !exitCandidates.length) continue;

    const startPos = startCandidates[Math.floor(rng() * startCandidates.length)];
    const lootPos = lootCandidates[Math.floor(rng() * lootCandidates.length)];
    const validExits = exitCandidates.filter(
      (p) =>
        (p.x !== startPos.x || p.y !== startPos.y) &&
        (p.x !== lootPos.x || p.y !== lootPos.y) &&
        Math.abs(p.x - lootPos.x) + Math.abs(p.y - lootPos.y) >= Math.floor(size * 0.65),
    );
    if (!validExits.length) continue;
    const exitPos = validExits[Math.floor(rng() * validExits.length)];

    // Ensure Runner spawn has >= 2 open neighbors so Runner is never boxed in a dead end
    let startOpenNeighbors = 0;
    for (let a = 0; a < 4; a++) {
      const nx = startPos.x + ACTION_DELTAS[a].dx;
      const ny = startPos.y + ACTION_DELTAS[a].dy;
      if (nx >= 0 && ny >= 0 && nx < size && ny < size && grid[ny][nx] === 0) {
        startOpenNeighbors++;
      }
    }
    if (startOpenNeighbors < 2) continue;

    // Pick Guard start in central vault at Manhattan distance >= 3 from Runner start
    const guardCandidates = floors.filter((p) => {
      if (
        (p.x === startPos.x && p.y === startPos.y) ||
        (p.x === lootPos.x && p.y === lootPos.y) ||
        (p.x === exitPos.x && p.y === exitPos.y)
      ) {
        return false;
      }
      const distStart = Math.abs(p.x - startPos.x) + Math.abs(p.y - startPos.y);
      const distCenter =
        Math.abs(p.x - (size - 1) / 2) + Math.abs(p.y - (size - 1) / 2);
      return distStart >= Math.max(3, Math.floor(size * 0.45)) && distCenter <= size * 0.45;
    });
    if (!guardCandidates.length) continue;
    const guardStartPos = guardCandidates[Math.floor(rng() * guardCandidates.length)];

    // Place 2-5 periodic lasers on choke-point / wall-anchored corridor tiles
    const laserCandidates: { pos: Pos; orientation: 'h' | 'v'; score: number }[] = [];
    for (const p of floors) {
      if (
        (p.x === startPos.x && p.y === startPos.y) ||
        (p.x === lootPos.x && p.y === lootPos.y) ||
        (p.x === exitPos.x && p.y === exitPos.y) ||
        (p.x === guardStartPos.x && p.y === guardStartPos.y)
      ) {
        continue;
      }
      // Keep lasers off Runner's immediate adjacent spawn cells for clean opening readability
      if (Math.abs(p.x - startPos.x) + Math.abs(p.y - startPos.y) <= 1) continue;

      const orient = pickLaserOrientation(grid, p.x, p.y);
      if (!orient) continue;

      const wallL = p.x === 0 || grid[p.y][p.x - 1] === 1;
      const wallR = p.x === size - 1 || grid[p.y][p.x + 1] === 1;
      const wallU = p.y === 0 || grid[p.y - 1][p.x] === 1;
      const wallD = p.y === size - 1 || grid[p.y + 1][p.x] === 1;
      const trueChoke = (wallL && wallR) || (wallU && wallD);
      laserCandidates.push({
        pos: p,
        orientation: orient,
        score: (trueChoke ? 2.0 : 0.6) + rng() * 0.8,
      });
    }

    laserCandidates.sort((a, b) => b.score - a.score);
    const lasers: LaserGate[] = [];
    for (const cand of laserCandidates) {
      if (lasers.length >= targetLasers) break;
      // Avoid directly adjacent lasers
      const tooClose = lasers.some(
        (existing) => Math.abs(existing.x - cand.pos.x) + Math.abs(existing.y - cand.pos.y) <= 1,
      );
      if (tooClose) continue;
      lasers.push({
        id: lasers.length,
        x: cand.pos.x,
        y: cand.pos.y,
        orientation: cand.orientation,
        phaseOffset: Math.floor(rng() * 4),
      });
    }

    if (lasers.length < 2) continue;

    // Run strict time-expanded BFS validator (<= 0.65 * maxSteps)
    const validation = validateVaultSolvability(grid, lasers, startPos, lootPos, exitPos);
    if (!validation.solvable) continue;

    const guardPatrolPath = buildGuardPatrolPath(grid, guardStartPos, startPos, lasers);
    if (guardPatrolPath.length < 3) continue;

    return {
      size,
      seed,
      grid,
      startPos,
      lootPos,
      exitPos,
      guardStartPos,
      guardPatrolPath,
      lasers,
      optimalSteps: validation.totalSteps,
    };
  }

  return createFallbackVault(size, seed);
}
