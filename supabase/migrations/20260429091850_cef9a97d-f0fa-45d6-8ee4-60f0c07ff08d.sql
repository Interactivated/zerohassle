-- 1. Aliases table (one widget, many domains)
create table public.widget_domain_aliases (
  id uuid primary key default gen_random_uuid(),
  widget_id uuid not null references public.widget_configurations(id) on delete cascade,
  domain text not null unique,
  created_at timestamptz not null default now()
);

create index idx_widget_domain_aliases_widget on public.widget_domain_aliases(widget_id);

alter table public.widget_domain_aliases enable row level security;

create policy "Public read for widget resolution"
  on public.widget_domain_aliases for select
  using (true);

create policy "Owners and admins can insert aliases"
  on public.widget_domain_aliases for insert
  with check (is_widget_owner(auth.uid(), widget_id) or has_role(auth.uid(), 'admin'::app_role));

create policy "Owners and admins can update aliases"
  on public.widget_domain_aliases for update
  using (is_widget_owner(auth.uid(), widget_id) or has_role(auth.uid(), 'admin'::app_role))
  with check (is_widget_owner(auth.uid(), widget_id) or has_role(auth.uid(), 'admin'::app_role));

create policy "Owners and admins can delete aliases"
  on public.widget_domain_aliases for delete
  using (is_widget_owner(auth.uid(), widget_id) or has_role(auth.uid(), 'admin'::app_role));

-- 2. Fix the widget: correct name + single primary domain
update public.widget_configurations
   set ai_name = 'Interactivated AI Support',
       domain  = 'preview.example.test'
 where id = '00000000-0000-4000-8000-000000000001';

-- 3. Register both hosts as aliases
insert into public.widget_domain_aliases (widget_id, domain) values
  ('00000000-0000-4000-8000-000000000001', 'preview.example.test'),
  ('00000000-0000-4000-8000-000000000001', 'staging.example.test')
on conflict (domain) do nothing;