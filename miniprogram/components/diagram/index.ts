/**
 * 参数化图形渲染组件。
 * 只接受白名单参数，不执行任意代码；渲染失败时降级为文字描述。
 */
interface DiagramAssetLike {
  id?: string;
  type?: string;
  diagramType?: string;
  parameters?: Record<string, number | string | boolean>;
  alt?: string;
}

function num(params: Record<string, number | string | boolean>, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(params: Record<string, number | string | boolean>, key: string, fallback: string): string {
  const value = params[key];
  return typeof value === 'string' ? value : fallback;
}

function bool(params: Record<string, number | string | boolean>, key: string, fallback: boolean): boolean {
  const value = params[key];
  return typeof value === 'boolean' ? value : fallback;
}

export function describeDiagram(asset: DiagramAssetLike | null): string {
  if (!asset) return '图形';
  const p = asset.parameters ?? {};
  switch (asset.diagramType) {
    case 'rectangle':
      return `长方形，长 ${num(p, 'width', 8)}${str(p, 'unit', '厘米')}，宽 ${num(p, 'height', 5)}${str(p, 'unit', '厘米')}`;
    case 'triangle':
      return `三角形，底 ${num(p, 'base', 6)}${str(p, 'unit', '厘米')}，高 ${num(p, 'height', 4)}${str(p, 'unit', '厘米')}`;
    case 'circle':
      return `圆，半径 ${num(p, 'radius', 3)}${str(p, 'unit', '厘米')}`;
    case 'number_line':
      return `数轴，从 ${num(p, 'min', 0)} 到 ${num(p, 'max', 10)}`;
    case 'coordinate':
      return '平面直角坐标系';
    case 'bar_chart':
      return '统计图';
    case 'fraction':
      return `分数图，${num(p, 'numerator', 1)}/${num(p, 'denominator', 2)}`;
    case 'circuit':
      return '简单电路图';
    case 'force':
      return '受力示意图';
    default:
      return asset.alt ?? '图形';
  }
}

Component({
  properties: {
    asset: {
      type: Object,
      value: {},
    },
  },

  data: {
    label: '图形',
    failed: false,
  },

  lifetimes: {
    ready() {
      this.renderDiagram();
    },
  },

  observers: {
    asset() {
      this.renderDiagram();
    },
  },

  methods: {
    renderDiagram() {
      const asset = this.properties.asset as unknown as DiagramAssetLike | null;
      const label = describeDiagram(asset);
      this.setData({ label });
      if (!asset || !asset.diagramType) {
        this.setData({ failed: true });
        return;
      }
      const query = this.createSelectorQuery();
      query
        .select('#diagram-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const info = res && res[0];
          if (!info || !info.node) {
            this.setData({ failed: true });
            return;
          }
          try {
            const canvas = info.node;
            const ctx = canvas.getContext('2d');
            const width = info.width || 300;
            const height = info.height || 180;
            let dpr = 2;
            try {
              const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
              dpr = windowInfo.pixelRatio || 2;
            } catch {
              dpr = 2;
            }
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            ctx.scale(dpr, dpr);
            draw(ctx, width, height, asset);
            this.setData({ failed: false });
          } catch {
            this.setData({ failed: true });
          }
        });
    },
  },
});

type Ctx = {
  clearRect: (x: number, y: number, w: number, h: number) => void;
  fillRect: (x: number, y: number, w: number, h: number) => void;
  strokeRect: (x: number, y: number, w: number, h: number) => void;
  beginPath: () => void;
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  closePath: () => void;
  stroke: () => void;
  fill: () => void;
  arc: (x: number, y: number, r: number, start: number, end: number) => void;
  fillText: (text: string, x: number, y: number) => void;
  setLineDash: (dash: number[]) => void;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: 'left' | 'center' | 'right';
  textBaseline: 'top' | 'middle' | 'bottom';
};

function draw(ctx: Ctx, width: number, height: number, asset: DiagramAssetLike): void {
  const p = asset.parameters ?? {};
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#F7F9FE';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  const pad = 24;
  const w = width - pad * 2;
  const h = height - pad * 2;
  const unit = str(p, 'unit', '厘米');
  const showLabels = bool(p, 'showLabels', true);
  const color = '#3B6EF6';

  switch (asset.diagramType) {
    case 'rectangle': {
      const rw = num(p, 'width', 8);
      const rh = num(p, 'height', 5);
      const scale = Math.min(w / rw, h / rh) * 0.8;
      const cw = rw * scale;
      const ch = rh * scale;
      const x = (width - cw) / 2;
      const y = (height - ch) / 2;
      fillStrokeRect(ctx, x, y, cw, ch, color);
      if (showLabels) {
        ctx.fillStyle = '#334155';
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${rw}${unit}`, x + cw / 2, y - 4);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${rh}${unit}`, x - 8, y + ch / 2);
      }
      break;
    }
    case 'triangle': {
      const base = num(p, 'base', 6);
      const th = num(p, 'height', 4);
      const scale = Math.min(w / base, h / th) * 0.75;
      const bw = base * scale;
      const bh = th * scale;
      const left = (width - bw) / 2;
      const bottom = (height + bh) / 2;
      ctx.beginPath();
      ctx.moveTo(left, bottom);
      ctx.lineTo(left + bw, bottom);
      ctx.lineTo(left + bw / 2, bottom - bh);
      ctx.closePath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();
      if (showLabels) {
        ctx.fillStyle = '#334155';
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`底 ${base}${unit}`, left + bw / 2, bottom + 4);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`高 ${th}${unit}`, left + bw / 2 + 6, bottom - bh / 2);
      }
      break;
    }
    case 'circle': {
      const radius = num(p, 'radius', 3);
      const r = Math.min(w, h) * 0.35;
      const cx = width / 2;
      const cy = height / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + r, cy);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.5;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      if (showLabels) {
        ctx.fillStyle = '#334155';
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`r = ${radius}${unit}`, cx + 6, cy - 4);
      }
      break;
    }
    case 'number_line': {
      const min = num(p, 'min', 0);
      const max = num(p, 'max', 10);
      const y = height / 2;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(width - pad, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(width - pad, y);
      ctx.lineTo(width - pad - 10, y - 6);
      ctx.lineTo(width - pad - 10, y + 6);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      const span = Math.max(1, max - min);
      const ticks = Math.min(10, Math.max(2, Math.floor(span)));
      ctx.font = '12px sans-serif';
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let i = 0; i <= ticks; i++) {
        const x = pad + ((width - pad * 2) * i) / ticks;
        ctx.beginPath();
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x, y + 5);
        ctx.strokeStyle = color;
        ctx.stroke();
        const value = min + (span * i) / ticks;
        ctx.fillText(String(Math.round(value * 10) / 10), x, y + 10);
      }
      break;
    }
    case 'coordinate': {
      const ox = width / 2;
      const oy = height / 2;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pad, oy);
      ctx.lineTo(width - pad, oy);
      ctx.moveTo(ox, height - pad);
      ctx.lineTo(ox, pad);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('O', ox - 6, oy + 4);
      ctx.textAlign = 'right';
      ctx.fillText('x', width - pad + 2, oy - 16);
      ctx.fillText('y', ox + 6, pad - 4);
      break;
    }
    case 'bar_chart': {
      const rawValues = str(p, 'values', '3,5,2,4');
      const values = rawValues
        .split(/[,，]/)
        .map((v) => Number(v.trim()))
        .filter((v) => Number.isFinite(v) && v >= 0);
      const safe = values.length ? values : [3, 5, 2, 4];
      const maxValue = Math.max(1, ...safe);
      const barWidth = Math.min(40, (w / safe.length) * 0.55);
      const gap = (w - barWidth * safe.length) / Math.max(1, safe.length + 1);
      const baseY = height - pad;
      safe.forEach((value, i) => {
        const barHeight = (value / maxValue) * (h - 20);
        const x = pad + gap + i * (barWidth + gap);
        ctx.fillStyle = ['#3B6EF6', '#6A5CFF', '#5AC8A8', '#FF9F43', '#FF7B9C'][i % 5];
        ctx.fillRect(x, baseY - barHeight, barWidth, barHeight);
        ctx.fillStyle = '#334155';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(String(value), x + barWidth / 2, baseY - barHeight - 4);
        ctx.textBaseline = 'top';
        ctx.fillText(`第${i + 1}项`, x + barWidth / 2, baseY + 6);
      });
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, baseY);
      ctx.lineTo(width - pad, baseY);
      ctx.stroke();
      break;
    }
    case 'fraction': {
      const numerator = num(p, 'numerator', 1);
      const denominator = num(p, 'denominator', 2);
      const total = Math.max(2, Math.min(12, denominator));
      const filled = Math.max(0, Math.min(total, numerator));
      const cell = (w * 0.7) / total;
      const x0 = (width - cell * total) / 2;
      const y0 = height / 2 - 24;
      for (let i = 0; i < total; i++) {
        ctx.fillStyle = i < filled ? color : '#E2E8F0';
        ctx.fillRect(x0 + i * cell + 1, y0, cell - 2, 48);
      }
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y0, cell * total, 48);
      ctx.fillStyle = '#334155';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`${numerator}/${denominator}`, width / 2, y0 + 56);
      break;
    }
    case 'circuit': {
      const x = pad;
      const y = height / 2 - 30;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, 60);
      ctx.beginPath();
      ctx.arc(x + w * 0.3, y, 12, 0, Math.PI * 2);
      ctx.strokeStyle = '#FF9F43';
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('电池', x + w * 0.75, y + 24);
      break;
    }
    case 'force': {
      const cx = width / 2;
      const cy = height / 2;
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(cx - 30, cy - 20, 60, 40);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + 30, cy);
      ctx.lineTo(cx + 90, cy);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 90, cy);
      ctx.lineTo(cx + 78, cy - 7);
      ctx.lineTo(cx + 78, cy + 7);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('F', cx + 100, cy - 8);
      break;
    }
    default: {
      ctx.fillStyle = '#334155';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(describeDiagram(asset), width / 2, height / 2);
    }
  }
}

function fillStrokeRect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = 'rgba(59, 110, 246, 0.08)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
}