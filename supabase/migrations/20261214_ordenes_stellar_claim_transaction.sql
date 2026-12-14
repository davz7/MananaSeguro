-- Columna stellar_claim_transaction en ordenes
--
-- Correr una vez en el editor SQL de Supabase. Es idempotente.
--
-- El webhook de Etherfuse (netlify/functions/etherfuse-webhook.js) guarda
-- el campo stellarClaimTransaction del evento order_updated en esta columna,
-- pero la columna nunca se creó. Cuando el evento traía ese campo, Supabase
-- rechazaba el update completo y la orden se quedaba en su estado anterior
-- (sin pasar a funded/completed y, con el estado `creando`, sin CLABE).
--
-- Es el XDR de la transacción de reclamo que manda Etherfuse. Opcional:
-- no todos los eventos lo traen, por eso admite NULL.

alter table public.ordenes
  add column if not exists stellar_claim_transaction text;
