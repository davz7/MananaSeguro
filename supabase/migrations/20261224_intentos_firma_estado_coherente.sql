-- Regla intentos_firma_estado_coherente: permitir el hash en `en_proceso`
--
-- Correr una vez en el editor SQL de Supabase. Es idempotente.
-- Ya se aplicó a mano el 24/12/2026; este archivo deja registro en el repo.
--
-- sign-intent guarda el hash de la transacción firmada ANTES de enviarla
-- (netlify/functions/_lib/soroban.js, alFirmar), con el intento todavía en
-- `en_proceso`. Así, si la función muere o se pierde la respuesta, un
-- reintento con la misma clave puede consultar la red. También deja
-- `en_proceso` con hash cuando la red no confirma a tiempo (TIMEOUT).
--
-- La regla anterior exigía `tx_hash IS NULL` en `en_proceso`. Supabase
-- rechazaba ese update, sign-intent abortaba sin enviar nada a la red y
-- respondía INTERNAL: ningún depósito se podía completar (regresión T23,
-- 24/12/2026, en los 3 teléfonos). Esta versión quita solo esa condición.
--
-- La tabla intentos_firma se creó fuera de estas migraciones; aquí solo se
-- define la regla.

begin;

alter table public.intentos_firma
  drop constraint if exists intentos_firma_estado_coherente;

alter table public.intentos_firma
  add constraint intentos_firma_estado_coherente check (
    (estado = 'en_proceso' and error_code is null)
    or (estado = 'completado' and tx_hash is not null)
    or (estado = 'fallido' and error_code is not null)
  );

commit;
