import type { TreasureRarity } from '@shared/types';
import type { PetActivity } from './hfsm';

export type TheaterParticleKind = 'confetti' | 'heart' | 'zzz' | 'sparkle' | 'splash' | 'petal';

export type FishingLootKind = 'gold_fish' | 'bottle' | 'mini_paper' | 'clover';

export interface TheaterParticle {
  kind: TheaterParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  color: string;
  secondaryColor?: string;
  lifeMs: number;
  maxLifeMs: number;
  phase: number;
}

export interface FireflyEntity {
  baseX: number;
  baseY: number;
  x: number;
  y: number;
  phase: number;
  speed: number;
  radiusX: number;
  radiusY: number;
}

export interface FishingLootPopup {
  kind: FishingLootKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  lifeMs: number;
  maxLifeMs: number;
}

export interface TypeTileParticle {
  label: string;
  kind: 'key' | 'enter' | 'backspace' | 'space';
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  lifeMs: number;
  maxLifeMs: number;
  phase: number;
}

export interface PixelTheaterSnapshot {
  isNight: boolean;
  clockMs: number;
  particles: TheaterParticle[];
  fireflies: FireflyEntity[];
  fishingLoot: FishingLootPopup | null;
  typeTiles: TypeTileParticle[];
}

const CONFETTI_COLORS = ['#F2D28B', '#E0AF5E', '#BD624E', '#8BB97B', '#F4EAD8'];
const HEART_COLORS = ['#E05A5A', '#F28B82', '#D94B4B'];
const SPARKLE_COLORS = ['#F2D28B', '#9BD18B', '#FFF9EB'];
const SPLASH_COLORS = ['#8ECAE6', '#CAE9FF', '#FAF5EA'];

export const FISHING_LOOT_TABLE: Record<FishingLootKind, { label: string; toast: string }> = {
  gold_fish: {
    label: '闪亮小鲤鱼',
    toast: '呱！钓起一条闪亮小鲤鱼，夸了两句又放回池塘啦！',
  },
  bottle: {
    label: '旧书单漂流瓶',
    toast: '钓起一个玻璃漂流瓶，里面塞着半张有趣的旧书单！',
  },
  mini_paper: {
    label: '迷你旧报卷',
    toast: '居然钓起一卷去年的旧晨报，晒晒太阳还能当手账素材！',
  },
  clover: {
    label: '四叶三叶草',
    toast: '呱！钓到一株四叶三叶草，今天一定会有好消息！',
  },
};

const LOOT_KEYS: readonly FishingLootKind[] = ['gold_fish', 'bottle', 'mini_paper', 'clover'];

const PETTING_LINES_BY_PERSONA: Record<string, readonly string[]> = {
  gentle_traveler: [
    '呱嘿嘿～帽子都被你摸歪啦，今天也一起加油哦！',
    '好暖和呀，像在午后窗台晒太阳一样舒服呱～',
    '再摸一下就要打呼噜啦…要不要顺便派我去逛一圈？',
  ],
  snarky_editor: [
    '喂喂，别揉老编的报童帽！发型乱了怎么出门审稿？',
    '哼…看在你手感不错的份上，下期帮你多筛掉两篇水文。',
    '摸头归摸头，稿子还是要认真看的，别光顾着逗我呱。',
  ],
  retro_paperboy: [
    '帽子檐要扶正才像样呢…谢谢你的轻拍，心情明亮了许多。',
    '清晨的问候收到啦，今日油墨与纸张也都备妥了。',
    '承蒙关照呱，若有想读的栏目，随时轻点与我言说。',
  ],
};

export function isNightTimeHour(hour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return h >= 22 || h < 6;
}

export function pickPettingReactionLine(
  personaId: string,
  personaName: string,
  rng: () => number = Math.random,
): string {
  const pool = PETTING_LINES_BY_PERSONA[personaId];
  if (pool && pool.length > 0) {
    return pool[Math.floor(rng() * pool.length) % pool.length]!;
  }
  return `呱！${personaName}开心地晃了晃报童帽，心情值满满！`;
}

export function createDeliveryConfetti(pivotX: number, pivotY: number): TheaterParticle[] {
  const particles: TheaterParticle[] = [];
  for (let i = 0; i < 12; i += 1) {
    const angle = -Math.PI * 0.85 + (i / 11) * (Math.PI * 0.7);
    const speed = 38 + (i % 4) * 14;
    particles.push({
      kind: 'confetti',
      x: pivotX + ((i % 3) - 1) * 4,
      y: pivotY - 34,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 18,
      gravity: 110,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length] ?? '#F2D28B',
      lifeMs: 0,
      maxLifeMs: 900 + (i % 3) * 200,
      phase: i * 0.6,
    });
  }
  return particles;
}

export function createPettingHearts(pivotX: number, pivotY: number): TheaterParticle[] {
  const particles: TheaterParticle[] = [];
  for (let i = 0; i < 6; i += 1) {
    const spread = (i - 2.5) * 6;
    particles.push({
      kind: 'heart',
      x: pivotX + spread,
      y: pivotY - 52 - (i % 2) * 5,
      vx: spread * 1.6,
      vy: -22 - (i % 3) * 6,
      gravity: -4,
      color: HEART_COLORS[i % HEART_COLORS.length] ?? '#E05A5A',
      secondaryColor: '#FFF5F5',
      lifeMs: 0,
      maxLifeMs: 1150 + (i % 3) * 180,
      phase: i * 0.9,
    });
  }
  return particles;
}

export function createWaterSplash(x: number, y: number, count = 6): TheaterParticle[] {
  const particles: TheaterParticle[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const angle = -Math.PI * 0.82 + t * (Math.PI * 0.64);
    const speed = 26 + (i % 3) * 10;
    particles.push({
      kind: 'splash',
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 12,
      gravity: 135,
      color: SPLASH_COLORS[i % SPLASH_COLORS.length] ?? '#8ECAE6',
      lifeMs: 0,
      maxLifeMs: 520 + (i % 2) * 140,
      phase: i,
    });
  }
  return particles;
}

export function createSparkleParticle(x: number, y: number, phase = 0): TheaterParticle {
  return {
    kind: 'sparkle',
    x,
    y,
    vx: Math.cos(phase) * 4,
    vy: -11,
    gravity: 0,
    color: SPARKLE_COLORS[Math.floor(Math.abs(phase) * 3) % SPARKLE_COLORS.length] ?? '#F2D28B',
    lifeMs: 0,
    maxLifeMs: 1050,
    phase,
  };
}

export function createZzzParticle(x: number, y: number, phase = 0): TheaterParticle {
  return {
    kind: 'zzz',
    x,
    y,
    vx: 5,
    vy: -10,
    gravity: 0,
    color: '#FAF5EA',
    secondaryColor: '#3B4A62',
    lifeMs: 0,
    maxLifeMs: 1850,
    phase,
  };
}

export interface PixelTheaterOptions {
  pivotX: number;
  pivotY: number;
  rng?: () => number;
  getHour?: () => number;
}

/**
 * Pure simulation controller driving Hi-bit pixel props, night oil-lamp/fireflies,
 * nap Zzz bubbles, fishing splash/loot easter eggs, reading sparkles, and petting hearts.
 */
export class PixelTheaterEngine {
  private readonly pivotX: number;
  private readonly pivotY: number;
  private readonly rng: () => number;
  private readonly getHour: () => number;

  private clockMs = 0;
  private particles: TheaterParticle[] = [];
  private fireflies: FireflyEntity[] = [];
  private fishingLoot: FishingLootPopup | null = null;
  private typeTiles: TypeTileParticle[] = [];
  private typeTileSlot = 0;
  private zzzCooldownMs = 0;
  private sparkleCooldownMs = 0;
  private activeAura: string | null = null;
  private auraCooldownMs = 0;

  constructor(options: PixelTheaterOptions) {
    this.pivotX = options.pivotX;
    this.pivotY = options.pivotY;
    this.rng = options.rng ?? Math.random;
    this.getHour = options.getHour ?? (() => new Date().getHours());
    this.initFireflies();
  }

  private initFireflies(): void {
    this.fireflies = [
      {
        baseX: 20,
        baseY: 36,
        x: 20,
        y: 36,
        phase: 0.2,
        speed: 0.0014,
        radiusX: 7,
        radiusY: 5,
      },
      {
        baseX: 76,
        baseY: 30,
        x: 76,
        y: 30,
        phase: 2.3,
        speed: 0.0011,
        radiusX: 8,
        radiusY: 6,
      },
      {
        baseX: 68,
        baseY: 62,
        x: 68,
        y: 62,
        phase: 4.1,
        speed: 0.0017,
        radiusX: 6,
        radiusY: 4,
      },
    ];
  }

  spawnDeliveryConfetti(): void {
    this.particles.push(...createDeliveryConfetti(this.pivotX, this.pivotY));
  }

  spawnPettingHearts(): void {
    this.particles.push(...createPettingHearts(this.pivotX, this.pivotY));
  }

  setActiveAura(auraId: string | null): void {
    this.activeAura = auraId;
  }

  spawnCloverSparkles(): void {
    const colors = ['#8BB97B', '#F2D28B', '#E0AF5E', '#FAF5EA'];
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      const speed = 16 + (i % 3) * 8;
      this.particles.push({
        kind: 'sparkle',
        x: this.pivotX + Math.cos(angle) * 8,
        y: this.pivotY - 36 + Math.sin(angle) * 6,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 14,
        gravity: 24,
        color: colors[i % colors.length] ?? '#8BB97B',
        lifeMs: 0,
        maxLifeMs: 950 + (i % 3) * 160,
        phase: i * 0.8,
      });
    }
  }

  spawnParcelBurst(rarity: TreasureRarity): void {
    const count = rarity === 'SSR' ? 18 : rarity === 'SR' ? 14 : rarity === 'R' ? 10 : 7;
    const palette =
      rarity === 'SSR'
        ? ['#F2D28B', '#E0AF5E', '#FAF5EA', '#BD624E']
        : rarity === 'SR'
          ? ['#BD624E', '#F2D28B', '#E09A96', '#FAF5EA']
          : rarity === 'R'
            ? ['#8BB97B', '#6D9EB0', '#F2D28B', '#FAF5EA']
            : ['#D4B181', '#F4EAD8', '#8BB97B'];

    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI * 0.92 + (i / Math.max(1, count - 1)) * (Math.PI * 0.84);
      const speed = (rarity === 'SSR' ? 46 : 34) + (i % 4) * 12;
      this.particles.push({
        kind: rarity === 'SSR' || i % 3 === 0 ? 'sparkle' : 'confetti',
        x: this.pivotX + ((i % 3) - 1) * 4,
        y: this.pivotY - 38,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        gravity: rarity === 'SSR' ? 78 : 102,
        color: palette[i % palette.length] ?? '#F2D28B',
        lifeMs: 0,
        maxLifeMs: (rarity === 'SSR' ? 1280 : 960) + (i % 3) * 180,
        phase: i * 0.7,
      });
    }
  }

  spawnFishingSplash(facing: 'left' | 'right'): void {
    const tipX = facing === 'left' ? 18 : 78;
    this.particles.push(...createWaterSplash(tipX, this.pivotY - 8, 5));
  }

  spawnFishingCatchLoot(facing: 'left' | 'right'): { kind: FishingLootKind; toast: string } {
    const kind = LOOT_KEYS[Math.floor(this.rng() * LOOT_KEYS.length) % LOOT_KEYS.length]!;
    const tipX = facing === 'left' ? 18 : 78;
    const vx = facing === 'left' ? 12 : -12;
    this.particles.push(...createWaterSplash(tipX, this.pivotY - 10, 7));
    this.fishingLoot = {
      kind,
      x: tipX,
      y: this.pivotY - 16,
      vx,
      vy: -56,
      lifeMs: 0,
      maxLifeMs: 1350,
    };
    return {
      kind,
      toast: FISHING_LOOT_TABLE[kind].toast,
    };
  }

  /**
   * Spawns a floating movable-type lead block (活字铅块) above the mini vintage typewriter.
   * Uses wide anti-clustering lanes + outward fan velocity so rapid keystrokes stay airy and readable.
   */
  spawnTypeTile(
    label: string,
    kind: 'key' | 'enter' | 'backspace' | 'space',
    facing: 'left' | 'right',
  ): void {
    const carriageX = facing === 'left' ? 34 : 64;
    if (kind === 'enter') {
      // Typewriter carriage-return golden bell sparkles!
      for (let i = 0; i < 3; i += 1) {
        this.particles.push(
          createSparkleParticle(carriageX + (i - 1) * 9, this.pivotY - 36 - (i % 2) * 5, i * 1.4),
        );
      }
    }

    if (!label) return;

    // Wide well-separated horizontal lanes spanning the upper canvas (x = 12..84)
    const lanes =
      facing === 'left' ? [16, 78, 34, 62, 24, 70, 48, 84] : [22, 80, 44, 66, 14, 72, 34, 56];
    const startIdx = this.typeTileSlot % lanes.length;
    this.typeTileSlot += 1;

    // Evaluate 4 candidate lanes and pick the one farthest from active tiles to prevent clumping
    let bestX = lanes[startIdx] ?? carriageX;
    let bestY = this.pivotY - 38;
    let bestClearance = -1;
    for (let k = 0; k < 4; k += 1) {
      const laneX = lanes[(startIdx + k * 2) % lanes.length] ?? carriageX;
      const candX = Math.max(10, Math.min(86, laneX + (this.rng() * 2 - 1) * 4));
      const candY = this.pivotY - 35 - ((this.typeTileSlot + k) % 3) * 5 - this.rng() * 3;
      let minDist = Number.POSITIVE_INFINITY;
      for (const existing of this.typeTiles) {
        const d = Math.hypot((existing.x - candX) * 1.15, existing.y - candY);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestClearance) {
        bestClearance = minDist;
        bestX = candX;
        bestY = candY;
      }
    }

    // Gentle outward fan drift proportional to offset from canvas center (48)
    const fanVx = ((bestX - 48) / 36) * 11 + (this.rng() * 2 - 1) * 4;

    if (kind === 'backspace') {
      this.typeTiles.push({
        label,
        kind,
        x: bestX,
        y: bestY,
        vx: fanVx * 1.1,
        vy: -18,
        gravity: 82,
        lifeMs: 0,
        maxLifeMs: 860,
        phase: this.rng() * Math.PI * 2,
      });
    } else {
      const liftSpeed = kind === 'enter' ? -34 : -26 - this.rng() * 10;
      this.typeTiles.push({
        label,
        kind,
        x: bestX,
        y: bestY,
        vx: fanVx,
        vy: liftSpeed,
        gravity: 14,
        lifeMs: 0,
        maxLifeMs: kind === 'enter' ? 1420 : 1260,
        phase: this.rng() * Math.PI * 2,
      });
    }

    while (this.typeTiles.length > 8) {
      this.typeTiles.shift();
    }
  }

  hasActiveVisuals(activity: PetActivity, clipName: string): boolean {
    return (
      isNightTimeHour(this.getHour()) ||
      this.activeAura !== null ||
      this.particles.length > 0 ||
      this.typeTiles.length > 0 ||
      this.fishingLoot !== null ||
      clipName === 'nap_loop' ||
      activity === 'read_paper' ||
      activity === 'hold_paper'
    );
  }

  tick(
    dtMs: number,
    activity: PetActivity,
    clipName: string,
    facing: 'left' | 'right',
  ): PixelTheaterSnapshot {
    const dt = Math.max(0, Math.min(dtMs, 80));
    const dtSec = dt / 1000;
    this.clockMs += dt;
    const isNight = isNightTimeHour(this.getHour());

    // Periodic nap Zzz bubbles
    if (clipName === 'nap_loop') {
      this.zzzCooldownMs -= dt;
      if (this.zzzCooldownMs <= 0) {
        const zX = facing === 'left' ? this.pivotX - 10 : this.pivotX + 8;
        this.particles.push(createZzzParticle(zX, this.pivotY - 48, this.clockMs * 0.003));
        this.zzzCooldownMs = 1350;
      }
    } else {
      this.zzzCooldownMs = 300;
    }

    // Periodic reading / hold_paper inspiration sparkles
    if (activity === 'read_paper' || activity === 'hold_paper') {
      this.sparkleCooldownMs -= dt;
      if (this.sparkleCooldownMs <= 0) {
        const offsetX = (this.rng() * 2 - 1) * 18;
        const offsetY = -36 - this.rng() * 18;
        this.particles.push(
          createSparkleParticle(
            this.pivotX + offsetX,
            this.pivotY + offsetY,
            this.rng() * Math.PI * 2,
          ),
        );
        this.sparkleCooldownMs = activity === 'hold_paper' ? 1200 : 1500;
      }
    } else {
      this.sparkleCooldownMs = 400;
    }

    // Subtle wearable ambient aura particles (low distraction, soft cadence)
    if (this.activeAura) {
      this.auraCooldownMs -= dt;
      if (this.auraCooldownMs <= 0) {
        if (this.activeAura === 'aura_sakura') {
          this.particles.push({
            kind: 'petal',
            x: 16 + this.rng() * 64,
            y: 10 + this.rng() * 14,
            vx: -6 + this.rng() * 12,
            vy: 14 + this.rng() * 8,
            gravity: 0,
            color: this.rng() < 0.5 ? '#F2C6C2' : '#E09A96',
            secondaryColor: '#B86D6C',
            lifeMs: 0,
            maxLifeMs: 2400,
            phase: this.rng() * Math.PI * 2,
          });
          this.auraCooldownMs = 900;
        } else if (this.activeAura === 'aura_stardust') {
          this.particles.push({
            kind: 'sparkle',
            x: 18 + this.rng() * 60,
            y: 18 + this.rng() * 44,
            vx: (this.rng() - 0.5) * 6,
            vy: -10 - this.rng() * 6,
            gravity: 0,
            color: this.rng() < 0.65 ? '#F2D28B' : '#E0AF5E',
            lifeMs: 0,
            maxLifeMs: 1250,
            phase: this.rng() * Math.PI * 2,
          });
          this.auraCooldownMs = 680;
        } else if (this.activeAura === 'aura_firefly') {
          this.particles.push({
            kind: 'sparkle',
            x: 16 + this.rng() * 64,
            y: 26 + this.rng() * 42,
            vx: (this.rng() - 0.5) * 10,
            vy: -6 - this.rng() * 5,
            gravity: 0,
            color: this.rng() < 0.6 ? '#F2D28B' : '#B8DAD8',
            lifeMs: 0,
            maxLifeMs: 1600,
            phase: this.rng() * Math.PI * 2,
          });
          this.auraCooldownMs = 850;
        } else if (this.activeAura === 'aura_sunbeam') {
          this.particles.push({
            kind: 'confetti',
            x: 18 + this.rng() * 60,
            y: 16 + this.rng() * 42,
            vx: (this.rng() - 0.5) * 4,
            vy: -5 - this.rng() * 4,
            gravity: 0,
            color: this.rng() < 0.5 ? '#F2D28B' : '#FAF5EA',
            lifeMs: 0,
            maxLifeMs: 1550,
            phase: this.rng() * Math.PI * 2,
          });
          this.auraCooldownMs = 950;
        } else {
          this.auraCooldownMs = 1200;
        }
      }
    }

    // Step particles
    if (this.particles.length > 0) {
      const next: TheaterParticle[] = [];
      for (const p of this.particles) {
        const nextLife = p.lifeMs + dt;
        if (nextLife < p.maxLifeMs) {
          const sway =
            p.kind === 'zzz' || p.kind === 'heart' || p.kind === 'petal'
              ? Math.sin(nextLife * 0.0055 + p.phase) * (p.kind === 'petal' ? 10 : 6) * dtSec
              : 0;
          next.push({
            ...p,
            x: p.x + p.vx * dtSec + sway,
            y: p.y + p.vy * dtSec,
            vy: p.vy + p.gravity * dtSec,
            lifeMs: nextLife,
          });
        }
      }
      this.particles = next;
    }

    // Step fishing loot parabolic arc
    if (this.fishingLoot) {
      const nextLife = this.fishingLoot.lifeMs + dt;
      if (nextLife >= this.fishingLoot.maxLifeMs) {
        this.fishingLoot = null;
      } else {
        this.fishingLoot = {
          ...this.fishingLoot,
          x: this.fishingLoot.x + this.fishingLoot.vx * dtSec,
          y: Math.min(this.pivotY - 12, this.fishingLoot.y + this.fishingLoot.vy * dtSec),
          vy: this.fishingLoot.vy + 110 * dtSec,
          lifeMs: nextLife,
        };
      }
    }

    // Step movable-type tiles (pop up -> gentle float -> 3-step pixel fade; backspace drops)
    if (this.typeTiles.length > 0) {
      const nextTiles: TypeTileParticle[] = [];
      for (const tile of this.typeTiles) {
        const nextLife = tile.lifeMs + dt;
        if (nextLife < tile.maxLifeMs) {
          let nextVy = tile.vy + tile.gravity * dtSec;
          if (tile.kind !== 'backspace') {
            // Smoothly decelerate initial pop into a calm upward drift (capped at -10 px/s)
            nextVy = Math.min(-10, nextVy);
          }
          const sway =
            tile.kind === 'backspace' ? 0 : Math.sin(nextLife * 0.005 + tile.phase) * 4.5 * dtSec;
          nextTiles.push({
            ...tile,
            x: Math.max(7, Math.min(89, tile.x + tile.vx * dtSec + sway)),
            y: Math.max(7, Math.min(this.pivotY - 6, tile.y + tile.vy * dtSec)),
            vy: nextVy,
            lifeMs: nextLife,
          });
        }
      }
      this.typeTiles = nextTiles;
    }

    // Step nighttime fireflies
    if (isNight) {
      for (const ff of this.fireflies) {
        const t = this.clockMs * ff.speed + ff.phase;
        ff.x = ff.baseX + Math.cos(t) * ff.radiusX;
        ff.y = ff.baseY + Math.sin(t * 1.35) * ff.radiusY;
      }
    }

    return {
      isNight,
      clockMs: this.clockMs,
      particles: this.particles,
      fireflies: isNight ? this.fireflies : [],
      fishingLoot: this.fishingLoot,
      typeTiles: this.typeTiles,
    };
  }
}
