import { createClient } from '@supabase/supabase-js';
import { serverEnv } from '@/lib/env.server';
import { timeoutFetch } from './timeout-fetch';

export const supabaseAdmin = createClient(
  serverEnv.supabaseUrl,
  serverEnv.supabaseServiceRoleKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    },
    // 앞단이 멈췄을 때 함수가 300초까지 붙잡지 않게(lib/supabase/timeout-fetch.ts)
    global: { fetch: timeoutFetch }
  }
);
