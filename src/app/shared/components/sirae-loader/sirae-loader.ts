import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-sirae-loader',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="sirae-ld-wrap"
      [class.sirae-ld-card]="!sinTarjeta"
      [class.sirae-ld-compact]="compacto"
      role="status"
      aria-live="polite"
    >
      <div class="sirae-ld-stage" aria-hidden="true">
        <span class="sirae-ld-halo"></span>

        <svg class="sirae-ld-lines" viewBox="0 0 320 96" fill="none" preserveAspectRatio="xMidYMid meet">
          <!-- Rieles base del circuito -->
          <g stroke="#e2e8f0" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="52" y="12" width="216" height="72" rx="20" />
            <path d="M8 34 H36 L52 40" />
            <path d="M18 62 H40 L52 56" />
            <path d="M312 34 H284 L268 40" />
            <path d="M302 62 H280 L268 56" />
          </g>

          <!-- Nodos terminales -->
          <circle cx="8" cy="34" r="2.6" fill="#F5B81F" class="sirae-ld-node sirae-ld-node-a" />
          <circle cx="18" cy="62" r="2.4" fill="#16a34a" class="sirae-ld-node sirae-ld-node-b" />
          <circle cx="312" cy="34" r="2.6" fill="#16a34a" class="sirae-ld-node sirae-ld-node-b" />
          <circle cx="302" cy="62" r="2.4" fill="#F5B81F" class="sirae-ld-node sirae-ld-node-a" />

          <!-- Trazos animados amarillos (entrando por las líneas y rodeando el logo) -->
          <g fill="none" stroke="#F5B81F" stroke-linecap="round" stroke-linejoin="round" class="sirae-ld-glow-y">
            <rect
              class="sirae-ld-beam sirae-ld-beam-y"
              x="52" y="12" width="216" height="72" rx="20"
              pathLength="100" stroke-width="2.6"
            />
            <path class="sirae-ld-trace sirae-ld-trace-1" d="M8 34 H36 L52 40" pathLength="100" stroke-width="2.2" />
            <path class="sirae-ld-trace sirae-ld-trace-3" d="M302 62 H280 L268 56" pathLength="100" stroke-width="2.2" />
          </g>

          <!-- Trazos animados verdes (desfasados 180° para contraste continuo) -->
          <g fill="none" stroke="#16a34a" stroke-linecap="round" stroke-linejoin="round" class="sirae-ld-glow-g">
            <rect
              class="sirae-ld-beam sirae-ld-beam-g"
              x="52" y="12" width="216" height="72" rx="20"
              pathLength="100" stroke-width="2.6"
            />
            <path class="sirae-ld-trace sirae-ld-trace-2" d="M18 62 H40 L52 56" pathLength="100" stroke-width="2.2" />
            <path class="sirae-ld-trace sirae-ld-trace-4" d="M312 34 H284 L268 40" pathLength="100" stroke-width="2.2" />
          </g>
        </svg>

        <div class="sirae-ld-brand">
          <img src="sirae-logo-dark.png" alt="SIRAE" class="sirae-ld-logo" />
        </div>
      </div>

      <p class="sirae-ld-title">{{ titulo }}</p>
      <p *ngIf="subtitulo" class="sirae-ld-sub">{{ subtitulo }}</p>

      <div class="sirae-ld-track" aria-hidden="true">
        <div class="sirae-ld-bar"></div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
    }
    @keyframes siraeLdOrbit {
      from { stroke-dashoffset: 100; }
      to   { stroke-dashoffset: 0; }
    }
    @keyframes siraeLdTrace {
      0%   { stroke-dashoffset: 40; opacity: 0; }
      18%  { opacity: 1; }
      72%  { opacity: 1; }
      100% { stroke-dashoffset: -100; opacity: 0; }
    }
    @keyframes siraeLdNode {
      0%, 100% { transform: scale(0.9); opacity: 0.55; }
      50%      { transform: scale(1.25); opacity: 1; }
    }
    @keyframes siraeLdHalo {
      0%, 100% { transform: scale(0.96); opacity: 0.5; }
      50%      { transform: scale(1.06); opacity: 0.9; }
    }
    @keyframes siraeLdLogoPulse {
      0%, 100% { transform: scale(1); }
      50%      { transform: scale(1.03); }
    }
    @keyframes siraeLdFlow {
      0%   { transform: translateX(-110%); }
      100% { transform: translateX(240%); }
    }
    .sirae-ld-wrap {
      position: relative;
      text-align: center;
      padding: 18px 16px;
    }
    .sirae-ld-card {
      overflow: hidden;
      border-radius: 20px;
      border: 1px solid #e9edf2;
      background: #ffffff;
      padding: 28px 24px 24px;
      box-shadow: 0 10px 30px -18px rgba(15, 23, 42, 0.14);
    }
    .sirae-ld-compact.sirae-ld-card {
      padding: 18px 16px;
      border-radius: 16px;
    }
    .sirae-ld-compact.sirae-ld-wrap:not(.sirae-ld-card) {
      padding: 12px 8px;
    }
    .sirae-ld-stage {
      position: relative;
      width: 284px;
      max-width: 100%;
      height: 86px;
      margin: 0 auto 12px;
      display: grid;
      place-items: center;
    }
    .sirae-ld-compact .sirae-ld-stage {
      width: 236px;
      height: 72px;
      margin-bottom: 8px;
    }
    .sirae-ld-halo {
      position: absolute;
      inset: 8px 42px;
      border-radius: 22px;
      background: radial-gradient(ellipse at 30% 50%, rgba(245, 184, 31, 0.16), transparent 65%),
                  radial-gradient(ellipse at 70% 50%, rgba(22, 163, 74, 0.14), transparent 65%);
      animation: siraeLdHalo 2.4s ease-in-out infinite;
    }
    .sirae-ld-lines {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    .sirae-ld-glow-y {
      filter: drop-shadow(0 0 3.5px rgba(245, 184, 31, 0.65));
    }
    .sirae-ld-glow-g {
      filter: drop-shadow(0 0 3.5px rgba(22, 163, 74, 0.55));
    }
    .sirae-ld-beam {
      stroke-dasharray: 24 76;
      animation: siraeLdOrbit 2.3s linear infinite;
    }
    .sirae-ld-beam-g {
      stroke-dasharray: 22 78;
      animation-delay: -1.15s;
    }
    .sirae-ld-trace {
      stroke-dasharray: 36 105;
      animation: siraeLdTrace 2.2s ease-in-out infinite;
    }
    .sirae-ld-trace-2 { animation-delay: -0.55s; }
    .sirae-ld-trace-3 { animation-delay: -1.1s; }
    .sirae-ld-trace-4 { animation-delay: -1.65s; }
    .sirae-ld-node {
      transform-box: fill-box;
      transform-origin: center;
      animation: siraeLdNode 2.2s ease-in-out infinite;
    }
    .sirae-ld-node-b { animation-delay: -1.1s; }
    .sirae-ld-brand {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 6px 14px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.92);
    }
    .sirae-ld-logo {
      width: 138px;
      max-width: 100%;
      height: auto;
      display: block;
      object-fit: contain;
      animation: siraeLdLogoPulse 2.4s ease-in-out infinite;
    }
    .sirae-ld-compact .sirae-ld-logo {
      width: 112px;
    }
    .sirae-ld-title {
      margin: 0;
      font-size: 14px;
      font-weight: 700;
      color: #1e293b;
      line-height: 1.35;
    }
    .sirae-ld-compact .sirae-ld-title {
      font-size: 13px;
    }
    .sirae-ld-sub {
      margin: 4px 0 0;
      font-size: 12px;
      font-weight: 500;
      color: #64748b;
    }
    .sirae-ld-track {
      width: 220px;
      max-width: 100%;
      height: 4px;
      margin: 12px auto 0;
      border-radius: 9999px;
      background: #f1f5f9;
      overflow: hidden;
    }
    .sirae-ld-compact .sirae-ld-track {
      width: 168px;
      height: 3.5px;
      margin-top: 10px;
    }
    .sirae-ld-bar {
      width: 46%;
      height: 100%;
      border-radius: 9999px;
      background: linear-gradient(90deg, #F5B81F 0%, #16a34a 55%, #F5B81F 100%);
      animation: siraeLdFlow 1.4s ease-in-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .sirae-ld-halo,
      .sirae-ld-beam,
      .sirae-ld-trace,
      .sirae-ld-node,
      .sirae-ld-logo,
      .sirae-ld-bar {
        animation: none !important;
      }
      .sirae-ld-trace {
        opacity: 0.7;
        stroke-dashoffset: 0;
      }
    }
  `]
})
export class SiraeLoaderComponent {
  @Input() titulo = 'Cargando información...';
  @Input() subtitulo = '';
  @Input() compacto = false;
  @Input() sinTarjeta = false;
}
