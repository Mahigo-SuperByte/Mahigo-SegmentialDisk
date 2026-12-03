import {DecryptedSmdFile} from './smd-types';

export interface X86Smd32Registers {
  eax: number;
  ebx: number;
  ecx: number;
  edx: number;
  esi: number;
  edi: number;
  esp: number;
  eip: number;
  eflags: number;
  cycleCount: number;
}

export interface SmdGameMetadata {
  discId: string;
  title: string;
  subtitle: string;
  publisher: string;
  cpuArch: '32-bit Custom x86 (x86-SmD32)';
  defaultMode: '3D' | '2D';
  frameRateTarget: number;
  sabeeVerified: boolean;
}

export interface SmdGameAssets {
  shipColor: string;
  targetColor: string;
  gridColor: string;
  horizonColor: string;
  starCount: number;
  tunnelDepth: number;
}

export interface SmdGameFunctions {
  playerSpeed: number;
  laserCooldownMs: number;
  targetSpawnRate: number;
  scorePerHit: number;
  shieldMax: number;
  x86Microcode: string[];
}

export interface ParsedSmdGamePackage {
  metadata: SmdGameMetadata;
  assets: SmdGameAssets;
  functions: SmdGameFunctions;
  gameCodeSource: string;
  parsedJsModules: string[];
}

export interface GameEntity3D {
  id: number;
  x: number; // -1..1 normalized world X
  y: number; // -1..1 normalized world Y
  z: number; // 0.1..10 depth (10 far, 0.1 near)
  vx: number;
  vy: number;
  kind: 'drone' | 'beacon';
  hp: number;
}

export interface GameProjectile {
  x: number;
  y: number;
  z: number;
}

export interface GameInputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  fire: boolean;
}

export interface GameRuntimeState {
  mode: '3D' | '2D';
  status: 'ready' | 'playing' | 'gameover';
  playerX: number; // -0.85..0.85
  playerY: number; // -0.75..0.75
  score: number;
  highScore: number;
  shield: number;
  wave: number;
  ticks: number;
  cooldownMs: number;
  nextEntityId: number;
  entities: GameEntity3D[];
  projectiles: GameProjectile[];
  cpu: X86Smd32Registers;
}

export function createInitialCpuState(): X86Smd32Registers {
  return {
    eax: 0x00000000,
    ebx: 0x32583836, // "2X86"
    ecx: 0x00000001,
    edx: 0x00000405, // 405nm
    esi: 0x00100000,
    edi: 0x00200000,
    esp: 0x7ffffff0,
    eip: 0x00401000,
    eflags: 0x00000202,
    cycleCount: 0,
  };
}

/**
 * Executes a deterministic slice of 32-bit custom x86 instructions parsed from
 * the SmD-G disc's microcode table, keeping all register values 32-bit unsigned.
 */
export function executeX86Slice(
  cpu: X86Smd32Registers,
  instructions: string[],
  tickArg: number,
  scoreArg: number,
): X86Smd32Registers {
  const esp = cpu.esp;
  let {eax, ebx, ecx, edx, esi, edi, eip, eflags, cycleCount} = cpu;
  eax = (eax ^ (tickArg & 0xffffffff)) >>> 0;
  ecx = scoreArg >>> 0;

  for (const raw of instructions) {
    const parts = raw.trim().split(/[\s,]+/);
    const op = (parts[0] ?? '').toUpperCase();
    const arg1 = (parts[1] ?? '').toUpperCase();
    const arg2 = parts[2] ?? '0';
    const imm = arg2.startsWith('0x')
      ? parseInt(arg2, 16) >>> 0
      : (parseInt(arg2, 10) || 0) >>> 0;

    switch (op) {
      case 'MOV32':
        if (arg1 === 'EAX') eax = imm;
        else if (arg1 === 'EBX') ebx = imm;
        else if (arg1 === 'EDX') edx = imm;
        else if (arg1 === 'ESI') esi = imm;
        break;
      case 'ADD32':
        if (arg1 === 'EAX') eax = (eax + (arg2 === 'ECX' ? ecx : imm)) >>> 0;
        else if (arg1 === 'ESI') esi = (esi + imm) >>> 0;
        break;
      case 'XOR32':
        if (arg1 === 'EAX') eax = (eax ^ ebx ^ imm) >>> 0;
        else if (arg1 === 'EDI') edi = (edi ^ eax ^ imm) >>> 0;
        break;
      case 'SHL32':
        if (arg1 === 'EBX') ebx = (ebx << (imm & 31)) >>> 0;
        else if (arg1 === 'EAX') eax = (eax << (imm & 31)) >>> 0;
        break;
      case 'CMP32':
        eflags = eax >= ecx ? 0x00000246 : 0x00000202;
        break;
      default:
        break;
    }
    eip = (0x00401000 + ((eip + 4) & 0x0fff)) >>> 0;
    cycleCount = (cycleCount + 1) >>> 0;
  }

  return {eax, ebx, ecx, edx, esi, edi, esp, eip, eflags, cycleCount};
}

export function parseSmdGamePackage(
  files: DecryptedSmdFile[],
): ParsedSmdGamePackage {
  const findText = (pattern: RegExp): string | null => {
    const match = files.find((f) => pattern.test(f.name));
    if (!match) return null;
    return match.textPreview ?? new TextDecoder().decode(match.contentBytes);
  };

  const metaRaw = findText(/metadata\.json$/i);
  const assetsRaw = findText(/assets\.json$/i);
  const functionsRaw = findText(/functions\.json$/i);
  const codeRaw = findText(/game-code\.js$/i) ?? '';

  if (!metaRaw || !assetsRaw || !functionsRaw || !codeRaw) {
    throw new Error(
      'Missing required SmD-G game disc modules (metadata.json, assets.json, game-code.js, functions.json).',
    );
  }

  const metadata = JSON.parse(metaRaw) as SmdGameMetadata;
  const assets = JSON.parse(assetsRaw) as SmdGameAssets;
  const functions = JSON.parse(functionsRaw) as SmdGameFunctions;

  // Parse JS module exports/functions cleanly from game-code.js
  const fnRegex = /function\s+([a-zA-Z0-9_]+)\s*\(/g;
  const parsedJsModules: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = fnRegex.exec(codeRaw)) !== null) {
    parsedJsModules.push(m[1]);
  }

  return {
    metadata: {
      ...metadata,
      cpuArch: '32-bit Custom x86 (x86-SmD32)',
      sabeeVerified: files.every((f) => Boolean(f.sabeeProtected)),
    },
    assets,
    functions,
    gameCodeSource: codeRaw,
    parsedJsModules,
  };
}

export function createInitialGameState(
  pkg: ParsedSmdGamePackage,
  mode?: '3D' | '2D',
): GameRuntimeState {
  return {
    mode: mode ?? pkg.metadata.defaultMode ?? '3D',
    status: 'playing',
    playerX: 0,
    playerY: 0,
    score: 0,
    highScore: 0,
    shield: pkg.functions.shieldMax,
    wave: 1,
    ticks: 0,
    cooldownMs: 0,
    nextEntityId: 1,
    entities: [
      {id: 1, x: -0.35, y: 0.1, z: 6.5, vx: 0.15, vy: 0, kind: 'drone', hp: 1},
      {id: 2, x: 0.38, y: -0.15, z: 8.2, vx: -0.12, vy: 0.05, kind: 'drone', hp: 1},
      {id: 3, x: 0.0, y: 0.25, z: 9.5, vx: 0, vy: -0.04, kind: 'beacon', hp: 1},
    ],
    projectiles: [],
    cpu: createInitialCpuState(),
  };
}

export function project3DPoint(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
): {sx: number; sy: number; scale: number} {
  const safeZ = Math.max(0.25, z);
  const fov = Math.min(width, height) * 0.95;
  const scale = 1 / safeZ;
  return {
    sx: width * 0.5 + x * fov * scale,
    sy: height * 0.5 - y * fov * scale,
    scale,
  };
}

export function stepGameFrame(
  state: GameRuntimeState,
  input: GameInputState,
  pkg: ParsedSmdGamePackage,
  dtSec: number,
): GameRuntimeState {
  if (state.status !== 'playing') {
    return state;
  }

  const dt = Math.min(0.05, Math.max(0.005, dtSec));
  const speed = pkg.functions.playerSpeed;
  let playerX = state.playerX;
  let playerY = state.playerY;

  if (input.left) playerX -= speed * dt;
  if (input.right) playerX += speed * dt;
  if (input.up) playerY += speed * dt;
  if (input.down) playerY -= speed * dt;

  playerX = Math.max(-0.85, Math.min(0.85, playerX));
  playerY = Math.max(-0.75, Math.min(0.75, playerY));

  let cooldownMs = Math.max(0, state.cooldownMs - dt * 1000);
  const projectiles: GameProjectile[] = state.projectiles
    .map((p) => ({...p, z: p.z + 11.5 * dt}))
    .filter((p) => p.z <= 11);

  if (input.fire && cooldownMs <= 0) {
    projectiles.push({x: playerX, y: playerY, z: 0.9});
    cooldownMs = pkg.functions.laserCooldownMs;
  }

  let score = state.score;
  let shield = state.shield;
  let nextEntityId = state.nextEntityId + 1;
  const entities: GameEntity3D[] = [];

  for (const ent of state.entities) {
    const nz = ent.z - (2.1 + state.wave * 0.18) * dt;
    let nx = ent.x + ent.vx * dt;
    let ny = ent.y + ent.vy * dt;
    let nvx = ent.vx;
    let nvy = ent.vy;

    if (nx > 0.8 || nx < -0.8) nvx = -nvx;
    if (ny > 0.65 || ny < -0.65) nvy = -nvy;
    nx = Math.max(-0.8, Math.min(0.8, nx));
    ny = Math.max(-0.65, Math.min(0.65, ny));

    // Check projectile hit
    let hit = false;
    for (let pi = projectiles.length - 1; pi >= 0; pi--) {
      const p = projectiles[pi];
      if (
        Math.abs(p.z - nz) < 0.75 &&
        Math.abs(p.x - nx) < 0.18 &&
        Math.abs(p.y - ny) < 0.18
      ) {
        projectiles.splice(pi, 1);
        hit = true;
        break;
      }
    }

    if (hit) {
      score += ent.kind === 'beacon' ? pkg.functions.scorePerHit * 2 : pkg.functions.scorePerHit;
      continue;
    }

    // Reached player plane
    if (nz <= 0.7) {
      const dist = Math.hypot(nx - playerX, ny - playerY);
      if (ent.kind === 'beacon' && dist < 0.28) {
        shield = Math.min(pkg.functions.shieldMax, shield + 1);
        score += pkg.functions.scorePerHit;
      } else if (ent.kind === 'drone' && dist < 0.25) {
        shield = Math.max(0, shield - 1);
      }
      continue;
    }

    entities.push({
      ...ent,
      x: nx,
      y: ny,
      z: nz,
      vx: nvx,
      vy: nvy,
    });
  }

  // Deterministic wave spawner
  const ticks = state.ticks + 1;
  if (entities.length < 4 + Math.min(4, state.wave) && ticks % 24 === 0) {
    const seedAngle = (ticks * 73 + score) % 360;
    const rad = (seedAngle * Math.PI) / 180;
    entities.push({
      id: nextEntityId++,
      x: Number((Math.cos(rad) * 0.55).toFixed(3)),
      y: Number((Math.sin(rad) * 0.42).toFixed(3)),
      z: 9.8,
      vx: Number((Math.sin(rad) * 0.22).toFixed(3)),
      vy: Number((Math.cos(rad) * 0.14).toFixed(3)),
      kind: nextEntityId % 5 === 0 ? 'beacon' : 'drone',
      hp: 1,
    });
  }

  const wave = 1 + Math.floor(score / 500);
  const highScore = Math.max(state.highScore, score);
  const status = shield <= 0 ? 'gameover' : 'playing';
  const cpu = executeX86Slice(
    state.cpu,
    pkg.functions.x86Microcode,
    ticks,
    score,
  );

  return {
    ...state,
    status,
    playerX,
    playerY,
    score,
    highScore,
    shield,
    wave,
    ticks,
    cooldownMs,
    nextEntityId,
    entities,
    projectiles,
    cpu,
  };
}
