-- 12/10 (CV-184, reacciones): el "Me gusta" de la empresa a un comentario de
-- Instagram o Facebook. Se marca cuando sale bien por el canal.
-- Se puede correr más de una vez.
alter table public.comentarios add column if not exists me_gusta_at timestamptz;
comment on column public.comentarios.me_gusta_at is 'Cuándo la empresa le puso "Me gusta" (CV-184, 0086). Null si no.';
