"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const WORLD = { width: 1200, height: 700 };
const BALL_RADIUS = 22;
const RIM = { left: 914, right: 1028, y: 280 };
const FLOOR_Y = 626;
const SHOT_CLOCK = 60;
const SHOT_SPOTS = [
  { x: 214, y: 535, label: "左翼三分", base: 3 },
  { x: 312, y: 535, label: "弧顶三分", base: 3 },
  { x: 425, y: 535, label: "中距离", base: 2 },
];

type Point = { x: number; y: number };
type Particle = Point & {
  vx: number;
  vy: number;
  life: number;
  size: number;
  color: string;
};

type GameState = {
  active: boolean;
  gameOver: boolean;
  sound: boolean;
  score: number;
  best: number;
  streak: number;
  shots: number;
  hits: number;
  remaining: number;
  spotIndex: number;
  ball: Point;
  velocity: Point;
  aim: Point;
  dragging: boolean;
  flying: boolean;
  scored: boolean;
  grounded: boolean;
  shotAge: number;
  rotation: number;
  trail: Point[];
  particles: Particle[];
  flash: number;
  shake: number;
  lastSecond: number;
  lastFrame: number;
  endAt: number;
  message: string;
  messageLife: number;
  audio: AudioContext | null;
};

type Hud = {
  score: number;
  best: number;
  streak: number;
  shots: number;
  hits: number;
  remaining: number;
  spot: string;
  power: number;
};

function idealAim(spot: Point): Point {
  const flightTime = 1.32;
  const gravity = 650;
  return {
    x: (RIM.left + 40 - spot.x) / flightTime / 4.05,
    y: (RIM.y - 18 - spot.y - 0.5 * gravity * flightTime ** 2) /
      flightTime /
      4.05,
  };
}

export default function NeonHoops() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const [overlay, setOverlay] = useState<"ready" | "playing" | "over">(
    "ready",
  );
  const [soundOn, setSoundOn] = useState(true);
  const [hud, setHud] = useState<Hud>({
    score: 0,
    best: 0,
    streak: 0,
    shots: 0,
    hits: 0,
    remaining: SHOT_CLOCK,
    spot: SHOT_SPOTS[0].label,
    power: 0,
  });

  const syncHud = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    setHud({
      score: g.score,
      best: g.best,
      streak: g.streak,
      shots: g.shots,
      hits: g.hits,
      remaining: g.remaining,
      spot: SHOT_SPOTS[g.spotIndex].label,
      power: Math.min(100, Math.round((Math.hypot(g.aim.x, g.aim.y) / 205) * 100)),
    });
  }, []);

  const playTone = useCallback((kind: "shoot" | "rim" | "swish" | "buzzer") => {
    const g = gameRef.current;
    if (!g?.sound) return;
    try {
      const AudioCtor = window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return;
      g.audio ??= new AudioCtor();
      const audio = g.audio;
      const now = audio.currentTime;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const frequencies = {
        shoot: [170, 90],
        rim: [380, 130],
        swish: [720, 1180],
        buzzer: [120, 82],
      }[kind];
      oscillator.type = kind === "swish" ? "sine" : "triangle";
      oscillator.frequency.setValueAtTime(frequencies[0], now);
      oscillator.frequency.exponentialRampToValueAtTime(
        frequencies[1],
        now + (kind === "buzzer" ? 0.5 : 0.14),
      );
      gain.gain.setValueAtTime(kind === "rim" ? 0.12 : 0.08, now);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + (kind === "buzzer" ? 0.55 : 0.2),
      );
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(now);
      oscillator.stop(now + (kind === "buzzer" ? 0.58 : 0.22));
    } catch {
      // Audio is a progressive enhancement; the game remains fully playable.
    }
  }, []);

  const resetBall = useCallback((advance = true) => {
    const g = gameRef.current;
    if (!g) return;
    if (advance) g.spotIndex = (g.spotIndex + 1) % SHOT_SPOTS.length;
    const spot = SHOT_SPOTS[g.spotIndex];
    g.ball = { x: spot.x, y: spot.y };
    g.velocity = { x: 0, y: 0 };
    g.aim = idealAim(spot);
    g.flying = false;
    g.dragging = false;
    g.scored = false;
    g.grounded = false;
    g.shotAge = 0;
    g.rotation = 0;
    g.trail = [];
    syncHud();
  }, [syncHud]);

  const launch = useCallback(() => {
    const g = gameRef.current;
    if (!g?.active || g.flying) return;
    const power = Math.hypot(g.aim.x, g.aim.y);
    if (power < 55) {
      g.message = "再拉远一点";
      g.messageLife = 0.7;
      return;
    }
    g.velocity = { x: g.aim.x * 4.05, y: g.aim.y * 4.05 };
    g.flying = true;
    g.dragging = false;
    g.shots += 1;
    g.shotAge = 0;
    g.trail = [];
    playTone("shoot");
    syncHud();
  }, [playTone, syncHud]);

  const startGame = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    g.active = true;
    g.gameOver = false;
    g.score = 0;
    g.streak = 0;
    g.shots = 0;
    g.hits = 0;
    g.remaining = SHOT_CLOCK;
    g.spotIndex = 0;
    g.endAt = performance.now() + SHOT_CLOCK * 1000;
    g.lastSecond = SHOT_CLOCK;
    g.message = "比赛开始";
    g.messageLife = 1.1;
    resetBall(false);
    setOverlay("playing");
    syncHud();
  }, [resetBall, syncHud]);

  const toggleSound = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    g.sound = !g.sound;
    setSoundOn(g.sound);
  }, []);

  useEffect(() => {
    const best = Number.parseInt(localStorage.getItem("neon-hoops-best") ?? "0", 10) || 0;
    const spot = SHOT_SPOTS[0];
    gameRef.current = {
      active: false,
      gameOver: false,
      sound: true,
      score: 0,
      best,
      streak: 0,
      shots: 0,
      hits: 0,
      remaining: SHOT_CLOCK,
      spotIndex: 0,
      ball: { x: spot.x, y: spot.y },
      velocity: { x: 0, y: 0 },
      aim: idealAim(spot),
      dragging: false,
      flying: false,
      scored: false,
      grounded: false,
      shotAge: 0,
      rotation: 0,
      trail: [],
      particles: [],
      flash: 0,
      shake: 0,
      lastSecond: SHOT_CLOCK,
      lastFrame: performance.now(),
      endAt: 0,
      message: "",
      messageLife: 0,
      audio: null,
    };
    setHud((current) => ({ ...current, best }));

    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      gameRef.current?.audio?.close();
    };
  }, []);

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

    const collideRim = (g: GameState, cx: number) => {
      const dx = g.ball.x - cx;
      const dy = g.ball.y - RIM.y;
      const distance = Math.hypot(dx, dy) || 1;
      const minimum = BALL_RADIUS + 8;
      if (distance >= minimum) return;
      const nx = dx / distance;
      const ny = dy / distance;
      const approach = g.velocity.x * nx + g.velocity.y * ny;
      g.ball.x = cx + nx * minimum;
      g.ball.y = RIM.y + ny * minimum;
      if (approach < 0) {
        g.velocity.x -= 1.72 * approach * nx;
        g.velocity.y -= 1.72 * approach * ny;
        g.shake = 5;
        playTone("rim");
      }
    };

    const addScoreParticles = (g: GameState) => {
      const colors = ["#ff6b2c", "#ffd166", "#00e5ff", "#a78bfa"];
      for (let i = 0; i < 34; i += 1) {
        const angle = (i / 34) * Math.PI * 2;
        const speed = 70 + ((i * 47) % 150);
        g.particles.push({
          x: (RIM.left + RIM.right) / 2,
          y: RIM.y + 18,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 55,
          life: 0.65 + (i % 5) * 0.08,
          size: 2 + (i % 4),
          color: colors[i % colors.length],
        });
      }
    };

    const finishGame = (g: GameState) => {
      g.active = false;
      g.gameOver = true;
      g.remaining = 0;
      if (g.score > g.best) {
        g.best = g.score;
        localStorage.setItem("neon-hoops-best", String(g.best));
      }
      playTone("buzzer");
      syncHud();
      setOverlay("over");
    };

    const update = (g: GameState, dt: number, now: number) => {
      if (g.active) {
        const nextSecond = Math.max(0, Math.ceil((g.endAt - now) / 1000));
        if (nextSecond !== g.lastSecond) {
          g.remaining = nextSecond;
          g.lastSecond = nextSecond;
          syncHud();
        }
        if (now >= g.endAt) finishGame(g);
      }

      g.flash = Math.max(0, g.flash - dt * 2.5);
      g.shake = Math.max(0, g.shake - dt * 18);
      g.messageLife = Math.max(0, g.messageLife - dt);

      for (const particle of g.particles) {
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.vy += 330 * dt;
        particle.life -= dt;
      }
      g.particles = g.particles.filter((particle) => particle.life > 0);

      if (!g.flying) return;
      const previousY = g.ball.y;
      g.shotAge += dt;
      g.velocity.y += 650 * dt;
      g.ball.x += g.velocity.x * dt;
      g.ball.y += g.velocity.y * dt;
      g.rotation += (g.velocity.x * dt) / BALL_RADIUS;
      g.trail.push({ ...g.ball });
      if (g.trail.length > 16) g.trail.shift();

      if (
        g.ball.x + BALL_RADIUS > 1062 &&
        g.ball.x - BALL_RADIUS < 1076 &&
        g.ball.y > 132 &&
        g.ball.y < 315 &&
        g.velocity.x > 0
      ) {
        g.ball.x = 1062 - BALL_RADIUS;
        g.velocity.x *= -0.74;
        g.shake = 4;
        playTone("rim");
      }

      collideRim(g, RIM.left);
      collideRim(g, RIM.right);

      if (
        !g.scored &&
        previousY < RIM.y &&
        g.ball.y >= RIM.y &&
        g.velocity.y > 0 &&
        g.ball.x > RIM.left + 9 &&
        g.ball.x < RIM.right - 9
      ) {
        g.scored = true;
        g.hits += 1;
        g.streak += 1;
        const bonus = Math.min(3, Math.floor(g.streak / 3));
        const points = SHOT_SPOTS[g.spotIndex].base + bonus;
        g.score += points;
        g.best = Math.max(g.best, g.score);
        g.flash = 1;
        g.shake = 8;
        g.message = g.streak >= 3 ? `手感火热  +${points}` : `空心入网  +${points}`;
        g.messageLife = 1.15;
        addScoreParticles(g);
        playTone("swish");
        syncHud();
      }

      if (g.ball.y + BALL_RADIUS >= FLOOR_Y) {
        g.ball.y = FLOOR_Y - BALL_RADIUS;
        if (!g.grounded) {
          g.grounded = true;
          if (!g.scored) {
            g.streak = 0;
            g.message = "差一点";
            g.messageLife = 0.7;
            syncHud();
          }
          playTone("rim");
        }
        g.velocity.y = -Math.abs(g.velocity.y) * 0.45;
        g.velocity.x *= 0.78;
      }

      if (
        g.shotAge > 3.05 ||
        g.ball.x > WORLD.width + 80 ||
        g.ball.x < -80
      ) {
        resetBall(true);
      }
    };

    const drawCourt = (ctx: CanvasRenderingContext2D, g: GameState) => {
      const width = WORLD.width;
      const height = WORLD.height;
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, "#0f0a1e");
      gradient.addColorStop(0.55, "#090813");
      gradient.addColorStop(1, "#05050a");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);

      const glow = ctx.createRadialGradient(900, 235, 20, 900, 235, 470);
      glow.addColorStop(0, "rgba(0,229,255,.17)");
      glow.addColorStop(0.45, "rgba(139,92,246,.07)");
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalAlpha = 0.8;
      for (let i = 0; i < 48; i += 1) {
        const x = (i * 137) % width;
        const y = 40 + ((i * 83) % 235);
        const radius = i % 9 === 0 ? 1.6 : 0.7;
        ctx.fillStyle = i % 7 === 0 ? "#00e5ff" : "#766b96";
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = "#0a0810";
      ctx.fillRect(0, 366, width, 155);
      for (let i = 0; i < 64; i += 1) {
        const x = i * 20 - 10;
        const headY = 405 + ((i * 23) % 48);
        ctx.fillStyle = i % 12 === 0 ? "#351f4e" : "#171020";
        ctx.beginPath();
        ctx.arc(x, headY, 8 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x - 8, headY + 8, 17, 42);
      }

      ctx.save();
      ctx.shadowBlur = 22;
      ctx.shadowColor = "#8b5cf6";
      ctx.fillStyle = "#8b5cf6";
      ctx.fillRect(120, 382, 120, 3);
      ctx.fillStyle = "#00e5ff";
      ctx.shadowColor = "#00e5ff";
      ctx.fillRect(785, 405, 185, 3);
      ctx.restore();

      const floor = ctx.createLinearGradient(0, 490, 0, height);
      floor.addColorStop(0, "#17101f");
      floor.addColorStop(1, "#07070c");
      ctx.fillStyle = floor;
      ctx.fillRect(0, 490, width, height - 490);

      ctx.strokeStyle = "rgba(0,229,255,.17)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, FLOOR_Y);
      ctx.lineTo(width, FLOOR_Y);
      ctx.stroke();

      ctx.strokeStyle = "rgba(255,255,255,.09)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(812, 657, 305, 102, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(790, 490);
      ctx.lineTo(672, 700);
      ctx.moveTo(1015, 490);
      ctx.lineTo(1110, 700);
      ctx.stroke();

      const reflection = ctx.createLinearGradient(0, 510, 0, 690);
      reflection.addColorStop(0, "rgba(255,107,44,.08)");
      reflection.addColorStop(1, "rgba(255,107,44,0)");
      ctx.fillStyle = reflection;
      ctx.beginPath();
      ctx.ellipse(970, 590, 150, 24, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.shadowColor = "rgba(0,229,255,.7)";
      ctx.shadowBlur = 18;
      ctx.strokeStyle = "#c8f8ff";
      ctx.lineWidth = 8;
      ctx.strokeRect(1062, 124, 14, 204);
      ctx.fillStyle = "rgba(210,247,255,.08)";
      ctx.fillRect(887, 118, 175, 146);
      ctx.strokeStyle = "rgba(190,245,255,.75)";
      ctx.lineWidth = 5;
      ctx.strokeRect(887, 118, 175, 146);
      ctx.strokeStyle = "rgba(255,255,255,.55)";
      ctx.lineWidth = 3;
      ctx.strokeRect(946, 183, 74, 57);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(222,232,255,.72)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 7; i += 1) {
        const x = RIM.left + i * ((RIM.right - RIM.left) / 6);
        ctx.beginPath();
        ctx.moveTo(x, RIM.y + 5);
        ctx.lineTo(947 + i * 9, RIM.y + 92);
        ctx.stroke();
      }
      for (let j = 1; j < 5; j += 1) {
        const t = j / 5;
        const left = RIM.left + 32 * t;
        const right = RIM.right - 27 * t;
        ctx.beginPath();
        ctx.moveTo(left, RIM.y + t * 92);
        ctx.lineTo(right, RIM.y + t * 92);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.shadowColor = "#ff6b2c";
      ctx.shadowBlur = 14;
      ctx.strokeStyle = "#ff7b35";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(RIM.left, RIM.y);
      ctx.lineTo(RIM.right, RIM.y);
      ctx.stroke();
      ctx.restore();
    };

    const drawAim = (ctx: CanvasRenderingContext2D, g: GameState) => {
      if (!g.active || g.flying) return;
      const velocity = { x: g.aim.x * 4.05, y: g.aim.y * 4.05 };
      ctx.save();
      ctx.setLineDash([7, 10]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(0,229,255,.58)";
      ctx.beginPath();
      for (let i = 0; i <= 28; i += 1) {
        const t = i * 0.05;
        const x = g.ball.x + velocity.x * t;
        const y = g.ball.y + velocity.y * t + 0.5 * 650 * t * t;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(0,229,255,.82)";
      ctx.font = "600 15px Geist, sans-serif";
      ctx.fillText("释放投篮", g.ball.x - 30, g.ball.y - 53);

      if (g.dragging) {
        const pointer = { x: g.ball.x - g.aim.x, y: g.ball.y - g.aim.y };
        ctx.strokeStyle = "rgba(255,107,44,.72)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(g.ball.x, g.ball.y);
        ctx.lineTo(pointer.x, pointer.y);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,107,44,.16)";
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, 25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawBall = (ctx: CanvasRenderingContext2D, g: GameState) => {
      for (let i = 0; i < g.trail.length; i += 1) {
        const point = g.trail[i];
        const alpha = (i / g.trail.length) * 0.16;
        ctx.fillStyle = `rgba(255,107,44,${alpha})`;
        ctx.beginPath();
        ctx.arc(point.x, point.y, 6 + i * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.translate(g.ball.x, g.ball.y);
      ctx.rotate(g.rotation);
      ctx.shadowColor = "rgba(255,107,44,.9)";
      ctx.shadowBlur = g.flying ? 24 : 16;
      const ballGradient = ctx.createRadialGradient(-8, -10, 3, 0, 0, BALL_RADIUS);
      ballGradient.addColorStop(0, "#ffb04f");
      ballGradient.addColorStop(0.45, "#ff742e");
      ballGradient.addColorStop(1, "#b63314");
      ctx.fillStyle = ballGradient;
      ctx.beginPath();
      ctx.arc(0, 0, BALL_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(44,16,9,.88)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, BALL_RADIUS, 0, Math.PI * 2);
      ctx.moveTo(-BALL_RADIUS, 0);
      ctx.bezierCurveTo(-8, -8, 8, -8, BALL_RADIUS, 0);
      ctx.moveTo(-BALL_RADIUS, 0);
      ctx.bezierCurveTo(-8, 8, 8, 8, BALL_RADIUS, 0);
      ctx.moveTo(0, -BALL_RADIUS);
      ctx.bezierCurveTo(-9, -8, -9, 8, 0, BALL_RADIUS);
      ctx.moveTo(0, -BALL_RADIUS);
      ctx.bezierCurveTo(9, -8, 9, 8, 0, BALL_RADIUS);
      ctx.stroke();
      ctx.restore();
    };

    const draw = (g: GameState) => {
      const scaleX = canvas.width / WORLD.width;
      const scaleY = canvas.height / WORLD.height;
      context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      context.clearRect(0, 0, WORLD.width, WORLD.height);
      context.save();
      if (g.shake > 0) {
        context.translate(
          Math.sin(performance.now() * 0.09) * g.shake,
          Math.cos(performance.now() * 0.07) * g.shake * 0.45,
        );
      }
      drawCourt(context, g);
      drawAim(context, g);
      for (const particle of g.particles) {
        context.globalAlpha = Math.min(1, particle.life * 2);
        context.fillStyle = particle.color;
        context.fillRect(particle.x, particle.y, particle.size, particle.size);
      }
      context.globalAlpha = 1;
      drawBall(context, g);

      if (g.messageLife > 0) {
        const alpha = Math.min(1, g.messageLife * 3);
        context.globalAlpha = alpha;
        context.textAlign = "center";
        context.shadowColor = "#ff6b2c";
        context.shadowBlur = 22;
        context.fillStyle = "#fff7ed";
        context.font = "900 34px Geist, sans-serif";
        context.fillText(g.message, WORLD.width / 2, 104);
        context.shadowBlur = 0;
        context.globalAlpha = 1;
        context.textAlign = "start";
      }
      if (g.flash > 0) {
        context.fillStyle = `rgba(255,107,44,${g.flash * 0.08})`;
        context.fillRect(0, 0, WORLD.width, WORLD.height);
      }
      context.restore();
    };

    const loop = (now: number) => {
      const g = gameRef.current;
      if (!g) return;
      const dt = Math.min(0.032, Math.max(0.001, (now - g.lastFrame) / 1000));
      g.lastFrame = now;
      update(g, dt, now);
      draw(g);
      frameRef.current = requestAnimationFrame(loop);
    };
    frameRef.current = requestAnimationFrame(loop);

    return () => {
      observer.disconnect();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [playTone, resetBall, syncHud]);

  const pointerPosition = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * WORLD.width,
      y: ((event.clientY - rect.top) / rect.height) * WORLD.height,
    };
  };

  const updateAimFromPointer = (point: Point) => {
    const g = gameRef.current;
    if (!g || !g.dragging || g.flying) return;
    let x = g.ball.x - point.x;
    let y = g.ball.y - point.y;
    const length = Math.hypot(x, y);
    if (length > 205) {
      x = (x / length) * 205;
      y = (y / length) * 205;
    }
    g.aim = { x, y };
    syncHud();
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gameRef.current;
    if (!g?.active || g.flying) return;
    g.dragging = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateAimFromPointer(pointerPosition(event));
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    updateAimFromPointer(pointerPosition(event));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gameRef.current;
    if (!g?.dragging) return;
    updateAimFromPointer(pointerPosition(event));
    launch();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    const g = gameRef.current;
    if (!g) return;
    if ((event.key === "Enter" || event.key === " ") && !g.active) {
      event.preventDefault();
      startGame();
      return;
    }
    if (!g.active || g.flying) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", " "].includes(key)) {
      event.preventDefault();
    }
    if (key === "arrowleft") g.aim.x = Math.max(20, g.aim.x - 5);
    if (key === "arrowright") g.aim.x = Math.min(195, g.aim.x + 5);
    if (key === "arrowup") g.aim.y = Math.max(-200, g.aim.y - 5);
    if (key === "arrowdown") g.aim.y = Math.min(-25, g.aim.y + 5);
    if (key === " ") launch();
    syncHud();
  };

  const accuracy = hud.shots ? Math.round((hud.hits / hud.shots) * 100) : 0;
  const timeDanger = hud.remaining <= 10;

  return (
    <main className="game-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-ball" aria-hidden="true" />
          <div>
            <p className="eyebrow">FINAL QUARTER · 街球决赛夜</p>
            <h1>NEON <span>HOOPS</span></h1>
          </div>
        </div>
        <div className="top-actions">
          <div className="live-pill"><i /> 霓虹球馆 · LIVE</div>
          <button className="icon-button" type="button" onClick={toggleSound} aria-pressed={soundOn}>
            <span aria-hidden="true">{soundOn ? "◖))" : "◖×"}</span>
            {soundOn ? "音效开启" : "音效关闭"}
          </button>
          <button className="restart-button" type="button" onClick={startGame}>
            ↻ 重新开局
          </button>
        </div>
      </header>

      <section className="score-ribbon" aria-label="比赛数据">
        <div className="score-main">
          <span>本场得分</span>
          <strong>{String(hud.score).padStart(2, "0")}</strong>
          <em>PTS</em>
        </div>
        <div className="score-divider" />
        <div className="score-stat">
          <span>连中</span>
          <strong>{hud.streak}</strong>
          <small>STREAK</small>
        </div>
        <div className="score-stat">
          <span>命中率</span>
          <strong>{accuracy}<b>%</b></strong>
          <small>{hud.hits} / {hud.shots} SHOTS</small>
        </div>
        <div className="score-stat best-stat">
          <span>个人最佳</span>
          <strong>{String(hud.best).padStart(2, "0")}</strong>
          <small>BEST SCORE</small>
        </div>
        <div className={`game-clock ${timeDanger ? "danger" : ""}`}>
          <span>比赛时间</span>
          <strong>00:{String(hud.remaining).padStart(2, "0")}</strong>
          <div className="clock-track"><i style={{ width: `${(hud.remaining / SHOT_CLOCK) * 100}%` }} /></div>
        </div>
      </section>

      <div className="game-layout">
        <section className="arena-card">
          <div className="arena-labels" aria-hidden="true">
            <span>◎ {hud.spot}</span>
            <span>NO. 02 · SHOOTER</span>
          </div>
          <div className="canvas-wrap">
            <canvas
              ref={canvasRef}
              className="game-canvas"
              role="img"
              aria-label="篮球投篮区。按住篮球向左下方拖动，松手投篮。也可以用方向键微调，空格键投篮。"
              tabIndex={0}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onKeyDown={handleKeyDown}
            />
            {overlay !== "playing" && (
              <div className="game-overlay">
                <p className="overlay-kicker">{overlay === "over" ? "FINAL SCORE" : "READY TO BALL?"}</p>
                <strong>{overlay === "over" ? hud.score : "压哨时刻"}</strong>
                <h2>{overlay === "over" ? "这一场，手感如何？" : "60 秒，接管比赛。"}</h2>
                <p>{overlay === "over" ? `命中 ${hud.hits} 球 · 命中率 ${accuracy}% · 最高连中 ${hud.streak}` : "按住篮球向左下方拉弓，调整弧线，松手投篮。连续命中可获得额外加分。"}</p>
                <button type="button" onClick={startGame}>{overlay === "over" ? "再战一局" : "开始比赛"} <span>→</span></button>
              </div>
            )}
          </div>
          <div className="arena-footer">
            <p><kbd>按住</kbd> 向左下拖动 <span>·</span> <kbd>松开</kbd> 投篮</p>
            <p className="keyboard-tip"><kbd>方向键</kbd> 微调 <span>·</span> <kbd>空格</kbd> 出手</p>
          </div>
        </section>

        <aside className="side-panel">
          <div className="panel-heading">
            <div>
              <p>SHOT LAB</p>
              <h2>出手实验室</h2>
            </div>
            <span className="signal">● READY</span>
          </div>

          <div className="power-module">
            <div className="module-row">
              <span>拉弓力度</span>
              <strong>{hud.power}%</strong>
            </div>
            <div className="power-track">
              <i style={{ width: `${hud.power}%` }} />
              <span className="sweet-zone" />
            </div>
            <div className="track-labels"><span>SOFT</span><span>PERFECT</span><span>MAX</span></div>
          </div>

          <div className="coach-card">
            <div className="coach-icon" aria-hidden="true">↗</div>
            <div>
              <span>教练提示</span>
              <p>从篮球向<strong>左下方</strong>拉，瞄准线穿过篮筐中心时松手。</p>
            </div>
          </div>

          <div className="bonus-list">
            <p className="section-label">连击加成</p>
            <div className={hud.streak >= 3 ? "active" : ""}>
              <span className="bonus-number">03</span>
              <span><b>HEATING UP</b><small>连续命中 3 球</small></span>
              <strong>+1</strong>
            </div>
            <div className={hud.streak >= 6 ? "active" : ""}>
              <span className="bonus-number">06</span>
              <span><b>ON FIRE</b><small>连续命中 6 球</small></span>
              <strong>+2</strong>
            </div>
            <div className={hud.streak >= 9 ? "active" : ""}>
              <span className="bonus-number">09</span>
              <span><b>UNSTOPPABLE</b><small>连续命中 9 球</small></span>
              <strong>+3</strong>
            </div>
          </div>

          <div className="quote-card">
            <span>“</span>
            <p>伟大不会等待终场哨响。<br />它发生在你决定出手的那一秒。</p>
          </div>
        </aside>
      </div>

      <footer className="site-footer">
        <span>NEON HOOPS / SEASON 02</span>
        <p>拖动、瞄准、绝杀。为每一次漂亮弧线而生。</p>
        <span>BUILT FOR THE CLUTCH</span>
      </footer>
    </main>
  );
}
