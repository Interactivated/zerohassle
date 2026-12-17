import { supabase } from "@/integrations/supabase/client";

export interface TestModeSettings {
  enabled: boolean;
  simulate_emails: boolean;
  skip_payments: boolean;
}

// Cache the test mode settings for 30 seconds
let cachedSettings: TestModeSettings | null = null;
let cacheTimestamp = 0;
const CACHE_DURATION = 30000; // 30 seconds

export async function getTestModeSettings(): Promise<TestModeSettings> {
  const now = Date.now();
  
  // Return cached settings if still valid
  if (cachedSettings && (now - cacheTimestamp) < CACHE_DURATION) {
    return cachedSettings;
  }

  try {
    const { data, error } = await supabase.functions.invoke("get-test-mode");
    
    if (error) throw error;

    cachedSettings = data as TestModeSettings;
    cacheTimestamp = now;
    
    return cachedSettings;
  } catch (error) {
    console.error("Failed to fetch test mode settings:", error);
    return {
      enabled: false,
      simulate_emails: false,
      skip_payments: false,
    };
  }
}

export function clearTestModeCache() {
  cachedSettings = null;
  cacheTimestamp = 0;
}