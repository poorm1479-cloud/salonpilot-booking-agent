-- Extend persist_turn to append user/assistant rows into messages each turn.
-- Replaces the 4-arg overload from 20250802000009.

DROP FUNCTION IF EXISTS public.persist_turn(UUID, UUID, JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.persist_turn(
  p_conversation_id UUID,
  p_tenant_id UUID,
  p_state JSONB,
  p_stage TEXT,
  p_user_text TEXT,
  p_assistant_text TEXT,
  p_intent TEXT DEFAULT NULL,
  p_entities JSONB DEFAULT NULL,
  p_decision_action TEXT DEFAULT NULL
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

  INSERT INTO messages (
    conversation_id,
    turn_index,
    speaker,
    raw_text,
    intent,
    entities,
    decision_action
  )
  VALUES
    (
      p_conversation_id,
      new_turn_index,
      'user',
      p_user_text,
      p_intent,
      p_entities,
      NULL
    ),
    (
      p_conversation_id,
      new_turn_index,
      'assistant',
      p_assistant_text,
      NULL,
      NULL,
      p_decision_action
    );

  RETURN new_turn_index;
END;
$$;

GRANT EXECUTE ON FUNCTION public.persist_turn(
  UUID, UUID, JSONB, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT
) TO service_role;
