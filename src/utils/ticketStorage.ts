/**
 * Persistent Ticket Storage
 * 
 * Stores verified tickets in localStorage so they persist across
 * page refreshes and tab switches. Keyed by widgetId for isolation.
 */

import { getVisitorSessionId } from './visitorSession';

const STORAGE_KEY_PREFIX = 'zh_tickets_';
const EMAIL_KEY_PREFIX = 'zh_verified_email_';

/** Tickets are kept in the browser exactly as the backend returned them. */
interface StoredTicketData<T = unknown> {
  tickets: T[];
  email: string;
  visitorSessionId: string;
  timestamp: number;
}

/**
 * Gets the storage key for a widget
 */
const getStorageKey = (widgetId: string): string => {
  return `${STORAGE_KEY_PREFIX}${widgetId}`;
};

const getEmailKey = (widgetId: string): string => {
  return `${EMAIL_KEY_PREFIX}${widgetId}`;
};

/**
 * Stores tickets in localStorage for persistent access
 */
export const storeTickets = (widgetId: string, tickets: unknown[], email: string): void => {
  if (typeof window === 'undefined' || !widgetId) return;
  
  try {
    const data: StoredTicketData = {
      tickets,
      email,
      visitorSessionId: getVisitorSessionId(),
      timestamp: Date.now()
    };
    
    localStorage.setItem(getStorageKey(widgetId), JSON.stringify(data));
    localStorage.setItem(getEmailKey(widgetId), email);
    
    console.log('[TicketStorage] Stored', tickets.length, 'tickets for widget:', widgetId);
  } catch (error) {
    console.error('[TicketStorage] Error storing tickets:', error);
  }
};

/**
 * Retrieves stored tickets from localStorage
 */
export const getStoredTickets = <T = unknown>(widgetId: string): StoredTicketData<T> | null => {
  if (typeof window === 'undefined' || !widgetId) return null;
  
  try {
    const stored = localStorage.getItem(getStorageKey(widgetId));
    if (!stored) return null;
    
    const data: StoredTicketData<T> = JSON.parse(stored);
    
    // Verify the visitor session matches (same browser)
    const currentSessionId = getVisitorSessionId();
    if (data.visitorSessionId !== currentSessionId) {
      console.log('[TicketStorage] Session mismatch, clearing stored tickets');
      clearStoredTickets(widgetId);
      return null;
    }
    
    console.log('[TicketStorage] Retrieved', data.tickets.length, 'stored tickets for widget:', widgetId);
    return data;
  } catch (error) {
    console.error('[TicketStorage] Error retrieving tickets:', error);
    return null;
  }
};

/**
 * Gets the verified email for a widget
 */
export const getVerifiedEmail = (widgetId: string): string | null => {
  if (typeof window === 'undefined' || !widgetId) return null;
  
  try {
    return localStorage.getItem(getEmailKey(widgetId));
  } catch (error) {
    console.error('[TicketStorage] Error getting verified email:', error);
    return null;
  }
};

/**
 * Clears stored tickets for a widget
 */
export const clearStoredTickets = (widgetId: string): void => {
  if (typeof window === 'undefined' || !widgetId) return;
  
  try {
    localStorage.removeItem(getStorageKey(widgetId));
    localStorage.removeItem(getEmailKey(widgetId));
    console.log('[TicketStorage] Cleared stored tickets for widget:', widgetId);
  } catch (error) {
    console.error('[TicketStorage] Error clearing tickets:', error);
  }
};

/**
 * Updates stored tickets (for realtime updates)
 */
export const updateStoredTickets = (widgetId: string, tickets: unknown[]): void => {
  if (typeof window === 'undefined' || !widgetId) return;
  
  try {
    const stored = getStoredTickets(widgetId);
    if (stored) {
      storeTickets(widgetId, tickets, stored.email);
    }
  } catch (error) {
    console.error('[TicketStorage] Error updating tickets:', error);
  }
};
