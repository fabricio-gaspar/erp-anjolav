-- A numeração pertence à empresa e é atualizada na mesma transação do produto.
CREATE TABLE private.product_code_counters (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  last_value numeric NOT NULL CHECK (last_value >= 0)
);

REVOKE ALL ON TABLE private.product_code_counters FROM PUBLIC, anon, authenticated;

CREATE UNIQUE INDEX produtos_tenant_codigo_unique
  ON public.produtos (tenant_id, upper(btrim(codigo)))
  WHERE nullif(btrim(codigo), '') IS NOT NULL;

CREATE OR REPLACE FUNCTION private.assign_product_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  next_value numeric;
  highest_existing numeric;
  supplied_code text := btrim(coalesce(NEW.codigo, ''));
BEGIN
  IF supplied_code = '' THEN
    SELECT coalesce(max(btrim(p.codigo)::numeric), 0)
      INTO highest_existing
      FROM public.produtos p
      WHERE p.tenant_id = NEW.tenant_id
        AND length(btrim(p.codigo)) <= 1000
        AND btrim(p.codigo) ~ '^[0-9]+$';

    INSERT INTO private.product_code_counters AS counters (tenant_id, last_value)
    VALUES (NEW.tenant_id, highest_existing + 1)
    ON CONFLICT (tenant_id) DO UPDATE
      SET last_value = greatest(counters.last_value + 1, excluded.last_value)
    RETURNING last_value INTO next_value;

    NEW.codigo := lpad(next_value::text, greatest(4, length(next_value::text)), '0');
  ELSIF length(supplied_code) <= 1000 AND supplied_code ~ '^[0-9]+$' THEN
    INSERT INTO private.product_code_counters AS counters (tenant_id, last_value)
    VALUES (NEW.tenant_id, supplied_code::numeric)
    ON CONFLICT (tenant_id) DO UPDATE
      SET last_value = greatest(counters.last_value, excluded.last_value);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.assign_product_code() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER zz_assign_product_code
  BEFORE INSERT OR UPDATE OF codigo ON public.produtos
  FOR EACH ROW EXECUTE FUNCTION private.assign_product_code();
