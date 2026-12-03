// Real spring curves written into CSS, copied from the prototype.
function spring(k: number, c: number, n = 40) {
  const w0 = Math.sqrt(k), z = c / (2 * Math.sqrt(k)), wd = w0 * Math.sqrt(1 - z * z), T = -Math.log(0.002) / (z * w0), p: string[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (T * i) / n;
    p.push((1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t))).toFixed(3));
  }
  p[n] = '1';
  return { css: `linear(${p.join(',')})`, T };
}

export function installMotion(): void {
  if (!CSS.supports('transition-timing-function', 'linear(0,.5,1)')) return;
  const root = document.documentElement, ui = spring(220, 18), glide = spring(120, 18);
  root.style.setProperty('--spring', ui.css);
  root.style.setProperty('--spring-d', `${ui.T.toFixed(2)}s`);
  root.style.setProperty('--glide', glide.css);
  root.style.setProperty('--glide-d', `${glide.T.toFixed(2)}s`);
}
