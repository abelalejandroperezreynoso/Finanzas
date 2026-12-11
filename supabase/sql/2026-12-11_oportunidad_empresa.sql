-- Empresas marcadas como oportunidad: el usuario las marca con el switch de la comparación del mapa de
-- Inversiones y salen con una estrella junto a su nombre. Va por empresa: se marca en todas las categorías
-- del usuario con el mismo ticker. Se apaga sola al registrar una compra o una venta de esa empresa.
-- Sólo agrega la columna, la función y el disparador: no toca datos.

ALTER TABLE public.categorias
    ADD COLUMN IF NOT EXISTS oportunidad boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.categorias.oportunidad IS
    'Empresa marcada como oportunidad (estrella en el mapa). Se apaga al registrar una compra o venta de la empresa.';

-- Corre con los permisos de quien registra (RLS): sólo toca sus propias categorías
CREATE OR REPLACE FUNCTION public.apagar_oportunidad_al_mover()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    cat record;
BEGIN
    SELECT id, user_id, ticker INTO cat FROM public.categorias WHERE id = NEW.categoria_id;
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;
    UPDATE public.categorias
       SET oportunidad = false
     WHERE oportunidad
       AND (id = cat.id
            OR (cat.ticker IS NOT NULL AND btrim(cat.ticker) <> '' AND tipo = 'inversion'
                AND user_id = cat.user_id AND upper(btrim(ticker)) = upper(btrim(cat.ticker))));
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS apagar_oportunidad_al_mover ON public.registros;
CREATE TRIGGER apagar_oportunidad_al_mover
    AFTER INSERT ON public.registros
    FOR EACH ROW
    WHEN (NEW.tipo_movimiento IN ('compra', 'venta'))
    EXECUTE FUNCTION public.apagar_oportunidad_al_mover();
