(() => {
  "use strict";

  // =========================================================================
  // Constants & Configuration
  // =========================================================================
  const WIDTH = 960;
  const HEIGHT = 580;
  const GRAVITY = 980;
  const MAX_FALL_SPEED = 780;
  const FAST_DROP_ACCEL = 1950;
  const STEER_ACCEL = 1750;
  const MAX_HORIZ_SPEED = 420;
  const AIR_DRAG = 3.2;
  const PHYSICS_SUBSTEPS = 4;
  const WALL_MARGIN = 14;

  const STATES = {
    TITLE: "TITLE",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    LEVEL_CLEAR: "LEVEL_CLEAR",
    WIN: "WIN",
    LOSE: "LOSE",
  };

  // =========================================================================
  // DOM References
  // =========================================================================
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const hudLevel = document.getElementById("hud-level");
  const hudObjective = document.getElementById("hud-objective");
  const hudScore = document.getElementById("hud-score");
  const hudTime = document.getElementById("hud-time");
  const hudState = document.getElementById("hud-state");
  const footerHint = document.getElementById("footer-hint");

  const overlay = document.getElementById("overlay");
  const overlayKicker = document.getElementById("overlay-kicker");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const overlayMetrics = document.getElementById("overlay-metrics");
  const metricScore = document.getElementById("metric-score");
  const metricTime = document.getElementById("metric-time");
  const metricBounces = document.getElementById("metric-bounces");
  const levelPicker = document.getElementById("level-picker");
  const pickL1 = document.getElementById("pick-l1");
  const pickL2 = document.getElementById("pick-l2");

  const btnStart = document.getElementById("btn-start");
  const btnNext = document.getElementById("btn-next");
  const btnRestart = document.getElementById("btn-restart");
  const btnSound = document.getElementById("btn-sound");
  const soundIcon = document.getElementById("sound-icon");

  const touchLeft = document.getElementById("touch-left");
  const touchRight = document.getElementById("touch-right");
  const touchDrop = document.getElementById("touch-drop");

  // =========================================================================
  // Procedural Web Audio Synthesizer
  // =========================================================================
  class SoundFX {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }

    ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playTone(freq, duration, type = "sine", gainVal = 0.12, endFreq = null) {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    bounce(combo = 0) {
      const base = 220 + Math.min(combo, 12) * 18;
      this.playTone(base, 0.11, "triangle", 0.14, base * 1.45);
    }

    wallHit() {
      this.playTone(150, 0.06, "sine", 0.07, 110);
    }

    telegraph() {
      this.playTone(540, 0.05, "square", 0.04, 420);
    }

    targetHit(stepDone = false) {
      if (stepDone) {
        this.playTone(523.25, 0.12, "triangle", 0.15, 659.25);
        setTimeout(() => this.playTone(783.99, 0.22, "triangle", 0.16, 1046.5), 90);
      } else {
        this.playTone(620, 0.14, "triangle", 0.14, 880);
      }
    }

    lose() {
      this.playTone(260, 0.22, "sawtooth", 0.14, 70);
      setTimeout(() => this.playTone(140, 0.3, "sawtooth", 0.12, 48), 100);
    }

    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        setTimeout(() => this.playTone(n, 0.22, "triangle", 0.15), idx * 95);
      });
    }
  }

  const sfx = new SoundFX();

  // =========================================================================
  // Offscreen Procedural Sprite Cache
  // =========================================================================
  function makeOffscreen(w, h, drawFn) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    drawFn(g, w, h);
    return c;
  }

  const Sprites = {
    ball: makeOffscreen(48, 48, (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const r = 17;

      // Outer energy aura
      const aura = g.createRadialGradient(cx, cy, r * 0.4, cx, cy, r + 6);
      aura.addColorStop(0, "rgba(56, 232, 255, 0.55)");
      aura.addColorStop(1, "rgba(56, 232, 255, 0)");
      g.fillStyle = aura;
      g.beginPath();
      g.arc(cx, cy, r + 6, 0, Math.PI * 2);
      g.fill();

      // Core sphere body
      const grad = g.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.35, "#74f3ff");
      grad.addColorStop(0.8, "#0284c7");
      grad.addColorStop(1, "#0f172a");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();

      // Specular highlight + rim
      g.strokeStyle = "rgba(186, 243, 255, 0.9)";
      g.lineWidth = 1.6;
      g.stroke();

      g.fillStyle = "rgba(255,255,255,0.85)";
      g.beginPath();
      g.ellipse(cx - 5, cy - 6, 4.5, 2.8, -0.5, 0, Math.PI * 2);
      g.fill();
    }),

    drone: makeOffscreen(56, 56, (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      // Danger halo
      const halo = g.createRadialGradient(cx, cy, 4, cx, cy, 26);
      halo.addColorStop(0, "rgba(255, 77, 109, 0.5)");
      halo.addColorStop(1, "rgba(255, 77, 109, 0)");
      g.fillStyle = halo;
      g.beginPath();
      g.arc(cx, cy, 26, 0, Math.PI * 2);
      g.fill();

      // Saw blades
      g.fillStyle = "#ff4d6d";
      for (let i = 0; i < 8; i++) {
        g.save();
        g.translate(cx, cy);
        g.rotate((i * Math.PI) / 4);
        g.beginPath();
        g.moveTo(10, -4);
        g.lineTo(23, 0);
        g.lineTo(10, 4);
        g.closePath();
        g.fill();
        g.restore();
      }

      // Armored hub
      g.fillStyle = "#1e293b";
      g.strokeStyle = "#fda4af";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, 12, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      g.fillStyle = "#ff2e54";
      g.beginPath();
      g.arc(cx, cy, 5, 0, Math.PI * 2);
      g.fill();
    }),
  };

  // =========================================================================
  // Geometry & Sprite Collision Helpers
  // =========================================================================
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  /**
   * Resolves circle-vs-AABB collision. Returns collision normal & depth if overlapping.
   */
  function circleVsRect(cx, cy, r, rx, ry, rw, rh) {
    const closestX = clamp(cx, rx, rx + rw);
    const closestY = clamp(cy, ry, ry + rh);
    const dx = cx - closestX;
    const dy = cy - closestY;
    const distSq = dx * dx + dy * dy;

    if (distSq >= r * r) return null;

    const dist = Math.sqrt(distSq);
    if (dist > 0.0001) {
      return {
        nx: dx / dist,
        ny: dy / dist,
        depth: r - dist,
        contactX: closestX,
        contactY: closestY,
      };
    }

    // Circle center is inside the rectangle: push out via nearest edge
    const leftPen = cx - rx;
    const rightPen = rx + rw - cx;
    const topPen = cy - ry;
    const bottomPen = ry + rh - cy;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

    if (minPen === topPen) return { nx: 0, ny: -1, depth: r + topPen, contactX: cx, contactY: ry };
    if (minPen === bottomPen) return { nx: 0, ny: 1, depth: r + bottomPen, contactX: cx, contactY: ry + rh };
    if (minPen === leftPen) return { nx: -1, ny: 0, depth: r + leftPen, contactX: rx, contactY: cy };
    return { nx: 1, ny: 0, depth: r + rightPen, contactX: rx + rw, contactY: cy };
  }

  function circleVsCircle(x1, y1, r1, x2, y2, r2) {
    const dx = x1 - x2;
    const dy = y1 - y2;
    const minDist = r1 + r2;
    return dx * dx + dy * dy <= minDist * minDist;
  }

  // =========================================================================
  // Game Entities
  // =========================================================================
  class MovingPlatform {
    constructor(cfg) {
      this.x = cfg.x;
      this.y = cfg.y;
      this.baseY = cfg.y;
      this.w = cfg.w;
      this.h = cfg.h || 16;
      this.minX = cfg.minX;
      this.maxX = cfg.maxX;
      this.vx = cfg.vx || 140;
      this.minSpeed = cfg.minSpeed || 95;
      this.maxSpeed = cfg.maxSpeed || 240;
      this.bounceSpeed = cfg.bounceSpeed || 620;
      this.bobAmp = cfg.bobAmp || 0;
      this.bobFreq = cfg.bobFreq || 1.8;
      this.bobPhase = cfg.bobPhase || 0;

      // Unpredictable shift scheduler
      this.shiftMin = cfg.shiftMin || 1.15;
      this.shiftMax = cfg.shiftMax || 2.35;
      this.telegraphDur = cfg.telegraphDur || 0.34;
      this.shiftTimer = cfg.initialGrace || randRange(this.shiftMin, this.shiftMax);
      this.telegraphTimer = 0;
      this.pendingVx = 0;
      this.jitterSeed = Math.random() * 100;
      this.hitFlash = 0;
      this.prevX = this.x;
      this.prevY = this.y;
    }

    update(dt, elapsed) {
      this.prevX = this.x;
      this.prevY = this.y;
      this.hitFlash = Math.max(0, this.hitFlash - dt * 4);

      // Telegraphing an unpredictable shift/reversal
      if (this.telegraphTimer > 0) {
        this.telegraphTimer -= dt;
        if (this.telegraphTimer <= 0) {
          this.vx = this.pendingVx;
          this.shiftTimer = randRange(this.shiftMin, this.shiftMax);
        }
      } else {
        this.shiftTimer -= dt;
        if (this.shiftTimer <= 0) {
          // Pick a fresh unpredictable speed & direction (often reversing or surging)
          const reverseChance = Math.random() < 0.65 ? -1 : 1;
          const dir = Math.sign(this.vx || 1) * reverseChance;
          const nextSpeed = randRange(this.minSpeed, this.maxSpeed);
          this.pendingVx = dir * nextSpeed;
          this.telegraphTimer = this.telegraphDur;
          sfx.telegraph();
        }
      }

      // Subtle continuous unpredictable speed wobble
      const wobble = 1 + 0.18 * Math.sin(elapsed * 3.7 + this.jitterSeed);
      this.x += this.vx * wobble * dt;

      if (this.x <= this.minX) {
        this.x = this.minX;
        this.vx = Math.abs(this.vx);
        if (this.telegraphTimer > 0) this.pendingVx = Math.abs(this.pendingVx);
      } else if (this.x + this.w >= this.maxX) {
        this.x = this.maxX - this.w;
        this.vx = -Math.abs(this.vx);
        if (this.telegraphTimer > 0) this.pendingVx = -Math.abs(this.pendingVx);
      }

      if (this.bobAmp > 0) {
        this.y =
          this.baseY +
          Math.sin(elapsed * this.bobFreq + this.bobPhase) * this.bobAmp +
          Math.cos(elapsed * (this.bobFreq * 1.7) + this.jitterSeed) * (this.bobAmp * 0.35);
      }
    }

    draw(g) {
      const isWarning = this.telegraphTimer > 0;
      const bodyColor = isWarning ? "#f59e0b" : "#0ea5e9";
      const glowColor = isWarning ? "rgba(245, 158, 11, 0.55)" : "rgba(56, 232, 255, 0.4)";

      g.save();
      // Track rail line behind platform
      g.strokeStyle = "rgba(148, 163, 184, 0.14)";
      g.lineWidth = 2;
      g.setLineDash([5, 6]);
      g.beginPath();
      g.moveTo(this.minX + 6, this.baseY + this.h / 2);
      g.lineTo(this.maxX - 6, this.baseY + this.h / 2);
      g.stroke();
      g.setLineDash([]);

      // Platform glow
      g.shadowColor = glowColor;
      g.shadowBlur = this.hitFlash > 0 ? 22 : 12;

      // Main chassis
      const grad = g.createLinearGradient(this.x, this.y, this.x, this.y + this.h);
      grad.addColorStop(0, this.hitFlash > 0 ? "#ffffff" : isWarning ? "#fde68a" : "#7dd3fc");
      grad.addColorStop(0.4, bodyColor);
      grad.addColorStop(1, "#0f172a");
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(this.x, this.y, this.w, this.h, 6);
      g.fill();

      // Top bounce strip
      g.fillStyle = isWarning ? "#fef3c7" : "#e0f2fe";
      g.fillRect(this.x + 8, this.y + 1.5, this.w - 16, 3);

      // End bumpers
      g.fillStyle = "#0b1220";
      g.fillRect(this.x + 3, this.y + 4, 6, this.h - 8);
      g.fillRect(this.x + this.w - 9, this.y + 4, 6, this.h - 8);

      // Telegraph direction chevron when about to shift unpredictably
      if (isWarning) {
        const dir = Math.sign(this.pendingVx || 1);
        const cx = this.x + this.w / 2;
        const cy = this.y - 11;
        g.fillStyle = "#fbbf24";
        g.font = "bold 12px Inter, sans-serif";
        g.textAlign = "center";
        g.fillText(dir > 0 ? "SHIFT >>" : "<< SHIFT", cx, cy);
      }

      g.restore();
    }
  }

  class StaticObstacle {
    /**
     * Solid static barrier block. Optional `spikeSide`: "top" | "bottom" | "all" | null.
     */
    constructor(cfg) {
      this.x = cfg.x;
      this.y = cfg.y;
      this.w = cfg.w;
      this.h = cfg.h;
      this.spikeSide = cfg.spikeSide || null;
      this.label = cfg.label || "";
    }

    getSpikeRect() {
      if (!this.spikeSide) return null;
      if (this.spikeSide === "top") {
        return { x: this.x + 3, y: this.y - 10, w: this.w - 6, h: 11 };
      }
      if (this.spikeSide === "bottom") {
        return { x: this.x + 3, y: this.y + this.h - 1, w: this.w - 6, h: 11 };
      }
      return { x: this.x - 4, y: this.y - 4, w: this.w + 8, h: this.h + 8 };
    }

    draw(g) {
      g.save();
      // Steel block body
      const grad = g.createLinearGradient(this.x, this.y, this.x + this.w, this.y + this.h);
      grad.addColorStop(0, "#334155");
      grad.addColorStop(1, "#1e293b");
      g.fillStyle = grad;
      g.strokeStyle = "#64748b";
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(this.x, this.y, this.w, this.h, 4);
      g.fill();
      g.stroke();

      // Hazard diagonal stripe accent
      g.fillStyle = "rgba(148, 163, 184, 0.16)";
      g.fillRect(this.x + 4, this.y + 4, this.w - 8, Math.max(4, this.h - 8));

      if (this.label) {
        g.fillStyle = "rgba(226, 232, 240, 0.55)";
        g.font = "bold 9px Inter, sans-serif";
        g.textAlign = "center";
        g.fillText(this.label, this.x + this.w / 2, this.y + this.h / 2 + 3);
      }

      // Draw crimson spikes if present
      if (this.spikeSide === "top" || this.spikeSide === "bottom") {
        const count = Math.max(2, Math.floor((this.w - 8) / 14));
        const step = (this.w - 8) / count;
        g.fillStyle = "#ff4d6d";
        g.shadowColor = "rgba(255, 77, 109, 0.6)";
        g.shadowBlur = 8;

        for (let i = 0; i < count; i++) {
          const sx = this.x + 4 + i * step;
          g.beginPath();
          if (this.spikeSide === "top") {
            g.moveTo(sx + 1, this.y);
            g.lineTo(sx + step / 2, this.y - 11);
            g.lineTo(sx + step - 1, this.y);
          } else {
            g.moveTo(sx + 1, this.y + this.h);
            g.lineTo(sx + step / 2, this.y + this.h + 11);
            g.lineTo(sx + step - 1, this.y + this.h);
          }
          g.closePath();
          g.fill();
        }
      }
      g.restore();
    }
  }

  class TargetNode {
    constructor(cfg) {
      this.id = cfg.id;
      this.label = cfg.label;
      this.baseX = cfg.x;
      this.baseY = cfg.y;
      this.x = cfg.x;
      this.y = cfg.y;
      this.r = cfg.r || 22;
      this.requiredHits = cfg.requiredHits || 3;
      this.hits = 0;
      this.active = cfg.active !== undefined ? cfg.active : true;
      this.color = cfg.color || "#38e8ff";
      this.swayX = cfg.swayX || 0;
      this.swayY = cfg.swayY || 0;
      this.swaySpeed = cfg.swaySpeed || 1.6;
      this.cooldown = 0;
      this.pulse = 0;
    }

    isComplete() {
      return this.hits >= this.requiredHits;
    }

    update(dt, elapsed) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      this.pulse = Math.max(0, this.pulse - dt * 3);
      if (this.swayX || this.swayY) {
        this.x = this.baseX + Math.sin(elapsed * this.swaySpeed) * this.swayX;
        this.y = this.baseY + Math.cos(elapsed * this.swaySpeed * 1.3) * this.swayY;
      }
    }

    draw(g, elapsed) {
      const done = this.isComplete();
      const ringColor = done ? "#39e58c" : this.active ? this.color : "#475569";

      g.save();
      // Ambient aura
      if (this.active || done) {
        const aura = g.createRadialGradient(this.x, this.y, 4, this.x, this.y, this.r + 16);
        aura.addColorStop(0, done ? "rgba(57, 229, 140, 0.35)" : "rgba(56, 232, 255, 0.25)");
        aura.addColorStop(1, "rgba(0, 0, 0, 0)");
        g.fillStyle = aura;
        g.beginPath();
        g.arc(this.x, this.y, this.r + 16, 0, Math.PI * 2);
        g.fill();
      }

      // Rotating outer dashed ring
      g.save();
      g.translate(this.x, this.y);
      g.rotate(elapsed * (this.active ? 1.8 : 0.4));
      g.strokeStyle = ringColor;
      g.lineWidth = 2.5;
      g.setLineDash([7, 5]);
      g.beginPath();
      g.arc(0, 0, this.r + 4 + this.pulse * 5, 0, Math.PI * 2);
      g.stroke();
      g.restore();

      // Core disc
      g.fillStyle = done ? "rgba(57, 229, 140, 0.2)" : this.active ? "rgba(15, 23, 42, 0.9)" : "rgba(15, 23, 42, 0.65)";
      g.strokeStyle = ringColor;
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(this.x, this.y, this.r, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      // Charge progress arc
      if (this.hits > 0 && !done) {
        const frac = this.hits / this.requiredHits;
        g.strokeStyle = "#ffcf56";
        g.lineWidth = 4;
        g.beginPath();
        g.arc(this.x, this.y, this.r - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        g.stroke();
      }

      // Label & hit count
      g.fillStyle = done ? "#39e58c" : this.active ? "#f8fafc" : "#64748b";
      g.font = "800 11px Inter, sans-serif";
      g.textAlign = "center";
      g.fillText(this.label, this.x, this.y - 2);
      g.font = "700 10px Inter, sans-serif";
      g.fillText(done ? "LOCKED" : this.active ? `${this.hits}/${this.requiredHits}` : "LOCKED", this.x, this.y + 11);

      g.restore();
    }
  }

  class DynamicDroneHazard {
    constructor(cfg) {
      this.x1 = cfg.x1;
      this.y1 = cfg.y1;
      this.x2 = cfg.x2;
      this.y2 = cfg.y2;
      this.speed = cfg.speed || 1.4;
      this.phase = cfg.phase || 0;
      this.r = cfg.r || 17;
      this.x = this.x1;
      this.y = this.y1;
      this.spin = 0;
    }

    update(dt, elapsed) {
      const t = (Math.sin(elapsed * this.speed + this.phase) + 1) * 0.5;
      this.x = this.x1 + (this.x2 - this.x1) * t;
      this.y = this.y1 + (this.y2 - this.y1) * t;
      this.spin += dt * 7.5;
    }

    draw(g) {
      g.save();
      // Patrol track
      g.strokeStyle = "rgba(255, 77, 109, 0.22)";
      g.lineWidth = 2;
      g.setLineDash([4, 6]);
      g.beginPath();
      g.moveTo(this.x1, this.y1);
      g.lineTo(this.x2, this.y2);
      g.stroke();
      g.setLineDash([]);

      // Draw spinning sprite
      g.translate(this.x, this.y);
      g.rotate(this.spin);
      g.drawImage(Sprites.drone, -28, -28, 56, 56);
      g.restore();
    }
  }

  class PeriodicLaserGate {
    constructor(cfg) {
      this.x = cfg.x;
      this.y1 = cfg.y1;
      this.y2 = cfg.y2;
      this.offDur = cfg.offDur || 2.3;
      this.warnDur = cfg.warnDur || 0.9;
      this.onDur = cfg.onDur || 1.15;
      this.cycleLen = this.offDur + this.warnDur + this.onDur;
      this.timer = cfg.initialOffset || 0;
      this.phase = "OFF"; // OFF | WARN | ON
    }

    update(dt) {
      this.timer = (this.timer + dt) % this.cycleLen;
      if (this.timer < this.offDur) {
        this.phase = "OFF";
      } else if (this.timer < this.offDur + this.warnDur) {
        this.phase = "WARN";
      } else {
        this.phase = "ON";
      }
    }

    getHazardRect() {
      if (this.phase !== "ON") return null;
      return { x: this.x - 5, y: this.y1, w: 10, h: this.y2 - this.y1 };
    }

    draw(g, elapsed) {
      g.save();
      // Emitter caps
      g.fillStyle = "#1e293b";
      g.strokeStyle = "#64748b";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(this.x, this.y1, 8, 0, Math.PI * 2);
      g.arc(this.x, this.y2, 8, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      if (this.phase === "WARN") {
        const blink = Math.sin(elapsed * 26) > 0;
        g.strokeStyle = blink ? "rgba(251, 191, 36, 0.85)" : "rgba(255, 77, 109, 0.45)";
        g.lineWidth = 2;
        g.setLineDash([6, 6]);
        g.beginPath();
        g.moveTo(this.x, this.y1 + 8);
        g.lineTo(this.x, this.y2 - 8);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = "#fbbf24";
        g.font = "800 10px Inter, sans-serif";
        g.textAlign = "center";
        g.fillText("LASER ARMED", this.x, this.y1 - 12);
      } else if (this.phase === "ON") {
        g.shadowColor = "rgba(255, 77, 109, 0.9)";
        g.shadowBlur = 16;
        g.strokeStyle = "#ff2e54";
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(this.x, this.y1 + 6);
        g.lineTo(this.x, this.y2 - 6);
        g.stroke();

        g.strokeStyle = "#ffe4e6";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(this.x, this.y1 + 6);
        g.lineTo(this.x, this.y2 - 6);
        g.stroke();
      } else {
        g.strokeStyle = "rgba(100, 116, 139, 0.22)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(this.x, this.y1 + 8);
        g.lineTo(this.x, this.y2 - 8);
        g.stroke();
      }
      g.restore();
    }
  }

  // =========================================================================
  // Level Definitions
  // =========================================================================
  function buildLevel(levelNum) {
    if (levelNum === 1) {
      // LEVEL 1: Clear two-step layout teaching unpredictable platform survival against static obstacles
      return {
        num: 1,
        name: "Two-Step Shift",
        hint: "Level 1: Charge STEP 1 (0/3), cross the divider, and charge STEP 2 (0/3) while dodging static obstacles.",
        spawn: { x: 165, y: 170, vx: 0, vy: 40 },
        stepPhase: 1,
        zones: [
          { x: 24, y: 36, w: 430, h: 500, title: "STEP 1 // LEARN PLATFORM SHIFTS", color: "rgba(56, 232, 255, 0.08)" },
          { x: 506, y: 36, w: 430, h: 500, title: "STEP 2 // STATIC OBSTACLE ZONE", color: "rgba(168, 85, 247, 0.08)" },
        ],
        platforms: [
          new MovingPlatform({
            x: 36,
            y: 435,
            w: 140,
            minX: 34,
            maxX: 435,
            vx: 115,
            minSpeed: 85,
            maxSpeed: 195,
            bounceSpeed: 625,
            shiftMin: 1.4,
            shiftMax: 2.5,
            telegraphDur: 0.38,
            initialGrace: 1.6,
          }),
          new MovingPlatform({
            x: 215,
            y: 308,
            w: 126,
            minX: 120,
            maxX: 445,
            vx: -130,
            minSpeed: 95,
            maxSpeed: 215,
            bounceSpeed: 625,
            bobAmp: 8,
            bobFreq: 1.5,
            shiftMin: 1.3,
            shiftMax: 2.4,
            telegraphDur: 0.38,
            initialGrace: 1.9,
          }),
          new MovingPlatform({
            x: 560,
            y: 460,
            w: 130,
            minX: 515,
            maxX: 890,
            vx: 135,
            minSpeed: 105,
            maxSpeed: 230,
            bounceSpeed: 625,
            shiftMin: 1.2,
            shiftMax: 2.2,
            telegraphDur: 0.36,
          }),
          new MovingPlatform({
            x: 640,
            y: 332,
            w: 118,
            minX: 520,
            maxX: 830,
            vx: -145,
            minSpeed: 110,
            maxSpeed: 245,
            bounceSpeed: 650,
            bobAmp: 12,
            bobFreq: 1.9,
            shiftMin: 1.15,
            shiftMax: 2.15,
            telegraphDur: 0.36,
          }),
        ],
        obstacles: [
          // Step 1 deflector block
          new StaticObstacle({ x: 330, y: 150, w: 28, h: 92, label: "WALL" }),
          // Central divider pillar with spiked top
          new StaticObstacle({ x: 462, y: 265, w: 36, h: 255, spikeSide: "top", label: "DIVIDER" }),
          // Step 2 overhead spiked-underside gate block
          new StaticObstacle({ x: 660, y: 212, w: 96, h: 24, spikeSide: "bottom", label: "HAZARD" }),
          // Step 2 right bumper wall
          new StaticObstacle({ x: 860, y: 230, w: 28, h: 120, label: "BUMP" }),
          // Step 2 lower hazard island
          new StaticObstacle({ x: 676, y: 520, w: 68, h: 20, spikeSide: "top" }),
        ],
        targets: [
          new TargetNode({
            id: "step1",
            label: "STEP 1",
            x: 225,
            y: 128,
            r: 24,
            requiredHits: 3,
            active: true,
            color: "#38e8ff",
          }),
          new TargetNode({
            id: "step2",
            label: "STEP 2",
            x: 708,
            y: 122,
            r: 24,
            requiredHits: 3,
            active: false,
            color: "#a855f7",
          }),
        ],
        drones: [],
        lasers: [],
      };
    }

    // LEVEL 2: Dual simultaneous targets + dynamic hazards + tighter unpredictable platforms
    return {
      num: 2,
      name: "Dual Targets & Hazards",
      hint: "Level 2: Hit BOTH simultaneous targets (A & B) 3 times while dodging drones, lasers, and erratic platforms.",
      spawn: { x: 480, y: 272, vx: 0, vy: 40 },
      stepPhase: 1,
      zones: [
        { x: 24, y: 36, w: 912, h: 500, title: "LEVEL 2 // DUAL SIMULTANEOUS TARGETS & DYNAMIC HAZARDS", color: "rgba(255, 77, 109, 0.05)" },
      ],
      platforms: [
        new MovingPlatform({
          x: 80,
          y: 292,
          w: 98,
          minX: 40,
          maxX: 335,
          vx: 145,
          minSpeed: 120,
          maxSpeed: 270,
          bounceSpeed: 640,
          bobAmp: 14,
          bobFreq: 2.1,
          shiftMin: 0.95,
          shiftMax: 1.9,
          telegraphDur: 0.28,
        }),
        new MovingPlatform({
          x: 725,
          y: 292,
          w: 98,
          minX: 625,
          maxX: 920,
          vx: -145,
          minSpeed: 120,
          maxSpeed: 270,
          bounceSpeed: 640,
          bobAmp: 14,
          bobFreq: 2.1,
          bobPhase: 1.5,
          shiftMin: 0.95,
          shiftMax: 1.9,
          telegraphDur: 0.28,
        }),
        new MovingPlatform({
          x: 375,
          y: 356,
          w: 102,
          minX: 280,
          maxX: 680,
          vx: 170,
          minSpeed: 135,
          maxSpeed: 290,
          bounceSpeed: 645,
          bobAmp: 20,
          bobFreq: 2.4,
          shiftMin: 0.9,
          shiftMax: 1.85,
          telegraphDur: 0.27,
          initialGrace: 1.5,
        }),
        new MovingPlatform({
          x: 95,
          y: 472,
          w: 114,
          minX: 34,
          maxX: 410,
          vx: -155,
          minSpeed: 125,
          maxSpeed: 275,
          bounceSpeed: 645,
          shiftMin: 1.0,
          shiftMax: 2.0,
          telegraphDur: 0.28,
        }),
        new MovingPlatform({
          x: 745,
          y: 472,
          w: 114,
          minX: 550,
          maxX: 926,
          vx: 155,
          minSpeed: 125,
          maxSpeed: 275,
          bounceSpeed: 645,
          shiftMin: 1.0,
          shiftMax: 2.0,
          telegraphDur: 0.28,
        }),
      ],
      obstacles: [
        new StaticObstacle({ x: 462, y: 475, w: 36, h: 65, spikeSide: "top", label: "CORE" }),
      ],
      targets: [
        new TargetNode({
          id: "targetA",
          label: "TARGET A",
          x: 180,
          y: 128,
          r: 24,
          requiredHits: 3,
          active: true,
          color: "#38e8ff",
          swayX: 26,
          swayY: 12,
          swaySpeed: 1.5,
        }),
        new TargetNode({
          id: "targetB",
          label: "TARGET B",
          x: 780,
          y: 128,
          r: 24,
          requiredHits: 3,
          active: true,
          color: "#ffcf56",
          swayX: -26,
          swayY: 12,
          swaySpeed: 1.5,
        }),
      ],
      drones: [
        new DynamicDroneHazard({ x1: 255, y1: 212, x2: 705, y2: 212, speed: 1.45, phase: 0 }),
        new DynamicDroneHazard({ x1: 315, y1: 415, x2: 645, y2: 415, speed: 1.75, phase: 2.2 }),
      ],
      lasers: [
        new PeriodicLaserGate({ x: 480, y1: 58, y2: 265, offDur: 2.2, warnDur: 0.9, onDur: 1.15, initialOffset: 0.4 }),
      ],
    };
  }

  // =========================================================================
  // Core Game State & Loop
  // =========================================================================
  const input = {
    left: false,
    right: false,
    down: false,
  };

  const game = {
    state: STATES.TITLE,
    selectedStartLevel: 1,
    levelNum: 1,
    level: null,
    score: 0,
    totalScore: 0,
    elapsed: 0,
    bounces: 0,
    combo: 0,
    loseReason: "",
    shakeTimer: 0,
    particles: [],
    floatingTexts: [],
    ball: {
      x: 165,
      y: 170,
      vx: 0,
      vy: 0,
      r: 14,
      scaleX: 1,
      scaleY: 1,
      trail: [],
    },
  };

  function spawnParticles(x, y, color, count = 14, speed = 220) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = randRange(speed * 0.35, speed);
      game.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: randRange(0.28, 0.62),
        maxLife: 0.62,
        r: randRange(2, 4.5),
        color,
      });
    }
  }

  function addFloatingText(x, y, text, color = "#ffcf56") {
    game.floatingTexts.push({ x, y, text, color, life: 0.9 });
  }

  function loadLevel(num, resetTotalScore = false) {
    game.levelNum = num;
    game.level = buildLevel(num);
    if (resetTotalScore) {
      game.totalScore = 0;
    }
    game.score = 0;
    game.elapsed = 0;
    game.bounces = 0;
    game.combo = 0;
    game.loseReason = "";
    game.shakeTimer = 0;
    game.particles = [];
    game.floatingTexts = [];

    const sp = game.level.spawn;
    game.ball.x = sp.x;
    game.ball.y = sp.y;
    game.ball.vx = sp.vx;
    game.ball.vy = sp.vy;
    game.ball.scaleX = 1;
    game.ball.scaleY = 1;
    game.ball.trail = [];

    footerHint.textContent = game.level.hint;
    updateHUD();
  }

  function startPlaying(levelNum, resetTotal = false) {
    loadLevel(levelNum, resetTotal);
    game.state = STATES.PLAYING;
    hideOverlay();
    updateHUD();
  }

  function setOverlay(mode) {
    overlay.classList.add("visible");
    btnNext.hidden = true;
    levelPicker.hidden = true;
    overlayMetrics.hidden = true;

    if (mode === STATES.TITLE) {
      overlayKicker.textContent = "G0108 • HARD ARCADE";
      overlayTitle.textContent = "BALL BOUNCE";
      overlayDesc.textContent =
        "Keep the bouncing ball alive while platforms move unpredictably. Clear Level 1's two-step course and Level 2's dual simultaneous targets.";
      levelPicker.hidden = false;
      btnStart.hidden = false;
      btnStart.textContent = `Start Level ${game.selectedStartLevel}`;
    } else if (mode === STATES.PAUSED) {
      overlayKicker.textContent = `LEVEL ${game.levelNum} • PAUSED`;
      overlayTitle.textContent = "GAME PAUSED";
      overlayDesc.textContent = "Take a breather. Press P or Resume to continue bouncing.";
      btnStart.hidden = false;
      btnStart.textContent = "Resume";
    } else if (mode === STATES.LEVEL_CLEAR) {
      overlayKicker.textContent = "LEVEL 1 COMPLETE";
      overlayTitle.textContent = "TWO-STEP CLEARED!";
      overlayDesc.textContent =
        "Nice control! Level 2 introduces dual simultaneous targets, sweeping plasma drones, and a periodic center laser gate.";
      overlayMetrics.hidden = false;
      metricScore.textContent = String(game.totalScore + game.score);
      metricTime.textContent = `${game.elapsed.toFixed(1)}s`;
      metricBounces.textContent = String(game.bounces);
      btnStart.hidden = false;
      btnStart.textContent = "Replay Level 1";
      btnNext.hidden = false;
      btnNext.textContent = "Start Level 2";
    } else if (mode === STATES.WIN) {
      game.selectedStartLevel = 1;
      pickL1.classList.add("active");
      pickL2.classList.remove("active");
      overlayKicker.textContent = "MISSION ACCOMPLISHED";
      overlayTitle.textContent = "ALL LEVELS CLEARED!";
      overlayDesc.textContent =
        "You mastered the unpredictable platforms, static obstacles, dual targets, and dynamic hazards of G0108: Ball Bounce.";
      overlayMetrics.hidden = false;
      metricScore.textContent = String(game.totalScore + game.score);
      metricTime.textContent = `${game.elapsed.toFixed(1)}s`;
      metricBounces.textContent = String(game.bounces);
      levelPicker.hidden = false;
      btnStart.hidden = false;
      btnStart.textContent = "Play Again";
    } else if (mode === STATES.LOSE) {
      game.selectedStartLevel = game.levelNum;
      pickL1.classList.toggle("active", game.levelNum === 1);
      pickL2.classList.toggle("active", game.levelNum === 2);
      overlayKicker.textContent = `LEVEL ${game.levelNum} • TERMINATED`;
      overlayTitle.textContent = "BALL LOST";
      overlayDesc.textContent = game.loseReason || "The bouncing ball was destroyed.";
      overlayMetrics.hidden = false;
      metricScore.textContent = String(game.totalScore + game.score);
      metricTime.textContent = `${game.elapsed.toFixed(1)}s`;
      metricBounces.textContent = String(game.bounces);
      levelPicker.hidden = false;
      btnStart.hidden = false;
      btnStart.textContent = `Retry Level ${game.levelNum}`;
    }
  }

  function hideOverlay() {
    overlay.classList.remove("visible");
  }

  function triggerLose(reason) {
    if (game.state !== STATES.PLAYING) return;
    game.state = STATES.LOSE;
    game.loseReason = reason;
    game.shakeTimer = 0.28;
    spawnParticles(game.ball.x, game.ball.y, "#ff4d6d", 28, 320);
    sfx.lose();
    updateHUD();
    setOverlay(STATES.LOSE);
  }

  function triggerWinLevel() {
    if (game.state !== STATES.PLAYING) return;
    const timeBonus = Math.max(0, Math.round(450 - game.elapsed * 8));
    game.score += timeBonus;
    game.totalScore += game.score;
    sfx.win();

    if (game.levelNum === 1) {
      game.state = STATES.LEVEL_CLEAR;
      updateHUD();
      setOverlay(STATES.LEVEL_CLEAR);
    } else {
      game.state = STATES.WIN;
      updateHUD();
      setOverlay(STATES.WIN);
    }
  }

  function updateHUD() {
    hudLevel.textContent = `${game.levelNum} / 2`;
    hudScore.textContent = String(game.totalScore + game.score).padStart(4, "0");
    hudTime.textContent = `${game.elapsed.toFixed(1)}s`;

    if (game.level) {
      if (game.levelNum === 1) {
        const t1 = game.level.targets[0];
        const t2 = game.level.targets[1];
        if (!t1.isComplete()) {
          hudObjective.textContent = `STEP 1: ${t1.hits}/${t1.requiredHits}`;
        } else {
          hudObjective.textContent = `STEP 2: ${t2.hits}/${t2.requiredHits}`;
        }
      } else {
        const tA = game.level.targets[0];
        const tB = game.level.targets[1];
        hudObjective.textContent = `A:${tA.hits}/${tA.requiredHits} • B:${tB.hits}/${tB.requiredHits}`;
      }
    }

    hudState.classList.remove("is-lose", "is-paused");
    if (game.state === STATES.PLAYING) {
      hudState.textContent = "LIVE";
    } else if (game.state === STATES.PAUSED) {
      hudState.textContent = "PAUSED";
      hudState.classList.add("is-paused");
    } else if (game.state === STATES.LOSE) {
      hudState.textContent = "LOST";
      hudState.classList.add("is-lose");
    } else if (game.state === STATES.WIN || game.state === STATES.LEVEL_CLEAR) {
      hudState.textContent = "CLEAR";
    } else {
      hudState.textContent = "READY";
    }
  }

  // =========================================================================
  // Physics & Sprite Collision Step
  // =========================================================================
  function updatePlaying(dt) {
    const lvl = game.level;
    const ball = game.ball;

    game.elapsed += dt;
    game.shakeTimer = Math.max(0, game.shakeTimer - dt);

    // Passive survival score ticking slowly while alive
    game.score += dt * 10;

    // Update entities
    for (const p of lvl.platforms) p.update(dt, game.elapsed);
    for (const t of lvl.targets) t.update(dt, game.elapsed);
    for (const d of lvl.drones) d.update(dt, game.elapsed);
    for (const l of lvl.lasers) l.update(dt);

    // Ball horizontal steering & air drag
    let steer = 0;
    if (input.left) steer -= 1;
    if (input.right) steer += 1;

    if (steer !== 0) {
      ball.vx += steer * STEER_ACCEL * dt;
    } else {
      ball.vx -= ball.vx * AIR_DRAG * dt;
    }
    ball.vx = clamp(ball.vx, -MAX_HORIZ_SPEED, MAX_HORIZ_SPEED);

    // Gravity + optional fast drop
    const grav = input.down ? GRAVITY + FAST_DROP_ACCEL : GRAVITY;
    ball.vy = Math.min(MAX_FALL_SPEED, ball.vy + grav * dt);

    // Squash & stretch recovery
    ball.scaleX += (1 - ball.scaleX) * Math.min(1, dt * 12);
    ball.scaleY += (1 - ball.scaleY) * Math.min(1, dt * 12);

    // Sub-stepped integration to prevent tunneling on fast drops
    const subDt = dt / PHYSICS_SUBSTEPS;
    for (let s = 0; s < PHYSICS_SUBSTEPS; s++) {
      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;

      // Arena side walls & ceiling bounce
      if (ball.x - ball.r < WALL_MARGIN) {
        ball.x = WALL_MARGIN + ball.r;
        ball.vx = Math.abs(ball.vx) * 0.85;
        sfx.wallHit();
      } else if (ball.x + ball.r > WIDTH - WALL_MARGIN) {
        ball.x = WIDTH - WALL_MARGIN - ball.r;
        ball.vx = -Math.abs(ball.vx) * 0.85;
        sfx.wallHit();
      }

      if (ball.y - ball.r < 34) {
        ball.y = 34 + ball.r;
        ball.vy = Math.abs(ball.vy) * 0.72;
        sfx.wallHit();
      }

      // Ball vs Moving Platforms
      for (const p of lvl.platforms) {
        const hit = circleVsRect(ball.x, ball.y, ball.r, p.x, p.y, p.w, p.h);
        if (hit) {
          ball.x += hit.nx * hit.depth;
          ball.y += hit.ny * hit.depth;

          if (hit.ny < -0.55 && ball.vy >= -40) {
            // Landed cleanly on top bounce pad
            ball.vy = -p.bounceSpeed;
            // Subtle horizontal transfer from platform drift
            ball.vx = clamp(ball.vx + (p.x - p.prevX) * 4.5, -MAX_HORIZ_SPEED, MAX_HORIZ_SPEED);
            ball.scaleX = 1.32;
            ball.scaleY = 0.72;
            p.hitFlash = 1;
            game.bounces += 1;
            game.combo += 1;
            game.score += 25 + Math.min(game.combo, 8) * 5;
            spawnParticles(hit.contactX, p.y, "#38e8ff", 10, 175);
            sfx.bounce(game.combo);
          } else {
            // Deflect off platform edge / underside
            const dot = ball.vx * hit.nx + ball.vy * hit.ny;
            if (dot < 0) {
              ball.vx -= 1.85 * dot * hit.nx;
              ball.vy -= 1.85 * dot * hit.ny;
              sfx.wallHit();
            }
          }
        }
      }

      // Ball vs Static Obstacles (solid body + spike strip checks)
      for (const obs of lvl.obstacles) {
        const spikeRect = obs.getSpikeRect();
        if (spikeRect && circleVsRect(ball.x, ball.y, ball.r - 2, spikeRect.x, spikeRect.y, spikeRect.w, spikeRect.h)) {
          triggerLose("Ball shattered on static spike hazard!");
          return;
        }

        const hit = circleVsRect(ball.x, ball.y, ball.r, obs.x, obs.y, obs.w, obs.h);
        if (hit) {
          ball.x += hit.nx * hit.depth;
          ball.y += hit.ny * hit.depth;
          const dot = ball.vx * hit.nx + ball.vy * hit.ny;
          if (dot < 0) {
            ball.vx -= 1.88 * dot * hit.nx;
            ball.vy -= 1.88 * dot * hit.ny;
            // Keep energetic bounce off static obstacles
            if (hit.ny < -0.6 && Math.abs(ball.vy) < 380) {
              ball.vy = -420;
            }
            ball.scaleX = 1.18;
            ball.scaleY = 0.84;
            spawnParticles(hit.contactX, hit.contactY, "#94a3b8", 6, 120);
            sfx.wallHit();
          }
        }
      }
    }

    // Ball vs Dynamic Drones
    for (const d of lvl.drones) {
      if (circleVsCircle(ball.x, ball.y, ball.r - 2, d.x, d.y, d.r - 2)) {
        triggerLose("Sliced by a sweeping plasma drone!");
        return;
      }
    }

    // Ball vs Periodic Laser Gates
    for (const l of lvl.lasers) {
      const hr = l.getHazardRect();
      if (hr && circleVsRect(ball.x, ball.y, ball.r - 2, hr.x, hr.y, hr.w, hr.h)) {
        triggerLose("Vaporized by the center laser gate!");
        return;
      }
    }

    // Ball vs Targets
    for (const t of lvl.targets) {
      if (!t.active || t.isComplete() || t.cooldown > 0) continue;
      if (circleVsCircle(ball.x, ball.y, ball.r, t.x, t.y, t.r)) {
        t.hits += 1;
        t.cooldown = 0.55;
        t.pulse = 1;
        game.score += 150;
        spawnParticles(t.x, t.y, t.color, 20, 240);
        addFloatingText(t.x, t.y - 26, `${t.label} +150`, t.color);

        // Bounce slightly downward/outward if rising fast so player stays engaged
        if (ball.vy < -180) {
          ball.vy *= 0.65;
        }

        const done = t.isComplete();
        sfx.targetHit(done);

        // Level 1 two-step progression: completing Step 1 activates Step 2
        if (lvl.num === 1 && t.id === "step1" && done) {
          const step2 = lvl.targets[1];
          step2.active = true;
          lvl.stepPhase = 2;
          addFloatingText(480, 95, "STEP 1 CLEAR! PROCEED TO STEP 2 ->", "#39e58c");
          footerHint.textContent = "Step 1 Cleared! Cross over the divider and hit STEP 2 core 3 times.";
        }

        // Check if all targets in the level are complete
        if (lvl.targets.every((node) => node.isComplete())) {
          triggerWinLevel();
          return;
        }
      }
    }

    // Bottom void check
    if (ball.y - ball.r > HEIGHT + 6) {
      triggerLose("Fell into the abyss!");
      return;
    }

    // Trail history
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 14) ball.trail.shift();

    // Particles & floating texts
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const pt = game.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 260 * dt;
      pt.life -= dt;
      if (pt.life <= 0) game.particles.splice(i, 1);
    }

    for (let i = game.floatingTexts.length - 1; i >= 0; i--) {
      const ft = game.floatingTexts[i];
      ft.y -= 36 * dt;
      ft.life -= dt;
      if (ft.life <= 0) game.floatingTexts.splice(i, 1);
    }

    // Keep integer score cleanly displayed
    game.score = Math.floor(game.score);
  }

  // =========================================================================
  // Rendering
  // =========================================================================
  function drawBackground(g) {
    g.fillStyle = "#080d18";
    g.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle tech grid
    g.strokeStyle = "rgba(56, 189, 248, 0.055)";
    g.lineWidth = 1;
    for (let x = 0; x <= WIDTH; x += 40) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, HEIGHT);
      g.stroke();
    }
    for (let y = 0; y <= HEIGHT; y += 40) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(WIDTH, y);
      g.stroke();
    }

    // Arena border walls & ceiling
    g.fillStyle = "#111b30";
    g.fillRect(0, 0, WALL_MARGIN, HEIGHT);
    g.fillRect(WIDTH - WALL_MARGIN, 0, WALL_MARGIN, HEIGHT);
    g.fillRect(0, 0, WIDTH, 34);

    g.strokeStyle = "rgba(56, 232, 255, 0.25)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(WALL_MARGIN, HEIGHT);
    g.lineTo(WALL_MARGIN, 34);
    g.lineTo(WIDTH - WALL_MARGIN, 34);
    g.lineTo(WIDTH - WALL_MARGIN, HEIGHT);
    g.stroke();

    // Bottom abyss danger glow
    const abyss = g.createLinearGradient(0, HEIGHT - 48, 0, HEIGHT);
    abyss.addColorStop(0, "rgba(255, 77, 109, 0)");
    abyss.addColorStop(1, "rgba(255, 77, 109, 0.38)");
    g.fillStyle = abyss;
    g.fillRect(WALL_MARGIN, HEIGHT - 48, WIDTH - WALL_MARGIN * 2, 48);

    // Abyss warning dashes
    g.fillStyle = "rgba(255, 77, 109, 0.7)";
    g.font = "700 10px Inter, sans-serif";
    g.textAlign = "center";
    g.fillText("ABYSS HAZARD — KEEP THE BALL ALIVE", WIDTH / 2, HEIGHT - 8);
  }

  function drawScene() {
    ctx.save();
    if (game.shakeTimer > 0) {
      const mag = game.shakeTimer * 24;
      ctx.translate(randRange(-mag, mag), randRange(-mag, mag));
    }

    drawBackground(ctx);

    const lvl = game.level;
    if (lvl) {
      // Zone backdrops & step labels
      for (const z of lvl.zones) {
        ctx.fillStyle = z.color;
        ctx.beginPath();
        ctx.roundRect(z.x, z.y + 8, z.w, z.h - 24, 10);
        ctx.fill();

        ctx.fillStyle = "rgba(203, 213, 225, 0.45)";
        ctx.font = "800 11px Inter, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(z.title, z.x + 12, z.y + 26);
      }

      // Level 1 directional arrow hint between Step 1 & Step 2
      if (lvl.num === 1 && lvl.targets[0].isComplete() && !lvl.targets[1].isComplete()) {
        ctx.fillStyle = "rgba(57, 229, 140, 0.75)";
        ctx.font = "800 12px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("CROSS OVER ->", 480, 200);
      }

      // Draw lasers, obstacles, platforms, targets, drones
      for (const l of lvl.lasers) l.draw(ctx, game.elapsed);
      for (const obs of lvl.obstacles) obs.draw(ctx);
      for (const p of lvl.platforms) p.draw(ctx);
      for (const t of lvl.targets) t.draw(ctx, game.elapsed);
      for (const d of lvl.drones) d.draw(ctx);
    }

    // Ball motion trail
    const ball = game.ball;
    for (let i = 0; i < ball.trail.length; i++) {
      const pt = ball.trail[i];
      const alpha = ((i + 1) / ball.trail.length) * 0.28;
      const rad = ball.r * ((i + 1) / ball.trail.length) * 0.85;
      ctx.fillStyle = `rgba(56, 232, 255, ${alpha})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ball sprite (unless lost)
    if (game.state !== STATES.LOSE) {
      ctx.save();
      ctx.translate(ball.x, ball.y);
      ctx.scale(ball.scaleX, ball.scaleY);
      ctx.drawImage(Sprites.ball, -24, -24, 48, 48);
      ctx.restore();
    }

    // Particles
    for (const pt of game.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating score / status popups
    for (const ft of game.floatingTexts) {
      ctx.globalAlpha = Math.min(1, ft.life * 1.4);
      ctx.fillStyle = ft.color;
      ctx.font = "800 13px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // =========================================================================
  // Main Animation Loop
  // =========================================================================
  let lastTime = performance.now();

  function loop(now) {
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(rawDt, 0.033); // Cap delta for tab-switch safety

    if (game.state === STATES.PLAYING) {
      updatePlaying(dt);
      updateHUD();
    } else if (game.state === STATES.LOSE) {
      // Let shatter particles settle smoothly
      game.shakeTimer = Math.max(0, game.shakeTimer - dt);
      for (let i = game.particles.length - 1; i >= 0; i--) {
        const pt = game.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 260 * dt;
        pt.life -= dt;
        if (pt.life <= 0) game.particles.splice(i, 1);
      }
    }

    drawScene();
    requestAnimationFrame(loop);
  }

  // =========================================================================
  // Input & UI Event Handlers
  // =========================================================================
  function setLevelSelection(num) {
    game.selectedStartLevel = num;
    pickL1.classList.toggle("active", num === 1);
    pickL2.classList.toggle("active", num === 2);
    if (game.state === STATES.TITLE) {
      btnStart.textContent = `Start Level ${num}`;
      loadLevel(num, true);
    } else if (game.state === STATES.LOSE || game.state === STATES.WIN) {
      btnStart.textContent = num === game.levelNum ? `Retry Level ${num}` : `Start Level ${num}`;
    }
  }

  pickL1.addEventListener("click", () => setLevelSelection(1));
  pickL2.addEventListener("click", () => setLevelSelection(2));

  btnStart.addEventListener("click", () => {
    if (game.state === STATES.PAUSED) {
      game.state = STATES.PLAYING;
      hideOverlay();
      updateHUD();
    } else if (game.state === STATES.LEVEL_CLEAR) {
      startPlaying(1, true);
    } else {
      startPlaying(game.selectedStartLevel, true);
    }
  });

  btnNext.addEventListener("click", () => {
    startPlaying(2, false);
  });

  btnRestart.addEventListener("click", () => {
    const targetLvl = game.levelNum || game.selectedStartLevel;
    startPlaying(targetLvl, targetLvl === 1);
  });

  btnSound.addEventListener("click", () => {
    sfx.enabled = !sfx.enabled;
    soundIcon.textContent = sfx.enabled ? "SFX: ON" : "SFX: OFF";
  });

  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") {
      input.left = true;
      e.preventDefault();
    } else if (code === "ArrowRight" || code === "KeyD") {
      input.right = true;
      e.preventDefault();
    } else if (code === "ArrowDown" || code === "KeyS") {
      input.down = true;
      e.preventDefault();
    } else if (code === "KeyR") {
      const targetLvl = game.levelNum || 1;
      startPlaying(targetLvl, targetLvl === 1);
    } else if (code === "KeyP" || code === "Escape") {
      if (game.state === STATES.PLAYING) {
        game.state = STATES.PAUSED;
        updateHUD();
        setOverlay(STATES.PAUSED);
      } else if (game.state === STATES.PAUSED) {
        game.state = STATES.PLAYING;
        hideOverlay();
        updateHUD();
      }
    } else if (code === "KeyM") {
      sfx.enabled = !sfx.enabled;
      soundIcon.textContent = sfx.enabled ? "SFX: ON" : "SFX: OFF";
    } else if (code === "Space" || code === "Enter") {
      if (game.state === STATES.TITLE || game.state === STATES.LOSE || game.state === STATES.WIN) {
        e.preventDefault();
        btnStart.click();
      } else if (game.state === STATES.LEVEL_CLEAR) {
        e.preventDefault();
        btnNext.click();
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") input.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") input.right = false;
    if (e.code === "ArrowDown" || e.code === "KeyS") input.down = false;
  });

  window.addEventListener("blur", () => {
    input.left = false;
    input.right = false;
    input.down = false;
  });

  function bindTouch(el, key) {
    const on = (ev) => {
      ev.preventDefault();
      input[key] = true;
    };
    const off = (ev) => {
      ev.preventDefault();
      input[key] = false;
    };
    el.addEventListener("pointerdown", on);
    el.addEventListener("pointerup", off);
    el.addEventListener("pointerleave", off);
    el.addEventListener("pointercancel", off);
  }

  bindTouch(touchLeft, "left");
  bindTouch(touchRight, "right");
  bindTouch(touchDrop, "down");

  // Expose minimal read-only inspection hook for automated verification
  window.__BALL_BOUNCE__ = {
    getState: () => ({
      state: game.state,
      levelNum: game.levelNum,
      score: game.totalScore + game.score,
      elapsed: game.elapsed,
      bounces: game.bounces,
      ball: { x: game.ball.x, y: game.ball.y, vx: game.ball.vx, vy: game.ball.vy },
      targets: game.level ? game.level.targets.map((t) => ({ id: t.id, hits: t.hits, active: t.active })) : [],
    }),
  };

  // Boot
  loadLevel(1, true);
  setOverlay(STATES.TITLE);
  requestAnimationFrame(loop);
})();
