import { createClient } from '@supabase/supabase-js';
import { env } from '$env/dynamic/public';

// This creates a single connection to your database that any component can use
export const supabase = createClient(
    env.PUBLIC_SUPABASE_URL,
    env.PUBLIC_SUPABASE_ANON_KEY
);