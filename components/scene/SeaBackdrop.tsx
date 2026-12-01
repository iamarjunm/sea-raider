'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import '../../app/styles/ambient.css';

const BACKGROUND_SRC = '/assets/sea-raider/night-watch-background.jpg';
const SEA_MASK_SRC = '/assets/sea-raider/scene/sea-mask.png';
const IMAGE_ASPECT = 1920 / 1080;

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// One pass: cover-fit the painting, roll the open water strictly inside the feathered
// uMask with multi-octave perspective swells, crisp moonlight ripples & warm dancing
// lighthouse/lantern reflections, energize crests + distant storm clouds during bonus
// mode (uBonus 0..1), and breathe warm volumetric light from the two hanging deck lanterns.
const FRAGMENT = `
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uMask;
uniform vec2 uRes;
uniform float uTime;
uniform float uWaveTime;
uniform float uImgAspect;
uniform float uWin;
uniform float uBonus;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.56;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 2; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.44;
  }
  return v;
}
float flicker(float t, float seed) {
  return 0.74 + 0.16 * noise(vec2(t * 6.5, seed)) + 0.1 * noise(vec2(t * 19.0, seed + 4.0));
}

// Fast smooth ocean height field (anisotropic horizontal swells + crisp moonlit ripple)
float oceanField(vec2 p, float t, float bonus) {
  vec2 q = vec2(p.x * 0.72, p.y * 1.55);
  float swellA = fbm(q * 1.18 + vec2(t * 0.14, -t * 0.42));
  float ripple = noise(vec2(p.x * 4.2 + swellA * 1.35, p.y * 7.8 - t * 1.15));
  return swellA * 0.74 + ripple * (0.26 + bonus * 0.05);
}

void main() {
  float A = uRes.x / uRes.y;
  vec2 s = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);

  vec2 uv = s;
  if (A > uImgAspect) uv.y = 0.5 + (s.y - 0.5) * (uImgAspect / A);
  else uv.x = 0.5 + (s.x - 0.5) * (A / uImgAspect);

  vec3 baseSample = texture2D(uTex, uv).rgb;

  // Single-tap lookup on already-feathered sea mask
  float softMask = texture2D(uMask, uv).r;
  float m = smoothstep(0.08, 0.88, softMask);
  float edgeFade = m * m * (3.0 - 2.0 * m);

  // Flicker values computed once so lanterns & water reflections dance in sync
  float f1 = flicker(uTime, 1.0);
  float f2 = flicker(uTime + 3.1, 5.0);

  vec3 col = baseSample;
  if (edgeFade > 0.002) {
    // True perspective depth matched to the painted harbor bay (Y = 0.58..0.80)
    float depth = smoothstep(0.575, 0.800, uv.y);
    float z = 1.0 / max(uv.y - 0.525, 0.045);
    vec2 wc = vec2((uv.x - 0.5) * z * 1.45, z * 0.62);
    float t = uWaveTime * 0.82;

    // Multi-octave wave height & analytical slope for crisp ripples and reflections
    float h0 = oceanField(wc, t, uBonus);
    float hx = oceanField(wc + vec2(0.11, 0.0), t, uBonus);
    float hy = oceanField(wc + vec2(0.0, 0.09), t, uBonus);
    vec2 slope = vec2(hx - h0, hy - h0);

    // Subtle horizontal-dominant UV displacement keeps railings & horizons razor clean
    float energy = 1.0 + uBonus * 0.32;
    vec2 off = vec2(
      slope.x * 0.032 + (h0 - 0.5) * 0.0038,
      slope.y * 0.011 + (h0 - 0.5) * 0.0014
    ) * energy * (0.32 + depth * 0.68) * edgeFade;

    // Double destination-mask clamp so displaced samples never pull a pixel from wood or rock
    float destMask1 = texture2D(uMask, uv + off).r;
    off *= smoothstep(0.16, 0.86, destMask1);
    float destMask2 = texture2D(uMask, uv + off).r;
    off *= smoothstep(0.16, 0.86, destMask2);

    vec3 waterSample = texture2D(uTex, uv + off).rgb;
    col = mix(baseSample, waterSample, edgeFade);

    // Soft swell shading from directional wave slope (no harsh stripes)
    float shade = clamp(0.94 + slope.y * 1.15 + (h0 - 0.5) * 0.16, 0.84, 1.14);
    col *= mix(1.0, shade, edgeFade);

    // Crisp moonlight ripples glistening along the open moonlit harbor channel
    float facet = smoothstep(0.012, 0.072, -slope.y + (h0 - 0.48) * 0.22);
    float sparkle = smoothstep(0.62, 0.90, noise(vec2(wc.x * 9.5 + t * 0.65, wc.y * 16.0 - t * 1.85)));
    float moonPath = exp(-pow((uv.x - 0.515) / (0.09 + depth * 0.10), 2.0));
    vec3 moonSpec = vec3(0.68, 0.90, 0.96) * facet * (0.09 + 0.17 * moonPath)
                  + vec3(0.84, 0.97, 1.00) * sparkle * facet * (0.06 + 0.14 * moonPath);

    // Warm dancing lighthouse reflection column (X = 0.436) & soft deck-lantern glints
    float lhPath = exp(-pow((uv.x - 0.436 + slope.x * 0.16) / (0.024 + depth * 0.036), 2.0));
    float lhShimmer = smoothstep(0.46, 0.82, h0 + slope.y * 2.2);
    float lanternL = exp(-pow((uv.x - 0.355) / (0.055 + depth * 0.055), 2.0)) * (0.72 + 0.28 * f1);
    float lanternR = exp(-pow((uv.x - 0.645) / (0.055 + depth * 0.055), 2.0)) * (0.72 + 0.28 * f2);
    vec3 warmReflect = vec3(1.00, 0.80, 0.42) * lhPath * lhShimmer * (0.18 + 0.10 * sin(uTime * 0.95))
                     + vec3(1.00, 0.72, 0.30) * (lanternL + lanternR) * facet * (0.20 + uWin * 0.24 + uBonus * 0.12);

    col += (moonSpec + warmReflect) * edgeFade * (0.42 + depth * 0.58);

    // Bonus tempest: emerald-gold bioluminescent wave crests strictly inside feathered water mask
    if (uBonus > 0.005) {
      float bioNoise = noise(wc * 3.4 + vec2(t * 0.30, -t * 1.05));
      float bioWave = smoothstep(0.52, 0.80, h0 + max(0.0, -slope.y) * 1.4) * (0.55 + 0.45 * bioNoise);
      vec3 emeraldCrest = vec3(0.08, 0.90, 0.72);
      vec3 goldCrest = vec3(1.00, 0.80, 0.32);
      float goldMix = smoothstep(0.64, 0.86, h0 + bioNoise * 0.14) * (0.34 + 0.36 * (lanternL + lanternR + lhPath));
      vec3 bioColor = mix(emeraldCrest, goldCrest, clamp(goldMix, 0.0, 0.72));
      col += bioColor * bioWave * uBonus * edgeFade * (0.20 + depth * 0.38);
      col = mix(col, col * vec3(0.86, 1.06, 1.02), uBonus * edgeFade * 0.20);
    }

    // Delicate breaking sea-foam sparkle on top wave crests
    float caps = smoothstep(0.66 - uBonus * 0.04, 0.84, h0 + max(0.0, -slope.y) * 1.6)
               * smoothstep(0.52, 0.88, noise(vec2(wc.x * 6.2, wc.y * 10.5 - t * 1.6)));
    vec3 foamTint = mix(vec3(0.76, 0.92, 0.96), vec3(0.58, 0.98, 0.86), uBonus * 0.6);
    col += foamTint * caps * edgeFade * (0.12 + depth * 0.26) * (1.0 + uBonus * 0.30);
  }

  // Bonus tempest: moody supernatural emerald-amber wash strictly on distant upper storm clouds
  if (uBonus > 0.005 && uv.y < 0.43) {
    float skyMask = (1.0 - smoothstep(0.25, 0.42, uv.y)) * (1.0 - m);
    float luma = dot(baseSample, vec3(0.299, 0.587, 0.114));
    float cloudMask = smoothstep(0.055, 0.26, luma);
    float stormFlow = fbm(vec2(uv.x * 3.0 + uTime * 0.035, uv.y * 4.8 - uTime * 0.015));
    float horizonAmber = smoothstep(0.16, 0.36, uv.y) * smoothstep(0.32, 0.76, stormFlow);
    vec3 tempestEmerald = vec3(0.05, 0.34, 0.28) * (0.45 + 0.55 * stormFlow);
    vec3 tempestAmber = vec3(0.52, 0.28, 0.06) * horizonAmber * 0.55;
    col += (tempestEmerald + tempestAmber) * skyMask * cloudMask * uBonus * 0.62;
  }

  // Warm flickering ship lanterns on left & right rigging posts + breathing volumetric amber pools
  vec2 aspect = vec2(uImgAspect, 1.0);
  vec2 L1 = vec2(0.130, 0.265);
  vec2 L2 = vec2(0.873, 0.265);
  float breathe1 = 0.92 + 0.08 * sin(uTime * 1.45);
  float breathe2 = 0.92 + 0.08 * sin(uTime * 1.32 + 2.1);
  float d1 = length((uv - L1) * aspect);
  float d2 = length((uv - L2) * aspect);
  float winPulse = 1.0 + uWin * (0.85 + 0.14 * sin(uTime * 5.2));
  float boost = winPulse + uBonus * 0.22;
  float core1 = exp(-d1 * d1 / 0.0012);
  float core2 = exp(-d2 * d2 / 0.0012);
  float halo1 = exp(-d1 * d1 / (0.028 + uWin * 0.012));
  float halo2 = exp(-d2 * d2 / (0.028 + uWin * 0.012));
  float vol1 = exp(-d1 * d1 / (0.072 + uWin * 0.028));
  float vol2 = exp(-d2 * d2 / (0.072 + uWin * 0.028));

  // Elongated warm shimmer cast onto the adjacent wooden posts & deck rails
  vec2 p1 = vec2((uv.x - 0.036) * 8.2, (uv.y - 0.46) * 2.5);
  vec2 p2 = vec2((uv.x - 0.964) * 8.2, (uv.y - 0.46) * 2.5);
  float postPool1 = exp(-dot(p1, p1));
  float postPool2 = exp(-dot(p2, p2));

  vec3 warm = vec3(1.0, 0.68, 0.28);
  vec3 amberWood = vec3(1.0, 0.56, 0.18);
  vec3 volAmber = vec3(1.0, 0.62, 0.22);
  col *= 1.0 + (core1 * (f1 - 0.74) + core2 * (f2 - 0.74)) * 1.55 * boost;
  col += warm * (halo1 * (0.072 + 0.118 * f1) * breathe1 + halo2 * (0.072 + 0.118 * f2) * breathe2) * boost;
  col += volAmber * (vol1 * (0.032 + 0.028 * f1) * breathe1 + vol2 * (0.032 + 0.028 * f2) * breathe2) * boost;
  col += amberWood * (postPool1 * (0.052 + 0.078 * f1) * breathe1 + postPool2 * (0.052 + 0.078 * f2) * breathe2) * boost;

  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('SeaBackdrop shader error', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function uploadTexture(gl: WebGLRenderingContext, unit: number, img: HTMLImageElement) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
  return tex;
}

interface SeaBackdropProps {
  /** 0..1 — how hard the lanterns blaze (wins & celebrations). */
  glow?: number;
  /** Activates the supernatural emerald-amber tempest transformation during Free Spins / Bonus rounds. */
  isBonusActive?: boolean;
}

const TWINKLE_STARS = [
  { cx: 158, cy: 58, r: 1.7, dur: 2.9, delay: 0.2, cross: false },
  { cx: 236, cy: 96, r: 1.5, dur: 3.4, delay: 1.1, cross: false },
  { cx: 298, cy: 46, r: 2.1, dur: 3.1, delay: 0.6, cross: true },
  { cx: 386, cy: 62, r: 1.4, dur: 2.7, delay: 1.9, cross: false },
  { cx: 642, cy: 42, r: 2.0, dur: 3.6, delay: 1.2, cross: true },
  { cx: 718, cy: 86, r: 1.5, dur: 2.8, delay: 0.4, cross: false },
  { cx: 794, cy: 68, r: 1.8, dur: 4.1, delay: 0.9, cross: false },
  { cx: 882, cy: 38, r: 1.6, dur: 3.3, delay: 2.1, cross: false },
  { cx: 964, cy: 52, r: 2.2, dur: 3.8, delay: 1.7, cross: true },
  { cx: 1048, cy: 92, r: 1.5, dur: 2.9, delay: 0.5, cross: false },
  { cx: 1124, cy: 64, r: 1.9, dur: 4.3, delay: 0.9, cross: false },
  { cx: 1208, cy: 40, r: 1.6, dur: 3.0, delay: 2.4, cross: false },
  { cx: 1292, cy: 46, r: 2.1, dur: 3.5, delay: 1.4, cross: true },
  { cx: 1378, cy: 76, r: 1.5, dur: 2.8, delay: 0.7, cross: false },
  { cx: 1472, cy: 54, r: 1.7, dur: 3.9, delay: 1.8, cross: false },
];

// 14 crisp foreground warm golden lantern embers & drifting harbor firefly motes
const BASE_HARBOR_MOTES = [
  // Left foreground lantern & rigging edge
  { left: '4.6%', top: '46%', size: 3.8, dur: 4.9, delay: 0.1, driftA: 11, driftB: -9, color: '#fbbf24', kind: 'ember' },
  { left: '6.8%', top: '53%', size: 3.2, dur: 5.8, delay: 1.4, driftA: -9, driftB: 12, color: '#fde047', kind: 'ember' },
  { left: '9.2%', top: '59%', size: 3.6, dur: 5.2, delay: 2.5, driftA: 12, driftB: -10, color: '#f59e0b', kind: 'ember' },
  { left: '11.4%', top: '49%', size: 2.9, dur: 6.4, delay: 0.8, driftA: -8, driftB: 11, color: '#fef08a', kind: 'firefly' },
  { left: '14.8%', top: '66%', size: 4.2, dur: 7.4, delay: 2.1, driftA: 14, driftB: -12, color: '#fde68a', kind: 'firefly' },
  { left: '17.6%', top: '42%', size: 2.7, dur: 6.9, delay: 3.3, driftA: -11, driftB: 9, color: '#fcd34d', kind: 'firefly' },
  { left: '7.4%', top: '72%', size: 3.3, dur: 7.8, delay: 4.0, driftA: 10, driftB: -13, color: '#fbbf24', kind: 'firefly' },
  // Right foreground lantern & rigging edge
  { left: '82.6%', top: '43%', size: 2.8, dur: 6.7, delay: 1.9, driftA: 11, driftB: -10, color: '#fcd34d', kind: 'firefly' },
  { left: '85.4%', top: '67%', size: 4.1, dur: 7.6, delay: 0.4, driftA: -14, driftB: 11, color: '#fde68a', kind: 'firefly' },
  { left: '88.6%', top: '50%', size: 3.0, dur: 6.1, delay: 2.9, driftA: -10, driftB: 10, color: '#fef08a', kind: 'firefly' },
  { left: '90.6%', top: '57%', size: 3.7, dur: 4.8, delay: 1.6, driftA: 9, driftB: -12, color: '#fbbf24', kind: 'ember' },
  { left: '92.8%', top: '47%', size: 3.5, dur: 5.3, delay: 2.7, driftA: -11, driftB: 9, color: '#f59e0b', kind: 'ember' },
  { left: '95.1%', top: '54%', size: 2.9, dur: 5.9, delay: 0.9, driftA: 8, driftB: -10, color: '#fde047', kind: 'ember' },
  { left: '92.2%', top: '71%', size: 3.4, dur: 8.1, delay: 3.7, driftA: -12, driftB: 10, color: '#fbbf24', kind: 'firefly' },
] as const;

// Additional bonus-mode tempest embers & spectral emerald sea-mist fireflies
const BONUS_TEMPEST_MOTES = [
  { left: '6.2%', top: '61%', size: 4.0, dur: 4.4, delay: 0.3, driftA: 14, driftB: -12, color: '#fde047', kind: 'ember' },
  { left: '12.5%', top: '56%', size: 3.6, dur: 5.4, delay: 1.2, driftA: -12, driftB: 14, color: '#5eead4', kind: 'spectral' },
  { left: '21.0%', top: '58%', size: 4.2, dur: 6.2, delay: 2.4, driftA: 16, driftB: -14, color: '#34d399', kind: 'spectral' },
  { left: '31.5%', top: '60%', size: 3.4, dur: 5.9, delay: 0.7, driftA: -14, driftB: 12, color: '#a7f3d0', kind: 'spectral' },
  { left: '44.0%', top: '57%', size: 3.8, dur: 6.6, delay: 3.1, driftA: 15, driftB: -13, color: '#5eead4', kind: 'spectral' },
  { left: '57.5%', top: '59%', size: 3.5, dur: 5.7, delay: 1.8, driftA: -15, driftB: 13, color: '#34d399', kind: 'spectral' },
  { left: '69.0%', top: '56%', size: 4.1, dur: 6.4, delay: 2.8, driftA: 13, driftB: -15, color: '#a7f3d0', kind: 'spectral' },
  { left: '79.5%', top: '58%', size: 3.6, dur: 5.2, delay: 0.5, driftA: -13, driftB: 14, color: '#5eead4', kind: 'spectral' },
  { left: '89.2%', top: '62%', size: 4.0, dur: 4.5, delay: 1.5, driftA: -14, driftB: 12, color: '#fbbf24', kind: 'ember' },
  { left: '93.8%', top: '59%', size: 3.7, dur: 4.7, delay: 2.2, driftA: 12, driftB: -13, color: '#fde047', kind: 'ember' },
] as const;

export default function SeaBackdrop({ glow = 0, isBonusActive = false }: SeaBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef(glow);
  const bonusRef = useRef(isBonusActive ? 1 : 0);
  const [isLive, setIsLive] = useState(false);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    glowRef.current = glow;
  }, [glow]);

  useEffect(() => {
    bonusRef.current = isBonusActive ? 1 : 0;
  }, [isBonusActive]);

  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPauseState = () => {
      setIsPaused(document.hidden || motionQuery.matches);
    };
    syncPauseState();
    document.addEventListener('visibilitychange', syncPauseState);
    motionQuery.addEventListener('change', syncPauseState);
    return () => {
      document.removeEventListener('visibilitychange', syncPauseState);
      motionQuery.removeEventListener('change', syncPauseState);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) return;

    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
      powerPreference: 'low-power',
    });
    if (!gl) return;

    let disposed = false;
    let frame = 0;
    let smoothedGlow = glowRef.current;
    let bonusLinear = bonusRef.current;
    let elapsedSec = 0;
    let waveTime = 0;
    let lastNow = 0;
    let texturesReady = false;

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) return;
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(program, 'uRes');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uWaveTime = gl.getUniformLocation(program, 'uWaveTime');
    const uWin = gl.getUniformLocation(program, 'uWin');
    const uBonus = gl.getUniformLocation(program, 'uBonus');
    gl.uniform1f(gl.getUniformLocation(program, 'uImgAspect'), IMAGE_ASPECT);

    let tex0: WebGLTexture | null = null;
    let tex1: WebGLTexture | null = null;
    let lastDrawNow = 0;

    // Cap WebGL backdrop resolution to <= 1024x576 (zero layout reads inside rAF)
    const resize = () => {
      const cw = Math.max(1, canvas.clientWidth);
      const ch = Math.max(1, canvas.clientHeight);
      const maxW = 1024;
      const maxH = 576;
      const scale = Math.min(1, maxW / cw, maxH / ch);
      const w = Math.max(1, Math.round(cw * scale));
      const h = Math.max(1, Math.round(ch * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    window.addEventListener('resize', resize);

    const stopLoop = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      lastNow = 0;
      lastDrawNow = 0;
    };

    const draw = (now: number) => {
      if (disposed || document.hidden || motionQuery.matches) {
        frame = 0;
        lastNow = 0;
        lastDrawNow = 0;
        return;
      }
      // Throttle ambient ocean backdrop to ~30fps so reels & FX hold locked 60fps
      if (lastDrawNow > 0 && now - lastDrawNow < 32) {
        frame = requestAnimationFrame(draw);
        return;
      }
      lastDrawNow = now;

      const dt = lastNow > 0 ? Math.min(0.1, (now - lastNow) / 1000) : 0;
      lastNow = now;
      elapsedSec += dt;

      // Smooth 1.2s eased ramp for uBonus (0.0 -> 1.0 and back)
      const bonusTarget = bonusRef.current;
      if (bonusLinear < bonusTarget) {
        bonusLinear = Math.min(bonusTarget, bonusLinear + dt / 1.2);
      } else if (bonusLinear > bonusTarget) {
        bonusLinear = Math.max(bonusTarget, bonusLinear - dt / 1.2);
      }
      const easedBonus = bonusLinear * bonusLinear * (3 - 2 * bonusLinear);

      // Continuous phase integration keeps waves silky with zero jump as speed increases
      waveTime += dt * (1.35 + easedBonus * 0.65);

      const glowAlpha = dt > 0 ? 1 - Math.exp(-dt * 5.2) : 0.08;
      smoothedGlow += (glowRef.current - smoothedGlow) * glowAlpha;

      gl.uniform1f(uTime, elapsedSec);
      gl.uniform1f(uWaveTime, waveTime);
      gl.uniform1f(uWin, smoothedGlow);
      gl.uniform1f(uBonus, easedBonus);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      frame = requestAnimationFrame(draw);
    };

    const startLoop = () => {
      if (disposed || !texturesReady || frame || document.hidden || motionQuery.matches) return;
      lastNow = performance.now();
      lastDrawNow = 0;
      frame = requestAnimationFrame(draw);
    };

    const handleVisibilityOrMotion = () => {
      if (document.hidden || motionQuery.matches) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrMotion);
    motionQuery.addEventListener('change', handleVisibilityOrMotion);

    Promise.all([loadImage(BACKGROUND_SRC), loadImage(SEA_MASK_SRC)])
      .then(([bg, mask]) => {
        if (disposed) return;
        tex0 = uploadTexture(gl, 0, bg);
        tex1 = uploadTexture(gl, 1, mask);
        gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0);
        gl.uniform1i(gl.getUniformLocation(program, 'uMask'), 1);
        texturesReady = true;
        // Render initial frame immediately so canvas fades in cleanly even if paused right after
        resize();
        gl.uniform1f(uTime, 0);
        gl.uniform1f(uWaveTime, 0);
        gl.uniform1f(uWin, glowRef.current);
        gl.uniform1f(uBonus, bonusRef.current);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        setIsLive(true);
        startLoop();
      })
      .catch(() => {});

    return () => {
      disposed = true;
      stopLoop();
      ro?.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityOrMotion);
      motionQuery.removeEventListener('change', handleVisibilityOrMotion);
      if (tex0) gl.deleteTexture(tex0);
      if (tex1) gl.deleteTexture(tex1);
      if (buffer) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  const clampedGlow = Math.max(0, Math.min(1, glow));
  const backdropStyle = {
    '--sea-win-glow': String(clampedGlow),
  } as React.CSSProperties;

  return (
    <div
      className={`sea-backdrop absolute inset-0 z-0 overflow-hidden ${isBonusActive ? 'sea-backdrop--bonus' : ''} ${
        isPaused ? 'sea-backdrop--paused' : ''
      }`}
      style={backdropStyle}
      aria-hidden="true"
    >
      {/* Unified oceanic ship-deck stage: gentle living harbor swell keeps painting, shader & lanterns locked 1:1 */}
      <div className="sea-backdrop__stage absolute inset-0">
        <Image
          src={BACKGROUND_SRC}
          alt=""
          fill
          priority
          unoptimized
          sizes="100vw"
          className={`sea-backdrop__still object-cover object-center transition-opacity duration-700 ${
            isLive ? 'opacity-0' : 'opacity-100'
          }`}
        />
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${
            isLive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Bonus-mode atmospheric emerald-amber storm cloud wash strictly in upper sky (0..38%) */}
        <div className="sea-tempest-sky" />

        {/* Subtle Atmospheric Night Cove Layer (Upper-Sky Storm Lightning, Stars, Shooting Stars, Distant Lighthouse & Lantern Pools) */}
        <svg
          viewBox="0 0 1672 941"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
        >
          <defs>
            {/* Strict upper-sky mask (0..38% height = 0..358px in 941 viewBox) so storm lightning never spills below clouds */}
            <linearGradient id="upper-sky-fade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="68%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="92%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            <mask id="upper-sky-clip-mask">
              <rect x="0" y="0" width="1672" height="358" fill="url(#upper-sky-fade)" />
            </mask>

            {/* Base distant storm sheet-lightning behind the upper-right cliffs */}
            <radialGradient id="cove-lightning-primary" cx="50%" cy="55%" r="50%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.72" />
              <stop offset="36%" stopColor="#93c5fd" stopOpacity="0.36" />
              <stop offset="72%" stopColor="#3b82f6" stopOpacity="0.11" />
              <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="cove-lightning-secondary" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f0f9ff" stopOpacity="0.62" />
              <stop offset="46%" stopColor="#7dd3fc" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0" />
            </radialGradient>

            {/* Bonus-mode tempest cloud lightning (emerald-ice & amber-tinted distant storm clouds) */}
            <radialGradient id="tempest-lightning-emerald" cx="50%" cy="52%" r="50%">
              <stop offset="0%" stopColor="#ecfdf5" stopOpacity="0.82" />
              <stop offset="32%" stopColor="#6ee7b7" stopOpacity="0.42" />
              <stop offset="68%" stopColor="#0d9488" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#064e3b" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="tempest-lightning-cyan" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f0f9ff" stopOpacity="0.76" />
              <stop offset="38%" stopColor="#7dd3fc" stopOpacity="0.34" />
              <stop offset="74%" stopColor="#0f766e" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#082f49" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="tempest-lightning-amber" cx="50%" cy="55%" r="50%">
              <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.7" />
              <stop offset="40%" stopColor="#fbbf24" stopOpacity="0.28" />
              <stop offset="76%" stopColor="#0f766e" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#064e3b" stopOpacity="0" />
            </radialGradient>

            {/* Shooting star streaks */}
            <linearGradient id="shooting-star-grad-r" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="68%" stopColor="#bae6fd" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="shooting-star-grad-l" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="68%" stopColor="#bae6fd" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
            </linearGradient>

            {/* Distant lighthouse beacon glow */}
            <radialGradient id="cove-lighthouse-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fffbeb" stopOpacity="0.9" />
              <stop offset="32%" stopColor="#fde68a" stopOpacity="0.48" />
              <stop offset="70%" stopColor="#f59e0b" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>

            {/* Warm deck lantern flame cores, amber blooms, volumetric light pools & wooden post washes */}
            <radialGradient id="deck-lantern-core" cx="50%" cy="55%" r="50%">
              <stop offset="0%" stopColor="#fffef5" stopOpacity="0.95" />
              <stop offset="40%" stopColor="#fde047" stopOpacity="0.76" />
              <stop offset="78%" stopColor="#f59e0b" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#d97706" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="deck-lantern-bloom" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fcd34d" stopOpacity="0.48" />
              <stop offset="38%" stopColor="#f59e0b" stopOpacity="0.23" />
              <stop offset="72%" stopColor="#ea580c" stopOpacity="0.065" />
              <stop offset="100%" stopColor="#c2410c" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="deck-lantern-volumetric" cx="50%" cy="42%" r="52%">
              <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.24" />
              <stop offset="42%" stopColor="#f59e0b" stopOpacity="0.11" />
              <stop offset="74%" stopColor="#b45309" stopOpacity="0.035" />
              <stop offset="100%" stopColor="#78350f" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="deck-lantern-post-wash" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.36" />
              <stop offset="48%" stopColor="#d97706" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#92400e" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* 1. Distant Atmospheric Storm Sheet-Lightning Flickers (strictly masked to upper sky 0..38%) */}
          <g mask="url(#upper-sky-clip-mask)">
            {/* Subtle calm-harbor distant sheet lightning */}
            <ellipse
              cx="1245"
              cy="146"
              rx="310"
              ry="142"
              fill="url(#cove-lightning-primary)"
              className="sea-lightning-primary"
            />
            <ellipse
              cx="1408"
              cy="102"
              rx="230"
              ry="112"
              fill="url(#cove-lightning-secondary)"
              className="sea-lightning-secondary"
            />

            {/* Bonus-mode tempest double-flash storm cloud flickers (7–11s cadence, ~180ms atmospheric double-flash) */}
            <g className="sea-tempest-lightning">
              <ellipse
                cx="1255"
                cy="138"
                rx="340"
                ry="145"
                fill="url(#tempest-lightning-emerald)"
                className="sea-tempest-flash sea-tempest-flash--a"
              />
              <ellipse
                cx="395"
                cy="124"
                rx="315"
                ry="132"
                fill="url(#tempest-lightning-cyan)"
                className="sea-tempest-flash sea-tempest-flash--b"
              />
              <ellipse
                cx="940"
                cy="96"
                rx="265"
                ry="104"
                fill="url(#tempest-lightning-amber)"
                className="sea-tempest-flash sea-tempest-flash--c"
              />
            </g>
          </g>

          {/* 2. Crisp Twinkling Night Sky Stars */}
          {TWINKLE_STARS.map((st, idx) => (
            <g
              key={idx}
              className="sea-star"
              style={
                {
                  '--star-dur': `${st.dur}s`,
                  '--star-delay': `${st.delay}s`,
                } as React.CSSProperties
              }
            >
              {st.cross && (
                <path
                  d={`M${st.cx},${st.cy - st.r * 3.1} L${st.cx + 0.7},${st.cy - 0.7} L${st.cx + st.r * 3.1},${st.cy} L${st.cx + 0.7},${st.cy + 0.7} L${st.cx},${st.cy + st.r * 3.1} L${st.cx - 0.7},${st.cy + 0.7} L${st.cx - st.r * 3.1},${st.cy} L${st.cx - 0.7},${st.cy - 0.7} Z`}
                  fill="#e0f2fe"
                  opacity="0.72"
                />
              )}
              <circle cx={st.cx} cy={st.cy} r={st.r} fill="#f0f9ff" />
            </g>
          ))}

          {/* 3. Rare Subtle Shooting Stars Streaking Across the Night Sky */}
          <g className="sea-meteor sea-meteor--a">
            <line
              x1="670"
              y1="40"
              x2="752"
              y2="69"
              stroke="url(#shooting-star-grad-r)"
              strokeWidth="2.3"
              strokeLinecap="round"
            />
            <circle cx="752" cy="69" r="2.4" fill="#ffffff" />
          </g>
          <g className="sea-meteor sea-meteor--b">
            <line
              x1="1192"
              y1="52"
              x2="1116"
              y2="78"
              stroke="url(#shooting-star-grad-l)"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <circle cx="1116" cy="78" r="2.1" fill="#ffffff" />
          </g>

          {/* 4. Subtle Pulse on the Distant Painted Cove Lighthouse */}
          <ellipse
            cx="731"
            cy="440"
            rx="42"
            ry="30"
            fill="url(#cove-lighthouse-glow)"
            className="sea-lighthouse-beacon"
          />

          {/* 5. Synchronized Warm Deck Lantern Flame Breathing & Volumetric Amber Light Pools */}
          <g
            className="sea-deck-lanterns"
            style={{
              opacity: Math.min(1, 0.84 + clampedGlow * 0.2),
            }}
          >
            {/* Left hanging ship lantern (217, 249) + volumetric amber pool & wooden post wash */}
            <g className="sea-deck-lantern__group">
              <ellipse
                cx="217"
                cy="274"
                rx={210 + clampedGlow * 60}
                ry={240 + clampedGlow * 68}
                fill="url(#deck-lantern-volumetric)"
                className="sea-deck-lantern__pool"
              />
              <ellipse
                cx="86"
                cy="330"
                rx={110 + clampedGlow * 24}
                ry={270 + clampedGlow * 36}
                fill="url(#deck-lantern-post-wash)"
                className="sea-deck-lantern__post"
              />
              <ellipse
                cx="217"
                cy="249"
                rx={128 + clampedGlow * 42}
                ry={148 + clampedGlow * 46}
                fill="url(#deck-lantern-bloom)"
                className="sea-deck-lantern__bloom"
              />
              <ellipse
                cx="217"
                cy="252"
                rx={26 + clampedGlow * 8}
                ry={34 + clampedGlow * 10}
                fill="url(#deck-lantern-core)"
                className="sea-deck-lantern__core"
              />
            </g>

            {/* Right hanging ship lantern (1460, 249) + volumetric amber pool & wooden post wash */}
            <g className="sea-deck-lantern__group">
              <ellipse
                cx="1460"
                cy="274"
                rx={210 + clampedGlow * 60}
                ry={240 + clampedGlow * 68}
                fill="url(#deck-lantern-volumetric)"
                className="sea-deck-lantern__pool sea-deck-lantern__pool--right"
              />
              <ellipse
                cx="1590"
                cy="330"
                rx={110 + clampedGlow * 24}
                ry={270 + clampedGlow * 36}
                fill="url(#deck-lantern-post-wash)"
                className="sea-deck-lantern__post sea-deck-lantern__post--right"
              />
              <ellipse
                cx="1460"
                cy="249"
                rx={128 + clampedGlow * 42}
                ry={148 + clampedGlow * 46}
                fill="url(#deck-lantern-bloom)"
                className="sea-deck-lantern__bloom sea-deck-lantern__bloom--right"
              />
              <ellipse
                cx="1460"
                cy="252"
                rx={26 + clampedGlow * 8}
                ry={34 + clampedGlow * 10}
                fill="url(#deck-lantern-core)"
                className="sea-deck-lantern__core sea-deck-lantern__core--right"
              />
            </g>
          </g>
        </svg>

        {/* 6. Subtle Drifting Low Sea-Mist (strictly masked above the wooden deck railings) */}
        <div className="sea-ambient-fog">
          <div className="sea-ambient-fog__horizon" />
          <div className="sea-ambient-fog__bank sea-ambient-fog__bank--far" />
          <div className="sea-ambient-fog__bank sea-ambient-fog__bank--near" />
        </div>

        {/* 7. Floating Warm Golden Harbor Fireflies & Rising Lantern Embers */}
        <div className="sea-mote-layer">
          {BASE_HARBOR_MOTES.map((mote, idx) => (
            <span
              key={`base-mote-${idx}`}
              className={mote.kind === 'firefly' ? 'sea-firefly' : 'sea-ember'}
              style={
                {
                  left: mote.left,
                  top: mote.top,
                  width: mote.size,
                  height: mote.size,
                  backgroundColor: mote.color,
                  boxShadow: `0 0 ${mote.kind === 'firefly' ? 11 : 8}px ${mote.color}`,
                  '--mote-dur': `${mote.dur}s`,
                  '--mote-delay': `${mote.delay}s`,
                  '--mote-drift-a': `${mote.driftA}px`,
                  '--mote-drift-b': `${mote.driftB}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>

        {/* 8. Bonus-Mode Extra Golden Lantern Embers & Spectral Emerald Sea-Mist Fireflies */}
        <div className="sea-mote-layer sea-mote-layer--bonus">
          {BONUS_TEMPEST_MOTES.map((mote, idx) => (
            <span
              key={`bonus-mote-${idx}`}
              className={mote.kind === 'spectral' ? 'sea-spectral-mote' : 'sea-ember sea-ember--bonus'}
              style={
                {
                  left: mote.left,
                  top: mote.top,
                  width: mote.size,
                  height: mote.size,
                  backgroundColor: mote.color,
                  boxShadow: `0 0 ${mote.kind === 'spectral' ? 12 : 9}px ${mote.color}`,
                  '--mote-dur': `${mote.dur}s`,
                  '--mote-delay': `${mote.delay}s`,
                  '--mote-drift-a': `${mote.driftA}px`,
                  '--mote-drift-b': `${mote.driftB}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      </div>

      <div className="sea-atmosphere pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35" />
    </div>
  );
}
