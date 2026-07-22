# TODO: currently a single global constant. tenants.business_hours
# column exists in the DB schema for per-tenant hours but is not
# yet wired in — see app/db/booking_repository.py get_available_slots
# (or wherever the TODO comment already lives) for the follow-up.

from datetime import time

OPEN_HOUR: int = 9
CLOSE_HOUR: int = 18
BUSINESS_OPEN: time = time(OPEN_HOUR, 0)
BUSINESS_CLOSE: time = time(CLOSE_HOUR, 0)
