-- T16 · Embudo anónimo: registro → perfil → meta → monto → depósito
--
-- Correr una vez en el editor SQL de Supabase. Es idempotente.
--
-- Sin datos personales: no hay usuario_id, correo, IP ni dirección Stellar.
-- Cada evento solo guarda un ID de instalación aleatorio (generado en el
-- teléfono, sin relación con la cuenta), el paso y la fecha.

create table if not exists public.eventos_embudo (
  id              bigint generated always as identity primary key,
  instalacion_id  uuid not null,
  paso            text not null
                    check (paso in ('registro', 'perfil', 'meta', 'monto', 'deposito')),
  plataforma      text check (plataforma in ('android', 'ios', 'web')),
  creado_en       timestamptz not null default now(),
  -- Cada instalación cuenta una sola vez por paso: reintentos o pantallas
  -- abiertas dos veces no inflan el embudo.
  unique (instalacion_id, paso)
);

create index if not exists eventos_embudo_creado_en on public.eventos_embudo (creado_en);

alter table public.eventos_embudo enable row level security;
revoke all on public.eventos_embudo from anon, authenticated;

-- Resumen para el tablero. security_invoker hace que la vista respete los
-- permisos de quien la consulta, y se revoca a anon/authenticated: solo la
-- service role (backend) la lee.
create or replace view public.embudo_resumen
  with (security_invoker = true) as
select p.orden, p.paso, coalesce(count(e.id), 0)::int as instalaciones
from (values (1, 'registro'), (2, 'perfil'), (3, 'meta'), (4, 'monto'), (5, 'deposito'))
       as p(orden, paso)
left join public.eventos_embudo e on e.paso = p.paso
group by p.orden, p.paso
order by p.orden;

revoke all on public.embudo_resumen from anon, authenticated;
