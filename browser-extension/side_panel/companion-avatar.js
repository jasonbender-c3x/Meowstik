/**
 * Meowstik Chrome Side Panel Cat Companion (#253)
 *
 * Lightweight zero-dependency animated cat SVG renderer + state/lip-sync
 * controller mirroring shared/companion-protocol.ts for the Chrome Side Panel.
 */

const MODE_COLORS = {
  idle: { glow: '#38bdf8', iris: '#34d399', label: 'Ready' },
  listening: { glow: '#22d3ee', iris: '#22d3ee', label: 'Listening' },
  thinking: { glow: '#a78bfa', iris: '#c084fc', label: 'Thinking' },
  speaking: { glow: '#f59e0b', iris: '#34d399', label: 'Speaking' },
  happy: { glow: '#4ade80', iris: '#4ade80', label: 'Purring' },
};

export class SidePanelCatCompanion {
  constructor(mountEl, badgeEl) {
    this.mountEl = mountEl;
    this.badgeEl = badgeEl;
    this.mode = 'idle';
    this.rafId = null;
    this.demoEndAt = 0;
    this.render();
  }

  render() {
    if (!this.mountEl) return;
    this.mountEl.innerHTML = `
      <svg class="cat-companion-svg" viewBox="0 0 120 120" width="44" height="44" role="img" aria-label="Meowstik Cat Companion">
        <circle class="cat-ring" cx="60" cy="62" r="50" fill="none" stroke="#38bdf8" stroke-width="2.5" opacity="0.65" />
        <g class="cat-head">
          <path d="M25 50 L20 17 C20 14 24 13 26 15 L48 33 Z" fill="#1e293b" stroke="#475569" stroke-width="1.8" />
          <path d="M27 44 L24 23 L42 35 Z" fill="#fb7185" opacity="0.8" />
          <path d="M95 50 L100 17 C100 14 96 13 94 15 L72 33 Z" fill="#1e293b" stroke="#475569" stroke-width="1.8" />
          <path d="M93 44 L96 23 L78 35 Z" fill="#fb7185" opacity="0.8" />
          <path d="M22 65 C22 41 37 28 60 28 C83 28 98 41 98 65 C98 86 83 98 60 98 C37 98 22 86 22 65 Z" fill="#1e293b" stroke="#475569" stroke-width="2" />
          <ellipse cx="43" cy="59" rx="8.4" ry="9" fill="#0b1220" />
          <ellipse class="cat-iris" cx="43" cy="59" rx="6.3" ry="7.1" fill="#34d399" />
          <ellipse cx="43" cy="59" rx="3" ry="5.1" fill="#090d16" />
          <circle cx="40.5" cy="55.8" r="2" fill="#ffffff" />
          <ellipse cx="77" cy="59" rx="8.4" ry="9" fill="#0b1220" />
          <ellipse class="cat-iris" cx="77" cy="59" rx="6.3" ry="7.1" fill="#34d399" />
          <ellipse cx="77" cy="59" rx="3" ry="5.1" fill="#090d16" />
          <circle cx="74.5" cy="55.8" r="2" fill="#ffffff" />
          <path d="M56.2 69.2 C56.2 67.6 63.8 67.6 63.8 69.2 L60 73.6 Z" fill="#fda4af" />
          <path class="cat-smile" d="M51.5 76.5 Q55.8 80.5 60 76.2 Q64.2 80.5 68.5 76.5" fill="none" stroke="#e2e8f0" stroke-width="2.2" stroke-linecap="round" />
          <ellipse class="cat-mouth-open" cx="60" cy="79" rx="8" ry="0" fill="#4c0519" stroke="#e2e8f0" stroke-width="1.6" style="display:none" />
          <g stroke="#94a3b8" stroke-width="1.6" stroke-linecap="round" opacity="0.8">
            <path d="M31 69 L12 65" /><path d="M30 74 L10 74" />
            <path d="M89 69 L108 65" /><path d="M90 74 L110 74" />
          </g>
          <circle class="cat-bell" cx="60" cy="99" r="4.5" fill="#38bdf8" stroke="#0f172a" stroke-width="1.5" />
        </g>
      </svg>
    `;

    this.ringEl = this.mountEl.querySelector('.cat-ring');
    this.bellEl = this.mountEl.querySelector('.cat-bell');
    this.irisEls = Array.from(this.mountEl.querySelectorAll('.cat-iris'));
    this.smileEl = this.mountEl.querySelector('.cat-smile');
    this.mouthEl = this.mountEl.querySelector('.cat-mouth-open');

    this.mountEl.addEventListener('click', () => this.triggerSpeechPulse(1800));
    this.setMode('idle');
  }

  setMode(mode) {
    const palette = MODE_COLORS[mode] || MODE_COLORS.idle;
    this.mode = mode;
    if (this.ringEl) this.ringEl.setAttribute('stroke', palette.glow);
    if (this.bellEl) this.bellEl.setAttribute('fill', palette.glow);
    this.irisEls?.forEach((el) => el.setAttribute('fill', palette.iris));
    if (this.badgeEl) this.badgeEl.textContent = palette.label;
    if (mode !== 'speaking') {
      this.setMouthOpen(0);
    }
  }

  setMouthOpen(amount) {
    const clamped = Math.max(0, Math.min(1, Number(amount) || 0));
    if (!this.mouthEl || !this.smileEl) return;
    if (clamped < 0.08) {
      this.mouthEl.style.display = 'none';
      this.smileEl.style.display = '';
      return;
    }
    this.smileEl.style.display = 'none';
    this.mouthEl.style.display = '';
    this.mouthEl.setAttribute('rx', (6 + clamped * 6).toFixed(1));
    this.mouthEl.setAttribute('ry', (2.5 + clamped * 7).toFixed(1));
  }

  triggerSpeechPulse(durationMs = 2000) {
    this.setMode('speaking');
    const start = performance.now();
    this.demoEndAt = start + durationMs;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);

    const tick = (now) => {
      if (now >= this.demoEndAt) {
        this.rafId = null;
        this.setMode('idle');
        return;
      }
      const t = (now - start) / 1000;
      const open = (0.5 + 0.5 * Math.sin(t * 15 + Math.sin(t * 4))) * 0.85;
      this.setMouthOpen(open);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
