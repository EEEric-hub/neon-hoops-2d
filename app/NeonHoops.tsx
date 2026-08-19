"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const WORLD = { width: 1200, height: 700 };
const COURT = { left: 72, top: 55, right: 1128, bottom: 645 };
const HOOP = { x: 1040, y: 350 };
const GAME_TIME = 90;
const TARGET_SCORE = 21;

type Point = { x: number; y: number };
type Owner = "player" | "rival";
type Overlay = "ready" | "playing" | "over";
type Shot = {
  owner: Owner;
  start: Point;
  target: Point;
  progress: number;
  duration: number;
  peak: number;
  success: boolean;
  points: number;
};
type Particle = Point & {
  vx: number;
  vy: number;
  life: number;
  size: number;
  color: string;
};
type Actor = Point & {
  facingX: number;
  facingY: number;
};
type Game = {
  active: boolean;
  over: boolean;
  sound: boolean;
  playerScore: number;
  rivalScore: number;
  best: number;
  remaining: number;
  player: Actor;
  rival: Actor;
  possession: Owner;
  shot: Shot | null;
  keys: Set<string>;
  charging: boolean;
  charge: number;
  chargeDirection: number;
  stamina: number;
  stealCooldown: number;
  rivalStealTimer: number;
  freeze: number;
  lastFrame: number;
  endAt: number;
  lastSecond: number;
  message: string;
  messageLife: number;
  subMessage: string;
  particles: Particle[];
  shake: number;
  flash: number;
  dribble: number;
  audio: AudioContext | null;
  result: string;
};
type Hud = {
  playerScore: number;
  rivalScore: number;
  remaining: number;
  stamina: number;
  charge: number;
  possession: Owner;
  best: number;
  zone: string;
  points: number;
  result: string;
};

const INITIAL_HUD: Hud = {
  playerScore: 0,
  rivalScore: 0,
  remaining: GAME_TIME,
  stamina: 100,
  charge: 0,
  possession: "player",
  best: 0,
  zone: "三分线外",
  points: 3,
  result: "",
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function normalize(x: number, y: number) {
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

function shotValue(position: Point) {
  return distance(position, HOOP) > 365 ? 3 : 2;
}

function zoneName(position: Point) {
  const range = distance(position, HOOP);
  if (range > 365) return "三分线外";
  if (range < 190) return "禁区";
  return "中距离";
}

export default function NeonHoops() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const frameRef = useRef<number | null>(null);
  const hudTimeRef = useRef(0);
  const [overlay, setOverlay] = useState<Overlay>("ready");
  const [soundOn, setSoundOn] = useState(true);
  const [hud, setHud] = useState<Hud>(() => ({
    ...INITIAL_HUD,
    best: Number.parseInt(localStorage.getItem("neon-hoops-2d-best") ?? "0", 10) || 0,
  }));

  const syncHud = useCallback((force = false) => {
    const game = gameRef.current;
    if (!game) return;
    const now = performance.now();
    if (!force && now - hudTimeRef.current < 70) return;
    hudTimeRef.current = now;
    setHud({
      playerScore: game.playerScore,
      rivalScore: game.rivalScore,
      remaining: game.remaining,
      stamina: Math.round(game.stamina),
      charge: Math.round(game.charge * 100),
      possession: game.possession,
      best: game.best,
      zone: zoneName(game.player),
      points: shotValue(game.player),
      result: game.result,
    });
  }, []);

  const tone = useCallback((kind: "dribble" | "shot" | "score" | "steal" | "buzzer") => {
    const game = gameRef.current;
    if (!game?.sound) return;
    try {
      const AudioCtor = window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return;
      game.audio ??= new AudioCtor();
      const context = game.audio;
      const start = context.currentTime;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const settings = {
        dribble: { from: 110, to: 70, duration: 0.08, volume: 0.025 },
        shot: { from: 180, to: 420, duration: 0.18, volume: 0.055 },
        score: { from: 600, to: 1200, duration: 0.28, volume: 0.07 },
        steal: { from: 260, to: 100, duration: 0.18, volume: 0.065 },
        buzzer: { from: 115, to: 74, duration: 0.6, volume: 0.08 },
      }[kind];
      oscillator.type = kind === "score" ? "sine" : "triangle";
      oscillator.frequency.setValueAtTime(settings.from, start);
      oscillator.frequency.exponentialRampToValueAtTime(
        settings.to,
        start + settings.duration,
      );
      gain.gain.setValueAtTime(settings.volume, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + settings.duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + settings.duration + 0.02);
    } catch {
      // Sound is a progressive enhancement.
    }
  }, []);

  const resetPossession = useCallback((owner: Owner, message?: string) => {
    const game = gameRef.current;
    if (!game) return;
    game.possession = owner;
    game.shot = null;
    game.charging = false;
    game.charge = 0;
    game.chargeDirection = 1;
    game.rivalStealTimer = 0;
    game.stealCooldown = 0.35;
    game.freeze = 0.55;
    game.dribble = 0;
    if (owner === "player") {
      game.player = { x: 265, y: 350, facingX: 1, facingY: 0 };
      game.rival = { x: 595, y: 350, facingX: -1, facingY: 0 };
    } else {
      game.rival = { x: 335, y: 350, facingX: 1, facingY: 0 };
      game.player = { x: 595, y: 350, facingX: -1, facingY: 0 };
    }
    if (message) {
      game.message = message;
      game.subMessage = owner === "player" ? "你的球权" : "回防！按 E 尝试抢断";
      game.messageLife = 1.25;
    }
    syncHud(true);
  }, [syncHud]);

  const finishGame = useCallback((reason?: string) => {
    const game = gameRef.current;
    if (!game || game.over) return;
    game.active = false;
    game.over = true;
    game.charging = false;
    if (game.playerScore > game.rivalScore) {
      game.result = "你赢了";
      game.best = Math.max(game.best, game.playerScore);
      localStorage.setItem("neon-hoops-2d-best", String(game.best));
    } else if (game.playerScore < game.rivalScore) {
      game.result = "惜败一球";
    } else {
      game.result = "平局";
    }
    if (reason) game.subMessage = reason;
    tone("buzzer");
    syncHud(true);
    setOverlay("over");
  }, [syncHud, tone]);

  const startGame = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    game.active = true;
    game.over = false;
    game.playerScore = 0;
    game.rivalScore = 0;
    game.remaining = GAME_TIME;
    game.endAt = performance.now() + GAME_TIME * 1000;
    game.lastSecond = GAME_TIME;
    game.stamina = 100;
    game.result = "";
    game.particles = [];
    resetPossession("player", "开球");
    setOverlay("playing");
    canvasRef.current?.focus();
  }, [resetPossession]);

  const shoot = useCallback(() => {
    const game = gameRef.current;
    if (!game?.active || game.possession !== "player" || game.shot || game.freeze > 0) {
      return;
    }
    const range = distance(game.player, HOOP);
    const defenderDistance = distance(game.player, game.rival);
    const contest = clamp((120 - defenderDistance) / 120, 0, 1);
    const perfect = 0.72;
    const timingError = Math.abs(game.charge - perfect);
    const rangePenalty = Math.max(0, range - 420) / 980;
    const chance = clamp(0.97 - timingError * 1.55 - contest * 0.42 - rangePenalty, 0.08, 0.96);
    const success = Math.random() < chance;
    const points = shotValue(game.player);
    const missSide = Math.random() > 0.5 ? 1 : -1;
    game.shot = {
      owner: "player",
      start: { x: game.player.x + game.player.facingX * 24, y: game.player.y + game.player.facingY * 24 },
      target: success
        ? { x: HOOP.x, y: HOOP.y }
        : { x: HOOP.x + 12, y: HOOP.y + missSide * (42 + Math.random() * 32) },
      progress: 0,
      duration: clamp(range / 720, 0.52, 1.05),
      peak: 75 + range * 0.18,
      success,
      points,
    };
    game.charging = false;
    game.message = timingError < 0.055 ? "完美出手" : contest > 0.55 ? "强行干拔" : "出手";
    game.subMessage = `${points} 分球 · ${Math.round(chance * 100)}% 命中率`;
    game.messageLife = 0.8;
    tone("shot");
    syncHud(true);
  }, [syncHud, tone]);

  const attemptSteal = useCallback(() => {
    const game = gameRef.current;
    if (!game?.active || game.possession !== "rival" || game.shot || game.freeze > 0 || game.stealCooldown > 0) {
      return;
    }
    game.stealCooldown = 1.05;
    const gap = distance(game.player, game.rival);
    if (gap < 74 && Math.random() < 0.56) {
      tone("steal");
      resetPossession("player", "漂亮抢断");
      game.flash = 0.65;
    } else {
      game.stamina = Math.max(0, game.stamina - 9);
      game.message = gap < 90 ? "差一点" : "距离太远";
      game.subMessage = "贴近持球人再按 E";
      game.messageLife = 0.7;
      tone("steal");
    }
  }, [resetPossession, tone]);

  const toggleSound = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    game.sound = !game.sound;
    setSoundOn(game.sound);
  }, []);

  useEffect(() => {
    const best = Number.parseInt(localStorage.getItem("neon-hoops-2d-best") ?? "0", 10) || 0;
    gameRef.current = {
      active: false,
      over: false,
      sound: true,
      playerScore: 0,
      rivalScore: 0,
      best,
      remaining: GAME_TIME,
      player: { x: 265, y: 350, facingX: 1, facingY: 0 },
      rival: { x: 595, y: 350, facingX: -1, facingY: 0 },
      possession: "player",
      shot: null,
      keys: new Set(),
      charging: false,
      charge: 0,
      chargeDirection: 1,
      stamina: 100,
      stealCooldown: 0,
      rivalStealTimer: 0,
      freeze: 0,
      lastFrame: performance.now(),
      endAt: 0,
      lastSecond: GAME_TIME,
      message: "",
      messageLife: 0,
      subMessage: "",
      particles: [],
      shake: 0,
      flash: 0,
      dribble: 0,
      audio: null,
      result: "",
    };
    return () => {
      gameRef.current?.audio?.close();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      const game = gameRef.current;
      if (!game) return;
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d", "shift", " ", "e", "enter"].includes(key)) {
        event.preventDefault();
      }
      if (key === "enter" && !game.active) {
        startGame();
        return;
      }
      game.keys.add(key);
      if (key === " " && !event.repeat && game.active && game.possession === "player" && !game.shot) {
        game.charging = true;
        game.charge = 0;
        game.chargeDirection = 1;
      }
      if (key === "e" && !event.repeat) attemptSteal();
    };
    const keyUp = (event: KeyboardEvent) => {
      const game = gameRef.current;
      if (!game) return;
      const key = event.key.toLowerCase();
      game.keys.delete(key);
      if (key === " " && game.charging) shoot();
    };
    const blur = () => {
      const game = gameRef.current;
      if (!game) return;
      game.keys.clear();
      game.charging = false;
    };
    window.addEventListener("keydown", keyDown, { passive: false });
    window.addEventListener("keyup", keyUp, { passive: false });
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    };
  }, [attemptSteal, shoot, startGame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const burst = (game: Game, x: number, y: number, owner: Owner) => {
      const colors = owner === "player"
        ? ["#ff6b2c", "#ffd166", "#fff7ed", "#00e5ff"]
        : ["#8b5cf6", "#c4b5fd", "#ffffff", "#00e5ff"];
      for (let index = 0; index < 42; index += 1) {
        const angle = (index / 42) * Math.PI * 2;
        const speed = 65 + (index * 37) % 180;
        game.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0.55 + (index % 5) * 0.09,
          size: 2 + (index % 4),
          color: colors[index % colors.length],
        });
      }
    };

    const completeShot = (game: Game, shot: Shot) => {
      game.shot = null;
      if (shot.success) {
        burst(game, HOOP.x, HOOP.y, shot.owner);
        game.flash = 1;
        game.shake = 8;
        tone("score");
        if (shot.owner === "player") {
          game.playerScore += shot.points;
          game.best = Math.max(game.best, game.playerScore);
          game.message = shot.points === 3 ? "三分命中" : "稳稳拿下";
          game.subMessage = `+${shot.points} PTS`;
          game.messageLife = 1.15;
          if (game.playerScore >= TARGET_SCORE) {
            finishGame("率先得到 21 分");
            return;
          }
          resetPossession("rival", "交换球权");
        } else {
          game.rivalScore += shot.points;
          game.message = "对手得分";
          game.subMessage = "拿回球权，打回来";
          game.messageLife = 1.05;
          if (game.rivalScore >= TARGET_SCORE) {
            finishGame("对手率先得到 21 分");
            return;
          }
          resetPossession("player", "你的回合");
        }
      } else {
        game.shake = 4;
        tone("steal");
        game.message = shot.owner === "player" ? "投篮偏出" : "防守成功";
        game.subMessage = shot.owner === "player" ? "立刻回防" : "保护好球权";
        game.messageLife = 1.05;
        resetPossession(shot.owner === "player" ? "rival" : "player");
      }
      syncHud(true);
    };

    const update = (game: Game, dt: number, now: number) => {
      game.freeze = Math.max(0, game.freeze - dt);
      game.stealCooldown = Math.max(0, game.stealCooldown - dt);
      game.messageLife = Math.max(0, game.messageLife - dt);
      game.flash = Math.max(0, game.flash - dt * 2.6);
      game.shake = Math.max(0, game.shake - dt * 20);
      game.dribble += dt * 10;

      for (const particle of game.particles) {
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.vx *= 0.98;
        particle.vy *= 0.98;
        particle.life -= dt;
      }
      game.particles = game.particles.filter((particle) => particle.life > 0);

      if (!game.active) return;
      const nextSecond = Math.max(0, Math.ceil((game.endAt - now) / 1000));
      if (nextSecond !== game.lastSecond) {
        game.remaining = nextSecond;
        game.lastSecond = nextSecond;
        syncHud(true);
      }
      if (now >= game.endAt) {
        finishGame("终场哨响");
        return;
      }

      if (game.shot) {
        game.shot.progress += dt / game.shot.duration;
        if (game.shot.progress >= 1) completeShot(game, game.shot);
      }

      let moveX = 0;
      let moveY = 0;
      if (game.keys.has("a")) moveX -= 1;
      if (game.keys.has("d")) moveX += 1;
      if (game.keys.has("w")) moveY -= 1;
      if (game.keys.has("s")) moveY += 1;
      const moving = moveX !== 0 || moveY !== 0;
      const direction = normalize(moveX, moveY);
      const sprinting = moving && game.keys.has("shift") && game.stamina > 1 && !game.charging;
      const speed = game.charging ? 78 : sprinting ? 350 : 235;
      if (moving && game.freeze <= 0) {
        game.player.x += direction.x * speed * dt;
        game.player.y += direction.y * speed * dt;
        game.player.facingX = direction.x;
        game.player.facingY = direction.y;
        if (sprinting) game.stamina = Math.max(0, game.stamina - dt * 34);
        else game.stamina = Math.min(100, game.stamina + dt * 9);
      } else {
        game.stamina = Math.min(100, game.stamina + dt * 15);
      }
      game.player.x = clamp(game.player.x, COURT.left + 34, COURT.right - 52);
      game.player.y = clamp(game.player.y, COURT.top + 34, COURT.bottom - 34);

      if (game.charging && !game.shot) {
        game.charge += game.chargeDirection * dt * 0.92;
        if (game.charge >= 1) {
          game.charge = 1;
          game.chargeDirection = -1;
        }
        if (game.charge <= 0.12 && game.chargeDirection < 0) {
          game.charge = 0.12;
          game.chargeDirection = 1;
        }
      }

      if (game.possession === "player" && !game.shot) {
        const toPlayer = normalize(game.player.x - game.rival.x, game.player.y - game.rival.y);
        const desiredGap = 72;
        const desired = {
          x: game.player.x - toPlayer.x * desiredGap,
          y: game.player.y - toPlayer.y * desiredGap,
        };
        const chase = normalize(desired.x - game.rival.x, desired.y - game.rival.y);
        const aiSpeed = distance(game.rival, desired) > 16 ? 205 : 70;
        if (game.freeze <= 0) {
          game.rival.x += chase.x * aiSpeed * dt;
          game.rival.y += chase.y * aiSpeed * dt;
        }
        game.rival.facingX = toPlayer.x;
        game.rival.facingY = toPlayer.y;
        const gap = distance(game.player, game.rival);
        if (gap < 55 && moving) {
          const push = normalize(game.player.x - game.rival.x, game.player.y - game.rival.y);
          game.player.x += push.x * 62 * dt;
          game.player.y += push.y * 62 * dt;
        }
        if (gap < 52 && !game.charging && game.freeze <= 0) {
          game.rivalStealTimer += dt;
          if (game.rivalStealTimer > 1.18 && Math.random() < 0.025) {
            tone("steal");
            resetPossession("rival", "被抢断了");
          }
        } else {
          game.rivalStealTimer = Math.max(0, game.rivalStealTimer - dt * 2);
        }
      }

      if (game.possession === "rival" && !game.shot) {
        const dodge = Math.sin(now * 0.0023) * 90;
        const target = { x: 900, y: HOOP.y + dodge };
        const attack = normalize(target.x - game.rival.x, target.y - game.rival.y);
        if (game.freeze <= 0) {
          game.rival.x += attack.x * 205 * dt;
          game.rival.y += attack.y * 205 * dt;
        }
        game.rival.facingX = attack.x;
        game.rival.facingY = attack.y;
        if (game.rival.x > 850 || distance(game.rival, HOOP) < 205) {
          const contested = distance(game.player, game.rival) < 92;
          const success = Math.random() < (contested ? 0.47 : 0.78);
          game.shot = {
            owner: "rival",
            start: { x: game.rival.x + 18, y: game.rival.y },
            target: success
              ? { ...HOOP }
              : { x: HOOP.x + 10, y: HOOP.y + (Math.random() > 0.5 ? 58 : -58) },
            progress: 0,
            duration: 0.58,
            peak: 90,
            success,
            points: 2,
          };
          game.message = contested ? "正面干扰" : "对手上篮";
          game.subMessage = contested ? "看能不能防下来" : "快回到篮下";
          game.messageLife = 0.75;
          tone("shot");
        }
      }

      syncHud();
    };

    const roundedRect = (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      width: number,
      height: number,
      radius: number,
    ) => {
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, radius);
    };

    const drawCourt = (ctx: CanvasRenderingContext2D, now: number) => {
      const backdrop = ctx.createLinearGradient(0, 0, WORLD.width, WORLD.height);
      backdrop.addColorStop(0, "#090612");
      backdrop.addColorStop(0.52, "#130b21");
      backdrop.addColorStop(1, "#060a12");
      ctx.fillStyle = backdrop;
      ctx.fillRect(0, 0, WORLD.width, WORLD.height);

      ctx.fillStyle = "#05050a";
      ctx.fillRect(0, 0, WORLD.width, 35);
      ctx.fillRect(0, WORLD.height - 35, WORLD.width, 35);
      for (let index = 0; index < 60; index += 1) {
        const x = 15 + ((index * 83) % 1170);
        const side = index % 2 === 0 ? 18 : 682;
        ctx.fillStyle = index % 9 === 0 ? "#6d28d9" : "#1e172b";
        ctx.beginPath();
        ctx.arc(x, side, 7 + (index % 3), 0, Math.PI * 2);
        ctx.fill();
      }

      const courtGradient = ctx.createLinearGradient(COURT.left, COURT.top, COURT.right, COURT.bottom);
      courtGradient.addColorStop(0, "#171224");
      courtGradient.addColorStop(0.5, "#110d1d");
      courtGradient.addColorStop(1, "#0a1520");
      roundedRect(ctx, COURT.left, COURT.top, COURT.right - COURT.left, COURT.bottom - COURT.top, 18);
      ctx.fillStyle = courtGradient;
      ctx.fill();

      ctx.save();
      roundedRect(ctx, COURT.left, COURT.top, COURT.right - COURT.left, COURT.bottom - COURT.top, 18);
      ctx.clip();
      ctx.globalAlpha = 0.12;
      for (let x = COURT.left; x < COURT.right; x += 34) {
        ctx.strokeStyle = x % 68 === 0 ? "#8b5cf6" : "#ffffff";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, COURT.top);
        ctx.lineTo(x, COURT.bottom);
        ctx.stroke();
      }
      for (let index = 0; index < 160; index += 1) {
        const x = COURT.left + ((index * 71) % (COURT.right - COURT.left));
        const y = COURT.top + ((index * 97) % (COURT.bottom - COURT.top));
        ctx.fillStyle = index % 4 === 0 ? "#00e5ff" : "#ffffff";
        ctx.fillRect(x, y, 1, 1);
      }
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(0,229,255,.62)";
      ctx.shadowColor = "#00e5ff";
      ctx.shadowBlur = 13;
      ctx.lineWidth = 3;
      roundedRect(ctx, COURT.left, COURT.top, COURT.right - COURT.left, COURT.bottom - COURT.top, 18);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,.27)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(600, COURT.top);
      ctx.lineTo(600, COURT.bottom);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(600, 350, 78, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "rgba(139,92,246,.75)";
      ctx.shadowColor = "#8b5cf6";
      ctx.shadowBlur = 10;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(HOOP.x, HOOP.y, 365, Math.PI * 0.62, Math.PI * 1.38);
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "rgba(139,92,246,.055)";
      ctx.fillRect(860, 215, COURT.right - 860, 270);
      ctx.strokeStyle = "rgba(255,255,255,.26)";
      ctx.strokeRect(860, 215, COURT.right - 860, 270);
      ctx.beginPath();
      ctx.arc(860, 350, 78, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.shadowColor = "#00e5ff";
      ctx.shadowBlur = 16;
      ctx.strokeStyle = "#c5f8ff";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(1096, 286);
      ctx.lineTo(1096, 414);
      ctx.stroke();
      ctx.shadowColor = "#ff6b2c";
      ctx.strokeStyle = "#ff7b35";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(HOOP.x, HOOP.y, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = 0.5 + Math.sin(now * 0.003) * 0.15;
      ctx.fillStyle = "#00e5ff";
      ctx.font = "800 12px Geist Mono, monospace";
      ctx.fillText("CITY RUN // COURT 02", 93, 88);
      ctx.textAlign = "right";
      ctx.fillStyle = "#8b5cf6";
      ctx.fillText("21 TO WIN", 1106, 88);
      ctx.restore();
    };

    const drawBall = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, shadow = true) => {
      if (shadow) {
        ctx.fillStyle = "rgba(0,0,0,.34)";
        ctx.beginPath();
        ctx.ellipse(x + 5, y + radius + 8, radius * 0.9, radius * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = "#ff6b2c";
      ctx.shadowBlur = 15;
      const gradient = ctx.createRadialGradient(-5, -6, 1, 0, 0, radius);
      gradient.addColorStop(0, "#ffb34f");
      gradient.addColorStop(0.48, "#ff742e");
      gradient.addColorStop(1, "#a92d11");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#3b160d";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.moveTo(-radius, 0);
      ctx.lineTo(radius, 0);
      ctx.moveTo(0, -radius);
      ctx.bezierCurveTo(-5, -4, -5, 5, 0, radius);
      ctx.moveTo(0, -radius);
      ctx.bezierCurveTo(5, -4, 5, 5, 0, radius);
      ctx.stroke();
      ctx.restore();
    };

    const drawActor = (
      ctx: CanvasRenderingContext2D,
      actor: Actor,
      color: string,
      accent: string,
      number: string,
      selected: boolean,
      moving: boolean,
    ) => {
      const angle = Math.atan2(actor.facingY, actor.facingX);
      ctx.save();
      ctx.translate(actor.x, actor.y);
      ctx.rotate(angle);
      ctx.fillStyle = "rgba(0,0,0,.48)";
      ctx.beginPath();
      ctx.ellipse(2, 18, 31, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      if (moving) {
        ctx.strokeStyle = `${accent}66`;
        ctx.lineWidth = 5;
        for (let index = 0; index < 3; index += 1) {
          ctx.beginPath();
          ctx.moveTo(-37 - index * 12, -9 + index * 9);
          ctx.lineTo(-60 - index * 16, -9 + index * 9);
          ctx.stroke();
        }
      }
      if (selected) {
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.ellipse(0, 20, 35, 17, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      ctx.strokeStyle = "#100b17";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-6, 16);
      ctx.lineTo(-16, 31);
      ctx.moveTo(7, 16);
      ctx.lineTo(18, 30);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(-15, 29);
      ctx.moveTo(7, 14);
      ctx.lineTo(17, 28);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-19, -16);
      ctx.quadraticCurveTo(0, -27, 21, -14);
      ctx.lineTo(18, 18);
      ctx.quadraticCurveTo(0, 26, -18, 17);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#d49a74";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-15, -9);
      ctx.lineTo(-29, 3);
      ctx.moveTo(17, -8);
      ctx.lineTo(30, 4);
      ctx.stroke();
      ctx.fillStyle = "#b87555";
      ctx.beginPath();
      ctx.arc(0, -25, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#17101c";
      ctx.beginPath();
      ctx.arc(2, -29, 10, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.rotate(-angle);
      ctx.fillStyle = "#fff";
      ctx.font = "900 13px Geist, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(number, 0, 5);
      ctx.restore();
    };

    const draw = (game: Game, now: number) => {
      const scaleX = canvas.width / WORLD.width;
      const scaleY = canvas.height / WORLD.height;
      context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      context.clearRect(0, 0, WORLD.width, WORLD.height);
      context.save();
      if (game.shake > 0) {
        context.translate(
          Math.sin(now * 0.09) * game.shake,
          Math.cos(now * 0.07) * game.shake * 0.6,
        );
      }
      drawCourt(context, now);

      const playerMoving = game.keys.has("w") || game.keys.has("a") || game.keys.has("s") || game.keys.has("d");
      const rivalMoving = game.active && !game.shot;
      drawActor(context, game.rival, "#6d39c5", "#a78bfa", "11", game.possession === "rival", rivalMoving);
      drawActor(context, game.player, "#e84e19", "#ff9b56", "02", game.possession === "player", playerMoving);

      if (!game.shot) {
        const owner = game.possession === "player" ? game.player : game.rival;
        const bounce = Math.abs(Math.sin(game.dribble)) * 15;
        const sideX = -owner.facingY;
        const sideY = owner.facingX;
        drawBall(context, owner.x + sideX * 32, owner.y + sideY * 32 - bounce, 12, true);
      } else {
        const shot = game.shot;
        const progress = clamp(shot.progress, 0, 1);
        const x = shot.start.x + (shot.target.x - shot.start.x) * progress;
        const baseY = shot.start.y + (shot.target.y - shot.start.y) * progress;
        const height = Math.sin(progress * Math.PI) * shot.peak;
        context.fillStyle = `rgba(0,0,0,${0.34 - height / 700})`;
        context.beginPath();
        context.ellipse(x, baseY + 18, 15 + height * 0.025, 7, 0, 0, Math.PI * 2);
        context.fill();
        drawBall(context, x, baseY - height, 13 + height * 0.018, false);
      }

      for (const particle of game.particles) {
        context.globalAlpha = Math.min(1, particle.life * 2);
        context.fillStyle = particle.color;
        context.fillRect(particle.x, particle.y, particle.size, particle.size);
      }
      context.globalAlpha = 1;

      if (game.messageLife > 0) {
        const alpha = Math.min(1, game.messageLife * 3);
        context.globalAlpha = alpha;
        context.textAlign = "center";
        context.shadowColor = game.possession === "player" ? "#ff6b2c" : "#8b5cf6";
        context.shadowBlur = 22;
        context.fillStyle = "#fffaf4";
        context.font = "950 34px Geist, sans-serif";
        context.fillText(game.message, WORLD.width / 2, 120);
        context.shadowBlur = 0;
        context.fillStyle = "rgba(255,255,255,.62)";
        context.font = "700 12px Geist Mono, monospace";
        context.fillText(game.subMessage, WORLD.width / 2, 145);
        context.globalAlpha = 1;
      }
      if (game.flash > 0) {
        context.fillStyle = `rgba(255,107,44,${game.flash * 0.09})`;
        context.fillRect(0, 0, WORLD.width, WORLD.height);
      }
      context.restore();
    };

    const loop = (now: number) => {
      const game = gameRef.current;
      if (!game) return;
      const dt = clamp((now - game.lastFrame) / 1000, 0.001, 0.033);
      game.lastFrame = now;
      update(game, dt, now);
      draw(game, now);
      frameRef.current = requestAnimationFrame(loop);
    };
    frameRef.current = requestAnimationFrame(loop);

    return () => {
      observer.disconnect();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [finishGame, resetPossession, syncHud, tone]);

  const mobileKey = (key: string, pressed: boolean) => {
    const game = gameRef.current;
    if (!game) return;
    if (pressed) game.keys.add(key);
    else game.keys.delete(key);
  };

  const startMobileShot = () => {
    const game = gameRef.current;
    if (!game?.active || game.possession !== "player" || game.shot) return;
    game.charging = true;
    game.charge = 0;
    game.chargeDirection = 1;
  };

  return (
    <main className="runner-shell">
      <div className="runner-glow glow-a" />
      <div className="runner-glow glow-b" />

      <header className="runner-header">
        <div className="runner-brand">
          <div className="brand-ball" aria-hidden="true" />
          <div>
            <p>NEON LEAGUE · CITY RUN</p>
            <h1>NEON <span>HOOPS 2D</span></h1>
          </div>
        </div>
        <div className="runner-actions">
          <span className="online-badge"><i /> COURT 02 ONLINE</span>
          <button type="button" onClick={toggleSound} aria-pressed={soundOn}>
            {soundOn ? "◖)) 音效" : "◖× 静音"}
          </button>
          <button type="button" className="new-game" onClick={startGame}>↻ 新比赛</button>
        </div>
      </header>

      <section className="versus-board" aria-label="比赛比分">
        <div className="team team-player">
          <span className="team-chip">YOU</span>
          <div><p>橙焰 02</p><small>NEON BALLERS</small></div>
          <strong>{String(hud.playerScore).padStart(2, "0")}</strong>
        </div>
        <div className="match-center">
          <span>FIRST TO {TARGET_SCORE}</span>
          <strong>{String(Math.floor(hud.remaining / 60)).padStart(2, "0")}:{String(hud.remaining % 60).padStart(2, "0")}</strong>
          <div className="time-line"><i style={{ width: `${(hud.remaining / GAME_TIME) * 100}%` }} /></div>
        </div>
        <div className="team team-rival">
          <strong>{String(hud.rivalScore).padStart(2, "0")}</strong>
          <div><p>紫电 11</p><small>NIGHT RIVALS</small></div>
          <span className="team-chip">CPU</span>
        </div>
      </section>

      <div className="runner-layout">
        <section className="court-card">
          <div className="court-meta">
            <span><b>●</b> {hud.possession === "player" ? "你的球权" : "对手球权"}</span>
            <span>{hud.zone} · 本次出手 {hud.points} 分</span>
            <span>BEST {hud.best}</span>
          </div>
          <div className="court-stage">
            <canvas
              ref={canvasRef}
              className="runner-canvas"
              tabIndex={0}
              aria-label="2D 篮球场。WASD 移动，Shift 冲刺，长按空格蓄力并松开投篮，防守时按 E 抢断。"
            />
            {overlay !== "playing" && (
              <div className="runner-overlay">
                <div className="overlay-tag">{overlay === "over" ? "FULL TIME" : "1 VS 1 · SINGLE PLAYER"}</div>
                <strong>{overlay === "over" ? hud.result : "CITY RUN"}</strong>
                <h2>{overlay === "over" ? `${hud.playerScore} — ${hud.rivalScore}` : "控制球员，接管这座球场。"}</h2>
                <p>{overlay === "over" ? "重新调整节奏，再来一场。" : "WASD 移动 · Shift 冲刺 · 长按空格蓄力，松开投篮 · 防守时按 E 抢断。率先得到 21 分获胜。"}</p>
                <button type="button" onClick={startGame}>{overlay === "over" ? "再战一局" : "进入球场"}<span>→</span></button>
              </div>
            )}

            <div className="mobile-controls" aria-label="触屏操作">
              <div className="dpad">
                <button aria-label="向上" onPointerDown={() => mobileKey("w", true)} onPointerUp={() => mobileKey("w", false)} onPointerCancel={() => mobileKey("w", false)}>W</button>
                <button aria-label="向左" onPointerDown={() => mobileKey("a", true)} onPointerUp={() => mobileKey("a", false)} onPointerCancel={() => mobileKey("a", false)}>A</button>
                <button aria-label="向下" onPointerDown={() => mobileKey("s", true)} onPointerUp={() => mobileKey("s", false)} onPointerCancel={() => mobileKey("s", false)}>S</button>
                <button aria-label="向右" onPointerDown={() => mobileKey("d", true)} onPointerUp={() => mobileKey("d", false)} onPointerCancel={() => mobileKey("d", false)}>D</button>
              </div>
              <div className="mobile-actions">
                <button className="steal-touch" onPointerDown={attemptSteal}>抢断</button>
                <button className="shoot-touch" onPointerDown={startMobileShot} onPointerUp={shoot} onPointerCancel={shoot}>投篮</button>
              </div>
            </div>
          </div>
          <div className="court-footer">
            <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动</span>
            <span><kbd>SHIFT</kbd> 冲刺</span>
            <span><kbd>SPACE</kbd> 蓄力 / 投篮</span>
            <span><kbd>E</kbd> 抢断</span>
          </div>
        </section>

        <aside className="runner-panel">
          <div className="panel-title">
            <div><p>PLAYER CONTROL</p><h2>02 · 橙焰</h2></div>
            <span>PG</span>
          </div>

          <div className="meter-block">
            <div className="meter-label"><span>体力 / STAMINA</span><strong>{hud.stamina}%</strong></div>
            <div className="meter stamina-meter"><i style={{ width: `${hud.stamina}%` }} /></div>
            <small>松开 SHIFT 可快速恢复</small>
          </div>

          <div className="meter-block shot-meter-block">
            <div className="meter-label"><span>出手力度 / RELEASE</span><strong>{hud.charge}%</strong></div>
            <div className="meter shot-meter">
              <i style={{ width: `${hud.charge}%` }} />
              <b />
            </div>
            <div className="meter-scale"><span>短</span><span>完美</span><span>过头</span></div>
          </div>

          <div className="control-guide">
            <p className="panel-kicker">操作手册</p>
            <div><kbd>WASD</kbd><span><b>自由移动</b><small>改变方向并运球突破</small></span></div>
            <div><kbd>SHIFT</kbd><span><b>爆发冲刺</b><small>消耗体力摆脱防守</small></span></div>
            <div><kbd>SPACE</kbd><span><b>蓄力投篮</b><small>指针接近亮区时松开</small></span></div>
            <div><kbd>E</kbd><span><b>压迫抢断</b><small>贴近持球人再出手</small></span></div>
          </div>

          <div className={`possession-card ${hud.possession}`}>
            <span>{hud.possession === "player" ? "OFFENSE" : "DEFENSE"}</span>
            <strong>{hud.possession === "player" ? "创造你的投篮空间" : "贴身回防，伺机抢断"}</strong>
            <p>{hud.possession === "player" ? "三分线外命中得 3 分，线内得 2 分。" : "对手进入右侧禁区后会发起投篮。"}</p>
          </div>
        </aside>
      </div>

      <footer className="runner-footer">
        <span>NEON HOOPS 2D / SEASON 02</span>
        <p>MOVE · BREAK · SHOOT · REPEAT</p>
        <span>PUBLIC COURT · NO LOGIN</span>
      </footer>
    </main>
  );
}
