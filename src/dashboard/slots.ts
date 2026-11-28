// Extension points for modules. A module registers a card for a dashboard area or a report section
// from its own file; src/dashboard/modules.ts imports those files so they register on load.

import type { ComponentType } from 'react';
import type { DashboardView, PanelState, PanelToWorker } from '../shared/protocol';

export interface SlotProps {
  state: PanelState;
  now: number;
  send: (msg: PanelToWorker) => void;
}

export type SlotArea = 'left' | 'center' | 'right' | 'host-top' | 'host-bottom';

export interface DashboardSlot {
  /** Unique id, e.g. 'speech.captions'. Registering the same id again replaces it. */
  id: string;
  view: DashboardView;
  area: SlotArea;
  /** Lower comes first. Built-in cards use 0-100. */
  order?: number;
  component: ComponentType<SlotProps>;
}

export interface ReportSection<T = unknown> {
  id: string;
  title: string;
  order?: number;
  /** Builds the section's data from a finished session (pure). */
  build: (session: { state: PanelState }) => T;
  component?: ComponentType<{ data: T }>;
}

const slots = new Map<string, DashboardSlot>();
const reportSections = new Map<string, ReportSection>();

export function registerSlot(slot: DashboardSlot): void {
  slots.set(slot.id, slot);
}

export function slotsFor(view: DashboardView, area: SlotArea): DashboardSlot[] {
  return [...slots.values()].filter((s) => s.view === view && s.area === area).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}

export function registerReportSection<T>(section: ReportSection<T>): void {
  reportSections.set(section.id, section as ReportSection);
}

export function listReportSections(): ReportSection[] {
  return [...reportSections.values()].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}
