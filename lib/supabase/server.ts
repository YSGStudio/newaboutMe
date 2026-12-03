import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { serverEnv } from '@/lib/env.server';
import { timeoutFetch } from './timeout-fetch';

export const createSupabaseServer = async () => {
  const cookieStore = await cookies();

  return createServerClient(serverEnv.supabaseUrl, serverEnv.supabaseAnonKey, {
    // 앞단이 멈췄을 때 함수가 300초까지 붙잡지 않게(lib/supabase/timeout-fetch.ts)
    global: { fetch: timeoutFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        nextCookies: Array<{ name: string; value: string; options?: Parameters<typeof cookieStore.set>[2] }>
      ) {
        nextCookies.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
      }
    }
  });
};
