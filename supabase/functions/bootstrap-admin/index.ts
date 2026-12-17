import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';

Deno.serve(async (req) => {
  try {
    const { emails } = await req.json();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );
    const results: any[] = [];
    for (const email of emails as string[]) {
      let userId: string | null = null;
      let page = 1;
      while (page < 50) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw error;
        const found = data.users.find((u) => (u.email || '').toLowerCase() === email.toLowerCase());
        if (found) { userId = found.id; break; }
        if (data.users.length < 200) break;
        page++;
      }
      let created = false;
      if (!userId) {
        const { data, error } = await supabase.auth.admin.createUser({
          email,
          password: crypto.randomUUID() + 'Aa1!',
          email_confirm: true,
        });
        if (error) throw error;
        userId = data.user!.id;
        created = true;
      }
      const { error: roleErr } = await supabase
        .from('user_roles')
        .upsert({ user_id: userId, role: 'admin' }, { onConflict: 'user_id,role' });
      if (roleErr) throw roleErr;
      await supabase.from('subscriptions').upsert(
        { user_id: userId, plan_type: 'plus', widget_limit: 9999, status: 'active' },
        { onConflict: 'user_id' }
      );
      results.push({ email, user_id: userId, created });
    }
    return new Response(JSON.stringify({ ok: true, results }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500 });
  }
});
