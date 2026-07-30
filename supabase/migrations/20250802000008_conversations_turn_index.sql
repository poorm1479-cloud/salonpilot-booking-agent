ALTER TABLE conversations ADD COLUMN turn_index INTEGER NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.increment_conversation_turn(
  p_tenant_id UUID,
  p_conversation_id UUID
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  turn_index INTEGER,
  stage TEXT,
  state JSONB
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE conversations c
  SET turn_index = c.turn_index + 1,
      updated_at = now()
  WHERE c.id = p_conversation_id
    AND c.tenant_id = p_tenant_id
  RETURNING c.id, c.tenant_id, c.turn_index, c.stage, c.state;
$$;

GRANT EXECUTE ON FUNCTION public.increment_conversation_turn(UUID, UUID) TO service_role;
