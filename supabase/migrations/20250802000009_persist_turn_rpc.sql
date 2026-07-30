CREATE OR REPLACE FUNCTION public.persist_turn(
  p_conversation_id UUID,
  p_tenant_id UUID,
  p_state JSONB,
  p_stage TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_turn_index INTEGER;
BEGIN
  UPDATE conversations
  SET state = p_state,
      stage = p_stage,
      turn_index = turn_index + 1,
      updated_at = now()
  WHERE id = p_conversation_id AND tenant_id = p_tenant_id
  RETURNING turn_index INTO new_turn_index;

  IF new_turn_index IS NULL THEN
    RAISE EXCEPTION 'conversation not found for tenant: %', p_conversation_id;
  END IF;

  RETURN new_turn_index;
END;
$$;

GRANT EXECUTE ON FUNCTION public.persist_turn(UUID, UUID, JSONB, TEXT) TO service_role;
