import math

import pgeocode
from timezonefinder import TimezoneFinder

_tf = TimezoneFinder()


class TimezoneResolutionError(Exception):
    """No IANA timezone could be resolved for the given coordinates."""


def resolve_timezone(lat: float, lng: float) -> str:
    """Returns an IANA timezone string, e.g. 'America/Chicago'.

    Raises TimezoneResolutionError if no timezone found for the coordinates
    (can happen for coordinates over open ocean, etc.).
    """
    tz_name = _tf.timezone_at(lng=lng, lat=lat)
    if not tz_name:
        raise TimezoneResolutionError(
            f"No timezone found for coordinates ({lat}, {lng})"
        )
    return tz_name


def resolve_timezone_from_zip(zip_code: str, country: str = "US") -> str:
    """Uses pgeocode to look up lat/lng for a postal code, then resolve_timezone(lat, lng)
    via the existing timezonefinder path. Raises TimezoneResolutionError if the zip code
    isn't found or resolves to no timezone. No network call — pgeocode uses a bundled
    offline dataset."""
    normalized = zip_code.strip()
    if not normalized:
        raise TimezoneResolutionError("Zip code is required")

    nomi = pgeocode.Nominatim(country.lower())
    result = nomi.query_postal_code(normalized)

    lat = result.latitude
    lng = result.longitude
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError) as exc:
        raise TimezoneResolutionError(
            f"No location found for postal code {normalized!r} in {country}"
        ) from exc

    if math.isnan(lat_f) or math.isnan(lng_f):
        raise TimezoneResolutionError(
            f"No location found for postal code {normalized!r} in {country}"
        )

    return resolve_timezone(lat_f, lng_f)
