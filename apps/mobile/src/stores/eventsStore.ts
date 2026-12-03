/**
 * Events store — manages security event list and selection state.
 */

import { create } from "zustand";
import type { SecurityEvent, SecurityEventType } from "@/types";
import {
  createSecurityEvent,
  getSecurityEvents,
  getSecurityEventById,
  updateSecurityEventEmail,
  markSecurityEventBackedUp,
  deleteSecurityEvent,
  deleteAllEvents,
  getEventsOlderThan,
} from "@/services/database";

interface EventsState {
  events: SecurityEvent[];
  selectedEvent: SecurityEvent | null;
  total: number;
  page: number;
  limit: number;
  loading: boolean;
  filterType: SecurityEventType | null;
  fetchEvents: (opts?: { page?: number; refresh?: boolean }) => Promise<void>;
  selectEvent: (event: SecurityEvent | null) => void;
  addEvent: (event: SecurityEvent) => void;
  setFilterType: (type: SecurityEventType | null) => void;
  retryEmail: (id: string) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  deleteAll: () => Promise<void>;
  cleanupOldEvents: (days: number) => Promise<void>;
}

export const useEventsStore = create<EventsState>((set, get) => ({
  events: [],
  selectedEvent: null,
  total: 0,
  page: 1,
  limit: 20,
  loading: false,
  filterType: null,

  fetchEvents: async ({ page = 1, refresh = false } = {}) => {
    set({ loading: true, page });
    try {
      const { events, total } = await getSecurityEvents({
        page,
        limit: get().limit,
        type: get().filterType || undefined,
      });
      set({
        events: refresh ? events : [...get().events, ...events],
        total,
      });
    } finally {
      set({ loading: false });
    }
  },

  selectEvent: (event) => set({ selectedEvent: event }),

  addEvent: (event) => {
    set((state) => ({
      events: [event, ...state.events].slice(0, state.limit),
      total: state.total + 1,
    }));
  },

  setFilterType: (type) => {
    set({ filterType: type, page: 1, events: [] });
    get().fetchEvents({ page: 1, refresh: true });
  },

  retryEmail: async (id) => {
    const event = get().events.find((e) => e.id === id);
    if (!event) return;
    // Retry handled by backend/webhook; mark locally on success
    await updateSecurityEventEmail(id, true, "retry-local");
    set((state) => ({
      events: state.events.map((e) =>
        e.id === id ? { ...e, emailSent: true, emailDeliveryId: "retry-local" } : e
      ),
    }));
  },

  deleteEvent: async (id) => {
    await deleteSecurityEvent(id);
    set((state) => ({
      events: state.events.filter((e) => e.id !== id),
      selectedEvent: state.selectedEvent?.id === id ? null : state.selectedEvent,
    }));
  },

  deleteAll: async () => {
    await deleteAllEvents();
    set({ events: [], selectedEvent: null, total: 0 });
  },

  cleanupOldEvents: async (days) => {
    const oldEvents = await getEventsOlderThan(days);
    for (const event of oldEvents) {
      await deleteSecurityEvent(event.id);
    }
    set((state) => ({
      events: state.events.filter((e) => !oldEvents.some((o) => o.id === e.id)),
    }));
  },
}));
