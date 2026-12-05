import { readFileSync } from 'node:fs';
import { test, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ProtectionChart } from '../apps/web/src/components/ProtectionChart';
afterEach(cleanup);
test('both legacy stylesheets enforce a fourteen-pixel minimum instead of shrinking mobile labels', () => {
  for (const file of ['globals.css', 'clay.css']) {
    const css = readFileSync(`apps/web/app/${file}`, 'utf8');
    for (const match of css.matchAll(/font-size\s*:\s*([\d.]+)px/g)) expect(Number(match[1]), `${file}: ${match[0]}`).toBeGreaterThanOrEqual(14);
    for (const match of css.matchAll(/font\s*:\s*(?:(?:\d{3}|normal|bold)\s+)?([\d.]+)px/g)) expect(Number(match[1]), `${file}: ${match[0]}`).toBeGreaterThanOrEqual(14);
  }
});
test('readability stylesheet loads last with sixteen-pixel body and real mobile reflow', () => {
  const layout = readFileSync('apps/web/app/layout.tsx','utf8');
  expect(layout.indexOf('import "./readability.css"')).toBeGreaterThan(layout.indexOf('import "./clay.css"'));
  const css = readFileSync('apps/web/app/readability.css','utf8');
  expect(css).toContain('html { font-size: 16px; }');
  expect(css).toContain('.terminal-shell .workspace { grid-template-columns: minmax(0,1fr); }');
  expect(css).not.toMatch(/(?:zoom|scale)\s*:/);
});
test('chart annotations use unscaled HTML; SVG draws geometry without miniature text', () => {
  const { container } = render(<ProtectionChart points={[{time:1800000001,price:100000000000n},{time:1800000005,price:101000000000n}]} entry={100000000000n} guard={96500000000n} liquidation={90000000000n} hedge={92500000000n} shock={-700} side="long"/>);
  expect(container.querySelectorAll('svg text')).toHaveLength(0);
  expect(screen.getByLabelText('Observed price axis').querySelectorAll('span')).toHaveLength(5);
  expect(container.querySelector('.scenario-axis-labels strong')?.textContent).toContain('$');
  expect(screen.getByText(/Observed range:/)).toBeTruthy();
  expect(screen.getByText('PROTECTED FLOOR PRICE')).toBeTruthy();
});


test('layout lock uses standard trading labels and keeps chart badges bold and tabular', () => {
  const files=['Terminal.tsx','ProtectionChart.tsx','ShockSimulatorPanel.tsx'].map(file=>readFileSync('apps/web/src/components/'+file,'utf8')).join('\n');
  expect(files).not.toMatch(/Ember|Shock Gap|Aegis Guarded \+ Hedge/i);
  for(const label of ['Stop-Loss Distance','PROTECTED FLOOR PRICE','Stop-to-Liquidation Buffer','Auto-Hedge Trigger','Aegis Protected + Binary Hedge']) expect(files).toContain(label);
  const css=readFileSync('apps/web/app/layout-lock.css','utf8');
  expect(css).toContain('--ink: #e2e8f0; --muted: #cbd5e1;');
  expect(css).toContain('font-weight: 700; font-size: 14px;');
});
